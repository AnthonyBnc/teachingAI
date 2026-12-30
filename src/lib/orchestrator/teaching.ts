// The teaching loop: for each slide, analyse -> retrieve -> generate (streamed) -> narrate ->
// check question -> wait for students -> decide on a recap -> advance. Also the coordinator's
// on-demand narrations for the current slide (repeat, explain further).
import type { Explanation, PrepStep, Segment } from "@/lib/types";
import { ensurePeriod, uid } from "@/lib/utils";
import type { ModelEvent } from "@/lib/ai/model";
import { LANGUAGE_LABELS, PHRASES, vary } from "@/lib/ai/phrases";
import type { LessonCore } from "./core";
import type { ExplanationPrefetcher } from "./prefetch";
import { Cancelled } from "./state";
import { answerLabel } from "@/lib/ai/check";
import { editedExplanation } from "@/lib/prep/edits";

export class TeachingLoop {
  private genAbort: AbortController | null = null;

  constructor(
    private core: LessonCore,
    private prefetch: ExplanationPrefetcher,
  ) {}

  /** Cancels the running loop, its generation and anything else tied to the current run. */
  cancel() {
    this.core.runId++;
    this.genAbort?.abort();
  }

  /** Teaches from slide `from` to the end of the deck, then closes the lesson. */
  async run(from: number) {
    const core = this.core;
    const token = ++core.runId;
    try {
      for (let i = from; i < core.slides.length; i++) {
        await this.teachSlide(i, token);
      }
      await core.checkpoint(token);
      const deckTitle = core.slides[0]?.title ?? "today's topic";
      const closing: Segment = { id: uid("seg"), kind: "closing", text: PHRASES[core.state.settings.language].closing(deckTitle), sources: [] };
      core.set({ activity: core.t.closingLesson, phase: "narrate" });
      const r = await core.speak([closing], "closing");
      if (r === "cancelled" || token !== core.runId) throw new Cancelled();
      core.set({ running: false, phase: "complete", activity: core.t.lessonComplete });
      core.pushFeed({ kind: "system", slide: core.state.slideIndex, text: core.t.lessonComplete });
    } catch (e) {
      if (!(e instanceof Cancelled)) {
        console.error(e);
        core.set({ running: false, phase: "none", activity: core.t.somethingWrong((e as Error).message) });
      }
    }
  }

  private async teachSlide(i: number, token: number) {
    const core = this.core;
    const slide = core.slides[i];
    const P = PHRASES[core.state.settings.language];
    const steps: PrepStep[] = [
      { id: "analyse", label: core.t.prepAnalyse, state: "pending" },
      { id: "retrieve", label: core.t.prepRetrieve, state: "pending" },
      { id: "generate", label: core.t.prepGenerate, state: "pending" },
    ];
    const setStep = (id: PrepStep["id"], patch: Partial<PrepStep>) => {
      const idx = steps.findIndex((s) => s.id === id);
      steps[idx] = { ...steps[idx], ...patch };
      core.set({ prepSteps: [...steps] });
    };
    core.set({ slideIndex: i, phase: "prepare", prepSteps: [...steps], waitCountdown: null, openCheck: null, centerTab: core.state.centerTab === "textbook" ? core.stageTab : core.state.centerTab });
    await core.checkpoint(token);
    core.set({ activity: core.activityForPhase() });

    // An explanation prepared in the background while the previous slide played skips the
    // visible preparation pauses. It is only taken over after them, right before generation, so a
    // stop during the pauses leaves it in place.
    const reusable = core.hasCurrentExplanation(i);
    const quick = !reusable && this.prefetch.has(i);

    // 1. Analyse the slide
    setStep("analyse", { state: "active", detail: core.t.slideSummary(slide.title, slide.bullets.length, !!slide.notes) });
    await core.wait(quick ? 150 : 650, token);
    setStep("analyse", { state: "done" });

    // 2. Retrieve supporting passages from the textbook
    setStep("retrieve", { state: "active", detail: core.t.searchingIndex });
    const retrieved = core.retrieveForSlide(i);
    await core.wait(quick ? 150 : 700, token);
    const pages = Array.from(new Set(retrieved.map((r) => r.page)));
    core.set({ retrieved: retrieved.map((r) => ({ page: r.page, heading: r.heading, score: r.score })) });
    setStep("retrieve", { state: "done", detail: retrieved.length ? core.t.passagesFrom(retrieved.length, pages) : core.t.noPassages });

    // 3. Generate the explanation, or reuse one written earlier for the same language and difficulty.
    let ex: Explanation = core.state.explanations[i];
    const edited = reusable ? null : editedExplanation(core.state.deck.fileName, i, core.explanationSettings());
    if (reusable) {
      setStep("generate", { state: "done", detail: core.t.reusing });
      await core.wait(400, token);
    } else if (edited) {
      // The teacher wrote this slide's script in "Soạn bài": say exactly that.
      ex = edited;
      core.set({ explanations: { ...core.state.explanations, [i]: ex } });
      setStep("generate", { state: "done", detail: core.t.teacherScript });
      await core.wait(300, token);
    } else {
      const stale = ex?.complete ? ex.settings : undefined;
      const ready = this.prefetch.adopt(i);
      setStep("generate", {
        state: "active",
        detail: ready
          ? ready.done
            ? core.t.preparedAhead
            : core.t.finishingAhead
          : stale
            ? core.t.rewritingFor(this.describeChange(stale))
            : core.t.streaming,
      });
      ex = {
        slide: i,
        segments: [],
        streamedChars: 0,
        complete: false,
        generatedAt: Date.now(),
        by: { label: core.model.label, simulated: core.model.simulated },
        settings: core.explanationSettings(),
      };
      core.set({ explanations: { ...core.state.explanations, [i]: ex } });
      this.genAbort = ready ? ready.abort : new AbortController();
      const segs: Segment[] = [];
      try {
        const stream = ready
          ? this.prefetch.drain(ready)
          : core.model.explainSlide(
              {
                slide,
                slides: core.slides,
                retrieved,
                retriever: core.retriever!,
                textbookName: core.textbookTitle(),
                language: core.state.settings.language,
                difficulty: core.state.settings.difficulty,
                used: core.used,
              },
              this.genAbort.signal,
            );
        for await (const ev of stream) {
          if (token !== core.runId) throw new Cancelled();
          this.applyEvent(ev, i, segs);
        }
      } catch (e) {
        if (token !== core.runId || (e as Error).name === "AbortError") throw new Cancelled();
        throw e;
      }
      ex = { ...core.state.explanations[i], complete: true };
      core.set({ explanations: { ...core.state.explanations, [i]: ex } });
      setStep("generate", { state: "done", detail: core.t.segmentsDone(ex.segments.length, !!ready) });
    }
    await core.wait(quick ? 100 : 250, token);

    // 4. Narrate, and meanwhile prepare the next slide.
    core.set({ phase: "narrate" });
    this.prefetch.start(i + 1);
    core.set({ activity: core.activityForPhase() });
    const narrated = ex.segments.filter((s) => s.kind !== "further");
    const say = async (segments: Segment[]) => {
      if (!segments.length) return;
      const r = await core.speak(segments, "lesson");
      if (r === "cancelled" || token !== core.runId) throw new Cancelled();
      await core.checkpoint(token);
    };
    // The question may come in the middle: she waits there, then goes on with the rest.
    const asked = ex.checkQuestion ? narrated.findIndex((s) => s.kind === "question") + 1 : 0;
    // Taught again: the question is asked again too.
    narrated.forEach((s) => core.postedChecks.delete(s.id));
    await say(asked ? narrated.slice(0, asked) : narrated);

    // 5. Wait for student participation after a check question
    if (ex.checkQuestion) {
      const total = (ex.checkQuestion.wait ?? core.state.settings.waitSeconds) * 1000;
      core.set({ phase: "wait", activity: core.t.waitingResponses, waitCountdown: total / 1000, waitTotal: total / 1000 });
      // Answered: no need to wait any longer. A hint or a follow-up question gets its own time.
      const open = () => core.state.openCheck && `${core.state.openCheck.text}|${core.state.openCheck.hinted}`;
      let now = open();
      await core.wait(now ? total : 0, token, (rem) => {
        const is = open();
        const left = !is ? 0 : is !== now ? total : rem;
        now = is;
        core.set({ waitCountdown: Math.max(0, left / 1000) });
        return left;
      });
      core.set({ waitCountdown: null });
      // Nobody (or nobody right) answered the teacher's own question: she tells them before going on.
      const key = core.state.openCheck?.key;
      core.set({ openCheck: null });
      if (key) {
        core.set({ phase: "narrate", activity: core.t.givingFeedback });
        await say([{ id: uid("seg"), kind: "recap", text: [vary(P.noAnswer), P.correctAnswer(answerLabel(key)), key.why && ensurePeriod(key.why)].filter(Boolean).join(" "), sources: [{ kind: "slide", slide: i, part: "content" }] }]);
      }
      const rest = asked ? narrated.slice(asked) : [];
      if (rest.length) {
        core.set({ phase: "narrate" });
        core.set({ activity: core.activityForPhase() });
        await say(rest);
      }
    }

    // 6. Decide whether more explanation is needed
    core.set({ phase: "decide", openCheck: null });
    core.set({ activity: core.activityForPhase() });
    await core.wait(500, token);
    const engaged = core.state.feed.some((f) => f.slide === i && f.kind === "student");
    const recap = !slide.isTitleSlide && (core.needsRecap.has(i) || core.state.settings.difficulty === "beginner");
    if (recap) {
      core.decision(
        core.needsRecap.has(i)
          ? core.t.recapUnsure(i + 1)
          : core.t.recapBeginner(i + 1),
      );
      const rec: Segment = {
        id: uid("seg"),
        kind: "recap",
        text: `${P.recap(slide.title.replace(/[?.!]$/, ""))} ${slide.bullets.map((b) => b.replace(/[.]$/, "")).join("; ")}.`,
        sources: [{ kind: "slide", slide: i, part: "content" }],
      };
      core.set({ explanations: { ...core.state.explanations, [i]: { ...core.state.explanations[i], segments: [...core.state.explanations[i].segments, rec] } } });
      core.set({ phase: "narrate", activity: core.t.recapping });
      const rr = await core.speak([rec], "lesson");
      if (rr === "cancelled" || token !== core.runId) throw new Cancelled();
      await core.checkpoint(token);
    }

    // 7. Advance
    core.set({ completedSlides: Array.from(new Set([...core.state.completedSlides, i])) });
    if (i < core.slides.length - 1) {
      if (!recap && !slide.isTitleSlide) {
        core.decision(engaged ? core.t.movedOnAnswered(i + 1) : core.t.movedOnNone(i + 1));
      }
      core.set({ activity: P.moving(i + 2) });
      await core.wait(900, token);
    }
  }

  /** "Spanish", "beginner level" or "Spanish at beginner level": what changed since `old`. */
  private describeChange(old: NonNullable<Explanation["settings"]>) {
    const now = this.core.explanationSettings();
    const lang = old.language !== now.language ? LANGUAGE_LABELS[now.language].label : "";
    const t = this.core.t;
    const level = old.difficulty !== now.difficulty ? t.level(now.difficulty) : "";
    return lang && level ? t.langAtLevel(lang, level) : lang || level || t.currentSettings;
  }

  /** Applies a streamed model event to the slide's explanation. `main` is false for Explain Further. */
  private applyEvent(ev: ModelEvent, slideIdx: number, segs: Segment[], main = true) {
    const core = this.core;
    const ex = core.state.explanations[slideIdx] ?? { slide: slideIdx, segments: [], streamedChars: 0, complete: true, generatedAt: Date.now() };
    if (ev.type === "segment") {
      segs.push({ ...ev.segment });
      core.set({ explanations: { ...core.state.explanations, [slideIdx]: { ...ex, segments: [...ex.segments, { ...ev.segment }] } } });
    } else if (ev.type === "delta") {
      const local = segs.find((s) => s.id === ev.segmentId);
      if (local) local.text += ev.text;
      core.set({
        explanations: {
          ...core.state.explanations,
          [slideIdx]: { ...ex, streamedChars: ex.streamedChars + ev.text.length, segments: ex.segments.map((s) => (s.id === ev.segmentId ? { ...s, text: s.text + ev.text } : s)) },
        },
      });
    } else if (ev.type === "check") {
      core.set({ explanations: { ...core.state.explanations, [slideIdx]: { ...ex, checkQuestion: { text: ev.text, reference: ev.reference } } } });
    } else if (ev.type === "engine" && main && !segs.some((sg) => sg.text.trim())) {
      // Only a fallback for the whole explanation changes its author (not one for Explain Further).
      core.set({ explanations: { ...core.state.explanations, [slideIdx]: { ...ex, by: { label: ev.label, simulated: ev.simulated } } } });
    }
  }

  // ---------------------------------------------------------------- coordinator narrations
  /**
   * Repeats the current slide's explanation. If the language or difficulty changed since it was
   * written, the slide is taught again with the new settings instead (`reteach` restarts the
   * lesson loop on this slide). `resume` continues a paused lesson.
   */
  repeatExplanation(hooks: { reteach: () => void; resume: () => void }) {
    const core = this.core;
    const ex = core.state.explanations[core.state.slideIndex];
    if (!ex?.complete) return;
    if (!core.hasCurrentExplanation(core.state.slideIndex)) {
      core.decision(core.t.settingsChanged(core.state.slideIndex + 1));
      hooks.reteach();
      return;
    }
    if (core.narrator.activeTag === "lesson" && core.state.narration.segmentIds[0] === ex.segments[0]?.id) {
      core.narrator.seek(0, 0);
      if (core.state.paused || core.state.resumeCountdown !== null || core.narrator.activeState !== "playing") hooks.resume();
      core.set({ activity: core.t.repeatingFromStart });
      return;
    }
    const main = ex.segments.filter((s) => s.kind !== "further");
    core.set({ paused: false, resumeCountdown: null });
    void this.side(main, "repeat", core.t.repeatingSlide);
  }

  async explainFurther() {
    const core = this.core;
    if (!core.retriever || !core.ready) return;
    const slide = core.slides[core.state.slideIndex];
    if (!slide || !core.state.explanations[core.state.slideIndex]?.complete || core.sideBusy > 0) return;
    core.sideBusy++;
    core.narrator.pause();
    core.set({ activity: core.t.searchingMore, paused: false, resumeCountdown: null });
    const ctrl = new AbortController();
    const slideIdx = core.state.slideIndex;
    const startRun = core.runId;
    const segments: Segment[] = [];
    try {
      const retrieved = core.retriever.search([slide.title, ...slide.bullets].join(" "), 4);
      const alreadySaid = (core.state.explanations[slideIdx]?.segments ?? []).map((sg) => sg.text).join(" ");
      const furtherCtx = {
        slide,
        slides: core.slides,
        difficulty: core.state.settings.difficulty,
        alreadySaid,
        retrieved,
        retriever: core.retriever,
        language: core.state.settings.language,
        used: core.used,
      };
      for await (const ev of core.model.explainFurther(furtherCtx, ctrl.signal)) {
        if (startRun !== core.runId) throw new Cancelled();
        this.applyEvent(ev, slideIdx, segments, false);
      }
    } catch {
      core.sideBusy--;
      core.set({});
      return;
    }
    core.sideBusy--;
    void this.side(segments, "further", core.t.explainingFurther);
  }

  /** Narration requested by the coordinator on top of the lesson; the lesson continues afterwards. */
  private async side(segments: Segment[], tag: string, activity: string) {
    const core = this.core;
    if (!segments.length) return;
    core.sideBusy++;
    core.set({ activity });
    const r = await core.speak(segments, tag);
    core.sideBusy = Math.max(0, core.sideBusy - 1);
    if (r !== "done") return;
    if (core.narrator.activeState === "suspended" && !core.state.paused && !core.state.answering && core.state.resumeCountdown === null) {
      core.narrator.resume();
    }
    core.set({ activity: core.activityForPhase() });
  }
}
