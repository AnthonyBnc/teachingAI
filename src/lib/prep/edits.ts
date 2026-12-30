// What the teacher wrote in "Soạn bài" for each slide of a deck: the lines the 3D teacher says
// (used instead of an AI-written explanation) and a check question for the class. Kept in the
// browser, keyed by the deck's file name, so the same .pptx opened in class picks them up.
import { PICTURE, type CheckKey, type Explanation, type Segment } from "@/lib/types";
import { uid } from "@/lib/utils";
import { inOrder, readCues } from "./cues";

export interface SlideEdit {
  /** One sentence per line. */
  teach: string;
  question: string;
  /** The question's answer and hint, when the lesson was built from a plan. */
  key?: CheckKey;
  /** Seconds the class gets to think. */
  wait?: number;
  /** Which of her lines are about the slide's picture. */
  picture?: string[];
}

const key = (deck: string) => `lesson-edits:${deck}`;

export function loadEdits(deck: string): Record<number, SlideEdit> {
  if (typeof localStorage === "undefined" || !deck) return {};
  try {
    return JSON.parse(localStorage.getItem(key(deck)) ?? "{}") as Record<number, SlideEdit>;
  } catch {
    return {};
  }
}

export function saveEdit(deck: string, slide: number, edit: SlideEdit) {
  const all = loadEdits(deck);
  if (!edit.teach.trim() && !edit.question.trim()) delete all[slide];
  else all[slide] = { teach: edit.teach.trim(), question: edit.question.trim(), ...(edit.key && { key: edit.key }), ...(edit.wait && { wait: edit.wait }), ...(edit.picture?.length && { picture: edit.picture }) };
  try {
    localStorage.setItem(key(deck), JSON.stringify(all));
  } catch {
    /* storage full or blocked */
  }
}

export function clearEdits(deck: string) {
  localStorage.removeItem(key(deck));
}

export const splitLines = (text: string) =>
  text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

/** The teacher's script for a slide as a ready explanation, or null if they wrote none. */
export function editedExplanation(deck: string, slide: number, settings: Explanation["settings"]): Explanation | null {
  const edit = loadEdits(deck)[slide];
  const { said: lines, askAfter } = readCues(edit ? splitLines(edit.teach) : []);
  if (!lines.length) return null;
  const said: Segment[] = lines.map(({ text, pause }, i) => ({
    id: `edit-${slide}-${i}`,
    kind: i === 0 ? "intro" : i === lines.length - 1 && lines.length > 2 ? "recap" : "concept",
    text,
    ...(pause ? { pause } : {}),
    ...(edit.picture?.includes(text) ? { bulletIndex: PICTURE } : {}),
    sources: [{ kind: "slide", slide, part: "notes" }],
  }));
  // She asks the question at its cue, or last, then waits for the class.
  const segments = inOrder(said, askAfter, edit.question ? { id: uid("seg"), kind: "question", text: edit.question, sources: [{ kind: "slide", slide, part: "notes" }] } : null);
  return {
    slide,
    segments,
    streamedChars: segments.map((s) => s.text).join(" ").length,
    complete: true,
    generatedAt: Date.now(),
    by: { label: "Thầy cô soạn", simulated: false },
    settings,
    ...(edit.question ? { checkQuestion: { text: edit.question, key: edit.key, wait: edit.wait } } : {}),
  };
}
