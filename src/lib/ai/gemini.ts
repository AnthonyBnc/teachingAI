// Browser-side TeachingModel backed by the /api/ai route (Gemini). Retrieval stays in the browser:
// each call sends the passages the retriever found, and citations in the reply are checked
// against exactly those passages.
import type { Slide } from "@/lib/types";
import { pictureData } from "@/lib/materials/picture";
import type { RetrievedPassage } from "@/lib/rag/retriever";
import { gradeByKey } from "./check";
import { keyFeedback } from "./model";
import type { FurtherContext, ModelEvent, QuestionContext, SlideContext, TeachingModel } from "./model";
import { SegmentStreamParser, type AiRequest, type PassageRef, type SlideBrief } from "./protocol";

const brief = (s: Slide): SlideBrief => ({ number: s.index + 1, title: s.title, bullets: s.bullets, notes: s.notes, isTitleSlide: s.isTitleSlide });

/** The slide's picture, for Gemini to look at. Without it she simply doesn't mention it. */
async function pictureOf(s: Slide) {
  if (!s.visual?.image) return {};
  try {
    return { picture: await pictureData(s.visual.image) };
  } catch {
    return {};
  }
}

/** Merges overlapping retrieved windows into one passage per page, best pages first. */
export function toPassages(retrieved: RetrievedPassage[], max = 5): PassageRef[] {
  const byPage = new Map<number, { heading: string; sentences: string[]; score: number }>();
  for (const r of retrieved) {
    const cur = byPage.get(r.page) ?? { heading: r.heading, sentences: [], score: 0 };
    for (const s of r.sentences) if (!cur.sentences.includes(s)) cur.sentences.push(s);
    cur.score = Math.max(cur.score, r.score);
    byPage.set(r.page, cur);
  }
  return [...byPage.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, max)
    .map(([page, v]) => ({ page, heading: v.heading, text: v.sentences.join(" ") }));
}

export class GeminiTeachingModel implements TeachingModel {
  readonly id = "gemini";
  readonly simulated = false;
  readonly label: string;

  constructor(readonly modelName: string) {
    this.label = `Gemini (${modelName})`;
  }

  private async *call(req: AiRequest, signal: AbortSignal, slideCount: number): AsyncGenerator<ModelEvent> {
    const res = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req), signal });
    if (!res.ok || !res.body) {
      const msg = await res
        .json()
        .then((j: { error?: string }) => j.error)
        .catch(() => undefined);
      throw new Error(msg ?? `AI request failed (${res.status})`);
    }
    const parser = new SegmentStreamParser(req.passages, slideCount, !!req.picture);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let spoke = false;
    const track = (events: ModelEvent[]) => {
      for (const ev of events) if (ev.type === "delta" && ev.text.trim()) spoke = true;
      return events;
    };
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        yield* track(parser.push(decoder.decode(value, { stream: true })));
      }
      yield* track(parser.push(decoder.decode()));
      yield* track(parser.end());
    } finally {
      reader.releaseLock();
    }
    // An empty reply (e.g. blocked or cut off) must not count as an answer: let the fallback take over.
    if (!spoke) throw new Error("Gemini returned an empty reply");
  }

  async *explainSlide(ctx: SlideContext, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    const req: AiRequest = {
      task: "explain",
      language: ctx.language,
      difficulty: ctx.difficulty,
      textbookName: ctx.textbookName,
      outline: ctx.slides.map((s) => s.title),
      slide: brief(ctx.slide),
      previousTitle: ctx.slides[ctx.slide.index - 1]?.title,
      passages: toPassages(ctx.retrieved),
      ...(await pictureOf(ctx.slide)),
    };
    // Track the question segment so it can be registered as the slide's check question.
    let questionId: string | null = null;
    let questionText = "";
    for await (const ev of this.call(req, signal, ctx.slides.length)) {
      if (ev.type === "segment") questionId = ev.segment.kind === "question" ? ev.segment.id : questionId;
      if (ev.type === "delta" && ev.segmentId === questionId) questionText += ev.text;
      yield ev;
    }
    if (questionText.trim()) yield { type: "check", text: questionText.trim() };
  }

  async *answer(ctx: QuestionContext, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    // A clear reply to a question the teacher wrote is marked against their answer, without a request.
    const check = ctx.openCheck;
    const verdict = check?.key ? gradeByKey(ctx.question, check.key) : null;
    if (verdict) {
      yield* keyFeedback(ctx, verdict, signal);
      return;
    }
    const retrieved = [...ctx.retriever.search(ctx.question, 4)];
    if (ctx.previousQuestion) retrieved.push(...ctx.retriever.search(`${ctx.question} ${ctx.previousQuestion}`, 3));
    const req: AiRequest = {
      task: "answer",
      language: ctx.language,
      outline: ctx.slides.map((s) => s.title),
      slide: brief(ctx.slide),
      passages: toPassages(retrieved, 5),
      question: ctx.question,
      history: ctx.history ?? [],
      openCheck: check?.text,
      openCheckKey: check?.key && { options: check.key.options, answer: check.key.answer, hint: check.hinted ? undefined : check.key.hint },
      offerResume: ctx.offerResume,
      mode: ctx.mode,
      // The study cat chats without a slide on show.
      ...(ctx.mode === "chat" ? {} : await pictureOf(ctx.slide)),
    };
    yield* this.call(req, signal, ctx.slides.length);
  }

  async *explainFurther(ctx: FurtherContext, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    const query = [ctx.slide.title, ...ctx.slide.bullets].join(" ");
    const req: AiRequest = {
      task: "further",
      language: ctx.language,
      difficulty: ctx.difficulty ?? "intermediate",
      outline: ctx.slides?.map((s) => s.title) ?? [ctx.slide.title],
      slide: brief(ctx.slide),
      passages: toPassages([...ctx.retrieved, ...ctx.retriever.search(query, 6)], 4),
      alreadySaid: ctx.alreadySaid ?? "",
      ...(await pictureOf(ctx.slide)),
    };
    yield* this.call(req, signal, ctx.slides?.length ?? ctx.slide.index + 1);
  }
}

/**
 * Uses the primary model and falls back to the secondary one if the primary fails before it
 * produced anything (bad key, quota, network). A failure mid-stream ends that response early.
 */
export class FallbackTeachingModel implements TeachingModel {
  constructor(
    readonly primary: TeachingModel,
    readonly secondary: TeachingModel,
    private onFallback: (reason: string, midStream: boolean) => void,
  ) {}

  get id() {
    return this.primary.id;
  }
  get label() {
    return this.primary.label;
  }
  get simulated() {
    return this.primary.simulated;
  }

  private async *guard(first: AsyncGenerator<ModelEvent>, second: () => AsyncGenerator<ModelEvent>, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    // A response counts as started once real text has been produced; headers alone don't count,
    // so an empty reply still falls back.
    let started = false;
    try {
      for await (const ev of first) {
        if (ev.type === "delta" && ev.text.trim()) started = true;
        yield ev;
      }
    } catch (e) {
      if (signal.aborted || (e as Error).name === "AbortError") throw e;
      const reason = (e as Error).message || "unknown error";
      this.onFallback(reason, started);
      if (!started) {
        yield { type: "engine", label: this.secondary.label, simulated: this.secondary.simulated };
        yield* second();
      }
    }
  }

  explainSlide(ctx: SlideContext, signal: AbortSignal) {
    return this.guard(this.primary.explainSlide(ctx, signal), () => this.secondary.explainSlide(ctx, signal), signal);
  }
  answer(ctx: QuestionContext, signal: AbortSignal) {
    return this.guard(this.primary.answer(ctx, signal), () => this.secondary.answer(ctx, signal), signal);
  }
  explainFurther(ctx: FurtherContext, signal: AbortSignal) {
    return this.guard(this.primary.explainFurther(ctx, signal), () => this.secondary.explainFurther(ctx, signal), signal);
  }
}

