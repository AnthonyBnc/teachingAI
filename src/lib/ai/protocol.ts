// Wire protocol between the browser and the /api/ai route.
//
// The browser does retrieval (it holds the textbook index) and sends the relevant passages with
// each request. The server builds the prompt, calls the LLM and streams back plain text in a
// line-based segment format that the browser parses incrementally:
//
//   @@ concept | bullet: 2 | sources: slide 4, page 5
//   Spoken text for this segment, possibly over several lines.
//   @@ question | sources: slide 4
//   ...
//
// Citations are validated against the passages that were actually sent, so the model cannot
// introduce a page reference that retrieval did not provide.
import { PICTURE, type Difficulty, type Language, type SegmentKind, type SourceRef } from "@/lib/types";
import type { PictureData } from "@/lib/materials/picture";
import { uid } from "@/lib/utils";
import type { ModelEvent } from "./model";

export interface PassageRef {
  page: number;
  heading: string;
  text: string;
}

export interface SlideBrief {
  number: number; // 1-based
  title: string;
  bullets: string[];
  notes: string;
  isTitleSlide: boolean;
}

interface Common {
  language: Language;
  outline: string[]; // slide titles in order
  slide: SlideBrief;
  passages: PassageRef[];
  /** The picture on the current slide. */
  picture?: PictureData;
}

export type AiRequest =
  | (Common & { task: "explain"; difficulty: Difficulty; textbookName: string; previousTitle?: string })
  | (Common & {
      task: "answer";
      question: string;
      history: { question: string; answer: string }[];
      openCheck?: string;
      /** The teacher's answer to it, when they wrote the question; `hint` only while it is still to be given. */
      openCheckKey?: { options: string[]; answer: string; hint?: string };
      offerResume: boolean;
      /** "chat": one-on-one conversation with the study companion (Standard plan), no lesson running. */
      mode?: "lesson" | "chat";
    })
  | (Common & { task: "further"; difficulty: Difficulty; alreadySaid: string });

export interface AiStatus {
  configured: boolean;
  provider: "gemini";
  model: string;
}

const KINDS: SegmentKind[] = ["intro", "concept", "note", "example", "question", "recap", "further", "closing"];

/** Incremental parser for the segment stream. Emits the same events as the simulated model. */
export class SegmentStreamParser {
  private buf = "";
  private current: { id: string; hasText: boolean } | null = null;
  private pendingEmitted = 0; // chars of the unfinished last line already emitted
  private passagesByPage = new Map<number, PassageRef>();

  constructor(
    passages: PassageRef[],
    private slideCount: number,
    private hasPicture = false,
  ) {
    for (const p of passages) if (!this.passagesByPage.has(p.page)) this.passagesByPage.set(p.page, p);
  }

  push(chunk: string): ModelEvent[] {
    this.buf += chunk;
    const out: ModelEvent[] = [];
    let nl: number;
    while ((nl = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, nl).replace(/\r$/, "");
      this.buf = this.buf.slice(nl + 1);
      out.push(...this.completeLine(line));
      this.pendingEmitted = 0;
    }
    // Stream the unfinished line too, unless it might be a header ("@@ ...").
    // Trailing markdown characters are held back in case they are half of a "**" pair.
    const safeEnd = this.buf.replace(/[*_`]+$/, "").length;
    if (this.buf && !this.buf.trimStart().startsWith("@") && safeEnd > this.pendingEmitted) {
      out.push(...this.text(this.buf.slice(this.pendingEmitted, safeEnd), this.pendingEmitted === 0));
      this.pendingEmitted = safeEnd;
    }
    return out;
  }

  end(): ModelEvent[] {
    const rest = this.buf;
    this.buf = "";
    const out = rest ? this.completeLine(rest) : [];
    this.pendingEmitted = 0;
    return out;
  }

  private completeLine(line: string): ModelEvent[] {
    const trimmed = line.trim();
    if (trimmed.startsWith("@@")) return this.header(trimmed.slice(2).trim());
    const remaining = line.slice(this.pendingEmitted);
    if (!remaining.trim() && this.pendingEmitted === 0) return [];
    return this.text(remaining, this.pendingEmitted === 0);
  }

  private text(t: string, startOfLine: boolean): ModelEvent[] {
    const clean = t.replace(/[*`]+|__/g, "");
    if (!clean.trim() && !this.current?.hasText) return [];
    const out: ModelEvent[] = [];
    if (!this.current) out.push(...this.open("concept", []));
    const seg = this.current!;
    const piece = (startOfLine && seg.hasText ? " " : "") + (seg.hasText ? clean : clean.trimStart());
    if (!piece) return out;
    seg.hasText = true;
    out.push({ type: "delta", segmentId: seg.id, text: piece });
    return out;
  }

  private header(spec: string): ModelEvent[] {
    const [head, ...parts] = spec.split("|").map((p) => p.trim());
    const kindWord = head.split(/[\s:]+/)[0]?.toLowerCase() ?? "";
    if (kindWord === "error") throw new Error(parts.join(" | ") || head.slice(5).trim() || "The AI service failed.");
    if (kindWord === "assessment") {
      const v = spec.toLowerCase().match(/\b(good|partial|miss)\b/)?.[1] as "good" | "partial" | "miss" | undefined;
      return v ? [{ type: "assessment", verdict: v }] : [];
    }
    const kind = (KINDS as string[]).includes(kindWord) ? (kindWord as SegmentKind) : "concept";
    let bulletIndex: number | undefined;
    let sources: SourceRef[] = [];
    for (const part of parts) {
      const [k, ...v] = part.split(":");
      const key = k.trim().toLowerCase();
      const value = v.join(":").trim();
      if (key === "bullet") {
        const n = parseInt(value, 10);
        if (Number.isFinite(n) && n >= 1) bulletIndex = n - 1;
        else if (this.hasPicture && value.toLowerCase() === "picture") bulletIndex = PICTURE;
      } else if (key === "sources" || key === "source") {
        sources = this.parseSources(value);
      }
    }
    return this.open(kind, sources, bulletIndex);
  }

  private open(kind: SegmentKind, sources: SourceRef[], bulletIndex?: number): ModelEvent[] {
    const id = uid("seg");
    this.current = { id, hasText: false };
    return [{ type: "segment", segment: { id, kind, text: "", sources, bulletIndex } }];
  }

  /** Keeps only citations that point at real slides and at passages that were provided. */
  private parseSources(value: string): SourceRef[] {
    const out: SourceRef[] = [];
    for (const item of value.split(/[,;]/)) {
      const m = item.trim().toLowerCase().match(/^(slide|notes|page|p\.?)\s*(\d+)$/);
      if (!m) continue;
      const n = parseInt(m[2], 10);
      if (m[1] === "slide" || m[1] === "notes") {
        if (n >= 1 && n <= this.slideCount) out.push({ kind: "slide", slide: n - 1, part: m[1] === "notes" ? "notes" : "content" });
      } else {
        const p = this.passagesByPage.get(n);
        if (p) out.push({ kind: "textbook", page: n, heading: p.heading, snippet: p.text.length > 240 ? `${p.text.slice(0, 237)}…` : p.text, score: 1 });
      }
    }
    return out;
  }
}
