// Shared core of the lesson orchestrator: the state store, the interaction feed, the bridge
// between the narrator and the UI, and the pause-aware waits used by the teaching loop.
// The feature modules (teaching, prefetch, questions, voice input) all work through this object.
import type { FeedItem, Language, LessonStatus, Segment } from "@/lib/types";
import { uid } from "@/lib/utils";
import type { Retriever } from "@/lib/rag/retriever";
import { SimulatedTeachingModel, type TeachingModel } from "@/lib/ai/model";
import { LANGUAGE_LABELS } from "@/lib/ai/phrases";
import { Narrator, SimulatedSpeechBackend, type JobResult, type NarrationProgress } from "@/lib/speech/narrator";
import { MESSAGES, type Messages } from "./messages";
import { Cancelled, emptyNarration, initialState, sleep, type LessonState } from "./state";

export class LessonCore {
  state: LessonState = initialState();
  private listeners = new Set<() => void>();

  readonly narrator = new Narrator(new SimulatedSpeechBackend());
  readonly simulatedModel: TeachingModel = new SimulatedTeachingModel();
  /** The model in use (the simulated one, or Gemini wrapped in a fallback). */
  model: TeachingModel = this.simulatedModel;
  retriever: Retriever | null = null;
  browserVoices: SpeechSynthesisVoice[] = [];

  /** Incremented to cancel the running lesson loop and the work tied to it. */
  runId = 0;
  /** Coordinator-requested narrations (repeat, explain further) currently in progress. */
  sideBusy = 0;
  /** The stage tab (classroom or slides) to return to when teaching resumes from the textbook view. */
  stageTab: "classroom" | "slides" = "classroom";
  /** While a student is typing, countdowns hold. */
  typingUntil = 0;
  /** Textbook sentences the simulated model has already used. */
  readonly used = new Set<string>();
  /** Slides where students seemed unsure, so the loop adds a recap. */
  readonly needsRecap = new Set<number>();
  /** Check-question segments already posted to the feed. */
  readonly postedChecks = new Set<string>();

  private jobSegments = new Map<number, string[]>();
  private jobTexts = new Map<number, string[]>();

  constructor() {
    this.state.model = { ...this.state.model, label: this.model.label, simulated: this.model.simulated };
    this.narrator.subscribe((p) => this.onNarration(p));
  }

  // ---------------------------------------------------------------- store
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  set(patch: Partial<LessonState>) {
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

  get ready() {
    return this.state.textbook.status === "ready" && this.state.deck.status === "ready" && !!this.retriever;
  }

  /** Status texts in the interface language. */
  get t(): Messages {
    return MESSAGES[this.state.settings.uiLanguage];
  }

  get slides() {
    return this.state.deck.slides;
  }

  // ---------------------------------------------------------------- feed
  pushFeed(item: Omit<FeedItem, "id" | "at"> & { id?: string }): string {
    const id = item.id ?? uid("feed");
    this.set({ feed: [...this.state.feed, { ...item, id, at: Date.now() }] });
    return id;
  }

  patchFeed(id: string, patch: Partial<FeedItem>) {
    this.set({ feed: this.state.feed.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  }

  /** A visible note explaining a choice the instructor made. */
  decision(text: string) {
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
    this.set({ narration: { tag: p.tag, state: p.state, seg: p.seg, char: p.char, depth: p.depth, texts, segmentIds, loading: p.loading, holding: p.holding } });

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

  private register(jobId: number, tag: string, ids: string[], texts: string[]) {
    this.jobSegments.set(jobId, ids);
    this.jobTexts.set(jobId, texts);
    // Re-emit so the view picks up the ids registered after play() started.
    this.onNarration({ jobId, tag, seg: 0, char: 0, state: this.narrator.activeState ?? "playing", depth: 0, loading: this.narrator.loading, holding: false });
  }

  /** Narrates finished segments; resolves when they have been spoken or the narration was cancelled. */
  speak(segments: Segment[], tag: string) {
    const texts = segments.map((s) => s.text);
    const job = this.narrator.play(texts, tag, !this.state.paused || tag === "answer", false, segments.map((s) => (s.pause ?? 0) * 1000));
    this.register(
      job.id,
      tag,
      segments.map((s) => s.id),
      texts,
    );
    return job.done;
  }

  /**
   * Narrates segments that are still being generated. Call sync() with the current segments as
   * the stream grows and close() when it ends. Speech starts as soon as the first complete
   * sentence is available.
   */
  speakStreaming(tag: string) {
    const texts: string[] = [];
    const ids: string[] = [];
    let job: { id: number; done: Promise<JobResult> } | null = null;
    const ensure = () => {
      if (job) return job;
      job = this.narrator.play(texts, tag, true, true);
      this.register(job.id, tag, ids, texts);
      return job;
    };
    return {
      /** Mirrors the current list of segments (same objects, text possibly grown). */
      sync: (segments: Segment[]) => {
        let changed = false;
        segments.forEach((sg, i) => {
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

  // ---------------------------------------------------------------- pacing
  /** The lesson may advance: not paused, answering, listening, offering to resume or narrating aside. */
  runnable() {
    const s = this.state;
    return !s.paused && !s.answering && !s.listening.active && s.resumeCountdown === null && this.sideBusy === 0;
  }

  /** Waits while the lesson is not runnable; throws Cancelled if this run was cancelled. */
  async checkpoint(token: number) {
    while (true) {
      if (token !== this.runId) throw new Cancelled();
      if (this.runnable()) return;
      await sleep(120);
    }
  }

  /** A sleep that freezes while the lesson is not runnable. `onTick` may return a new remaining time. */
  async wait(ms: number, token: number, onTick?: (remaining: number) => number | void) {
    let remaining = ms;
    while (remaining > 0) {
      await this.checkpoint(token);
      const typing = performance.now() < this.typingUntil;
      await sleep(100);
      if (!typing || !onTick) remaining -= 100;
      remaining = onTick?.(remaining) ?? remaining;
    }
    await this.checkpoint(token);
  }

  activityForPhase(): string {
    const s = this.state;
    const n = s.slideIndex + 1;
    const t = this.t;
    switch (s.phase) {
      case "prepare":
        return t.preparing(n);
      case "narrate":
        return t.explaining(n);
      case "wait":
        return t.waitingResponses;
      case "decide":
        return t.deciding;
      case "complete":
        return t.complete;
      default:
        return this.ready ? (s.plan === "standard" ? t.readyToChat : t.ready) : s.activity;
    }
  }

  // ---------------------------------------------------------------- shared lookups
  pickVoice(lang: Language): SpeechSynthesisVoice | undefined {
    const code = LANGUAGE_LABELS[lang].bcp47;
    const matching = this.browserVoices.filter((v) => v.lang.toLowerCase().startsWith(code));
    return [...matching].sort((a, b) => voiceQuality(b) - voiceQuality(a))[0];
  }

  /** Textbook passages for teaching slide i (the slide, its notes and the previous slide's title). */
  retrieveForSlide(i: number) {
    const slide = this.slides[i];
    const prevTitle = this.slides[i - 1]?.title ?? "";
    return this.retriever!.search(`${slide.title} ${slide.title} ${slide.bullets.join(" ")} ${slide.notes} ${prevTitle}`, 4);
  }

  /** The teaching settings an explanation must have been written for to be reused. */
  explanationSettings() {
    return { language: this.state.settings.language, difficulty: this.state.settings.difficulty };
  }

  /** Whether slide i has a finished explanation written for the current language and difficulty. */
  hasCurrentExplanation(i: number) {
    const ex = this.state.explanations[i];
    const want = this.explanationSettings();
    return !!ex?.complete && (!ex.settings || (ex.settings.language === want.language && ex.settings.difficulty === want.difficulty));
  }

  textbookTitle(): string {
    const first = this.state.textbook.pages[0];
    return first?.heading && first.heading.length < 60 ? first.heading : this.state.textbook.fileName.replace(/\.pdf$/i, "").replace(/[-_]+/g, " ");
  }
}

/**
 * How natural a browser voice sounds, from its name: neural "Online (Natural)" voices (Edge),
 * downloaded Premium/Enhanced voices (macOS, "Nâng cao"), then Google's voices (Chrome) score
 * highest; the basic built-in voices score 0.
 */
export function voiceQuality(v: Pick<SpeechSynthesisVoice, "name" | "default">): number {
  const n = v.name;
  let q = 0;
  if (/natural|neural/i.test(n)) q += 4;
  if (/premium|enhanced|nâng cao|cao cấp/i.test(n)) q += 3;
  if (/online/i.test(n)) q += 1;
  if (/google/i.test(n)) q += 2;
  if (v.default) q += 0.5;
  return q;
}

