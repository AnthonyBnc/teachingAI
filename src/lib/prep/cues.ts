// Cues inside the teacher's lines, on a line of their own or within one:
//   [pause] or [pause 3]   she stops for a moment (1.5 seconds, or the seconds given)
//   [question]             she asks the slide's question here and waits, then goes on with the rest;
//                          without it the question comes last
// They are never read out. Vietnamese works too: [dừng], [dừng 3], [hỏi].
const CUE = /\[\s*(?:(?:pause|dừng|nghỉ)\s*(\d+(?:[.,]\d+)?)?\s*(?:s|giây)?|(question|câu hỏi|hỏi))\s*\]/giu;
const PAUSE = 1.5;
const LONGEST = 8;

export interface Said {
  text: string;
  /** Seconds of silence after it. */
  pause?: number;
}

/** The lines she says, and how many of them come before the question (null: the question is last). */
export function readCues(teach: string[]): { said: Said[]; askAfter: number | null } {
  const said: Said[] = [];
  let askAfter: number | null = null;
  const say = (text: string) => text.trim() && said.push({ text: text.trim() });
  for (const line of teach) {
    const clean = line.normalize("NFC");
    let from = 0;
    for (const m of clean.matchAll(CUE)) {
      say(clean.slice(from, m.index));
      from = m.index + m[0].length;
      const last = said.at(-1);
      if (m[2]) askAfter ??= said.length;
      else if (last && askAfter !== said.length) last.pause = Math.min(LONGEST, Math.max(0.3, Number(m[1]?.replace(",", ".")) || PAUSE));
    }
    say(clean.slice(from));
  }
  return { said, askAfter };
}

/** Without pauses at the very end of a slide, where they only hold up the lesson (the AI likes to add them). */
export function dropLastPause(teach: string[]): string[] {
  const end = teach.findLastIndex((l) => l.normalize("NFC").replace(CUE, (m, _s, ask) => (ask ? m : "")).trim());
  return teach.slice(0, end + 1);
}

/** Only the words, without the cues. */
export const spokenLines = (teach: string[]) => readCues(teach).said.map((s) => s.text);

/** Everything she says on a slide in order, with the question in its place. */
export function inOrder<T>(lines: T[], askAfter: number | null, question: T | null): T[] {
  if (question === null) return lines;
  const at = askAfter ?? lines.length;
  return [...lines.slice(0, at), question, ...lines.slice(at)];
}
