// Marks a student's reply to a check question the teacher wrote in "Soạn bài", using the teacher's
// own answer. Only clear replies are marked here ("B", "đáp án B ạ", "oxi"); anything else returns
// null and is left to the teaching model.
import type { CheckKey } from "@/lib/types";
import { looksLikeQuestion } from "./model";

/** Lower case, no accents, digits for subscripts, single spaces: "Khí CO₂!" -> "khi co2". */
const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const LETTERS = "ABCD";
// What may surround the letter: "em chọn đáp án B ạ", "I think it's B", "the answer is B".
const LEAD = /^(?:(?:da|thua|co|em|con|minh|chung em|nghi|la|chon|dap an|cau|y|phuong an|i|think|choose|pick|it|s|is|its|the|answer|option|letter) )*/;
const TAIL = /(?: (?:a|nhe|co a|thua co|please))*$/;
const SPOKEN: Record<string, number> = { a: 0, b: 1, be: 1, c: 2, xe: 2, d: 3, de: 3 };

function letterIndex(reply: string, count: number): number {
  const written = reply.trim().match(/^([a-d])\s*[.):]/i); // "B. Oxi"
  const n = norm(reply);
  const bare = n.replace(LEAD, "");
  const i = written ? LETTERS.indexOf(written[1].toUpperCase()) : (SPOKEN[bare] ?? SPOKEN[bare.replace(TAIL, "")] ?? -1);
  return i < count ? i : -1;
}

const contains = (text: string, part: string) => !!part && ` ${text} `.includes(` ${part} `);

/** Index of the right option, or -1 when the answer isn't one of them. */
function rightIndex(key: CheckKey): number {
  const exact = key.options.findIndex((o) => norm(o) === norm(key.answer));
  return exact >= 0 ? exact : letterIndex(key.answer, key.options.length);
}

/** The right answer as it is read out: "B. Oxi", or just the answer when there are no options. */
export function answerLabel(key: CheckKey): string {
  const i = rightIndex(key);
  return i >= 0 ? `${LETTERS[i]}. ${key.options[i]}` : key.answer;
}

export function gradeByKey(reply: string, key: CheckKey): "good" | "miss" | null {
  const r = norm(reply);
  if (!r || !key.answer.trim()) return null;
  const negated = /(^| )(khong|not|chua)( |$)/.test(r);
  const said = (part: string) => r === part || (contains(r, part) && !negated && !looksLikeQuestion(reply));
  const right = rightIndex(key);
  if (right < 0) return said(norm(key.answer)) ? "good" : null;

  const options = key.options.map(norm);
  let picked = options.indexOf(r);
  if (picked < 0) picked = letterIndex(reply, options.length);
  if (picked < 0) {
    // Options named in a sentence, without those that are only part of a longer one named.
    const named = options.filter(said);
    const longest = named.filter((o) => !named.some((other) => other !== o && contains(other, o)));
    if (longest.length === 1) picked = options.indexOf(longest[0]);
  }
  return picked < 0 ? null : picked === right ? "good" : "miss";
}
