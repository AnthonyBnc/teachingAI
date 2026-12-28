// Pictures for slides (upgraded plan): one freely licensed image per slide from Wikimedia
// Commons, found from the English keywords the AI wrote ("visual.query"), with its author and
// licence kept for the credit line. Runs in the browser; Commons allows it (origin=*).
import type { Activity } from "./script";
import type { SlideVisual } from "@/lib/types";

const API = "https://commons.wikimedia.org/w/api.php";
const strip = (html: string) => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

/** The best picture for the keywords, or null. */
export async function findImage(query: string, signal?: AbortSignal): Promise<{ image: string; credit: string } | null> {
  const q = query.trim();
  if (!q) return null;
  const url = `${API}?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=8&gsrsearch=${encodeURIComponent(`${q} filetype:bitmap`)}&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=900`;
  const r = await fetch(url, { signal });
  if (!r.ok) return null;
  const j = (await r.json()) as { query?: { pages?: Record<string, { index?: number; imageinfo?: { thumburl?: string; mime?: string; width?: number; height?: number; extmetadata?: Record<string, { value?: string }> }[] }> } };
  const pages = Object.values(j.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    if (!info?.thumburl || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? "")) continue;
    // Wide or square photos fit the slide; very tall ones and tiny icons don't.
    if ((info.width ?? 0) < 300 || (info.height ?? 1) > (info.width ?? 1) * 1.6) continue;
    const m = info.extmetadata ?? {};
    const artist = strip(m.Artist?.value ?? "").slice(0, 80);
    const licence = strip(m.LicenseShortName?.value ?? "");
    return { image: info.thumburl, credit: [artist, licence, "Wikimedia Commons"].filter(Boolean).join(" · ") };
  }
  return null;
}

/** Adds a picture to every slide that has keywords and no picture yet. */
export async function illustrate(activities: Activity[], signal?: AbortSignal): Promise<{ activities: Activity[]; found: number }> {
  const out = structuredClone(activities);
  const jobs = out.flatMap((a) => a.parts).filter((p) => !p.visual?.image && (p.visual?.query || p.title));
  let found = 0;
  // A few at a time, to be gentle with Commons.
  for (let i = 0; i < jobs.length; i += 3) {
    await Promise.all(
      jobs.slice(i, i + 3).map(async (p) => {
        try {
          const hit = await findImage(p.visual?.query || p.title, signal);
          if (hit) {
            p.visual = { ...(p.visual ?? {}), ...hit } as SlideVisual;
            found += 1;
          }
        } catch {
          /* no picture for this slide */
        }
      }),
    );
    if (signal?.aborted) break;
  }
  return { activities: out, found };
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
