// Lesson orchestrator: the AI instructor's control surface, independent of React.
//
// This class is the public API the UI and tests use. It owns lesson materials, settings, the
// choice of AI engine and plan, and the coordinator's controls, and delegates the work to:
//   core.ts         state store, feed, narration bridge, pause-aware waits (shared by all)
//   teaching.ts     the per-slide teaching loop, plus repeat / explain further
//   prefetch.ts     preparing the next slide's explanation in the background
//   questions.ts    answering student questions and check-question replies (and chat messages)
//   voice-input.ts  spoken questions from the microphone
//   messages.ts     status texts in the interface language
// The UI subscribes to `getState()` snapshots via `subscribe()`.
import type { Difficulty, Language, Plan, Slide, TextbookMaterial, TextbookPage, UiLanguage } from "@/lib/types";
import { lowerFirst, splitSentences, uid } from "@/lib/utils";
import { KeywordRetriever } from "@/lib/rag/retriever";
import type { TeachingModel } from "@/lib/ai/model";
import { FallbackTeachingModel, GeminiTeachingModel } from "@/lib/ai/gemini";
import type { AiStatus } from "@/lib/ai/protocol";
import { LANGUAGE_LABELS, PHRASES } from "@/lib/ai/phrases";
import { extractPdfPages } from "@/lib/materials/pdf";
import { parsePptx } from "@/lib/materials/pptx";
import { loadLesson, toPages, toSlides } from "@/lib/prep/lesson";
import { BrowserSpeechBackend, loadVoices, SimulatedSpeechBackend } from "@/lib/speech/narrator";
import { CloudSpeechBackend } from "@/lib/speech/cloud";
import { RecordedSpeechBackend, type Recording } from "@/lib/speech/recorded";
import { slideJobs } from "@/lib/prep/voiceover";
import { audioUrl } from "@/lib/ttsforfree/client";
import { listPiperVoices, PIPER_PREFIX } from "@/lib/speech/synth";
import { previewVoice } from "@/lib/speech/preview";
import { SERVER_VOICE_PREFIX, ServerSpeechBackend, type TtsError, type TtsStatus } from "@/lib/speech/server-tts";
import { LessonCore } from "./core";
import { MESSAGES } from "./messages";
import { ExplanationPrefetcher } from "./prefetch";
import { QuestionHandler } from "./questions";
import { CLOUD_VOICE, RECORDED_VOICE, SIMULATED_VOICE, sleep, type AiEngine, type LessonState, type VoiceOption } from "./state";
import { TeachingLoop } from "./teaching";
import { VoiceInput } from "./voice-input";

export * from "./state";

/** Bundled demo materials, one set per language (the app teaches either in any language). */
const SAMPLES = {
  vi: {
    textbook: { url: "/samples/quang-hop-sach-demo.pdf", name: "quang-hop-sach-demo.pdf" },
    deck: { url: "/samples/quang-hop-bai-giang-demo.pptx", name: "quang-hop-bai-giang-demo.pptx" },
  },
  en: {
    textbook: { url: "/samples/photosynthesis-textbook-demo.pdf", name: "photosynthesis-textbook-demo.pdf" },
    deck: { url: "/samples/photosynthesis-lesson-demo.pptx", name: "photosynthesis-lesson-demo.pptx" },
  },
} as const;
type SampleSet = keyof typeof SAMPLES;
const sampleSetFor = (lang: Language): SampleSet => (lang === "vi" ? "vi" : "en");

const DEMO_QUESTION: Record<SampleSet, string> = {
  vi: "Khoan đã, khí oxygen mà cây thải ra có phải đến từ carbon dioxide không ạ?",
  en: "Wait, does the oxygen that plants release come from the carbon dioxide?",
};

const PREFS_KEY = "ai-teacher-prefs";

export class LessonOrchestrator {
  private core = new LessonCore();
  private prefetch = new ExplanationPrefetcher(this.core);
  private teaching = new TeachingLoop(this.core, this.prefetch);
  private questions = new QuestionHandler(this.core);
  private voice = new VoiceInput(this.core, (text) => this.askQuestion(text, "Student (spoken)"));
  private geminiModel: TeachingModel | null = null;
  private initialised = false;
  /** The user picked a voice themselves, so a TTS server found later doesn't replace it. */
  private voiceChosen = false;
  private demoRun = 0;
  private ticker: ReturnType<typeof setInterval> | null = null;
  /** Which language's demo files are loaded, if the loaded files are the demo files. */
  private textbookSample: SampleSet | null = null;
  private deckSample: SampleSet | null = null;
  private greeted = false;

  // ---------------------------------------------------------------- store
  getState = (): LessonState => this.core.state;

  subscribe = (fn: () => void) => this.core.subscribe(fn);

  private get state() {
    return this.core.state;
  }

  private set(patch: Partial<LessonState>) {
    this.core.set(patch);
  }

  private get t() {
    return this.core.t;
  }

  get ready() {
    return this.core.ready;
  }

  private get slides() {
    return this.core.slides;
  }

  private get narrator() {
    return this.core.narrator;
  }

  // ---------------------------------------------------------------- init
  async init() {
    if (this.initialised) return;
    this.initialised = true;
    this.restorePrefs();
    this.ticker = setInterval(() => this.tick(), 250);
    this.voice.detectSupport();
    // A lesson built in "Soạn bài" (?lesson=<name>) opens instead of the demo files.
    const lessonName = new URLSearchParams(window.location.search).get("lesson");
    if (!(lessonName && this.loadGeneratedLesson(lessonName))) void this.loadSampleMaterials();
    void this.detectAi();
    const voices = await loadVoices();
    this.core.browserVoices = voices;
    const lang = this.state.settings.language;
    if (voices.length) {
      this.narrator.setBackend(new BrowserSpeechBackend());
      const options = voices.map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang }));
      const preferred = this.core.pickVoice(lang) ?? this.core.pickVoice("en");
      this.set({ voices: options, engine: "browser", settings: { ...this.state.settings, voiceURI: preferred?.voiceURI ?? SIMULATED_VOICE } });
      this.narrator.setVoice(preferred ?? null, preferred?.lang ?? LANGUAGE_LABELS[lang].bcp47);
    } else {
      this.set({ voices: [], engine: "simulated", settings: { ...this.state.settings, voiceURI: SIMULATED_VOICE } });
    }
    await this.detectTts();
  }

  /**
   * Adds the AI voices: the TTS server's (VieNeu-TTS behind /api/tts) and the NghiTTS voices
   * listed in public/piper/voices.json (run in the browser). Unless the user chose a voice, the
   * server's first voice is used for Vietnamese lessons, otherwise the first NghiTTS voice.
   */
  private async detectTts() {
    let status: TtsStatus | null = null;
    const [piper] = await Promise.all([
      listPiperVoices(),
      fetch("/api/tts", { cache: "no-store" })
        .then(async (res) => {
          if (res.ok) status = (await res.json()) as TtsStatus;
        })
        .catch(() => {}),
    ]);
    const st = status as TtsStatus | null;
    const server: VoiceOption[] = st?.configured && st.online ? st.voices.map((v) => ({ uri: SERVER_VOICE_PREFIX + v.id, name: v.name, lang: "vi-VN", server: true })) : [];
    const nghi: VoiceOption[] = piper.map((v) => ({ uri: `${CLOUD_VOICE}:${PIPER_PREFIX}${v.id}`, name: this.t.piperVoiceName(v.name), lang: "vi-VN" }));
    this.set({
      ...(st?.configured ? { tts: { configured: true, online: st.online, model: st.model ?? "", error: st.error ?? null } } : {}),
      voices: [...server, ...nghi, ...this.state.voices.filter((v) => !v.server && !v.uri.startsWith(`${CLOUD_VOICE}:`))],
    });
    const recorded: VoiceOption[] = this.recordings.some(Boolean) ? [{ uri: RECORDED_VOICE, name: this.t.recordedVoice, lang: "" }] : [];
    if (recorded.length) this.set({ voices: [...recorded, ...this.state.voices.filter((v) => v.uri !== RECORDED_VOICE)] });
    if (this.voiceChosen) return;
    if (recorded.length) this.applyVoice(RECORDED_VOICE);
    else if (server.length && this.state.settings.language === "vi") this.applyVoice(server[0].uri);
    else if (nghi.length) this.applyVoice(nghi[0].uri);
  }

  /** The voice made beforehand for each slide of the lesson opened from "Soạn bài". */
  private recordings: (Recording | undefined)[] = [];
  private recordingsOf = "";

  /** The NghiTTS voice in use ("piper.<model>"), read by the cloud backend for each sentence. */
  private cloudVoiceId = "";
  private cloudBackend: CloudSpeechBackend | null = null;
  private localEngine(): "browser" | "simulated" {
    return this.core.browserVoices.length ? "browser" : "simulated";
  }

  /** The loudness of the voice playing in this window (0..1), or null when it isn't real audio. */
  audioLevel(): number | null {
    return this.narrator.level();
  }

  dispose() {
    if (this.ticker) clearInterval(this.ticker);
    this.narrator.cancelAll();
  }

  /** Plan and interface language from the URL (?plan=pro&lang=en) or from the last visit. */
  private restorePrefs() {
    if (typeof window === "undefined") return;
    let saved: { plan?: Plan; ui?: UiLanguage } = {};
    try {
      saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "{}");
    } catch {
      saved = {};
    }
    const params = new URLSearchParams(window.location.search);
    const plan = (params.get("plan") ?? saved.plan) as Plan | undefined;
    const ui = (params.get("lang") ?? saved.ui) as UiLanguage | undefined;
    const patch: Partial<LessonState> = {};
    if (plan === "standard" || plan === "pro") patch.plan = plan;
    if (ui === "vi" || ui === "en") patch.settings = { ...this.state.settings, uiLanguage: ui, language: ui };
    this.set({ ...patch, activity: MESSAGES[patch.settings?.uiLanguage ?? this.state.settings.uiLanguage].waitingMaterials });
  }

  private savePrefs() {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ plan: this.state.plan, ui: this.state.settings.uiLanguage }));
    } catch {
      // Private mode or storage disabled: preferences just aren't remembered.
    }
  }

  // ---------------------------------------------------------------- plan
  /** Switches the demo plan. Standard: chat with the study cat. Pro: the 3D classroom teacher (and chat). */
  setPlan(plan: Plan, speak = true) {
    if (plan === this.state.plan) return;
    if (plan === "standard") this.stop(false);
    else this.narrator.cancelAll();
    this.set({ plan, centerTab: "classroom", openCheck: null });
    this.set({ activity: this.ready ? (plan === "standard" ? this.t.readyToChat : this.t.readyToTeach) : this.state.activity });
    this.savePrefs();
    this.core.pushFeed({ kind: "system", slide: this.state.slideIndex, text: plan === "standard" ? this.t.planStandard : this.t.planPro });
    if (plan === "standard") this.greet(speak);
  }

  /** Opening the chat screen: the cat says hello aloud, unless the student has already written. */
  openChat() {
    if (this.state.plan !== "standard" || this.narrator.activeState) return;
    this.greet(!this.state.feed.some((f) => f.kind === "student"));
  }

  /** The study cat's opening line in the chat (spoken only after a user action, as browsers require). */
  private greet(speak: boolean) {
    if (this.state.plan !== "standard" || !this.ready) return;
    const P = PHRASES[this.state.settings.language];
    const topic = lowerFirst(this.slides[0]?.title ?? this.core.textbookTitle());
    const text = P.chatGreeting(topic);
    if (!this.greeted) {
      this.greeted = true;
      this.core.pushFeed({ kind: "answer", slide: this.state.slideIndex, text, sources: [], author: "companion" });
    }
    if (speak) void this.core.speak([{ id: uid("seg"), kind: "intro", text, sources: [] }], "chat");
  }

  /** The student tapped the study cat (or woke it up): it reacts with a short spoken line. */
  pokeCompanion(kind: "poke" | "wake" = "poke") {
    this.set({ poke: this.state.poke + 1 });
    if (this.state.answering || this.state.listening.active || this.narrator.activeState === "playing") return;
    const P = PHRASES[this.state.settings.language];
    const text = kind === "wake" ? P.wake : P.pokes[Math.floor(Math.random() * P.pokes.length)];
    void this.core.speak([{ id: uid("seg"), kind: "intro", text, sources: [] }], "poke");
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
      this.geminiModel = new FallbackTeachingModel(new GeminiTeachingModel(gemini.model), this.core.simulatedModel, (reason, midStream) => this.onAiFailure(reason, midStream));
    }
    this.set({ model: { ...this.state.model, gemini } });
    this.setAiEngine(gemini.configured ? "gemini" : "simulated", false);
  }

  setAiEngine(engine: AiEngine, log = true) {
    if (engine === "gemini" && !this.geminiModel) return;
    const model = engine === "gemini" ? this.geminiModel! : this.core.simulatedModel;
    this.core.model = model;
    this.set({ model: { ...this.state.model, engine, label: model.label, simulated: model.simulated, lastError: null } });
    this.prefetch.refresh();
    if (log) this.core.pushFeed({ kind: "system", slide: this.state.slideIndex, text: engine === "gemini" ? this.t.switchedGemini(model.label) : this.t.switchedSimulated });
  }

  private onAiFailure(reason: string, midStream: boolean) {
    // A configuration problem won't fix itself: stop calling Gemini for this session.
    if (/rejected|not found|not set|lacks access/i.test(reason) && this.state.model.engine === "gemini") {
      this.setAiEngine("simulated", false);
      this.set({ model: { ...this.state.model, lastError: reason } });
      this.core.decision(this.t.geminiUnusable(reason));
      return;
    }
    this.set({ model: { ...this.state.model, lastError: reason } });
    this.core.decision(midStream ? this.t.geminiMidStream(reason) : this.t.geminiUnavailable(reason));
  }

  // ---------------------------------------------------------------- materials
  /**
   * Opens a lesson the AI built from the teacher's lesson plan in "Soạn bài": its slides are the
   * deck, and the plan (with the script) is what the teacher searches to answer questions.
   */
  loadGeneratedLesson(name: string): boolean {
    const lesson = loadLesson(name);
    if (!lesson?.slides.length) return false;
    this.resetTeaching();
    const pages = toPages(lesson);
    const retriever = new KeywordRetriever(pages);
    this.core.retriever = retriever;
    this.textbookSample = null;
    this.deckSample = null;
    const slides = toSlides(lesson);
    this.set({
      textbook: { status: "ready", fileName: `Kế hoạch bài dạy · ${lesson.title}`, source: "upload", progress: 1, pages, pageCount: pages.length, chunkCount: retriever.passageCount, detail: this.t.passagesIndexed(retriever.passageCount) },
      deck: { status: "ready", fileName: lesson.name, source: "upload", progress: 1, slides, detail: this.t.deckSummary(slides.length, slides.length) },
      slideIndex: 0,
      textbookPage: 1,
      lessonTier: lesson.tier,
    });
    this.recordings = lesson.prepId ? slideJobs(lesson.prepId, lesson.slides).map((c) => c ? { text: c.text, url: audioUrl(c.jobId) } : undefined) : [];
    this.recordingsOf = lesson.name;
    this.afterMaterialsChanged();
    return true;
  }

  /** Loads the demo files in the teaching language (Vietnamese, or English for any other language). */
  async loadSampleMaterials() {
    const set = sampleSetFor(this.state.settings.language);
    await Promise.all([this.loadSampleTextbook(set), this.loadSampleDeck(set)]);
  }

  private loadSampleTextbook(set: SampleSet) {
    const f = SAMPLES[set].textbook;
    return this.loadTextbook(f.url, f.name, "sample").then((ok) => {
      this.textbookSample = ok ? set : null;
    });
  }

  private loadSampleDeck(set: SampleSet) {
    const f = SAMPLES[set].deck;
    return this.loadDeck(() => fetch(f.url).then((r) => r.arrayBuffer()), f.name, "sample").then((ok) => {
      this.deckSample = ok ? set : null;
    });
  }

  async replaceTextbook(file: File) {
    if (!/\.pdf$/i.test(file.name)) {
      this.set({ textbook: { ...this.state.textbook, status: "error", error: this.t.choosePdf } });
      return;
    }
    this.textbookSample = null;
    await this.loadTextbook(URL.createObjectURL(file), file.name, "upload");
  }

  async replaceDeck(file: File) {
    if (!/\.pptx$/i.test(file.name)) {
      this.set({ deck: { ...this.state.deck, status: "error", error: this.t.choosePptx } });
      return;
    }
    this.deckSample = null;
    await this.loadDeck(() => file.arrayBuffer(), file.name, "upload");
  }

  /** Puts the bundled demo file back after an upload failed or to return to the sample lesson. */
  async restoreSample(kind: "textbook" | "deck") {
    const set = sampleSetFor(this.state.settings.language);
    if (kind === "textbook") await this.loadSampleTextbook(set);
    else await this.loadSampleDeck(set);
  }

  /**
   * Teaches without a presentation: the lesson's topics are taken from the textbook's sections,
   * and the classroom shows a chalkboard instead of slides.
   */
  removeDeck() {
    this.resetTeaching();
    this.deckSample = null;
    const slides = slidesFromTextbook(this.state.textbook.pages, this.core.textbookTitle());
    this.set({
      deck: { status: "ready", fileName: "", source: "upload", progress: 1, slides, derived: true, detail: this.t.noDeckOutline(slides.length) },
      slideIndex: 0,
    });
    this.core.pushFeed({ kind: "system", slide: 0, text: this.t.deckRemoved });
    this.afterMaterialsChanged();
  }

  private resetTeaching() {
    this.stop(false);
    this.prefetch.drop();
    this.core.used.clear();
    this.core.postedChecks.clear();
    this.core.needsRecap.clear();
    this.set({ explanations: {}, completedSlides: [], retrieved: [], prepSteps: [], openCheck: null });
  }

  private async loadTextbook(url: string, fileName: string, source: "sample" | "upload"): Promise<boolean> {
    this.resetTeaching();
    const t = this.t;
    const prevUrl = this.state.textbook.url;
    if (prevUrl?.startsWith("blob:") && prevUrl !== url) URL.revokeObjectURL(prevUrl);
    const base: TextbookMaterial = { status: "uploading", fileName, source, progress: 0.05, pages: [], pageCount: 0, chunkCount: 0, url, detail: t.openingDocument };
    this.set({ textbook: base, activity: t.processingMaterials });
    try {
      await sleep(250);
      const pages = await extractPdfPages(url, (done, total) =>
        this.set({ textbook: { ...this.state.textbook, status: "extracting", progress: 0.1 + 0.6 * (done / total), pageCount: total, detail: t.extractingPage(done, total) } }),
      );
      if (!pages.some((p) => p.text.length > 40)) throw new Error(t.noSelectableText);
      this.set({ textbook: { ...this.state.textbook, status: "indexing", progress: 0.8, pages, detail: t.chunking } });
      await sleep(300);
      const retriever = new KeywordRetriever(pages);
      this.core.retriever = retriever;
      this.set({ textbook: { ...this.state.textbook, progress: 0.92, detail: t.buildingIndex, chunkCount: retriever.passageCount } });
      await sleep(300);
      this.set({ textbook: { ...this.state.textbook, status: "ready", progress: 1, detail: t.passagesIndexed(retriever.passageCount) }, textbookPage: 1 });
      // Without a presentation the lesson follows the textbook, so its topics follow the new book.
      if (this.state.deck.derived) {
        const slides = slidesFromTextbook(pages, this.core.textbookTitle());
        this.set({ deck: { ...this.state.deck, slides, detail: t.noDeckOutline(slides.length) }, slideIndex: 0 });
      }
      this.afterMaterialsChanged();
      return true;
    } catch (e) {
      this.core.retriever = null;
      this.set({ textbook: { ...this.state.textbook, status: "error", progress: 0, error: t.cantReadPdf((e as Error).message) } });
      return false;
    }
  }

  private async loadDeck(read: () => Promise<ArrayBuffer>, fileName: string, source: "sample" | "upload"): Promise<boolean> {
    this.resetTeaching();
    const t = this.t;
    this.set({ deck: { status: "uploading", fileName, source, progress: 0.1, slides: [], detail: t.readingDeck }, slideIndex: 0, lessonTier: null });
    try {
      const data = await read();
      await sleep(200);
      this.set({ deck: { ...this.state.deck, status: "extracting", progress: 0.3, detail: t.extractingSlides } });
      const slides = await parsePptx(data, (done, total) => this.set({ deck: { ...this.state.deck, progress: 0.3 + 0.6 * (done / total), detail: t.parsedSlide(done, total) } }));
      await sleep(250);
      this.set({ deck: { ...this.state.deck, status: "ready", progress: 1, slides, detail: t.deckSummary(slides.length, slides.filter((s) => s.notes).length) } });
      this.afterMaterialsChanged();
      return true;
    } catch (e) {
      this.set({ deck: { ...this.state.deck, status: "error", progress: 0, error: (e as Error).message || t.cantReadDeck } });
      return false;
    }
  }

  private afterMaterialsChanged() {
    if (!this.ready) return;
    this.greeted = false;
    this.set({ activity: this.state.plan === "standard" ? this.t.readyToChat : this.t.readyToTeach });
    this.greet(false);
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
    this.core.pushFeed({ kind: "system", slide: startAt, text: this.t.lessonStarted(startAt + 1) });
    void this.teaching.run(startAt);
  }

  pause() {
    if (this.state.paused) return;
    if (!this.state.running && !this.narrator.activeState) return;
    this.narrator.pause();
    this.set({ paused: true, resumeCountdown: null, activity: this.t.pausedByCoordinator });
  }

  resume() {
    const wasOffer = this.state.resumeCountdown !== null;
    this.set({ paused: false, resumeCountdown: null });
    if (this.narrator.activeState === "paused" || this.narrator.activeState === "suspended") this.narrator.resume();
    this.set({ activity: wasOffer ? this.t.resumingLesson : this.core.activityForPhase() });
  }

  /** Stop: terminates narration and the teaching loop. */
  stop(log = true) {
    const wasActive = this.state.running || !!this.narrator.activeState;
    this.teaching.cancel();
    this.demoRun++;
    this.questions.cancel();
    this.voice.abort();
    this.narrator.cancelAll();
    this.core.sideBusy = 0;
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
      activity: this.ready ? (this.state.plan === "standard" ? this.t.readyToChat : this.t.lessonStopped) : this.state.activity,
    });
    if (log && wasActive) this.core.pushFeed({ kind: "system", slide: this.state.slideIndex, text: this.t.lessonStoppedFeed });
  }

  /** Cancels whatever the running lesson is doing and teaches from slide `index`. */
  private restartAt(index: number, patch: Partial<LessonState> = {}, note?: string) {
    this.teaching.cancel();
    this.questions.cancel();
    this.narrator.cancelAll();
    this.core.sideBusy = 0;
    this.set({ slideIndex: index, resumeCountdown: null, waitCountdown: null, answering: false, openCheck: null, phase: "none", ...patch });
    if (note) this.core.pushFeed({ kind: "system", slide: index, text: note });
    void this.teaching.run(index);
  }

  goToSlide(index: number) {
    if (index < 0 || index >= this.slides.length || index === this.state.slideIndex) return;
    if (this.state.running) {
      this.restartAt(index, {}, this.t.movedTo(index + 1));
    } else {
      this.narrator.cancelAll();
      this.set({ slideIndex: index, openCheck: null, phase: this.state.phase === "complete" ? "none" : this.state.phase, activity: this.ready ? this.t.slideSelected(index + 1) : this.state.activity });
    }
  }

  next() {
    this.goToSlide(this.state.slideIndex + 1);
  }

  prev() {
    this.goToSlide(this.state.slideIndex - 1);
  }

  repeatExplanation() {
    this.teaching.repeatExplanation({
      // Settings changed since this slide was explained: teach it again with the new ones.
      reteach: () => (this.state.running ? this.restartAt(this.state.slideIndex, { paused: false }) : this.startLesson()),
      resume: () => this.resume(),
    });
  }

  explainFurther() {
    return this.teaching.explainFurther();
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

  private stopPreview: (() => void) | null = null;

  /**
   * Plays a sample sentence in a voice without choosing it. A lesson or answer being read aloud is
   * paused first (Resume continues it). `done` gets an error message if the sample couldn't play.
   */
  previewVoice(uri: string, done: (error?: string) => void) {
    this.stopVoicePreview();
    if (this.state.narration.state === "playing") this.pause();
    const { language, rate, volume } = this.state.settings;
    this.stopPreview = previewVoice(uri, { recordingUrl: uri === RECORDED_VOICE ? this.recordings.find(Boolean)?.url : undefined, browserVoices: this.core.browserVoices, language, rate, volume, cloudPrefix: CLOUD_VOICE, serverPrefix: SERVER_VOICE_PREFIX, silentUri: SIMULATED_VOICE }, (error) => {
      this.stopPreview = null;
      done(error);
    });
  }

  stopVoicePreview() {
    this.stopPreview?.();
    this.stopPreview = null;
  }

  setVoice(uri: string) {
    this.voiceChosen = true;
    this.applyVoice(uri);
  }

  private cloudVoice(uri: string): CloudSpeechBackend {
    // A NghiTTS voice, run in the browser. One backend for the session, so audio already made
    // isn't made twice.
    this.cloudVoiceId = uri.slice(CLOUD_VOICE.length + 1);
    this.cloudBackend ??= new CloudSpeechBackend(
      () => (this.core.browserVoices.length ? new BrowserSpeechBackend() : new SimulatedSpeechBackend()),
      (reason) => {
        this.set({ engine: this.localEngine() });
        this.core.decision(this.t.cloudFailed(reason));
      },
      () => this.cloudVoiceId,
    );
    this.cloudBackend.reset();
    return this.cloudBackend;
  }

  private applyVoice(uri: string) {
    let engine: LessonState["engine"];
    if (uri === SIMULATED_VOICE) {
      this.narrator.setBackend(new SimulatedSpeechBackend());
      engine = "simulated";
    } else if (uri === RECORDED_VOICE) {
      // What wasn't recorded (answers, recaps) is read by a NghiTTS voice, which falls back to the browser's.
      const nghi = this.state.voices.find((v) => v.uri.startsWith(`${CLOUD_VOICE}:`));
      this.narrator.setBackend(
        new RecordedSpeechBackend(
          () => {
            if (this.state.deck.fileName !== this.recordingsOf) return {};
            return { now: this.recordings[this.state.slideIndex], next: this.recordings[this.state.slideIndex + 1] };
          },
          nghi ? this.cloudVoice(nghi.uri) : this.core.browserVoices.length ? new BrowserSpeechBackend() : new SimulatedSpeechBackend(),
          (reason) => this.core.decision(this.t.recordingFailed(reason)),
        ),
      );
      engine = "cloud";
    } else if (uri.startsWith(`${CLOUD_VOICE}:`)) {
      this.narrator.setBackend(this.cloudVoice(uri));
      engine = "cloud";
    } else if (uri.startsWith(SERVER_VOICE_PREFIX)) {
      this.narrator.setBackend(new ServerSpeechBackend(uri.slice(SERVER_VOICE_PREFIX.length), (err) => this.onTtsFailure(uri, err)));
      engine = "server";
      if (this.state.tts.error) this.set({ tts: { ...this.state.tts, error: null } });
    } else {
      const v = this.core.browserVoices.find((x) => x.voiceURI === uri) ?? null;
      this.narrator.setBackend(new BrowserSpeechBackend());
      this.narrator.setVoice(v, v?.lang ?? LANGUAGE_LABELS[this.state.settings.language].bcp47);
      engine = "browser";
    }
    this.set({ settings: { ...this.state.settings, voiceURI: uri }, engine });
  }

  /** The TTS server failed: continue the same sentence with a browser voice (or silently). */
  private onTtsFailure(uri: string, err: TtsError) {
    if (this.state.settings.voiceURI !== uri) return;
    const fallback = this.core.pickVoice(this.state.settings.language)?.voiceURI ?? SIMULATED_VOICE;
    this.applyVoice(fallback);
    this.set({ tts: { ...this.state.tts, error: err.message } });
    this.core.decision(this.t.ttsFailed(err.message));
  }

  /** Interface language (Vietnamese or English). The teaching language follows it. */
  setUiLanguage(ui: UiLanguage) {
    if (ui === this.state.settings.uiLanguage && ui === this.state.settings.language) return;
    this.set({ settings: { ...this.state.settings, uiLanguage: ui } });
    this.savePrefs();
    this.setLanguage(ui);
    if (!this.state.running && this.ready) this.set({ activity: this.core.activityForPhase() });
  }

  setLanguage(language: Language) {
    if (language === this.state.settings.language) return;
    const v = this.core.pickVoice(language);
    let voiceURI = this.state.settings.voiceURI;
    const onServer = !!voiceURI?.startsWith(SERVER_VOICE_PREFIX);
    const recorded = voiceURI === RECORDED_VOICE;
    const onCloud = recorded || !!voiceURI?.startsWith(`${CLOUD_VOICE}:`);
    if (v && voiceURI !== SIMULATED_VOICE && !onServer) {
      // A NghiTTS voice stays chosen; the browser voice is only its fallback.
      if (!onCloud) voiceURI = v.voiceURI;
      this.narrator.setVoice(v, v.lang);
    }
    this.set({ settings: { ...this.state.settings, language, voiceURI } });
    // The TTS server's voices are Vietnamese: other languages use a browser voice, and coming
    // back to Vietnamese returns to the server voice unless the user chose another one.
    const serverVoice = this.state.voices.find((x) => x.server);
    if (onServer && language !== "vi") this.applyVoice(v?.voiceURI ?? SIMULATED_VOICE);
    else if (!onServer && !recorded && language === "vi" && serverVoice && !this.voiceChosen) this.applyVoice(serverVoice.uri);
    this.prefetch.refresh();

    // The demo files come in Vietnamese and English: switch to the set that matches.
    const set = sampleSetFor(language);
    const swapTextbook = this.textbookSample !== null && this.textbookSample !== set;
    const swapDeck = this.deckSample !== null && this.deckSample !== set;
    if (swapTextbook || swapDeck) {
      void Promise.all([swapTextbook ? this.loadSampleTextbook(set) : null, swapDeck ? this.loadSampleDeck(set) : null]);
      return;
    }

    const model = this.core.model;
    const label = LANGUAGE_LABELS[language].label;
    this.core.pushFeed({
      kind: "system",
      slide: this.state.slideIndex,
      text: `${this.t.languageSet(label)} ${this.appliesFrom()}${model.simulated ? this.t.simulatedLanguage : this.t.modelLanguage(model.label, label)}${
        !v && this.state.engine === "browser" ? this.t.noMatchingVoice : ""
      }`,
    });
  }

  setDifficulty(difficulty: Difficulty) {
    if (difficulty === this.state.settings.difficulty) return;
    const waitSeconds = difficulty === "beginner" ? 10 : difficulty === "advanced" ? 6 : 8;
    this.set({ settings: { ...this.state.settings, difficulty, waitSeconds } });
    this.prefetch.refresh();
    this.core.pushFeed({ kind: "system", slide: this.state.slideIndex, text: `${this.t.difficultySet(difficulty)} ${this.appliesFrom()}` });
  }

  /** How a language or difficulty change takes effect, for the feed. */
  private appliesFrom() {
    const explained = Object.values(this.state.explanations).some((ex) => ex.complete);
    return explained ? this.t.appliesNextRevisit : this.t.appliesNext;
  }

  setCenterTab(tab: LessonState["centerTab"]) {
    if (tab !== "textbook") this.core.stageTab = tab;
    this.set({ centerTab: tab });
  }

  openTextbookPage(page: number, snippet?: string) {
    this.set({ centerTab: "textbook", textbookPage: page, textbookSnippet: snippet ?? null });
  }

  setTextbookPage(page: number) {
    this.set({ textbookPage: Math.max(1, Math.min(page, this.state.textbook.pageCount || 1)), textbookSnippet: null });
  }

  // ---------------------------------------------------------------- student questions
  askQuestion(text: string, author = "Student") {
    this.questions.ask(text, author);
  }

  startListening() {
    this.voice.start();
  }

  stopListening() {
    this.voice.stop();
  }

  cancelListening() {
    this.voice.cancel();
  }

  clearListeningError() {
    this.voice.clearError();
  }

  noteTyping() {
    this.core.typingUntil = performance.now() + 2500;
  }

  // ---------------------------------------------------------------- ticking countdowns
  private tick() {
    const s = this.state;
    const typing = performance.now() < this.core.typingUntil;
    if (s.resumeCountdown !== null && !s.paused && !s.answering && !s.listening.active && !typing) {
      const next = Math.max(0, s.resumeCountdown - 0.25);
      if (next === 0) {
        this.set({ resumeCountdown: null });
        this.core.decision(this.t.noFurtherQuestions);
        this.resume();
      } else this.set({ resumeCountdown: next });
    }
  }

  // ---------------------------------------------------------------- guided demo
  /** Scripted walkthrough: teaches slide 4, then a scripted student asks a question mid-explanation. */
  async runGuidedDemo() {
    if (!this.ready) return;
    this.stop(false);
    const run = ++this.demoRun;
    const alive = () => run === this.demoRun;
    const target = Math.min(3, this.slides.length - 1);
    const t = this.t;
    const question = DEMO_QUESTION[sampleSetFor(this.state.settings.language)];
    this.set({ demo: { active: true, draft: "", step: t.demoStarting } });
    this.core.pushFeed({ kind: "system", slide: target, text: t.demoStarted });
    this.goToSlide(target);
    this.set({ slideIndex: target });
    this.startLesson();
    this.demoRun = run; // startLesson/goToSlide must not cancel the demo

    // Wait until the instructor has finished the first concept of the slide.
    while (alive()) {
      const n = this.state.narration;
      if (n.tag === "lesson" && this.state.slideIndex === target && n.seg >= 2) break;
      if (!this.state.running) return;
      await sleep(200);
    }
    if (!alive()) return;
    this.set({ demo: { active: true, draft: "", step: t.demoTyping } });
    for (let k = 1; k <= question.length && alive(); k++) {
      this.noteTyping();
      this.set({ demo: { ...this.state.demo, draft: question.slice(0, k) } });
      await sleep(28 + Math.random() * 40);
    }
    if (!alive()) return;
    await sleep(400);
    this.set({ demo: { active: true, draft: "", step: t.demoPausing } });
    this.askQuestion(question, "Demo student (scripted)");
    await sleep(400); // let the question handler take the floor
    // Wait for the answer and the automatic resume.
    while (alive() && (this.state.answering || this.state.resumeCountdown !== null || this.narrator.activeTag === "answer")) await sleep(250);
    if (!alive()) return;
    this.set({ demo: { active: false, draft: "", step: "" } });
  }
}

const SKIP_SECTION = /review questions|glossary|câu hỏi ôn tập|thuật ngữ|contents|mục lục|index/i;

/** Lesson topics taken from the textbook when no presentation is given: one per section page. */
export function slidesFromTextbook(pages: TextbookPage[], bookTitle: string): Slide[] {
  const short = (s: string) => {
    const clean = s.replace(/\s+/g, " ").trim();
    if (clean.length <= 90) return clean.replace(/[.]$/, "");
    const cut = clean.slice(0, 90);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(","), cut.lastIndexOf(" ")))}…`;
  };
  const sections = pages.filter((p, i) => p.heading && !(i === 0 && p.text.length < 400) && !SKIP_SECTION.test(p.heading));
  const topics: Slide[] = sections.slice(0, 12).map((p, i) => {
    // The page text starts with the heading; take the first sentences after it.
    const body = p.text.startsWith(p.heading) ? p.text.slice(p.heading.length) : p.text;
    const bullets = splitSentences(body)
      .filter((s) => s.length > 25)
      .slice(0, 3)
      .map(short);
    return { index: i + 1, title: p.heading.replace(/^\d+(\.\d+)*\s+/, ""), bullets, notes: "", isTitleSlide: false };
  });
  const title: Slide = { index: 0, title: bookTitle, bullets: topics.slice(0, 3).map((s) => s.title), notes: "", isTitleSlide: true };
  return [title, ...topics];
}
