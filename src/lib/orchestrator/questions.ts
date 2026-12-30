// Student questions and answers to check questions: pause the lesson -> retrieve -> stream the
// answer (spoken as it arrives) -> offer to resume. Questions are handled one at a time, in order.
import type { Segment } from "@/lib/types";
import { uid } from "@/lib/utils";
import { gradeByKey } from "@/lib/ai/check";
import { chatIntent, looksLikeQuestion } from "@/lib/ai/model";
import { PHRASES } from "@/lib/ai/phrases";
import type { LessonCore } from "./core";
import { dedupeSources, sleep } from "./state";

export class QuestionHandler {
  private queue: Promise<void> = Promise.resolve();
  private answerAbort: AbortController | null = null;
  private lastQuestion: string | undefined;
  /** Textbook sentences quoted in recent answers (most recent last), avoided in follow-ups. */
  private quoted: string[] = [];
  /** Last question received, to drop an accidental double send (e.g. Enter firing twice). */
  private lastAsked: { text: string; at: number } | null = null;

  constructor(private core: LessonCore) {}

  ask(text: string, author = "Student") {
    const q = text.trim();
    if (!q) return;
    const now = Date.now();
    if (this.lastAsked && this.lastAsked.text === q && now - this.lastAsked.at < 1500) return;
    this.lastAsked = { text: q, at: now };
    this.core.pushFeed({ kind: "student", slide: this.core.state.slideIndex, text: q, author });
    this.queue = this.queue.then(() => this.handle(q)).catch((e) => console.error(e));
  }

  /** Stops generating the answer in progress (narration is cancelled by the caller). */
  cancel() {
    this.answerAbort?.abort();
  }

  private async handle(question: string) {
    const core = this.core;
    if (!core.retriever || !core.ready) {
      core.pushFeed({ kind: "system", slide: core.state.slideIndex, text: core.t.needMaterials });
      return;
    }
    const startRun = core.runId;
    const slideIdx = core.state.slideIndex;
    const slide = core.slides[slideIdx];
    const chat = core.state.plan === "standard";
    const lessonActive = !chat && (core.state.running || core.narrator.activeState === "suspended");
    const openCheck = core.state.openCheck && core.state.openCheck.slide === slideIdx ? core.state.openCheck : null;
    // In chat, a quick action ("Tóm tắt", "Đố mình", ...) sent while a quiz is open is a new request, not the answer.
    const marked = !!openCheck?.key && gradeByKey(question, openCheck.key) !== null;
    const isQuestion = (!marked && looksLikeQuestion(question)) || !openCheck || (chat && chatIntent(question) !== null);

    // Basic plan (a lesson built in "Soạn bài"): students answer the teacher's questions, but don't
    // interrupt her with their own while she is teaching.
    if (core.state.lessonTier === "standard" && lessonActive && isQuestion) {
      core.pushFeed({ kind: "system", slide: slideIdx, text: "Gói cơ bản: học sinh đặt câu hỏi sau khi cô giảng xong bài (gói nâng cấp cho hỏi ngay khi cô đang giảng)." });
      return;
    }

    // 1. Pause current narration (the narrator keeps its exact position).
    core.narrator.pause();
    core.set({ answering: true, resumeCountdown: null, activity: chat ? core.t.thinking : isQuestion ? core.t.lookingUp : core.t.checkingAnswer });
    if (/don'?t (get|understand)|confus|lost|unclear|again|not sure/i.test(question)) core.needsRecap.add(slideIdx);

    // 2. Retrieve. Retrieval itself is instant; the simulated instructor keeps a short visible
    // pause so the step is perceptible, while a real model starts its request straight away.
    if (core.model.simulated) await sleep(650);
    if (startRun !== core.runId) return;

    // 3. Generate and stream the answer into the feed, speaking each sentence as soon as it is complete.
    const feedId = core.pushFeed({ kind: "answer", slide: slideIdx, text: "", streaming: true, sources: [] });
    this.answerAbort = new AbortController();
    const segments: Segment[] = [];
    let verdict: "good" | "partial" | "miss" | null = null;
    /** A quiz question the study cat asked in this answer; the next reply is checked against it. */
    let asked: { text: string; reference?: { sentence: string; page: number; heading: string } } | null = null;
    const voice = core.speakStreaming("answer");
    let announced = false;
    try {
      const stream = core.model.answer(
        {
          question,
          slide,
          slides: core.slides,
          retriever: core.retriever,
          language: core.state.settings.language,
          previousQuestion: this.lastQuestion,
          recentlyQuoted: new Set(this.quoted),
          history: this.recentExchanges(),
          // The simulated model needs to be told it is a check answer; an LLM decides for itself.
          openCheck: core.model.simulated ? (isQuestion ? undefined : (openCheck ?? undefined)) : (openCheck ?? undefined),
          offerResume: lessonActive,
          mode: chat ? "chat" : "lesson",
        },
        this.answerAbort.signal,
      );
      for await (const ev of stream) {
        if (startRun !== core.runId) {
          core.patchFeed(feedId, { streaming: false });
          return;
        }
        if (ev.type === "assessment") verdict = ev.verdict;
        if (ev.type === "check" && (chat || openCheck?.key?.followUp === ev.text)) asked = { text: ev.text, reference: ev.reference };
        if (ev.type === "segment") segments.push({ ...ev.segment });
        if (ev.type === "delta") {
          const sg = segments.find((s) => s.id === ev.segmentId);
          if (sg) sg.text += ev.text;
        }
        const all = segments.flatMap((s) => s.sources);
        core.patchFeed(feedId, { text: segments.map((s) => s.text).join(" "), sources: dedupeSources(all) });
        voice.sync(segments);
        if (voice.started && !announced) {
          announced = true;
          core.set({ activity: chat ? core.t.replying : verdict !== null || (core.model.simulated && !isQuestion) ? core.t.givingFeedback : core.t.answering });
        }
      }
    } catch {
      core.patchFeed(feedId, { streaming: false });
      if (voice.started) await voice.close();
      core.set({ answering: false });
      return;
    }
    if (!segments.some((sg) => sg.text.trim())) {
      const sorry: Segment = { id: uid("seg"), kind: "concept", text: chat ? PHRASES[core.state.settings.language].buddy.sorry : PHRASES[core.state.settings.language].sorry, sources: [] };
      segments.splice(0, segments.length, sorry);
      core.patchFeed(feedId, { text: sorry.text, sources: [] });
      voice.sync(segments);
    }
    core.patchFeed(feedId, { streaming: false });
    const wasCheckAnswer = verdict !== null || (core.model.simulated && !isQuestion);
    if (!wasCheckAnswer) this.lastQuestion = question;
    for (const sg of segments) for (const src of sg.sources) if (src.kind === "textbook") this.quoted.push(src.snippet);
    this.quoted = this.quoted.slice(-12);
    if (verdict === "miss" || verdict === "partial") core.needsRecap.add(slideIdx);
    else if (verdict === "good" && openCheck?.hinted) core.needsRecap.delete(slideIdx); // right on the second try
    // A first wrong answer got the teacher's hint: the question stays open for another try.
    const retry = !!openCheck?.key?.hint && !openCheck.hinted && (verdict === "miss" || verdict === "partial");
    if (retry) core.set({ openCheck: { ...openCheck, hinted: true } });
    else if (asked) core.set({ openCheck: { slide: slideIdx, ...asked } });
    else if (wasCheckAnswer || chat) core.set({ openCheck: null });

    // 4. Finish reading the answer aloud (it started while the answer was still streaming).
    core.set({ activity: chat ? core.t.replying : wasCheckAnswer ? core.t.givingFeedback : core.t.answering });
    const r = await voice.close();
    if (r === "cancelled" || startRun !== core.runId) {
      core.set({ answering: false });
      return;
    }

    // 5. Offer to resume the lesson.
    const stillActive = core.state.running || core.narrator.activeState === "suspended";
    core.set({ answering: false, resumeCountdown: stillActive ? 10 : null, activity: stillActive ? core.t.waitingFollowUp : chat ? core.t.readyToChat : core.t.readyForMore });
  }

  /** The last few student question / instructor answer pairs from the feed, oldest first. */
  private recentExchanges(limit = 3): { question: string; answer: string }[] {
    const out: { question: string; answer: string }[] = [];
    const feed = this.core.state.feed;
    for (let i = 0; i < feed.length; i++) {
      if (feed[i].kind !== "student") continue;
      const ans = feed.slice(i + 1).find((f) => f.kind === "answer" || f.kind === "student");
      if (ans?.kind === "answer" && !ans.streaming && ans.text) out.push({ question: feed[i].text, answer: ans.text });
    }
    return out.slice(-limit);
  }
}
