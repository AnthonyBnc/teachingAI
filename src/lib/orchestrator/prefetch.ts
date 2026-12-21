// Prepares the next slide's explanation in the background while the current slide is narrated,
// so a real (slow) model doesn't make the class wait between slides.
import type { ModelEvent } from "@/lib/ai/model";
import type { LessonCore } from "./core";

interface Prefetch {
  slide: number;
  /** Engine and settings it was generated for; it is discarded if they change. */
  key: string;
  abort: AbortController;
  events: ModelEvent[];
  done: boolean;
  error: unknown;
  wake: (() => void) | null;
}

export type PreparedExplanation = Prefetch;

export class ExplanationPrefetcher {
  private current: Prefetch | null = null;

  constructor(private core: LessonCore) {}

  private key() {
    const { language, difficulty } = this.core.explanationSettings();
    return `${this.core.state.model.engine}|${language}|${difficulty}`;
  }

  /** Whether a usable background explanation exists (or is under way) for slide i. */
  has(i: number) {
    return this.current?.slide === i && this.current.key === this.key();
  }

  drop() {
    this.current?.abort.abort();
    this.current = null;
  }

  /** After a settings change, discard the background explanation and, mid-lesson, start it again. */
  refresh() {
    this.drop();
    const { running, phase, slideIndex } = this.core.state;
    if (running && (phase === "narrate" || phase === "wait" || phase === "decide")) this.start(slideIndex + 1);
  }

  /**
   * Starts generating slide i's explanation in the background, so it is ready (or well under way)
   * when the lesson reaches it. Only used with a real model, where generation takes seconds.
   */
  start(i: number) {
    const core = this.core;
    if (core.model.simulated || !core.retriever || i >= core.slides.length || core.hasCurrentExplanation(i)) return;
    if (this.has(i)) return;
    this.drop();
    const pf: Prefetch = { slide: i, key: this.key(), abort: new AbortController(), events: [], done: false, error: null, wake: null };
    this.current = pf;
    const notify = () => {
      const w = pf.wake;
      pf.wake = null;
      w?.();
    };
    void (async () => {
      try {
        const stream = core.model.explainSlide(
          {
            slide: core.slides[i],
            slides: core.slides,
            retrieved: core.retrieveForSlide(i),
            retriever: core.retriever!,
            textbookName: core.textbookTitle(),
            language: core.state.settings.language,
            difficulty: core.state.settings.difficulty,
            used: core.used,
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

  /** Takes over the background explanation for slide i if one matches the current settings. */
  adopt(i: number): PreparedExplanation | null {
    const pf = this.current;
    if (!pf || pf.slide !== i) return null;
    this.current = null;
    if (pf.key !== this.key() || (pf.done && pf.error)) {
      pf.abort.abort();
      return null;
    }
    return pf;
  }

  /** Replays what the background generation produced so far, then follows it live. */
  async *drain(pf: PreparedExplanation): AsyncGenerator<ModelEvent> {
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
}
