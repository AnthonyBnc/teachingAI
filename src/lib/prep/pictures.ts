// The "pictures" task of /api/lesson: what the page sends and what Gemini answers, checked.
import type { PictureAnswer, PictureAsk } from "./images";
import { readCues } from "./cues";
import { MAX_SLIDES } from "./lesson";

export type { PictureAnswer, PictureAsk };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => str(x, max)) : []);

/** The slides to look at, small enough to send on. */
export function cleanAsks(raw: unknown): PictureAsk[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_SLIDES.pro * 2).flatMap((x): PictureAsk[] => {
    const id = str(x?.id, 20);
    const pictures = (Array.isArray(x?.pictures) ? x.pictures : [])
      .slice(0, 3)
      .filter((p: { mime?: unknown; data?: unknown }) => p?.mime === "image/jpeg" && typeof p.data === "string" && p.data.length < 400_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(p.data));
    return id && pictures.length ? [{ id, title: str(x.title, 90), bullets: list(x.bullets, 6, 140), teach: list(x.teach, 90, 800), question: str(x.question, 400) || undefined, pictures }] : [];
  });
}

/** A slide Gemini left out keeps no picture: nobody has looked at it. */
export function cleanPictures(raw: unknown, slides: PictureAsk[], own: boolean): PictureAnswer[] {
  const given = (raw as { slides?: unknown })?.slides;
  if (!Array.isArray(given)) throw new SyntaxError("no slides");
  return slides.map((s) => {
    const x = given.find((g) => str(g?.id, 20) === s.id);
    const pick = Math.round(Number(x?.pick)) || 0;
    const chosen = pick >= 1 && pick <= s.pictures.length ? pick : 0;
    const said = new Set(s.teach.map((l) => l.toLowerCase()));
    // Only words: a cue here would move the question. Her own script stays as it is.
    const say = chosen && !own ? list(x.say, 2, 240).filter((l) => l && !l.includes("[") && !said.has(l.toLowerCase())) : [];
    const after = Math.round(Number(x?.after));
    return { id: s.id, pick: chosen, shows: chosen ? str(x.shows, 300) : "", say, after: place(s.teach, Number.isFinite(after) ? after : s.teach.length) };
  });
}

/** Within the lines, and not between a line and the cue that follows it (its pause, or the question). */
function place(teach: string[], after: number): number {
  let at = Math.min(teach.length, Math.max(0, after));
  while (at > 0 && at < teach.length && /^\[/.test(teach[at]) && !readCues([teach[at]]).said.length && readCues([teach[at]]).askAfter === null) at += 1;
  return at;
}
