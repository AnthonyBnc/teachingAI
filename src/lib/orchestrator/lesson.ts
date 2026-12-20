// Lesson orchestrator: the AI instructor's control loop, independent of React.
//
// For each slide it runs: analyse slide -> retrieve textbook passages -> generate explanation
// (streamed) -> narrate -> ask a check question -> wait for students -> decide whether a recap
// is needed -> advance. Students can interrupt at any time; the coordinator can override at any
// time. The UI subscribes to `getState()` snapshots via `subscribe()`.
import type {
  DeckMaterial,
  Difficulty,
  Explanation,
  FeedItem,
  Language,
  LessonStatus,
  PrepStep,
  Segment,
  Settings,
  SourceRef,
  TextbookMaterial,
} from "@/lib/types";
import { uid } from "@/lib/utils";
import { KeywordRetriever, type Retriever } from "@/lib/rag/retriever";
import { looksLikeQuestion, SimulatedTeachingModel, type ModelEvent, type TeachingModel } from "@/lib/ai/model";
import { FallbackTeachingModel, GeminiTeachingModel } from "@/lib/ai/gemini";
import type { AiStatus } from "@/lib/ai/protocol";
import { LANGUAGE_LABELS, PHRASES } from "@/lib/ai/phrases";
import { extractPdfPages } from "@/lib/materials/pdf";
import { parsePptx } from "@/lib/materials/pptx";
import { listenOnce, speechRecognitionSupported, type Listener } from "@/lib/speech/listener";
import { BrowserSpeechBackend, loadVoices, Narrator, SimulatedSpeechBackend, type JobResult, type JobState, type NarrationProgress } from "@/lib/speech/narrator";

export const SIMULATED_VOICE = "__simulated__";

export interface VoiceOption {
  uri: string;
  name: string;
  lang: string;
}

export interface NarrationView {
  tag: string | null;
  state: JobState | null;
  seg: number;
  char: number;
  depth: number;
  texts: string[];
  segmentIds: string[];
}

export type AiEngine = "gemini" | "simulated";

export type Phase = "none" | "prepare" | "narrate" | "wait" | "decide" | "complete";

export interface LessonState {
  textbook: TextbookMaterial;
  deck: DeckMaterial;
  status: LessonStatus;
  activity: string;
  phase: Phase;
  running: boolean;
  paused: boolean;
  answering: boolean;
  slideIndex: number;
  prepSteps: PrepStep[];
  retrieved: { page: number; heading: string; score: number }[];
  explanations: Record<number, Explanation>;
  narration: NarrationView;
  feed: FeedItem[];
  settings: Settings;
  voices: VoiceOption[];
  engine: "browser" | "simulated";
  resumeCountdown: number | null;
  waitCountdown: number | null;
  waitTotal: number;
  openCheck: { slide: number; text: string; reference?: { sentence: string; page: number; heading: string } } | null;
  completedSlides: number[];
  startedAt: number | null;
  model: {
    label: string;
    simulated: boolean;
    engine: AiEngine;
    /** Whether the server has a Gemini key configured, and which model it uses. */
    gemini: { configured: boolean; model: string } | null;
    lastError: string | null;
  };
  textbookPage: number;
  /** Passage to call out when the textbook is opened from a citation. */
  textbookSnippet: string | null;
  centerTab: "slides" | "textbook";
  demo: { active: boolean; draft: string; step: string };
  /** Spoken student question being captured by the microphone. */
  listening: { active: boolean; interim: string; error: string | null; supported: boolean };
}

class Cancelled extends Error {
  constructor() {
    super("cancelled");
  }
}

const emptyNarration: NarrationView = { tag: null, state: null, seg: 0, char: 0, depth: 0, texts: [], segmentIds: [] };

const SAMPLE_TEXTBOOK = { url: "/samples/photosynthesis-textbook-demo.pdf", name: "photosynthesis-textbook-demo.pdf" };
const SAMPLE_DECK = { url: "/samples/photosynthesis-lesson-demo.pptx", name: "photosynthesis-lesson-demo.pptx" };

const DEMO_QUESTION = "Wait, does the oxygen that plants release come from the carbon dioxide?";

function initialState(): LessonState {
  return {
    textbook: { status: "empty", fileName: "", source: "sample", progress: 0, pages: [], pageCount: 0, chunkCount: 0 },
    deck: { status: "empty", fileName: "", source: "sample", progress: 0, slides: [] },
    status: "idle",
    activity: "Waiting for lesson materials",
    phase: "none",
    running: false,
    paused: false,
    answering: false,
    slideIndex: 0,
    prepSteps: [],
    retrieved: [],
    explanations: {},
    narration: emptyNarration,
    feed: [],
    settings: { rate: 1, volume: 0.8, voiceURI: null, language: "en", difficulty: "intermediate", waitSeconds: 8 },
    voices: [],
    engine: "simulated",
    resumeCountdown: null,
    waitCountdown: null,
    waitTotal: 0,
    openCheck: null,
    completedSlides: [],
    startedAt: null,
    model: { label: "", simulated: true, engine: "simulated", gemini: null, lastError: null },
    textbookPage: 1,
    textbookSnippet: null,
    centerTab: "slides",
    demo: { active: false, draft: "", step: "" },
    listening: { active: false, interim: "", error: null, supported: false },
  };
}

const sleepRaw = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Prefetch {
  slide: number;
  /** Settings the explanation was generated for; it is discarded if they change. */
  key: string;
  abort: AbortController;
  events: ModelEvent[];
  done: boolean;
  error: unknown;
  wake: (() => void) | null;
}

export class LessonOrchestrator {
  private state: LessonState = initialState();
  private listeners = new Set<() => void>();
  private simulatedModel: TeachingModel = new SimulatedTeachingModel();
  private geminiModel: TeachingModel | null = null;
  private model: TeachingModel = this.simulatedModel;
  private retriever: Retriever | null = null;
  private narrator = new Narrator(new SimulatedSpeechBackend());
  private browserVoices: SpeechSynthesisVoice[] = [];
  private runId = 0;
  private genAbort: AbortController | null = null;
  private answerAbort: AbortController | null = null;
  /** The next slide's explanation, generated in the background while the current slide plays. */
  private prefetch: Prefetch | null = null;
  private used = new Set<string>();
  private jobSegments = new Map<number, string[]>();
  private jobTexts = new Map<number, string[]>();
  private postedChecks = new Set<string>();
  private needsRecap = new Set<number>();
  private sideBusy = 0;
  private typingUntil = 0;
  private qChain: Promise<void> = Promise.resolve();
  private lastQuestion: string | undefined;
  /** Textbook sentences quoted in recent answers (most recent last). */
  private quoted: string[] = [];
  private initialised = false;
  private demoRun = 0;
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.state.model = { ...this.state.model, label: this.model.label, simulated: this.model.simulated };
    this.narrator.subscribe((p) => this.onNarration(p));
  }

  // ---------------------------------------------------------------- store
  getState = () => this.state;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private set(patch: Partial<LessonState>) {
    this.state = { ...this.state, ...patch };
    this.state.status = this.computeStatus();
    this.listeners.forEach((l) => l());
  }

  private computeStatus(): LessonStatus {
    const s = this.state;
    if (s.answering) return "answering";
    if (s.listening.active) return "listening";
    if (s.paused || s.resumeCountdown !== null) return s.running || s.narration.state ? "paused" : "idle";
    if (s.phase === "prepare") return "preparing";
    if (s.running || this.sideBusy > 0) return "teaching";
    return "idle";
  }

  // ---------------------------------------------------------------- init
  async init() {
    if (this.initialised) return;
    this.initialised = true;
    this.ticker = setInterval(() => this.tick(), 250);
    this.set({ listening: { ...this.state.listening, supported: speechRecognitionSupported() } });
    void this.loadSampleMaterials();
    void this.detectAi();
    const voices = await loadVoices();
    this.browserVoices = voices;
    if (voices.length) {
      this.narrator.setBackend(new BrowserSpeechBackend());
      const options = voices.map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang }));
      const preferred = this.pickVoice("en");
      this.set({ voices: options, engine: "browser", settings: { ...this.state.settings, voiceURI: preferred?.voiceURI ?? SIMULATED_VOICE } });
      this.narrator.setVoice(preferred ?? null, "en");
    } else {
      this.set({ voices: [], engine: "simulated", settings: { ...this.state.settings, voiceURI: SIMULATED_VOICE } });
    }
  }

  // ---------------------------------------------------------------- AI engine
  /** Asks the server whether a Gemini key is configured and switches to Gemini if so. */
  private async detectAi() {
    let status: AiStatus | null = null;
    try {
      const res = await fetch("/api/ai", { cache: "no-store" });
      if (res.ok) status = (await res.json()) as AiStatus;
    } catch {
      status = null;
    }
    const gemini = status ? { configured: status.configured, model: status.model } : { configured: false, model: "" };
    if (gemini.configured) {
      this.geminiModel = new FallbackTeachingModel(new GeminiTeachingModel(gemini.model), this.simulatedModel, (reason, midStream) => this.onAiFailure(reason, midStream));
    }
    this.set({ model: { ...this.state.model, gemini } });
    this.setAiEngine(gemini.configured ? "gemini" : "simulated", false);
  }

  setAiEngine(engine: AiEngine, log = true) {
    if (engine === "gemini" && !this.geminiModel) return;
    this.model = engine === "gemini" ? this.geminiModel! : this.simulatedModel;
    this.set({ model: { ...this.state.model, engine, label: this.model.label, simulated: this.model.simulated, lastError: null } });
    this.refreshPrefetch();
    if (log) {
      this.pushFeed({
        kind: "system",
        slide: this.state.slideIndex,
        text: engine === "gemini" ? `Coordinator switched the instructor to ${this.model.label}. Applies from the next response.` : "Coordinator switched to the simulated instructor (no LLM). Applies from the next response.",
      });
    }
  }

  private onAiFailure(reason: string, midStream: boolean) {
    // A configuration problem won't fix itself: stop calling Gemini for this session.
    if (/rejected|not found|not set|lacks access/i.test(reason) && this.state.model.engine === "gemini") {
      this.setAiEngine("simulated", false);
      this.set({ model: { ...this.state.model, lastError: reason } });
      this.pushFeed({
        kind: "system",
        slide: this.state.slideIndex,
        author: "decision",
        text: `Gemini can't be used (${reason}). The simulated instructor handled this response and will continue the lesson. Fix the server configuration and reload, or re-select Gemini in the header to retry.`,
      });
      return;
    }
    this.set({ model: { ...this.state.model, lastError: reason } });
    this.pushFeed({
      kind: "system",
      slide: this.state.slideIndex,
      author: "decision",
      text: midStream
        ? `Gemini stopped mid-response (${reason}). That response may be incomplete.`
        : `Gemini is unavailable (${reason}), so the simulated instructor handled this response.`,
    });
  }

  dispose() {
    if (this.ticker) clearInterval(this.ticker);
    this.narrator.cancelAll();
  }

  private pickVoice(lang: Language): SpeechSynthesisVoice | undefined {
    const code = LANGUAGE_LABELS[lang].bcp47;
    const matching = this.browserVoices.filter((v) => v.lang.toLowerCase().startsWith(code));
    return matching.find((v) => v.localService && /natural|enhanced|premium/i.test(v.name)) ?? matching.find((v) => v.default) ?? matching[0];
  }

  // ---------------------------------------------------------------- materials
  async loadSampleMaterials() {
    await Promise.all([
      this.loadTextbook(SAMPLE_TEXTBOOK.url, SAMPLE_TEXTBOOK.name, "sample"),
      this.loadDeck(() => fetch(SAMPLE_DECK.url).then((r) => r.arrayBuffer()), SAMPLE_DECK.name, "sample"),
    ]);
  }

  async replaceTextbook(file: File) {
    if (!/\.pdf$/i.test(file.name)) {
      this.set({ textbook: { ...this.state.textbook, status: "error", error: "Please choose a PDF file." } });
      return;
    }
    await this.loadTextbook(URL.createObjectURL(file), file.name, "upload");
  }

  async replaceDeck(file: File) {
    if (!/\.pptx$/i.test(file.name)) {
      this.set({ deck: { ...this.state.deck, status: "error", error: "Please choose a .pptx file." } });
      return;
    }
    await this.loadDeck(() => file.arrayBuffer(), file.name, "upload");
  }

  /** Puts the bundled demo file back after an upload failed or to return to the sample lesson. */
  async restoreSample(kind: "textbook" | "deck") {
    if (kind === "textbook") await this.loadTextbook(SAMPLE_TEXTBOOK.url, SAMPLE_TEXTBOOK.name, "sample");
    else await this.loadDeck(() => fetch(SAMPLE_DECK.url).then((r) => r.arrayBuffer()), SAMPLE_DECK.name, "sample");
  }

  private resetTeaching() {
    this.stop(false);
    this.dropPrefetch();
    this.used.clear();
    this.postedChecks.clear();
    this.needsRecap.clear();
    this.set({ explanations: {}, completedSlides: [], retrieved: [], prepSteps: [], openCheck: null });
  }

  private async loadTextbook(url: string, fileName: string, source: "sample" | "upload") {
    this.resetTeaching();
    const prevUrl = this.state.textbook.url;
    if (prevUrl?.startsWith("blob:") && prevUrl !== url) URL.revokeObjectURL(prevUrl);
    const base: TextbookMaterial = { status: "uploading", fileName, source, progress: 0.05, pages: [], pageCount: 0, chunkCount: 0, url, detail: "Opening document" };
    this.set({ textbook: base, activity: "Processing lesson materials" });
    try {
      await sleepRaw(250);
      const pages = await extractPdfPages(url, (done, total) =>
        this.set({ textbook: { ...this.state.textbook, status: "extracting", progress: 0.1 + 0.6 * (done / total), pageCount: total, detail: `Extracting text from page ${done} of ${total}` } }),
      );
      if (!pages.some((p) => p.text.length > 40)) throw new Error("No selectable text found. Scanned PDFs need OCR, which this demo does not include.");
      this.set({ textbook: { ...this.state.textbook, status: "indexing", progress: 0.8, pages, detail: "Chunking pages into passages" } });
      await sleepRaw(300);
      this.retriever = new KeywordRetriever(pages);
      this.set({ textbook: { ...this.state.textbook, progress: 0.92, detail: "Building keyword index", chunkCount: this.retriever.passageCount } });
      await sleepRaw(300);
      this.set({ textbook: { ...this.state.textbook, status: "ready", progress: 1, detail: `${this.retriever.passageCount} passages indexed` }, textbookPage: 1 });
      this.afterMaterialsChanged();
    } catch (e) {
      this.retriever = null;
      this.set({ textbook: { ...this.state.textbook, status: "error", progress: 0, error: `Could not read this PDF${(e as Error).message ? ` (${(e as Error).message})` : ""}` } });
    }
  }

  private async loadDeck(read: () => Promise<ArrayBuffer>, fileName: string, source: "sample" | "upload") {
    this.resetTeaching();
    this.set({ deck: { status: "uploading", fileName, source, progress: 0.1, slides: [], detail: "Reading presentation" }, slideIndex: 0 });
    try {
      const data = await read();
      await sleepRaw(200);
      this.set({ deck: { ...this.state.deck, status: "extracting", progress: 0.3, detail: "Extracting slide text and speaker notes" } });
      const slides = await parsePptx(data, (done, total) =>
        this.set({ deck: { ...this.state.deck, progress: 0.3 + 0.6 * (done / total), detail: `Parsed slide ${done} of ${total}` } }),
      );
      await sleepRaw(250);
      this.set({ deck: { ...this.state.deck, status: "ready", progress: 1, slides, detail: `${slides.length} slides, ${slides.filter((s) => s.notes).length} with speaker notes` } });
      this.afterMaterialsChanged();
    } catch (e) {
      this.set({ deck: { ...this.state.deck, status: "error", progress: 0, error: (e as Error).message || "Could not read this presentation." } });
    }
  }

  private afterMaterialsChanged() {
    if (this.ready) this.set({ activity: "Ready to teach. Press Start Lesson." });
  }

  get ready() {
    return this.state.textbook.status === "ready" && this.state.deck.status === "ready" && !!this.retriever;
  }

  private get slides() {
    return this.state.deck.slides;
  }

  // ---------------------------------------------------------------- feed
  private pushFeed(item: Omit<FeedItem, "id" | "at"> & { id?: string }): string {
    const id = item.id ?? uid("feed");
    this.set({ feed: [...this.state.feed, { ...item, id, at: Date.now() }] });
    return id;
  }

  private patchFeed(id: string, patch: Partial<FeedItem>) {
    this.set({ feed: this.state.feed.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  }

  private decision(text: string) {
    this.pushFeed({ kind: "system", slide: this.state.slideIndex, text, author: "decision" });
  }

  // ---------------------------------------------------------------- narration bridge
  private onNarration(p: NarrationProgress | null) {
    if (!p) {
      this.set({ narration: emptyNarration });
      return;
    }
    const segmentIds = this.jobSegments.get(p.jobId) ?? [];
    const texts = this.jobTexts.get(p.jobId) ?? [];
    this.set({ narration: { tag: p.tag, state: p.state, seg: p.seg, char: p.char, depth: p.depth, texts, segmentIds } });

    // Post the instructor's check question to the interaction feed as it is spoken.
    if (p.tag === "lesson" && p.state === "playing") {
      const ex = this.state.explanations[this.state.slideIndex];
      const segment = ex?.segments.find((s) => s.id === segmentIds[p.seg]);
      if (segment?.kind === "question" && !this.postedChecks.has(segment.id)) {
        this.postedChecks.add(segment.id);
        this.pushFeed({ kind: "check", slide: this.state.slideIndex, text: ex!.checkQuestion?.text ?? segment.text, sources: segment.sources });
        this.set({ openCheck: ex!.checkQuestion ? { slide: this.state.slideIndex, ...ex!.checkQuestion } : null });
      }
    }
  }

  private speak(segments: Segment[], tag: string) {
    const texts = segments.map((s) => s.text);
    const job = this.narrator.play(texts, tag, !this.state.paused || tag === "answer");
    this.jobSegments.set(job.id, segments.map((s) => s.id));
    this.jobTexts.set(job.id, texts);
    // Re-emit so the view picks up the ids registered after play() started.
    this.onNarration({ jobId: job.id, tag, seg: 0, char: 0, state: this.narrator.activeState ?? "playing", depth: 0 });
    return job.done;
  }

  /**
   * Starts narrating segments that are still being generated. Push new segments with add(),
   * refresh a segment's text with sync() as deltas arrive, and call close() when the stream ends.
   * Speech starts as soon as the first complete sentence is available.
   */
  private speakStreaming(tag: string) {
    const texts: string[] = [];
    const ids: string[] = [];
    let job: { id: number; done: Promise<JobResult> } | null = null;
    let segs: Segment[] = [];
    const ensure = () => {
      if (job) return job;
      job = this.narrator.play(texts, tag, true, true);
      this.jobSegments.set(job.id, ids);
      this.jobTexts.set(job.id, texts);
      this.onNarration({ jobId: job.id, tag, seg: 0, char: 0, state: this.narrator.activeState ?? "playing", depth: 0 });
      return job;
    };
    return {
      /** Mirrors the current list of segments (same objects, text possibly grown). */
      sync: (segments: Segment[]) => {
        segs = segments;
        let changed = false;
        segs.forEach((sg, i) => {
          if (ids[i] !== sg.id) {
            ids[i] = sg.id;
            changed = true;
          }
          if (texts[i] !== sg.text) {
            texts[i] = sg.text;
            changed = true;
          }
        });
        if (!changed || !texts.some((t) => t.trim())) return;
        this.narrator.update(ensure().id);
      },
      /** Ends the stream; resolves when everything has been spoken (or narration was cancelled). */
      close: (): Promise<JobResult> => {
        if (!texts.some((t) => t.trim()) && !job) return Promise.resolve("done");
        const j = ensure();
        this.narrator.close(j.id);
        return j.done;
      },
      get started() {
        return job !== null;
      },
    };
  }

  // ---------------------------------------------------------------- lesson control
  startLesson() {
    if (!this.ready) return;
    if (this.state.running) {
      if (this.state.paused || this.state.resumeCountdown !== null) this.resume();
      return;
    }
    const startAt = this.state.phase === "complete" ? 0 : this.state.slideIndex;
    this.set({ running: true, paused: false, startedAt: this.state.startedAt ?? Date.now(), phase: "none" });
    this.pushFeed({ kind: "system", slide: startAt, text: `Lesson started by coordinator on slide ${startAt + 1}.` });
    void this.run(startAt);
  }

  pause() {
    if (this.state.paused) return;
    if (!this.state.running && !this.narrator.activeState) return;
    this.narrator.pause();
    this.set({ paused: true, resumeCountdown: null, activity: "Paused by coordinator. Narration position saved." });
  }

  resume() {
    const wasOffer = this.state.resumeCountdown !== null;
    this.set({ paused: false, resumeCountdown: null });
    if (this.narrator.activeState === "paused" || this.narrator.activeState === "suspended") this.narrator.resume();
    this.set({ activity: wasOffer ? "Resuming the lesson where we left off" : this.activityForPhase() });
  }

  /** Stop: terminates narration and the teaching loop. */
  stop(log = true) {
    const wasActive = this.state.running || !!this.narrator.activeState;
    this.runId++;
    this.demoRun++;
    this.genAbort?.abort();
    this.answerAbort?.abort();
    this.listener?.abort();
    this.listener = null;
    this.narrator.cancelAll();
    this.sideBusy = 0;
    this.set({
      listening: { ...this.state.listening, active: false, interim: "" },
      running: false,
      paused: false,
      answering: false,
      phase: "none",
      resumeCountdown: null,
      waitCountdown: null,
      prepSteps: [],
      openCheck: null,
      demo: { active: false, draft: "", step: "" },
      activity: this.ready ? "Lesson stopped. Press Start Lesson to continue from this slide." : this.state.activity,
    });
    if (log && wasActive) this.pushFeed({ kind: "system", slide: this.state.slideIndex, text: "Lesson stopped by coordinator." });
  }

  goToSlide(index: number) {
    if (index < 0 || index >= this.slides.length || index === this.state.slideIndex) return;
    if (this.state.running) {
      this.runId++;
      this.genAbort?.abort();
      this.answerAbort?.abort();
      this.narrator.cancelAll();
      this.sideBusy = 0;
      this.set({ slideIndex: index, resumeCountdown: null, waitCountdown: null, answering: false, openCheck: null, phase: "none" });
      this.pushFeed({ kind: "system", slide: index, text: `Coordinator moved the lesson to slide ${index + 1}.` });
      void this.run(index);
    } else {
      this.narrator.cancelAll();
      this.set({ slideIndex: index, openCheck: null, phase: this.state.phase === "complete" ? "none" : this.state.phase, activity: this.ready ? `Slide ${index + 1} selected. Press Start Lesson to teach from here.` : this.state.activity });
    }
  }

  next() {
    this.goToSlide(this.state.slideIndex + 1);
  }

  prev() {
    this.goToSlide(this.state.slideIndex - 1);
  }

  repeatExplanation() {
    const ex = this.state.explanations[this.state.slideIndex];
    if (!ex?.complete) return;
    if (this.narrator.activeTag === "lesson" && this.state.narration.segmentIds[0] === ex.segments[0]?.id) {
      this.narrator.seek(0, 0);
      if (this.state.paused || this.state.resumeCountdown !== null || this.narrator.activeState !== "playing") this.resume();
      this.set({ activity: "Repeating the explanation from the beginning" });
      return;
    }
    const main = ex.segments.filter((s) => s.kind !== "further");
    this.set({ paused: false, resumeCountdown: null });
    void this.side(main, "repeat", "Repeating the explanation for this slide");
  }

  async explainFurther() {
    if (!this.retriever || !this.ready) return;
    const slide = this.slides[this.state.slideIndex];
    if (!slide || !this.state.explanations[this.state.slideIndex]?.complete || this.sideBusy > 0) return;
    this.sideBusy++;
    this.narrator.pause();
    this.set({ activity: "Searching the textbook for more detail", paused: false, resumeCountdown: null });
    const ctrl = new AbortController();
    const slideIdx = this.state.slideIndex;
    const startRun = this.runId;
    const segments: Segment[] = [];
    try {
      const retrieved = this.retriever.search([slide.title, ...slide.bullets].join(" "), 4);
      const alreadySaid = (this.state.explanations[slideIdx]?.segments ?? []).map((sg) => sg.text).join(" ");
      const furtherCtx = { slide, slides: this.slides, difficulty: this.state.settings.difficulty, alreadySaid, retrieved, retriever: this.retriever, language: this.state.settings.language, used: this.used };
      for await (const ev of this.model.explainFurther(furtherCtx, ctrl.signal)) {
        if (startRun !== this.runId) throw new Cancelled();
        this.applyEvent(ev, slideIdx, segments, false);
      }
    } catch {
      this.sideBusy--;
      this.set({});
      return;
    }
    this.sideBusy--;
    void this.side(segments, "further", "Explaining further using the textbook");
  }

  /** Narration requested by the coordinator on top of the lesson; the lesson continues afterwards. */
  private async side(segments: Segment[], tag: string, activity: string) {
    if (!segments.length) return;
    this.sideBusy++;
    this.set({ activity });
    const r = await this.speak(segments, tag);
    this.sideBusy = Math.max(0, this.sideBusy - 1);
    if (r !== "done") return;
    if (this.narrator.activeState === "suspended" && !this.state.paused && !this.state.answering && this.state.resumeCountdown === null) {
      this.narrator.resume();
    }
    this.set({ activity: this.activityForPhase() });
  }

  // ---------------------------------------------------------------- settings
  setRate(rate: number) {
    this.narrator.setRate(rate);
    this.set({ settings: { ...this.state.settings, rate } });
  }

  setVolume(volume: number) {
    this.narrator.setVolume(volume);
    this.set({ settings: { ...this.state.settings, volume } });
  }

  setVoice(uri: string) {
    if (uri === SIMULATED_VOICE) {
      this.narrator.setBackend(new SimulatedSpeechBackend());
    } else {
      const v = this.browserVoices.find((x) => x.voiceURI === uri) ?? null;
      this.narrator.setBackend(new BrowserSpeechBackend());
      this.narrator.setVoice(v, v?.lang ?? LANGUAGE_LABELS[this.state.settings.language].bcp47);
    }
    this.set({ settings: { ...this.state.settings, voiceURI: uri }, engine: uri === SIMULATED_VOICE ? "simulated" : "browser" });
  }

  setLanguage(language: Language) {
    if (language === this.state.settings.language) return;
    const v = this.pickVoice(language);
    let voiceURI = this.state.settings.voiceURI;
    if (v && voiceURI !== SIMULATED_VOICE) {
      voiceURI = v.voiceURI;
      this.narrator.setVoice(v, v.lang);
    }
    this.set({ settings: { ...this.state.settings, language, voiceURI } });
    this.refreshPrefetch();
    this.pushFeed({
      kind: "system",
      slide: this.state.slideIndex,
      text: `Teaching language set to ${LANGUAGE_LABELS[language].label}. Applies from the next explanation.${
        this.model.simulated
          ? " In simulated mode only the instructor's own phrasing is translated; slide and textbook text stay in their original language."
          : ` ${this.model.label} teaches fully in ${LANGUAGE_LABELS[language].label}.`
      }${!v && this.state.engine === "browser" ? " No matching browser voice was found, so the current voice is kept." : ""}`,
    });
  }

  setDifficulty(difficulty: Difficulty) {
    if (difficulty === this.state.settings.difficulty) return;
    const waitSeconds = difficulty === "beginner" ? 10 : difficulty === "advanced" ? 6 : 8;
    this.set({ settings: { ...this.state.settings, difficulty, waitSeconds } });
    this.refreshPrefetch();
    this.pushFeed({ kind: "system", slide: this.state.slideIndex, text: `Difficulty set to ${difficulty}. Applies from the next explanation.` });
  }

  setCenterTab(tab: "slides" | "textbook") {
    this.set({ centerTab: tab });
  }

  openTextbookPage(page: number, snippet?: string) {
    this.set({ centerTab: "textbook", textbookPage: page, textbookSnippet: snippet ?? null });
  }

  setTextbookPage(page: number) {
    this.set({ textbookPage: Math.max(1, Math.min(page, this.state.textbook.pageCount || 1)), textbookSnippet: null });
  }

  // ---------------------------------------------------------------- spoken questions
  private listener: Listener | null = null;
  private resumeAfterListening = false;

  /** Student pressed the microphone: pause the instructor at the current word and listen. */
  startListening() {
    if (this.state.listening.active) return;
    if (!this.state.listening.supported) {
      this.set({ listening: { ...this.state.listening, error: "This browser can't recognise speech. Use Chrome, Edge or Safari, or type the question." } });
      return;
    }
    this.resumeAfterListening = this.narrator.activeState === "playing";
    this.narrator.pause();
    const lang = this.pickVoice(this.state.settings.language)?.lang ?? LANGUAGE_LABELS[this.state.settings.language].bcp47;
    this.listener = listenOnce(lang, {
      onInterim: (interim) => this.set({ listening: { ...this.state.listening, interim } }),
      onFinal: (text) => {
        this.resumeAfterListening = false; // the answer flow takes over, then offers to resume
        this.finishListening();
        this.askQuestion(text, "Student (spoken)");
      },
      onError: (error) => this.set({ listening: { ...this.state.listening, error } }),
      onEnd: () => this.finishListening(),
    });
    this.set({
      listening: { ...this.state.listening, active: true, interim: "", error: null },
      resumeCountdown: null,
      activity: "Listening to a student's question",
    });
  }

  /** Stop recording and submit what was heard so far. */
  stopListening() {
    this.listener?.stop();
  }

  /** Discard the recording. */
  cancelListening() {
    this.listener?.abort();
    this.finishListening();
  }

  private finishListening() {
    if (!this.state.listening.active) return;
    this.listener = null;
    this.set({ listening: { ...this.state.listening, active: false, interim: "" } });
    if (this.resumeAfterListening && !this.state.paused && !this.state.answering) {
      this.resumeAfterListening = false;
      this.narrator.resume();
    }
    if (!this.state.answering) this.set({ activity: this.activityForPhase() });
  }

  clearListeningError() {
    this.set({ listening: { ...this.state.listening, error: null } });
  }

  noteTyping() {
    this.typingUntil = performance.now() + 2500;
  }

  // ---------------------------------------------------------------- ticking countdowns
  private tick() {
    const s = this.state;
    const typing = performance.now() < this.typingUntil;
    if (s.resumeCountdown !== null && !s.paused && !s.answering && !s.listening.active && !typing) {
      const next = Math.max(0, s.resumeCountdown - 0.25);
      if (next === 0) {
        this.set({ resumeCountdown: null });
        this.pushFeed({ kind: "system", slide: s.slideIndex, text: "No further questions, so the instructor resumed the lesson.", author: "decision" });
        this.resume();
      } else this.set({ resumeCountdown: next });
    }
  }

  private runnable() {
    const s = this.state;
    return !s.paused && !s.answering && !s.listening.active && s.resumeCountdown === null && this.sideBusy === 0;
  }

  /** Waits while paused / answering / side narration; throws if this run was cancelled. */
  private async checkpoint(token: number) {
    while (true) {
      if (token !== this.runId) throw new Cancelled();
      if (this.runnable()) return;
      await sleepRaw(120);
    }
  }

  /** A sleep that freezes while the lesson is not runnable. */
  private async wait(ms: number, token: number, onTick?: (remaining: number) => void) {
    let remaining = ms;
    while (remaining > 0) {
      await this.checkpoint(token);
      const typing = performance.now() < this.typingUntil;
      await sleepRaw(100);
      if (!typing || !onTick) remaining -= 100;
      onTick?.(remaining);
    }
    await this.checkpoint(token);
  }

  private activityForPhase(): string {
    const s = this.state;
    const n = s.slideIndex + 1;
    switch (s.phase) {
      case "prepare":
        return `Preparing slide ${n}`;
      case "narrate":
        return `Explaining slide ${n}`;
      case "wait":
        return "Waiting for student responses";
      case "decide":
        return "Deciding what to do next";
      case "complete":
        return "Lesson complete";
      default:
        return this.ready ? "Ready" : s.activity;
    }
  }

  // ---------------------------------------------------------------- the teaching loop
  private retrieveFor(i: number) {
    const slide = this.slides[i];
    const prevTitle = this.slides[i - 1]?.title ?? "";
    return this.retriever!.search(`${slide.title} ${slide.title} ${slide.bullets.join(" ")} ${slide.notes} ${prevTitle}`, 4);
  }

  private genKey() {
    return `${this.state.model.engine}|${this.state.settings.language}|${this.state.settings.difficulty}`;
  }

  private dropPrefetch() {
    this.prefetch?.abort.abort();
    this.prefetch = null;
  }

  /** After a settings change, discard the background explanation and, mid-lesson, start it again. */
  private refreshPrefetch() {
    this.dropPrefetch();
    const { running, phase, slideIndex } = this.state;
    if (running && (phase === "narrate" || phase === "wait" || phase === "decide")) this.startPrefetch(slideIndex + 1);
  }

  /**
   * Starts generating slide i's explanation in the background, so it is ready (or well under way)
   * when the lesson reaches it. Only used with a real model, where generation takes seconds.
   */
  private startPrefetch(i: number) {
    if (this.model.simulated || !this.retriever || i >= this.slides.length || this.state.explanations[i]?.complete) return;
    if (this.prefetch?.slide === i && this.prefetch.key === this.genKey()) return;
    this.dropPrefetch();
    const pf: Prefetch = { slide: i, key: this.genKey(), abort: new AbortController(), events: [], done: false, error: null, wake: null };
    this.prefetch = pf;
    const notify = () => {
      const w = pf.wake;
      pf.wake = null;
      w?.();
    };
    void (async () => {
      try {
        const stream = this.model.explainSlide(
          {
            slide: this.slides[i],
            slides: this.slides,
            retrieved: this.retrieveFor(i),
            retriever: this.retriever!,
            textbookName: this.textbookTitle(),
            language: this.state.settings.language,
            difficulty: this.state.settings.difficulty,
            used: this.used,
          },
          pf.abort.signal,
        );
        for await (const ev of stream) {
          pf.events.push(ev);
          notify();
        }
      } catch (e) {
        pf.error = e;
      } finally {
        pf.done = true;
        notify();
      }
    })();
  }

  /** Takes over a background explanation for slide i if one matches the current settings. */
  private adoptPrefetch(i: number): Prefetch | null {
    const pf = this.prefetch;
    if (!pf || pf.slide !== i) return null;
    this.prefetch = null;
    if (pf.key !== this.genKey() || (pf.done && pf.error)) {
      pf.abort.abort();
      return null;
    }
    return pf;
  }

  /** Replays what the background generation produced so far, then follows it live. */
  private async *drainPrefetch(pf: Prefetch): AsyncGenerator<ModelEvent> {
    let n = 0;
    for (;;) {
      while (n < pf.events.length) yield pf.events[n++];
      if (pf.done) {
        if (pf.error) throw pf.error;
        return;
      }
      await new Promise<void>((r) => (pf.wake = r));
    }
  }

  private async run(from: number) {
    const token = ++this.runId;
    try {
      for (let i = from; i < this.slides.length; i++) {
        await this.teachSlide(i, token);
      }
      await this.checkpoint(token);
      const deckTitle = this.slides[0]?.title ?? "today's topic";
      const closing: Segment = { id: uid("seg"), kind: "closing", text: PHRASES[this.state.settings.language].closing(deckTitle), sources: [] };
      this.set({ activity: "Closing the lesson", phase: "narrate" });
      const r = await this.speak([closing], "closing");
      if (r === "cancelled" || token !== this.runId) throw new Cancelled();
      this.set({ running: false, phase: "complete", activity: "Lesson complete. All slides covered." });
      this.pushFeed({ kind: "system", slide: this.state.slideIndex, text: "Lesson complete. All slides covered." });
    } catch (e) {
      if (!(e instanceof Cancelled)) {
        console.error(e);
        this.set({ running: false, phase: "none", activity: `Something went wrong: ${(e as Error).message}` });
      }
    }
  }

  private async teachSlide(i: number, token: number) {
    const slide = this.slides[i];
    const retriever = this.retriever!;
    const P = PHRASES[this.state.settings.language];
    const steps: PrepStep[] = [
      { id: "analyse", label: "Analysing slide", state: "pending" },
      { id: "retrieve", label: "Retrieving textbook passages", state: "pending" },
      { id: "generate", label: "Generating explanation", state: "pending" },
    ];
    const setStep = (id: PrepStep["id"], patch: Partial<PrepStep>) => {
      const idx = steps.findIndex((s) => s.id === id);
      steps[idx] = { ...steps[idx], ...patch };
      this.set({ prepSteps: [...steps] });
    };
    this.set({ slideIndex: i, phase: "prepare", prepSteps: [...steps], waitCountdown: null, openCheck: null, centerTab: "slides" });
    await this.checkpoint(token);
    this.set({ activity: this.activityForPhase() });

    // An explanation prepared in the background while the previous slide played skips the
    // visible preparation pauses. It is only taken over after them, right before generation, so a
    // stop during the pauses leaves it in place (or lets dropPrefetch abort it).
    const quick = !this.state.explanations[i]?.complete && this.prefetch?.slide === i && this.prefetch.key === this.genKey();

    // 1. Analyse the slide
    setStep("analyse", { state: "active", detail: `"${slide.title}" with ${slide.bullets.length} points${slide.notes ? " and speaker notes" : ""}` });
    await this.wait(quick ? 150 : 650, token);
    setStep("analyse", { state: "done" });

    // 2. Retrieve supporting passages from the textbook
    setStep("retrieve", { state: "active", detail: "Searching the textbook index" });
    const retrieved = this.retrieveFor(i);
    await this.wait(quick ? 150 : 700, token);
    const pages = Array.from(new Set(retrieved.map((r) => r.page)));
    this.set({ retrieved: retrieved.map((r) => ({ page: r.page, heading: r.heading, score: r.score })) });
    setStep("retrieve", { state: "done", detail: retrieved.length ? `${retrieved.length} passages from page${pages.length > 1 ? "s" : ""} ${pages.join(", ")}` : "No matching passages; slide content only" });

    // 3. Generate (or reuse) the explanation
    let ex = this.state.explanations[i];
    const ready = ex?.complete ? null : this.adoptPrefetch(i);
    if (ex?.complete) {
      setStep("generate", { state: "done", detail: "Reusing the explanation generated earlier" });
      await this.wait(400, token);
    } else {
      setStep("generate", { state: "active", detail: ready ? (ready.done ? "Prepared while the previous slide was playing" : "Finishing the explanation started during the previous slide") : "Streaming" });
      ex = { slide: i, segments: [], streamedChars: 0, complete: false, generatedAt: Date.now(), by: { label: this.model.label, simulated: this.model.simulated } };
      this.set({ explanations: { ...this.state.explanations, [i]: ex } });
      this.genAbort = ready ? ready.abort : new AbortController();
      const segs: Segment[] = [];
      try {
        const stream = ready
          ? this.drainPrefetch(ready)
          : this.model.explainSlide(
              { slide, slides: this.slides, retrieved, retriever, textbookName: this.textbookTitle(), language: this.state.settings.language, difficulty: this.state.settings.difficulty, used: this.used },
              this.genAbort.signal,
            );
        for await (const ev of stream) {
          if (token !== this.runId) throw new Cancelled();
          this.applyEvent(ev, i, segs);
        }
      } catch (e) {
        if (token !== this.runId || (e as Error).name === "AbortError") throw new Cancelled();
        throw e;
      }
      ex = { ...this.state.explanations[i], complete: true };
      this.set({ explanations: { ...this.state.explanations, [i]: ex } });
      setStep("generate", { state: "done", detail: `${ex.segments.length} teaching segments${ready ? ", prepared in advance" : ""}` });
    }
    await this.wait(quick ? 100 : 250, token);

    // 4. Narrate, and meanwhile prepare the next slide.
    this.set({ phase: "narrate" });
    this.startPrefetch(i + 1);
    this.set({ activity: this.activityForPhase() });
    const narrated = ex.segments.filter((s) => s.kind !== "further");
    const r = await this.speak(narrated, "lesson");
    if (r === "cancelled" || token !== this.runId) throw new Cancelled();
    await this.checkpoint(token);

    // 5. Wait for student participation after a check question
    if (ex.checkQuestion) {
      const total = this.state.settings.waitSeconds * 1000;
      this.set({ phase: "wait", activity: "Waiting for student responses", waitCountdown: total / 1000, waitTotal: total / 1000 });
      await this.wait(total, token, (rem) => this.set({ waitCountdown: Math.max(0, rem / 1000) }));
      this.set({ waitCountdown: null });
    }

    // 6. Decide whether more explanation is needed
    this.set({ phase: "decide", openCheck: null });
    this.set({ activity: this.activityForPhase() });
    await this.wait(500, token);
    const engaged = this.state.feed.some((f) => f.slide === i && f.kind === "student");
    const recap = !slide.isTitleSlide && (this.needsRecap.has(i) || this.state.settings.difficulty === "beginner");
    if (recap) {
      this.decision(
        this.needsRecap.has(i)
          ? `Student responses on slide ${i + 1} suggest some uncertainty, so the instructor is adding a recap before moving on.`
          : `Beginner level: adding a short recap of slide ${i + 1}.`,
      );
      const rec: Segment = {
        id: uid("seg"),
        kind: "recap",
        text: `${P.recap(slide.title.replace(/[?.!]$/, ""))} ${slide.bullets.map((b) => b.replace(/[.]$/, "")).join("; ")}.`,
        sources: [{ kind: "slide", slide: i, part: "content" }],
      };
      this.set({ explanations: { ...this.state.explanations, [i]: { ...this.state.explanations[i], segments: [...this.state.explanations[i].segments, rec] } } });
      this.set({ phase: "narrate", activity: "Recapping before moving on" });
      const rr = await this.speak([rec], "lesson");
      if (rr === "cancelled" || token !== this.runId) throw new Cancelled();
      await this.checkpoint(token);
    }

    // 7. Advance
    this.set({ completedSlides: Array.from(new Set([...this.state.completedSlides, i])) });
    if (i < this.slides.length - 1) {
      if (!recap && !slide.isTitleSlide) {
        this.decision(engaged ? `Questions on slide ${i + 1} have been answered, so the lesson moves on to slide ${i + 2}.` : `No open questions on slide ${i + 1}, so the lesson moves on to slide ${i + 2}.`);
      }
      this.set({ activity: P.moving(i + 2) });
      await this.wait(900, token);
    }
  }

  private textbookTitle(): string {
    const first = this.state.textbook.pages[0];
    const t = first?.heading && first.heading.length < 60 ? first.heading : this.state.textbook.fileName.replace(/\.pdf$/i, "").replace(/[-_]+/g, " ");
    return t;
  }

  /** Applies a streamed model event to the slide's explanation. */
  private applyEvent(ev: ModelEvent, slideIdx: number, segs: Segment[], main = true) {
    const ex = this.state.explanations[slideIdx] ?? { slide: slideIdx, segments: [], streamedChars: 0, complete: true, generatedAt: Date.now() };
    if (ev.type === "segment") {
      segs.push({ ...ev.segment });
      this.set({ explanations: { ...this.state.explanations, [slideIdx]: { ...ex, segments: [...ex.segments, { ...ev.segment }] } } });
    } else if (ev.type === "delta") {
      const local = segs.find((s) => s.id === ev.segmentId);
      if (local) local.text += ev.text;
      this.set({
        explanations: {
          ...this.state.explanations,
          [slideIdx]: { ...ex, streamedChars: ex.streamedChars + ev.text.length, segments: ex.segments.map((s) => (s.id === ev.segmentId ? { ...s, text: s.text + ev.text } : s)) },
        },
      });
    } else if (ev.type === "check") {
      this.set({ explanations: { ...this.state.explanations, [slideIdx]: { ...ex, checkQuestion: { text: ev.text, reference: ev.reference } } } });
    } else if (ev.type === "engine" && main && !segs.some((sg) => sg.text.trim())) {
      // Only a fallback for the whole explanation changes its author (not one for Explain Further).
      this.set({ explanations: { ...this.state.explanations, [slideIdx]: { ...ex, by: { label: ev.label, simulated: ev.simulated } } } });
    }
  }

  // ---------------------------------------------------------------- student questions
  askQuestion(text: string, author = "Student") {
    const q = text.trim();
    if (!q) return;
    this.pushFeed({ kind: "student", slide: this.state.slideIndex, text: q, author });
    this.qChain = this.qChain.then(() => this.handleQuestion(q)).catch((e) => console.error(e));
  }

  private async handleQuestion(question: string) {
    if (!this.retriever || !this.ready) {
      this.pushFeed({ kind: "system", slide: this.state.slideIndex, text: "The instructor can answer once both learning materials have finished processing." });
      return;
    }
    const startRun = this.runId;
    const slideIdx = this.state.slideIndex;
    const slide = this.slides[slideIdx];
    const lessonActive = this.state.running || this.narrator.activeState === "suspended";
    const openCheck = this.state.openCheck && this.state.openCheck.slide === slideIdx ? this.state.openCheck : null;
    const isQuestion = looksLikeQuestion(question) || !openCheck;

    // 1. Pause current narration (the narrator keeps its exact position).
    this.narrator.pause();
    this.set({ answering: true, resumeCountdown: null, activity: isQuestion ? "Student question received. Looking it up" : "Checking the student's answer" });
    if (/don'?t (get|understand)|confus|lost|unclear|again|not sure/i.test(question)) this.needsRecap.add(slideIdx);

    // 2. Retrieve. Retrieval itself is instant; the simulated instructor keeps a short visible
    // pause so the step is perceptible, while a real model starts its request straight away.
    if (this.model.simulated) await sleepRaw(650);
    if (startRun !== this.runId) return;

    // 3. Generate and stream the answer into the feed, speaking each sentence as soon as it is complete.
    const feedId = this.pushFeed({ kind: "answer", slide: slideIdx, text: "", streaming: true, sources: [] });
    this.answerAbort = new AbortController();
    const segments: Segment[] = [];
    let verdict: "good" | "partial" | "miss" | null = null;
    const voice = this.speakStreaming("answer");
    let announced = false;
    try {
      const stream = this.model.answer(
        {
          question,
          slide,
          slides: this.slides,
          retriever: this.retriever,
          language: this.state.settings.language,
          previousQuestion: this.lastQuestion,
          recentlyQuoted: new Set(this.quoted),
          history: this.recentExchanges(),
          // The simulated model needs to be told it is a check answer; an LLM decides for itself.
          openCheck: this.model.simulated ? (isQuestion ? undefined : (openCheck ?? undefined)) : (openCheck ?? undefined),
          offerResume: lessonActive,
        },
        this.answerAbort.signal,
      );
      for await (const ev of stream) {
        if (startRun !== this.runId) {
          this.patchFeed(feedId, { streaming: false });
          return;
        }
        if (ev.type === "assessment") verdict = ev.verdict;
        if (ev.type === "segment") segments.push({ ...ev.segment });
        if (ev.type === "delta") {
          const sg = segments.find((s) => s.id === ev.segmentId);
          if (sg) sg.text += ev.text;
        }
        const all = segments.flatMap((s) => s.sources);
        this.patchFeed(feedId, { text: segments.map((s) => s.text).join(" "), sources: dedupeSources(all) });
        voice.sync(segments);
        if (voice.started && !announced) {
          announced = true;
          this.set({ activity: verdict !== null || (this.model.simulated && !isQuestion) ? "Giving feedback on the student's answer" : "Answering the student's question" });
        }
      }
    } catch {
      this.patchFeed(feedId, { streaming: false });
      if (voice.started) await voice.close();
      this.set({ answering: false });
      return;
    }
    if (!segments.some((sg) => sg.text.trim())) {
      const sorry: Segment = { id: uid("seg"), kind: "concept", text: "Sorry, I couldn't put an answer together just now. Could you ask that again?", sources: [] };
      segments.splice(0, segments.length, sorry);
      this.patchFeed(feedId, { text: sorry.text, sources: [] });
      voice.sync(segments);
    }
    this.patchFeed(feedId, { streaming: false });
    const wasCheckAnswer = verdict !== null || (this.model.simulated && !isQuestion);
    if (!wasCheckAnswer) this.lastQuestion = question;
    for (const sg of segments) for (const src of sg.sources) if (src.kind === "textbook") this.quoted.push(src.snippet);
    this.quoted = this.quoted.slice(-12);
    if (verdict === "miss" || verdict === "partial") this.needsRecap.add(slideIdx);
    if (wasCheckAnswer) this.set({ openCheck: null });

    // 4. Finish reading the answer aloud (it started while the answer was still streaming).
    this.set({ activity: wasCheckAnswer ? "Giving feedback on the student's answer" : "Answering the student's question" });
    const r = await voice.close();
    if (r === "cancelled" || startRun !== this.runId) {
      this.set({ answering: false });
      return;
    }

    // 5. Offer to resume the lesson.
    const stillActive = this.state.running || this.narrator.activeState === "suspended";
    this.set({ answering: false, resumeCountdown: stillActive ? 10 : null, activity: stillActive ? "Waiting for follow-up questions before resuming" : "Ready for more questions" });
  }

  /** The last few student question / instructor answer pairs from the feed, oldest first. */
  private recentExchanges(limit = 3): { question: string; answer: string }[] {
    const out: { question: string; answer: string }[] = [];
    const feed = this.state.feed;
    for (let i = 0; i < feed.length; i++) {
      if (feed[i].kind !== "student") continue;
      const ans = feed.slice(i + 1).find((f) => f.kind === "answer" || f.kind === "student");
      if (ans?.kind === "answer" && !ans.streaming && ans.text) out.push({ question: feed[i].text, answer: ans.text });
    }
    return out.slice(-limit);
  }

  // ---------------------------------------------------------------- guided demo
  /** Scripted walkthrough: teaches slide 4, then a scripted student asks a question mid-explanation. */
  async runGuidedDemo() {
    if (!this.ready) return;
    this.stop(false);
    const run = ++this.demoRun;
    const alive = () => run === this.demoRun;
    const target = Math.min(3, this.slides.length - 1);
    this.set({ demo: { active: true, draft: "", step: "Starting the lesson on slide 4" } });
    this.pushFeed({ kind: "system", slide: target, text: "Guided demo started. The student in this demo is scripted; the instructor's responses are generated live by the simulated model." });
    this.goToSlide(target);
    this.set({ slideIndex: target });
    this.startLesson();
    this.demoRun = run; // startLesson/goToSlide must not cancel the demo

    // Wait until the instructor has finished the first concept of the slide.
    while (alive()) {
      const n = this.state.narration;
      if (n.tag === "lesson" && this.state.slideIndex === target && n.seg >= 2) break;
      if (!this.state.running) return;
      await sleepRaw(200);
    }
    if (!alive()) return;
    this.set({ demo: { active: true, draft: "", step: "A student is typing a question" } });
    for (let k = 1; k <= DEMO_QUESTION.length && alive(); k++) {
      this.noteTyping();
      this.set({ demo: { ...this.state.demo, draft: DEMO_QUESTION.slice(0, k) } });
      await sleepRaw(28 + Math.random() * 40);
    }
    if (!alive()) return;
    await sleepRaw(400);
    this.set({ demo: { active: true, draft: "", step: "Instructor pauses the lesson to answer" } });
    this.askQuestion(DEMO_QUESTION, "Demo student (scripted)");
    await sleepRaw(400); // let the question handler take the floor
    // Wait for the answer and the automatic resume.
    while (alive() && (this.state.answering || this.state.resumeCountdown !== null || this.narrator.activeTag === "answer")) await sleepRaw(250);
    if (!alive()) return;
    this.set({ demo: { active: false, draft: "", step: "" } });
  }
}

function dedupeSources(sources: SourceRef[]): SourceRef[] {
  const seen = new Set<string>();
  return sources.filter((s) => {
    const key = s.kind === "slide" ? `s${s.slide}${s.part}` : `t${s.page}${s.snippet}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
