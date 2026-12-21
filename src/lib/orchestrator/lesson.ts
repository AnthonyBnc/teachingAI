// Lesson orchestrator: the AI instructor's control surface, independent of React.
//
// This class is the public API the UI and tests use. It owns lesson materials, settings, the
// choice of AI engine and the coordinator's controls, and delegates the work to:
//   core.ts         state store, feed, narration bridge, pause-aware waits (shared by all)
//   teaching.ts     the per-slide teaching loop, plus repeat / explain further
//   prefetch.ts     preparing the next slide's explanation in the background
//   questions.ts    answering student questions and check-question replies
//   voice-input.ts  spoken questions from the microphone
// The UI subscribes to `getState()` snapshots via `subscribe()`.
import type { Difficulty, Language, TextbookMaterial } from "@/lib/types";
import { KeywordRetriever } from "@/lib/rag/retriever";
import type { TeachingModel } from "@/lib/ai/model";
import { FallbackTeachingModel, GeminiTeachingModel } from "@/lib/ai/gemini";
import type { AiStatus } from "@/lib/ai/protocol";
import { LANGUAGE_LABELS } from "@/lib/ai/phrases";
import { extractPdfPages } from "@/lib/materials/pdf";
import { parsePptx } from "@/lib/materials/pptx";
import { BrowserSpeechBackend, loadVoices, SimulatedSpeechBackend } from "@/lib/speech/narrator";
import { LessonCore } from "./core";
import { ExplanationPrefetcher } from "./prefetch";
import { QuestionHandler } from "./questions";
import { SIMULATED_VOICE, sleep, type AiEngine, type LessonState } from "./state";
import { TeachingLoop } from "./teaching";
import { VoiceInput } from "./voice-input";

export * from "./state";

const SAMPLE_TEXTBOOK = { url: "/samples/photosynthesis-textbook-demo.pdf", name: "photosynthesis-textbook-demo.pdf" };
const SAMPLE_DECK = { url: "/samples/photosynthesis-lesson-demo.pptx", name: "photosynthesis-lesson-demo.pptx" };

const DEMO_QUESTION = "Wait, does the oxygen that plants release come from the carbon dioxide?";

export class LessonOrchestrator {
  private core = new LessonCore();
  private prefetch = new ExplanationPrefetcher(this.core);
  private teaching = new TeachingLoop(this.core, this.prefetch);
  private questions = new QuestionHandler(this.core);
  private voice = new VoiceInput(this.core, (text) => this.askQuestion(text, "Student (spoken)"));
  private geminiModel: TeachingModel | null = null;
  private initialised = false;
  private demoRun = 0;
  private ticker: ReturnType<typeof setInterval> | null = null;

  // ---------------------------------------------------------------- store
  getState = (): LessonState => this.core.state;

  subscribe = (fn: () => void) => this.core.subscribe(fn);

  private get state() {
    return this.core.state;
  }

  private set(patch: Partial<LessonState>) {
    this.core.set(patch);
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
    this.ticker = setInterval(() => this.tick(), 250);
    this.voice.detectSupport();
    void this.loadSampleMaterials();
    void this.detectAi();
    const voices = await loadVoices();
    this.core.browserVoices = voices;
    if (voices.length) {
      this.narrator.setBackend(new BrowserSpeechBackend());
      const options = voices.map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang }));
      const preferred = this.core.pickVoice("en");
      this.set({ voices: options, engine: "browser", settings: { ...this.state.settings, voiceURI: preferred?.voiceURI ?? SIMULATED_VOICE } });
      this.narrator.setVoice(preferred ?? null, "en");
    } else {
      this.set({ voices: [], engine: "simulated", settings: { ...this.state.settings, voiceURI: SIMULATED_VOICE } });
    }
  }

  dispose() {
    if (this.ticker) clearInterval(this.ticker);
    this.narrator.cancelAll();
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
    if (log) {
      this.core.pushFeed({
        kind: "system",
        slide: this.state.slideIndex,
        text: engine === "gemini" ? `Coordinator switched the instructor to ${model.label}. Applies from the next response.` : "Coordinator switched to the simulated instructor (no LLM). Applies from the next response.",
      });
    }
  }

  private onAiFailure(reason: string, midStream: boolean) {
    // A configuration problem won't fix itself: stop calling Gemini for this session.
    if (/rejected|not found|not set|lacks access/i.test(reason) && this.state.model.engine === "gemini") {
      this.setAiEngine("simulated", false);
      this.set({ model: { ...this.state.model, lastError: reason } });
      this.core.decision(
        `Gemini can't be used (${reason}). The simulated instructor handled this response and will continue the lesson. Fix the server configuration and reload, or re-select Gemini in the header to retry.`,
      );
      return;
    }
    this.set({ model: { ...this.state.model, lastError: reason } });
    this.core.decision(
      midStream ? `Gemini stopped mid-response (${reason}). That response may be incomplete.` : `Gemini is unavailable (${reason}), so the simulated instructor handled this response.`,
    );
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
    this.prefetch.drop();
    this.core.used.clear();
    this.core.postedChecks.clear();
    this.core.needsRecap.clear();
    this.set({ explanations: {}, completedSlides: [], retrieved: [], prepSteps: [], openCheck: null });
  }

  private async loadTextbook(url: string, fileName: string, source: "sample" | "upload") {
    this.resetTeaching();
    const prevUrl = this.state.textbook.url;
    if (prevUrl?.startsWith("blob:") && prevUrl !== url) URL.revokeObjectURL(prevUrl);
    const base: TextbookMaterial = { status: "uploading", fileName, source, progress: 0.05, pages: [], pageCount: 0, chunkCount: 0, url, detail: "Opening document" };
    this.set({ textbook: base, activity: "Processing lesson materials" });
    try {
      await sleep(250);
      const pages = await extractPdfPages(url, (done, total) =>
        this.set({ textbook: { ...this.state.textbook, status: "extracting", progress: 0.1 + 0.6 * (done / total), pageCount: total, detail: `Extracting text from page ${done} of ${total}` } }),
      );
      if (!pages.some((p) => p.text.length > 40)) throw new Error("No selectable text found. Scanned PDFs need OCR, which this demo does not include.");
      this.set({ textbook: { ...this.state.textbook, status: "indexing", progress: 0.8, pages, detail: "Chunking pages into passages" } });
      await sleep(300);
      const retriever = new KeywordRetriever(pages);
      this.core.retriever = retriever;
      this.set({ textbook: { ...this.state.textbook, progress: 0.92, detail: "Building keyword index", chunkCount: retriever.passageCount } });
      await sleep(300);
      this.set({ textbook: { ...this.state.textbook, status: "ready", progress: 1, detail: `${retriever.passageCount} passages indexed` }, textbookPage: 1 });
      this.afterMaterialsChanged();
    } catch (e) {
      this.core.retriever = null;
      this.set({ textbook: { ...this.state.textbook, status: "error", progress: 0, error: `Could not read this PDF${(e as Error).message ? ` (${(e as Error).message})` : ""}` } });
    }
  }

  private async loadDeck(read: () => Promise<ArrayBuffer>, fileName: string, source: "sample" | "upload") {
    this.resetTeaching();
    this.set({ deck: { status: "uploading", fileName, source, progress: 0.1, slides: [], detail: "Reading presentation" }, slideIndex: 0 });
    try {
      const data = await read();
      await sleep(200);
      this.set({ deck: { ...this.state.deck, status: "extracting", progress: 0.3, detail: "Extracting slide text and speaker notes" } });
      const slides = await parsePptx(data, (done, total) =>
        this.set({ deck: { ...this.state.deck, progress: 0.3 + 0.6 * (done / total), detail: `Parsed slide ${done} of ${total}` } }),
      );
      await sleep(250);
      this.set({ deck: { ...this.state.deck, status: "ready", progress: 1, slides, detail: `${slides.length} slides, ${slides.filter((s) => s.notes).length} with speaker notes` } });
      this.afterMaterialsChanged();
    } catch (e) {
      this.set({ deck: { ...this.state.deck, status: "error", progress: 0, error: (e as Error).message || "Could not read this presentation." } });
    }
  }

  private afterMaterialsChanged() {
    if (this.ready) this.set({ activity: "Ready to teach. Press Start Lesson." });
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
    this.core.pushFeed({ kind: "system", slide: startAt, text: `Lesson started by coordinator on slide ${startAt + 1}.` });
    void this.teaching.run(startAt);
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
    this.set({ activity: wasOffer ? "Resuming the lesson where we left off" : this.core.activityForPhase() });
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
      activity: this.ready ? "Lesson stopped. Press Start Lesson to continue from this slide." : this.state.activity,
    });
    if (log && wasActive) this.core.pushFeed({ kind: "system", slide: this.state.slideIndex, text: "Lesson stopped by coordinator." });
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
      this.restartAt(index, {}, `Coordinator moved the lesson to slide ${index + 1}.`);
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

  setVoice(uri: string) {
    if (uri === SIMULATED_VOICE) {
      this.narrator.setBackend(new SimulatedSpeechBackend());
    } else {
      const v = this.core.browserVoices.find((x) => x.voiceURI === uri) ?? null;
      this.narrator.setBackend(new BrowserSpeechBackend());
      this.narrator.setVoice(v, v?.lang ?? LANGUAGE_LABELS[this.state.settings.language].bcp47);
    }
    this.set({ settings: { ...this.state.settings, voiceURI: uri }, engine: uri === SIMULATED_VOICE ? "simulated" : "browser" });
  }

  setLanguage(language: Language) {
    if (language === this.state.settings.language) return;
    const v = this.core.pickVoice(language);
    let voiceURI = this.state.settings.voiceURI;
    if (v && voiceURI !== SIMULATED_VOICE) {
      voiceURI = v.voiceURI;
      this.narrator.setVoice(v, v.lang);
    }
    this.set({ settings: { ...this.state.settings, language, voiceURI } });
    this.prefetch.refresh();
    const model = this.core.model;
    this.core.pushFeed({
      kind: "system",
      slide: this.state.slideIndex,
      text: `Teaching language set to ${LANGUAGE_LABELS[language].label}. ${this.appliesFrom()}${
        model.simulated
          ? " In simulated mode only the instructor's own phrasing is translated; slide and textbook text stay in their original language."
          : ` ${model.label} teaches fully in ${LANGUAGE_LABELS[language].label}.`
      }${!v && this.state.engine === "browser" ? " No matching browser voice was found, so the current voice is kept." : ""}`,
    });
  }

  setDifficulty(difficulty: Difficulty) {
    if (difficulty === this.state.settings.difficulty) return;
    const waitSeconds = difficulty === "beginner" ? 10 : difficulty === "advanced" ? 6 : 8;
    this.set({ settings: { ...this.state.settings, difficulty, waitSeconds } });
    this.prefetch.refresh();
    this.core.pushFeed({ kind: "system", slide: this.state.slideIndex, text: `Difficulty set to ${difficulty}. ${this.appliesFrom()}` });
  }

  /** How a language or difficulty change takes effect, for the feed. */
  private appliesFrom() {
    const explained = Object.values(this.state.explanations).some((ex) => ex.complete);
    return explained
      ? "Applies from the next explanation; slides already explained are explained again when revisited or repeated."
      : "Applies from the next explanation.";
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
        this.core.pushFeed({ kind: "system", slide: s.slideIndex, text: "No further questions, so the instructor resumed the lesson.", author: "decision" });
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
    this.set({ demo: { active: true, draft: "", step: "Starting the lesson on slide 4" } });
    this.core.pushFeed({ kind: "system", slide: target, text: "Guided demo started. The student in this demo is scripted; the instructor's responses are generated live by the simulated model." });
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
    this.set({ demo: { active: true, draft: "", step: "A student is typing a question" } });
    for (let k = 1; k <= DEMO_QUESTION.length && alive(); k++) {
      this.noteTyping();
      this.set({ demo: { ...this.state.demo, draft: DEMO_QUESTION.slice(0, k) } });
      await sleep(28 + Math.random() * 40);
    }
    if (!alive()) return;
    await sleep(400);
    this.set({ demo: { active: true, draft: "", step: "Instructor pauses the lesson to answer" } });
    this.askQuestion(DEMO_QUESTION, "Demo student (scripted)");
    await sleep(400); // let the question handler take the floor
    // Wait for the answer and the automatic resume.
    while (alive() && (this.state.answering || this.state.resumeCountdown !== null || this.narrator.activeTag === "answer")) await sleep(250);
    if (!alive()) return;
    this.set({ demo: { active: false, draft: "", step: "" } });
  }
}
