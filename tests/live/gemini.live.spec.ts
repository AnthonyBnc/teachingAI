import { expect, test } from "@playwright/test";
import { POST } from "@/app/api/ai/route";
import type { ModelEvent } from "@/lib/ai/model";
import { SegmentStreamParser, type AiRequest } from "@/lib/ai/protocol";

// Smoke test against the REAL Gemini API through the server route. It needs GEMINI_API_KEY and
// costs a few requests, so it only runs on demand: `npm run test:live` locally, or the manual
// "Live Gemini test" workflow in GitHub Actions. It checks that the configured model answers in
// the segment format, cites only what was sent, and reports how fast the first text arrived.

test.skip(!process.env.GEMINI_API_KEY, "GEMINI_API_KEY is not set");

const passages = [
  {
    page: 5,
    heading: "The light-dependent reactions",
    text: "In the thylakoid membranes, light energy splits water molecules. This releases oxygen gas, protons and electrons. The electrons pass along an electron transport chain that makes ATP and NADPH.",
  },
  {
    page: 6,
    heading: "The Calvin cycle",
    text: "In the stroma, the enzyme RuBisCO fixes carbon dioxide onto RuBP. ATP and NADPH from the light-dependent reactions are used to turn the products into the sugar G3P.",
  },
];
const outline = ["Photosynthesis", "Overview", "Chloroplasts", "Light-dependent reactions", "The Calvin cycle"];
const slide = {
  number: 4,
  title: "Light-dependent reactions",
  bullets: ["Light splits water in the thylakoids", "Oxygen is released as a by-product", "ATP and NADPH carry energy to the Calvin cycle"],
  notes: "Stress that the oxygen comes from water, not carbon dioxide.",
  isTitleSlide: false,
};

async function run(req: AiRequest) {
  const started = performance.now();
  const res = await POST(new Request("http://live/api/ai", { method: "POST", body: JSON.stringify(req) }));
  const body = res.ok ? null : await res.text();
  expect(res.status, `route answered ${res.status}: ${body}`).toBe(200);
  const parser = new SegmentStreamParser(req.passages, outline.length);
  const events: ModelEvent[] = [];
  let firstText: number | null = null;
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let raw = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = dec.decode(value, { stream: true });
    raw += chunk;
    const evs = parser.push(chunk);
    if (firstText === null && evs.some((e) => e.type === "delta" && e.text.trim())) firstText = performance.now() - started;
    events.push(...evs);
  }
  events.push(...parser.end());
  const segments = events.flatMap((e) => (e.type === "segment" ? [e.segment] : []));
  const text = (id: string) => events.flatMap((e) => (e.type === "delta" && e.segmentId === id ? [e.text] : [])).join("");
  const total = performance.now() - started;
  console.log(`[live] ${req.task}: first text ${firstText === null ? "never" : `${(firstText / 1000).toFixed(1)} s`}, complete ${(total / 1000).toFixed(1)} s, ${segments.length} segments`);
  return { raw, segments, text, firstText, events };
}

test("explains a slide in the segment format with valid citations", async () => {
  test.setTimeout(120_000);
  const r = await run({ task: "explain", language: "en", difficulty: "intermediate", textbookName: "Photosynthesis textbook", outline, slide, previousTitle: "Chloroplasts", passages });
  expect(r.raw, "Gemini reported an error").not.toMatch(/^@@ error/m);
  expect(r.segments.length, `segments parsed from:\n${r.raw}`).toBeGreaterThanOrEqual(2);
  for (const sg of r.segments) {
    expect(r.text(sg.id).trim().length, `segment ${sg.kind} has text`).toBeGreaterThan(0);
    for (const src of sg.sources) {
      if (src.kind === "textbook") expect([5, 6]).toContain(src.page);
      else expect(src.slide).toBeLessThan(outline.length);
    }
  }
  expect(r.firstText, "time to first text").not.toBeNull();
});

test("answers a student question quickly and from the passages", async () => {
  test.setTimeout(90_000);
  const r = await run({
    task: "answer",
    language: "en",
    question: "Does the oxygen that plants release come from the carbon dioxide?",
    outline,
    slide,
    passages,
    history: [],
    offerResume: true,
  });
  expect(r.raw, "Gemini reported an error").not.toMatch(/^@@ error/m);
  expect(r.segments.length, `segments parsed from:\n${r.raw}`).toBeGreaterThanOrEqual(1);
  const answer = r.segments.map((sg) => r.text(sg.id)).join(" ");
  expect(answer).toMatch(/water/i);
  // Answers should start within a few seconds; allow slack for a busy API.
  expect(r.firstText!, "time to first text (ms)").toBeLessThan(15_000);
});

test("teaches in the requested language", async () => {
  test.setTimeout(120_000);
  const r = await run({ task: "explain", language: "es", difficulty: "beginner", textbookName: "Photosynthesis textbook", outline, slide, passages });
  expect(r.raw, "Gemini reported an error").not.toMatch(/^@@ error/m);
  const spoken = r.segments.map((sg) => r.text(sg.id)).join(" ");
  expect(spoken).toMatch(/\b(el|la|los|las|agua|oxígeno|luz)\b/i);
});
