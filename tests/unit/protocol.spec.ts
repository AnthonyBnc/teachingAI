import { expect, test } from "@playwright/test";
import { SegmentStreamParser, type PassageRef } from "@/lib/ai/protocol";
import type { ModelEvent } from "@/lib/ai/model";
import type { Segment } from "@/lib/types";

const passages: PassageRef[] = [
  { page: 5, heading: "4.3 The Light-Dependent Reactions", text: "Water is split, releasing oxygen." },
  { page: 6, heading: "4.4 The Calvin Cycle", text: "RuBisCO fixes carbon dioxide." },
];

const REPLY = `@@ intro | sources: slide 4
Let's look at the light reactions.
@@ concept | bullet: 2 | sources: slide 4, page 5, page 42, slide 9
Water is **split**, and the oxygen is released.
@@ question | sources: slide 4
Where does the oxygen come from?
`;

/** Feeds text in chunks of the given size and collects segments, check questions and verdicts. */
function parse(text: string, chunk: number, slideCount = 8) {
  const p = new SegmentStreamParser(passages, slideCount);
  const events: ModelEvent[] = [];
  for (let i = 0; i < text.length; i += chunk) events.push(...p.push(text.slice(i, i + chunk)));
  events.push(...p.end());
  const segs: Segment[] = [];
  let verdict: string | null = null;
  for (const ev of events) {
    if (ev.type === "segment") segs.push({ ...ev.segment, text: ev.segment.text });
    if (ev.type === "delta") segs.find((s) => s.id === ev.segmentId)!.text += ev.text;
    if (ev.type === "assessment") verdict = ev.verdict;
  }
  return { segs: segs.map((s) => ({ kind: s.kind, bullet: s.bulletIndex, text: s.text.trim(), sources: s.sources })), verdict };
}

const cite = (s: Segment["sources"][number]) => (s.kind === "slide" ? `slide ${s.slide + 1}` : `page ${s.page}`);

test("parses segments identically whatever the chunk size", () => {
  const whole = parse(REPLY, REPLY.length);
  expect(whole.segs.map((s) => s.kind)).toEqual(["intro", "concept", "question"]);
  for (let size = 1; size <= 13; size++) expect(parse(REPLY, size)).toEqual(whole);
});

test("keeps the bullet index and strips markdown", () => {
  const { segs } = parse(REPLY, 7);
  expect(segs[1].bullet).toBe(1); // "bullet: 2" is 1-based on the wire
  expect(segs[1].text).toBe("Water is split, and the oxygen is released.");
});

test("drops citations of pages that were not sent and slides that don't exist", () => {
  const { segs } = parse(REPLY, 5);
  expect(segs[1].sources.map(cite)).toEqual(["slide 4", "page 5"]);
});

test("reads an assessment line", () => {
  const { verdict, segs } = parse("@@ assessment | partial\n@@ recap | sources: page 5\nNearly: it comes from water.\n", 3);
  expect(verdict).toBe("partial");
  expect(segs).toHaveLength(1);
});

test("treats text before any header as a concept segment", () => {
  const { segs } = parse("Plain answer without headers.", 4);
  expect(segs).toEqual([{ kind: "concept", bullet: undefined, text: "Plain answer without headers.", sources: [] }]);
});

test("an error line from the server throws", () => {
  expect(() => parse("@@ concept | sources: none\nPartial.\n@@ error | Gemini stopped sending text mid-reply.\n", 6)).toThrow(/stopped sending/);
});
