// Shared domain types for AI Virtual Teacher.

export type MaterialStatus = "empty" | "uploading" | "extracting" | "indexing" | "ready" | "error";

/** What a slide shows besides its words: an emoji, and (upgraded plan) a picture. */
export interface SlideVisual {
  emoji?: string;
  /** English keywords for a picture, written by the AI. */
  query?: string;
  /** A picture's address (Wikimedia Commons, or taken out of an uploaded PowerPoint), with its author and licence. */
  image?: string;
  credit?: string;
  /** What Gemini saw in it. */
  shows?: string;
  /** Her lines about it, as they stand in the script: they go when the picture does. */
  talk?: string[];
}

/** As a segment's bulletIndex: she is talking about the slide's picture. */
export const PICTURE = -1;

export interface Slide {
  index: number; // 0-based
  title: string;
  bullets: string[];
  notes: string;
  isTitleSlide: boolean;
  visual?: SlideVisual;
}

export interface TextbookPage {
  page: number; // 1-based, matches the PDF page number
  heading: string;
  text: string;
}

export interface MaterialMeta {
  status: MaterialStatus;
  fileName: string;
  source: "sample" | "upload";
  error?: string;
  /** Human-readable processing step, e.g. "Extracting text from page 4 of 9". */
  detail?: string;
  progress: number; // 0..1
}

export interface TextbookMaterial extends MaterialMeta {
  pages: TextbookPage[];
  pageCount: number;
  chunkCount: number;
  /** Object URL or public URL used by the PDF viewer. */
  url?: string;
}

export interface DeckMaterial extends MaterialMeta {
  slides: Slide[];
  /** No presentation was given: the slides are topics taken from the textbook (shown on a chalkboard). */
  derived?: boolean;
}

/** A reference shown next to AI output. Only ever created from content that was actually retrieved. */
export type SourceRef =
  | { kind: "slide"; slide: number; part: "content" | "notes" }
  | { kind: "textbook"; page: number; heading: string; snippet: string; score: number };

export type SegmentKind = "intro" | "concept" | "note" | "example" | "question" | "recap" | "further" | "closing";

export interface Segment {
  id: string;
  kind: SegmentKind;
  text: string;
  sources: SourceRef[];
  /** Slide bullet this segment elaborates (or PICTURE), used to highlight it on the slide. */
  bulletIndex?: number;
  /** Seconds of silence after it. */
  pause?: number;
}

/** The teacher's own answer to a check question written in "Soạn bài". */
export interface CheckKey {
  /** Multiple choice; empty for a short answer. */
  options: string[];
  answer: string;
  /** Said after a first wrong answer, before the student tries again. */
  hint?: string;
  /** Why the answer is right, said when it is given. */
  why?: string;
  /** Asked after a right answer, to take the students further. */
  followUp?: string;
}

export interface CheckQuestion {
  text: string;
  reference?: { sentence: string; page: number; heading: string };
  key?: CheckKey;
  /** Seconds the class gets to think (else the lesson's own waiting time). */
  wait?: number;
}

export interface Explanation {
  slide: number;
  segments: Segment[];
  /** Text streamed so far while the explanation is being generated. */
  streamedChars: number;
  complete: boolean;
  checkQuestion?: CheckQuestion;
  generatedAt: number;
  /** The engine that actually wrote it (the simulated fallback when Gemini failed). */
  by?: { label: string; simulated: boolean };
  /** The teaching settings it was written for; it is regenerated when these change. */
  settings?: { language: Language; difficulty: Difficulty };
}

export type LessonStatus = "idle" | "preparing" | "teaching" | "paused" | "listening" | "answering";

export type FeedKind = "system" | "check" | "student" | "answer" | "further";

export interface FeedItem {
  id: string;
  kind: FeedKind;
  slide: number;
  text: string;
  author?: string;
  streaming?: boolean;
  sources?: SourceRef[];
  at: number;
}

export type Language = "vi" | "en" | "es" | "fr";
/** Language of the app's own interface. */
export type UiLanguage = "vi" | "en";
/** Demo subscription plan: Standard is a chat companion, Pro adds the 3D classroom teacher. */
export type Plan = "standard" | "pro";
export type Difficulty = "beginner" | "intermediate" | "advanced";

export interface Settings {
  rate: number; // 0.5..2
  volume: number; // 0..1
  voiceURI: string | null;
  language: Language;
  uiLanguage: UiLanguage;
  difficulty: Difficulty;
  waitSeconds: number;
}

export interface PrepStep {
  id: "analyse" | "retrieve" | "generate";
  label: string;
  state: "pending" | "active" | "done";
  detail?: string;
}
