// The teaching model: turns slide context plus retrieved textbook passages into instructor
// output, emitted as a stream of events. `SimulatedTeachingModel` is a deterministic,
// rule-based stand-in for an LLM. It composes explanations extractively from the slide and
// the passages the retriever actually returned, and it never cites a page it did not
// retrieve. To use a real LLM, implement `TeachingModel` (e.g. an API route that streams
// tokens) and emit the same events.
import type { Difficulty, Language, Segment, Slide, SourceRef } from "@/lib/types";
import { ensurePeriod, lowerFirst, uid } from "@/lib/utils";
import { isSupported, tokenize, type RetrievedPassage, type Retriever, type ScoredSentence } from "@/lib/rag/retriever";
import { PHRASES } from "./phrases";

export type ModelEvent =
  | { type: "segment"; segment: Segment } // segment metadata, text arrives via deltas
  | { type: "delta"; segmentId: string; text: string }
  | { type: "check"; text: string; reference?: { sentence: string; page: number; heading: string } }
  /** Emitted when a student's reply to a check question has been compared with the textbook. */
  | { type: "assessment"; verdict: "good" | "partial" | "miss" }
  /** Emitted by a fallback wrapper when another model takes over this response. */
  | { type: "engine"; label: string; simulated: boolean };

export interface SlideContext {
  slide: Slide;
  slides: Slide[];
  retrieved: RetrievedPassage[];
  retriever: Retriever;
  textbookName: string;
  language: Language;
  difficulty: Difficulty;
  /** Sentences already used earlier in the lesson, to avoid repeating them. */
  used: Set<string>;
}

export interface QuestionContext {
  question: string;
  slide: Slide;
  slides: Slide[];
  retriever: Retriever;
  language: Language;
  previousQuestion?: string;
  /** Textbook sentences already quoted in recent answers; avoided so follow-ups get new information. */
  recentlyQuoted?: Set<string>;
  /** Recent student questions and instructor answers, oldest first (used by LLM models). */
  history?: { question: string; answer: string }[];
  openCheck?: { text: string; reference?: { sentence: string; page: number; heading: string } };
  offerResume: boolean;
  /** "chat": one-on-one conversation with the study companion, not a question during a lesson. */
  mode?: "lesson" | "chat";
}

export interface FurtherContext {
  slide: Slide;
  slides?: Slide[];
  difficulty?: Difficulty;
  /** What the instructor has already said about this slide (used by LLM models). */
  alreadySaid?: string;
  retrieved: RetrievedPassage[];
  retriever: Retriever;
  language: Language;
  used: Set<string>;
}

export interface TeachingModel {
  readonly id: string;
  readonly label: string;
  readonly simulated: boolean;
  explainSlide(ctx: SlideContext, signal: AbortSignal): AsyncGenerator<ModelEvent>;
  answer(ctx: QuestionContext, signal: AbortSignal): AsyncGenerator<ModelEvent>;
  explainFurther(ctx: FurtherContext, signal: AbortSignal): AsyncGenerator<ModelEvent>;
}

// ---------------------------------------------------------------------------

const QUESTION_START = /^(what|why|how|where|when|which|who|whom|whose|is|are|does|do|did|can|could|would|will|should|was|were|explain|wait|so|but|isn't|aren't|doesn't)\b/i;
const QUESTION_VI = /(^|\s)(tại sao|vì sao|sao|là gì|gì|nào|thế nào|bao nhiêu|ở đâu|khi nào|có phải|có không|được không|hả|à)(\s|$)|^(giải thích|cho (em|mình|tôi) hỏi|hãy|khoan)\b/i;

/** Small talk the chat companion answers without the textbook. */
export function smallTalk(text: string): "greeting" | "thanks" | "who" | null {
  const t = text.trim().toLowerCase();
  if (/(who|what) are you|bạn là ai|cậu là ai|mày là ai|bạn là gì|giới thiệu (về )?bản thân/.test(t)) return "who";
  if (t.split(/\s+/).length > 7) return null;
  if (/\b(thank|thanks|thx)\b|cảm ơn|cám ơn|tks/.test(t)) return "thanks";
  if (/^(hi|hello|hey|yo|good (morning|afternoon|evening)|xin chào|chào|hế lô|alo|hi there)\b/.test(t)) return "greeting";
  return null;
}

export function looksLikeQuestion(text: string): boolean {
  const t = text.trim().replace(/\s*(ạ|vậy|nhỉ|nhé)\s*$/i, "");
  return text.trim().endsWith("?") || QUESTION_START.test(t) || QUESTION_VI.test(t);
}

const isQuestionSentence = (s: string) => s.includes("?") || /^\(?\d+[).]\s/.test(s);
const isExample = (s: string) => /^(example|analogy|for example|comparison)\b/i.test(s);
const plain = (s: string) => !isQuestionSentence(s) && !isExample(s) && !/^review questions/i.test(s);

const slideRef = (slide: number, part: "content" | "notes" = "content"): SourceRef => ({ kind: "slide", slide, part });
const bookRef = (s: ScoredSentence): SourceRef => ({ kind: "textbook", page: s.page, heading: s.heading, snippet: s.sentence, score: s.score });

function quote(s: string): string {
  return `"${ensurePeriod(s)}"`;
}

function looksLikeStatement(bullet: string): boolean {
  // A bullet reads as a sentence only if it has a verb; long noun phrases ("Carbon fixation by
  // the enzyme RuBisCO") are introduced as topics instead.
  return /\b(is|are|was|were|has|have|can|will|take|takes|convert|converts|make|makes|absorb|absorbs|reflect|reflects|produce|produces|provide|provides|remove|removes|set|sets|drive|drives|reduce|reduces|use|uses|need|needs|cause|causes|occur|occurs|release|releases|store|stores|depend|depends|contain|contains|control|controls|form|forms|help|helps|allow|allows|require|requires|increase|increases|decrease|decreases)\b/i.test(bullet);
}

const VERB_START = /^(takes?|provides?|produces?|removes?|makes?|converts?|absorbs?|occurs?|uses?|requires?|happens?|helps?|allows?|contains?|releases?|stores?|depends?|drives?|creates?|forms?|controls?|supports?)\b/i;

/** Words capitalised mid-sentence anywhere in the deck (e.g. "Calvin"), kept capitalised in prose. */
export function properWords(slides: Slide[]): Set<string> {
  const out = new Set<string>();
  for (const s of slides) {
    for (const line of [...s.bullets, s.notes]) {
      line.split(/\s+/).slice(1).forEach((w) => {
        const clean = w.replace(/[^A-Za-z]/g, "");
        if (/^[A-Z][a-z]+$/.test(clean)) out.add(clean);
      });
    }
  }
  return out;
}

/** Turns a Title Case slide title into prose case, keeping acronyms and proper nouns. */
export function prose(title: string, proper: Set<string>): string {
  return title
    .replace(/[?.!:]$/, "")
    .split(/\s+/)
    .map((w) =>
      w
        .split("-")
        .map((part) => (proper.has(part) || /^[A-Z0-9]{2,}$/.test(part) || /[a-z][A-Z]/.test(part) ? part : part.toLowerCase()))
        .join("-"),
    )
    .join(" ");
}

/** The thing a slide is about, used as the subject for verb-first bullets ("Takes place in..."). */
function slideSubject(title: string, proper: Set<string>): string {
  const t = prose(title, proper)
    .replace(/^(why|what is|what are|how does|how do|inside|introducing|introduction to)\s+/i, "")
    .replace(/\s+(matters|explained|overview|basics)$/i, "");
  return /^(the|a|an)\s/i.test(t) || !/s$/.test(t.split(" ").pop() ?? "") || /(is|us|ss)$/.test(t) || t.split(" ").length === 1 ? t : `the ${t}`;
}

export function bulletAsSentence(bullet: string, slide: Slide, proper: Set<string>): string {
  if (VERB_START.test(bullet)) {
    const subj = slideSubject(slide.title, proper);
    const plural = /s$/.test(subj.split(" ").pop() ?? "") && !/(ss|is|us)$/.test(subj);
    const verb = bullet.replace(VERB_START, (v) => {
      const base = v.toLowerCase();
      if (plural) return base.replace(/(?<!s)s$/, "");
      return base.endsWith("s") ? base : `${base}s`;
    });
    return ensurePeriod(`${subj} ${verb}`);
  }
  return ensurePeriod(lowerFirst(bullet));
}

function linkToSlide(P: (typeof PHRASES)[Language], slide: Slide, bullet: string, proper: Set<string>): string {
  if (looksLikeStatement(bullet) || VERB_START.test(bullet)) return ensurePeriod(P.fromSlide(slide.index + 1, bulletAsSentence(bullet, slide, proper)));
  return ensurePeriod(P.fromSlidePoint(slide.index + 1, prose(slide.title, proper), lowerFirst(bullet.replace(/[.]$/, ""))));
}

/** "What is RuBP?" -> "RuBP"; null for other question shapes. */
export function definitionSubject(question: string): string | null {
  const m = question
    .trim()
    .replace(/[?.!]+$/, "")
    .match(/^(?:what|who)(?:'s|\s+(?:is|are|was|were))\s+(?:a|an|the)?\s*(.+)$|^(?:define|what does)\s+(?:a|an|the)?\s*(.+?)(?:\s+mean)?$/i);
  // Vietnamese: "X là gì", "định nghĩa X".
  const vi = question
    .trim()
    .replace(/[?.!]+$/, "")
    .match(/^(?:cho (?:em|mình|tôi) hỏi\s+)?(.+?)\s+là\s+(?:gì|cái gì)(?:\s+(?:ạ|vậy|thế))?$|^định nghĩa\s+(.+)$/i);
  const subj = (m?.[1] ?? m?.[2] ?? vi?.[1] ?? vi?.[2])?.trim();
  return subj && subj.split(/\s+/).length <= 4 ? subj : null;
}

function definesSubject(sentence: string, subject: string): boolean {
  const esc = subject.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/s$/i, "s?");
  return new RegExp(`(^${esc}\\s*(:|is\\b|are\\b))|\\b(called|named|known as)\\s+(an?\\s+|the\\s+)?${esc}\\b`, "i").test(sentence);
}

/** Vietnamese definitions: "X là ...", "... gọi là X", "... được gọi là X". */
const defines = (sentence: string, subject: string) => definesSubject(sentence, subject) || definesSubjectVi(sentence, subject);

function definesSubjectVi(sentence: string, subject: string): boolean {
  const esc = subject.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^${esc}\\s+là\\s)|(gọi là|được gọi là)\\s+${esc}(?![\\p{L}])`, "iu").test(sentence);
}

function isFormula(bullet: string): boolean {
  return /->|→|=/.test(bullet) && /\d/.test(bullet);
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });

/** Emits a finished plan as a realistic token stream. */
async function* streamPlan(segments: Segment[], signal: AbortSignal, wordDelay = 14): AsyncGenerator<ModelEvent> {
  for (const seg of segments) {
    yield { type: "segment", segment: { ...seg, text: "" } };
    const words = seg.text.split(/(\s+)/);
    let buf = "";
    for (let i = 0; i < words.length; i++) {
      buf += words[i];
      if (i % 4 === 3 || i === words.length - 1) {
        yield { type: "delta", segmentId: seg.id, text: buf };
        buf = "";
        await sleep(wordDelay * 2 + Math.random() * wordDelay * 2, signal);
      }
    }
  }
}

function seg(kind: Segment["kind"], text: string, sources: SourceRef[], bulletIndex?: number): Segment {
  return { id: uid("seg"), kind, text: text.replace(/\s+/g, " ").trim(), sources, bulletIndex };
}

function noteSegment(slide: Slide, lang: Language): Segment | null {
  const P = PHRASES[lang];
  if (!slide.notes) return null;
  const parts: string[] = [];
  for (const raw of slide.notes.split(/(?<=\.)\s+/)) {
    const s = raw.trim();
    let m: RegExpMatchArray | null;
    if ((m = s.match(/^common misconception:\s*(.+)$/i))) parts.push(`${P.slideNoteWarn} ${lowerFirst(m[1])}`);
    else if ((m = s.match(/^(?:emphasi[sz]e|stress|make clear|explain|remind students)(?: that)?\s+(.+)$/i))) parts.push(`${P.slideNoteImportant} ${lowerFirst(m[1])}`);
    else if ((m = s.match(/^link (.+?) (?:to|with) ([^:]+):\s*(.+)$/i))) parts.push(`${P.slideNoteLink} ${m[1].toLowerCase()} & ${m[2].toLowerCase()}: ${lowerFirst(m[3])}`);
  }
  if (!parts.length) return null;
  return seg("note", parts.map(ensurePeriod).join(" "), [slideRef(slide.index, "notes")]);
}

export class SimulatedTeachingModel implements TeachingModel {
  readonly id = "simulated";
  readonly label = "Simulated instructor (rule-based, no LLM connected)";
  readonly simulated = true;

  async *explainSlide(ctx: SlideContext, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    const { slide, slides, retriever, language, difficulty, used } = ctx;
    const P = PHRASES[language];
    const segments: Segment[] = [];
    const topPages = Array.from(new Set(ctx.retrieved.map((r) => r.page))).slice(0, 3);
    const slideQuery = [slide.title, ...slide.bullets, slide.notes].join(" ");
    const proper = properWords(slides);

    // 1. Introduction
    if (slide.isTitleSlide && slide.index === 0) {
      segments.push(seg("intro", P.welcome(slide.title, slide.bullets[0] ?? "", ctx.textbookName), [slideRef(slide.index)]));
      const agenda = slides.slice(1, 6).map((s) => prose(s.title, properWords(slides)));
      if (agenda.length) segments.push(seg("intro", P.agenda(agenda), slides.slice(1, 6).map((s) => slideRef(s.index))));
      const overview = retriever.bestSentences(slideQuery, { pages: topPages, exclude: used, filter: plain, k: 1 })[0];
      if (isSupported(overview, 2, 0.6)) {
        used.add(overview.sentence);
        segments.push(seg("concept", `${P.textbookSays(overview.page)} ${quote(overview.sentence)}`, [bookRef(overview)]));
      }
      yield* streamPlan(segments, signal);
      return;
    }
    const prev = slides[slide.index - 1];
    const intro = /\b(summary|recap|review|conclusion)\b/i.test(slide.title)
      ? P.summaryIntro
      : slide.title.trim().endsWith("?")
      ? P.transitionQ(slide.title.trim())
      : !prev || prev.isTitleSlide
        ? P.begin(prose(slide.title, proper))
        : P.transition(prose(prev.title, proper), prose(slide.title, proper));
    segments.push(seg("intro", intro, [slideRef(slide.index)]));

    // 2. Concepts: elaborate the key bullets with textbook support
    const maxBullets = difficulty === "beginner" ? 3 : 4;
    const perBullet = difficulty === "advanced" ? 2 : 1;
    slide.bullets.slice(0, maxBullets).forEach((bullet, i) => {
      const ord = P.ordinals[Math.min(i, P.ordinals.length - 1)];
      const lead = isFormula(bullet)
        ? `${ord} ${bullet}.`
        : looksLikeStatement(bullet)
          ? `${ord} ${bulletAsSentence(bullet, slide, proper)}`
          : P.nounLead(ord, bullet);
      const support = retriever
        .bestSentences(`${bullet} ${bullet} ${slide.title}`, { pages: topPages.length ? topPages : undefined, exclude: used, filter: plain, k: perBullet })
        .filter((s) => isSupported(s, 2, 0.5))
        .filter((s, _i, arr) => s.page === arr[0].page); // one page per citation phrase
      support.forEach((s) => used.add(s.sentence));
      const text = support.length
        ? `${lead} ${P.textbookSays(support[0].page)} ${support.map((s) => quote(s.sentence)).join(" ")}`
        : lead;
      segments.push(seg("concept", text, [slideRef(slide.index), ...support.map(bookRef)], i));
    });

    // 3. Speaker-note guidance (misconceptions, emphasis)
    const note = noteSegment(slide, language);
    if (note) segments.push(note);

    // 4. Example or analogy from the textbook, when one exists on a retrieved page
    const exFilter = (s: string) => isExample(s) && (difficulty !== "advanced" || !/^analogy/i.test(s));
    const example = retriever.bestSentences(slideQuery, { pages: topPages.slice(0, 2), exclude: used, filter: exFilter, k: 1 })[0];
    if (example && (difficulty !== "advanced" || isSupported(example, 1, 0.3))) {
      used.add(example.sentence);
      let body = example.sentence.replace(/^(example|analogy|comparison):\s*/i, "");
      // Examples often continue in the next sentence of the same paragraph.
      const follow = retriever.nextSentence(example.page, example.sentence);
      if (follow && !isExample(follow) && !isQuestionSentence(follow) && body.split(" ").length < 22) {
        used.add(follow);
        body = `${body} ${follow}`;
      }
      segments.push(seg("example", `${P.example} ${P.examplePage(example.page)} ${quote(body.charAt(0).toUpperCase() + body.slice(1))}`, [bookRef(example)]));
    }

    // 5. Check-for-understanding question: prefer a matching review question from the textbook
    // Accept a review question only if its answer lives on a page retrieved for this slide.
    const candidates = retriever
      .bestSentences(`${slide.title} ${slide.bullets.join(" ")} ${slide.notes}`, { all: true, exclude: used, filter: (s) => /^\(?\d+[).]\s/.test(s), k: 4 })
      .filter((s) => isSupported(s, 1, 0.3));
    let check: { text: string; reference?: { sentence: string; page: number; heading: string } } | null = null;
    let checkSources: SourceRef[] = [];
    for (const cand of candidates) {
      const q = cand.sentence.replace(/^\(?\d+[).]\s*/, "");
      const ref = retriever.bestSentences(q, { filter: plain, k: 1 }).filter((s) => isSupported(s, 2, 0.4))[0];
      // The reference must cover a good share of the question, not just a couple of common words.
      if (!ref || !topPages.includes(ref.page) || ref.matched.length / Math.max(1, new Set(tokenize(q)).size) < 0.4) continue;
      used.add(cand.sentence);
      check = { text: q, reference: { sentence: ref.sentence, page: ref.page, heading: ref.heading } };
      checkSources = [bookRef(cand)];
      break;
    }
    if (!check) {
      const b = slide.bullets.find((x) => looksLikeStatement(x) && !isFormula(x)) ?? slide.bullets[0] ?? slide.title;
      const ref = retriever.bestSentences(`${b} ${slide.title}`, { pages: topPages.length ? topPages : undefined, filter: plain, k: 1 }).filter((s) => isSupported(s, 2, 0.4))[0];
      check = { text: P.checkFallback(bulletAsSentence(b, slide, proper)), reference: ref ? { sentence: ref.sentence, page: ref.page, heading: ref.heading } : undefined };
      checkSources = [slideRef(slide.index)];
    }
    segments.push(seg("question", `${P.checkIntro} ${check.text}`, checkSources));

    yield* streamPlan(segments, signal);
    yield { type: "check", ...check };
  }

  async *answer(ctx: QuestionContext, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    const P = PHRASES[ctx.language];
    const { retriever, slide } = ctx;
    const segments: Segment[] = [];

    // Student responding to the instructor's check question rather than asking one.
    if (ctx.openCheck && !looksLikeQuestion(ctx.question)) {
      const ref = ctx.openCheck.reference;
      if (!ref) {
        segments.push(seg("recap", `${P.answerNoRef} ${P.resumeOffer}`, [slideRef(slide.index)]));
      } else {
        const studentTerms = new Set(tokenize(ctx.question, true));
        const refTerms = new Set(tokenize(ref.sentence));
        const hit = [...studentTerms].filter((t) => refTerms.has(t)).length;
        const ratio = hit / Math.max(1, Math.min(studentTerms.size, 4));
        const level = ratio >= 0.75 ? "good" : ratio >= 0.25 ? "partial" : "miss";
        yield { type: "assessment", verdict: level };
        const verdict = level === "good" ? P.answerGood : level === "partial" ? P.answerPartial : P.answerMiss;
        const src: SourceRef = { kind: "textbook", page: ref.page, heading: ref.heading, snippet: ref.sentence, score: ratio };
        segments.push(seg("recap", `${verdict} ${P.textbookSays(ref.page)} ${quote(ref.sentence)}`, [src]));
        if (ctx.offerResume) segments.push(seg("closing", P.resumeOffer, []));
      }
      yield* streamPlan(segments, signal, 16);
      return;
    }

    // Chat mode: greetings, thanks and "who are you" are answered without the textbook.
    if (ctx.mode === "chat") {
      const topic = lowerFirst(ctx.slides[0]?.title ?? "") || "the lesson";
      const small = smallTalk(ctx.question);
      if (small) {
        const text = small === "greeting" ? P.chatGreeting(topic) : small === "thanks" ? P.chatThanks : P.chatWhoAmI(topic);
        yield* streamPlan([seg("concept", text, [])], signal, 16);
        return;
      }
    }

    // Follow-ups such as "why is that?" inherit the previous question's topic. A question that
    // names something new ("what is RuBP?") stands on its own, however short it is.
    const own = tokenize(ctx.question);
    const prevTerms = new Set(ctx.previousQuestion ? tokenize(ctx.previousQuestion) : []);
    const isFollowUp =
      !!ctx.previousQuestion && (/\b(it|that|this|they|those|them|its|their)\b/i.test(ctx.question) || own.length === 0 || own.every((t) => prevTerms.has(t)));
    const query = isFollowUp ? `${ctx.question} ${ctx.previousQuestion}` : ctx.question;
    const minTerms = own.length < 3 ? 1 : 2;
    const subject = definitionSubject(ctx.question);
    const ranked = retriever
      .bestSentences(query, { filter: plain, k: 8 })
      .filter((s) => isSupported(s, minTerms, 0.55, true))
      // For "what is X?", a sentence that defines X ("... called X", "X: ...", "X is ...") answers best,
      // even when X is the lesson's topic and so appears everywhere (low keyword weight).
      .concat(subject ? retriever.bestSentences(subject, { filter: plain, all: true, k: 80 }).filter((s) => defines(s.sentence, subject)) : [])
      .filter((s, i, all) => all.findIndex((x) => x.sentence === s.sentence) === i)
      .map((s) => ({ ...s, score: s.score + (subject && defines(s.sentence, subject) ? 1.5 : 0) }))
      .sort((a, b) => b.score - a.score);
    // Prefer sentences the class hasn't just heard; repeat one only if nothing else is relevant.
    const fresh = ranked.filter((s) => !ctx.recentlyQuoted?.has(s.sentence));
    const hits = (fresh.length ? fresh : ranked).slice(0, 3);

    // Relate the answer to the slides: current slide first, then the rest of the deck.
    const qTerms = new Set(tokenize(query, true));
    const ordered = [slide, ...ctx.slides.filter((s) => s.index !== slide.index)];
    let bestBullet: { slide: Slide; bullet: string; score: number } | null = null;
    for (const s of ordered) {
      for (const b of s.bullets) {
        // A bullet is read in the context of its slide title ("Carbon fixation by RuBisCO" on "The Calvin Cycle").
        const own = new Set(tokenize(b));
        const titleHits = [...new Set(tokenize(s.title))].filter((t) => qTerms.has(t) && !own.has(t)).length;
        const score = [...own].filter((t) => qTerms.has(t)).length + titleHits * 0.75 + (s.index === slide.index ? 0.5 : 0);
        if (score >= 1.5 && (!bestBullet || score > bestBullet.score)) bestBullet = { slide: s, bullet: b, score };
      }
    }

    const opener = P.goodQuestion[Math.floor(Math.random() * P.goodQuestion.length)];
    if (hits.length) {
      const main = hits[0];
      const extra = hits.slice(1).find((h) => h.page === main.page && h.score > main.score * 0.6);
      const quoted = [main, extra].filter(Boolean) as ScoredSentence[];
      segments.push(seg("concept", `${opener} ${P.textbookSays(main.page)} ${quoted.map((h) => quote(h.sentence)).join(" ")}`, quoted.map(bookRef)));
      if (bestBullet) {
        segments.push(seg("recap", linkToSlide(P, bestBullet.slide, bestBullet.bullet, properWords(ctx.slides)), [slideRef(bestBullet.slide.index)]));
      }
      const note = noteSegment(slide, ctx.language);
      if (note && /misconception/i.test(slide.notes) && tokenize(slide.notes).some((t) => qTerms.has(t))) segments.push(note);
    } else {
      segments.push(seg("concept", ctx.mode === "chat" ? P.chatNotCovered : P.notCovered, []));
      if (bestBullet) segments.push(seg("recap", linkToSlide(P, bestBullet.slide, bestBullet.bullet, properWords(ctx.slides)), [slideRef(bestBullet.slide.index)]));
    }
    if (ctx.offerResume) segments.push(seg("closing", P.resumeOffer, []));
    yield* streamPlan(segments, signal, 16);
  }

  async *explainFurther(ctx: FurtherContext, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    const P = PHRASES[ctx.language];
    const { slide, retriever, used } = ctx;
    const pages = Array.from(new Set(ctx.retrieved.map((r) => r.page))).slice(0, 2);
    const query = [slide.title, ...slide.bullets].join(" ");
    const more = retriever
      .bestSentences(query, { pages: pages.length ? pages : undefined, exclude: used, filter: (s) => !isQuestionSentence(s), k: 3 })
      .filter((s) => isSupported(s, 1, 0.3))
      .filter((s, _i, arr) => s.page === arr[0].page);
    let segments: Segment[];
    if (!more.length) {
      segments = [seg("further", P.noFurther, [])];
    } else {
      more.forEach((s) => used.add(s.sentence));
      const byPage = more[0].page;
      segments = [
        seg("further", `${P.furtherIntro} ${P.textbookSays(byPage)} ${more.map((s) => quote(s.sentence.replace(/^(example|analogy|comparison):\s*/i, ""))).join(" ")}`, more.map(bookRef)),
      ];
    }
    yield* streamPlan(segments, signal);
  }
}
