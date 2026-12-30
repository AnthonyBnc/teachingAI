// Pictures for slides (upgraded plan), from Wikimedia Commons: a few freely licensed ones are found
// from the English keywords the AI wrote ("visual.query"); Gemini looks at them, picks the one that
// fits the slide (or none) and writes what the teacher says about it. So she only talks about what
// is really in the picture on the board. Runs in the browser; Commons allows it (origin=*).
import { pictureData, type PictureData } from "@/lib/materials/picture";
import type { LessonSlide } from "./lesson";
import type { Activity } from "./script";
import type { SlideVisual } from "@/lib/types";

const API = "https://commons.wikimedia.org/w/api.php";
const strip = (html: string) => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
export type Found = { image: string; credit: string };

/** The best pictures for the keywords, best first. */
export async function findImages(query: string, count = 1, signal?: AbortSignal): Promise<Found[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `${API}?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=16&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=960`;
  const r = await fetch(url, { signal });
  if (!r.ok) return [];
  const j = (await r.json()) as { query?: { pages?: Record<string, { index?: number; imageinfo?: { thumburl?: string; mime?: string; width?: number; height?: number; extmetadata?: Record<string, { value?: string }> }[] }> } };
  const pages = Object.values(j.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const out: Found[] = [];
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    if (!info?.thumburl || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? "")) continue;
    // Wide or square photos fit the slide; very tall ones and tiny icons don't.
    if ((info.width ?? 0) < 300 || (info.height ?? 1) > (info.width ?? 1) * 1.6) continue;
    const m = info.extmetadata ?? {};
    const artist = strip(m.Artist?.value ?? "").slice(0, 80);
    const licence = strip(m.LicenseShortName?.value ?? "");
    out.push({ image: info.thumburl, credit: [artist, licence, "Wikimedia Commons"].filter(Boolean).join(" · ") });
    if (out.length === count) break;
  }
  return out;
}

/** A slide and its candidate pictures, as the "pictures" task of /api/lesson gets them. */
export interface PictureAsk {
  id: string;
  title: string;
  bullets: string[];
  teach: string[];
  question?: string;
  pictures: PictureData[];
}
/** What Gemini said: the chosen picture (1-based, 0 for none), what it shows, and her lines after the `after`-th of "teach". */
export interface PictureAnswer {
  id: string;
  pick: number;
  shows: string;
  say: string[];
  after: number;
}

/** The slide with another picture (or none): her lines about the old one go, those about the new one come in. */
export function setPicture(slide: LessonSlide, found: Found | null, answer?: Pick<PictureAnswer, "shows" | "say" | "after">): LessonSlide {
  const old = new Set(slide.visual?.talk ?? []);
  const { image: _i, credit: _c, shows: _s, talk: _t, ...rest } = slide.visual ?? {};
  const say = found ? (answer?.say ?? []) : [];
  const at = Math.min(slide.teach.length, Math.max(0, answer?.after ?? slide.teach.length));
  const kept = (lines: string[]) => lines.filter((l) => !old.has(l.trim()));
  return {
    ...slide,
    teach: [...kept(slide.teach.slice(0, at)), ...say, ...kept(slide.teach.slice(at))],
    visual: { ...rest, ...(found ?? {}), ...(found && answer?.shows ? { shows: answer.shows } : {}), ...(say.length ? { talk: say } : {}) } as SlideVisual,
  };
}

/** Pictures looked at for each slide. */
const CANDIDATES = 3;
/** Base64 characters in one request: servers refuse bigger ones. */
const MAX_CHARS = 3_500_000;

export interface Illustrated {
  activities: Activity[];
  /** Slides that got a picture. */
  found: number;
  /** Gemini has looked at them; without it the first picture found is used and she doesn't mention it. */
  looked: boolean;
}

/**
 * Adds a picture to every slide that has keywords and no picture yet. `look` asks Gemini; `not`
 * holds pictures already turned down.
 */
export async function illustrate(activities: Activity[], look?: (slides: PictureAsk[]) => Promise<PictureAnswer[]>, signal?: AbortSignal, not: string[] = []): Promise<Illustrated> {
  const out = structuredClone(activities);
  const jobs = out.flatMap((a) => a.parts.map((p, i) => ({ a, i, id: `${a.id}/${i + 1}`, query: p.visual?.query || p.title, found: [] as Found[], pictures: [] as PictureData[] }))).filter((j) => !j.a.parts[j.i].visual?.image && j.query);
  // A few at a time, to be gentle with Commons.
  for (let i = 0; i < jobs.length && !signal?.aborted; i += 3) {
    await Promise.all(
      jobs.slice(i, i + 3).map(async (j) => {
        try {
          j.found = (await findImages(j.query, CANDIDATES + not.length, signal)).filter((f) => !not.includes(f.image)).slice(0, look ? CANDIDATES : 1);
          if (!look) return;
          const loaded = await Promise.all(j.found.map((f) => pictureData(f.image.replace("/960px-", "/500px-"), 512).catch(() => null)));
          j.found = j.found.filter((_, k) => loaded[k]);
          j.pictures = loaded.filter((x) => x !== null);
        } catch {
          /* no picture for this slide */
        }
      }),
    );
  }
  const have = jobs.filter((j) => j.found.length);
  let answers: PictureAnswer[] | null = null;
  if (look && have.length && !signal?.aborted) {
    let room = MAX_CHARS;
    const asks = have.map(({ a, i, id, pictures }): PictureAsk => {
      const p = a.parts[i];
      const fit = pictures.filter((x) => (room -= x.data.length) > 0);
      return { id, title: p.title, bullets: p.bullets, teach: p.teach, question: p.question?.prompt, pictures: fit };
    });
    try {
      answers = await look(asks.filter((x) => x.pictures.length));
    } catch {
      /* the first picture found, as without the AI */
    }
  }
  let found = 0;
  for (const j of have) {
    const answer = answers?.find((x) => x.id === j.id);
    const chosen = answer ? j.found[answer.pick - 1] : j.found[0];
    if (!chosen) continue;
    j.a.parts[j.i] = setPicture(j.a.parts[j.i], chosen, answer);
    found += 1;
  }
  return { activities: out, found, looked: answers !== null };
}

const EMOJI: [RegExp, string][] = [
  [/vịt|duck/i, "🦆"],
  [/mèo|cat\b/i, "🐱"],
  [/chó|dog|pug/i, "🐶"],
  [/thỏ|rabbit/i, "🐰"],
  [/gà|chicken/i, "🐔"],
  [/bò|cow/i, "🐄"],
  [/ô tô|xe|car/i, "🚗"],
  [/thời tiết|weather|nắng|mưa|gió/i, "🌦️"],
  [/số|number|đếm|count|zero|one|two|three|four|five/i, "🔢"],
  [/cây|lá|quang hợp|plant|leaf/i, "🌿"],
  [/nước|water|mưa/i, "💧"],
  [/mặt trời|ánh sáng|sun/i, "☀️"],
  [/máy tính|ai\b|trí tuệ|robot/i, "🤖"],
  [/khởi động|chào|hello/i, "👋"],
  [/luyện tập|bài tập|practice/i, "✏️"],
  [/củng cố|tóm tắt|summary/i, "⭐"],
];

/** An emoji for a slide written without the AI, from the words on it. */
export function guessEmoji(text: string): string | undefined {
  return EMOJI.find(([re]) => re.test(text))?.[1];
}
