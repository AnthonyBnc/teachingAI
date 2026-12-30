import { expect, test } from "@playwright/test";
import { POST } from "@/app/api/ai/route";
import { SegmentStreamParser } from "@/lib/ai/protocol";
import { mainPicture } from "@/lib/materials/pptx";
import { setPicture } from "@/lib/prep/images";
import { cleanAsks, cleanPictures } from "@/lib/prep/pictures";
import { checkScript, cleanPlanData, cleanScript } from "@/lib/prep/script";

const crop = { l: 0, t: 0, r: 0, b: 0 };
const pic = (path: string, area: number) => ({ path, area, alt: "", crop });

test("a slide's main picture is its largest, not a logo, a background or one on every slide", () => {
  const uses = new Map([["logo", 8], ["same", 2]]);
  const main = (list: ReturnType<typeof pic>[], hasText = true) => mainPicture(list, hasText, uses, 8)?.path;
  expect(main([pic("a", 0.2), pic("b", 0.4), pic("logo", 0.5)])).toBe("b");
  expect(main([pic("icon", 0.02)])).toBeUndefined();
  expect(main([pic("full", 1)])).toBeUndefined();
  expect(main([pic("full", 1)], false)).toBe("full"); // a slide that is one big picture
  expect(main([pic("same", 0.3)])).toBe("same");
});

test("her lines about a picture come and go with it", () => {
  const slide = { title: "T", bullets: [], teach: ["One.", "[question]", "Two."], visual: { emoji: "🍃", query: "leaf" } };
  const a = setPicture(slide, { image: "a", credit: "x" }, { shows: "Lá", say: ["See the edge?"], after: 1 });
  expect(a.teach).toEqual(["One.", "See the edge?", "[question]", "Two."]);
  expect(a.visual).toEqual({ emoji: "🍃", query: "leaf", image: "a", credit: "x", shows: "Lá", talk: ["See the edge?"] });
  expect(setPicture(a, null)).toEqual({ ...slide });
});

test("Gemini's choice is checked: only pictures that were sent, only words, and nothing added to the teacher's own script", () => {
  const [ask] = cleanAsks([{ id: "a1/1", title: "T", bullets: [], teach: ["One.", "[pause]", "Two."], pictures: [{ mime: "image/jpeg", data: "aGk=" }, { mime: "text/html", data: "aGk=" }, { mime: "image/jpeg", data: "<x>" }] }, { id: "a1/2", pictures: [] }]);
  expect(ask.pictures).toHaveLength(1);
  const answer = (x: object, own = false) => cleanPictures({ slides: [{ id: "a1/1", pick: 1, shows: "S", say: ["[question]", "Look."], after: 1, ...x }] }, [ask], own)[0];
  expect(answer({})).toEqual({ id: "a1/1", pick: 1, shows: "S", say: ["Look."], after: 2 });
  expect(answer({ pick: 4 })).toMatchObject({ pick: 0, say: [], shows: "" });
  expect(answer({ say: ["one."] }).say).toEqual([]);
  expect(answer({}, true)).toMatchObject({ pick: 1, shows: "S", say: [] });
  expect(cleanPictures({ slides: [] }, [ask], false)[0].pick).toBe(0);
});

test("a segment about the picture is marked, only when there is one", () => {
  const bullet = (has: boolean) => {
    const [ev] = new SegmentStreamParser([], 3, has).push("@@ concept | bullet: picture | sources: slide 1\n");
    return ev.type === "segment" ? ev.segment.bulletIndex : null;
  };
  expect([bullet(true), bullet(false)]).toEqual([-1, undefined]);
});

test("talk about a picture that isn't there is pointed out", () => {
  const from = { id: "a1", name: "A", type: "knowledge" as const, minutes: 10, content: ["x"] };
  const data = cleanPlanData({ activities: [from] });
  const issues = (visual?: object) => checkScript(data, cleanScript({ activities: [{ id: "a1", parts: [{ title: "T", bullets: ["b"], teach: ["Look at the picture.", "It's green."], visual }] }] }, data, 5).activities).filter((i) => i.text.includes("không có hình")).length;
  expect([issues(), issues({ image: "https://upload.wikimedia.org/a.png" })]).toEqual([1, 0]);
});

test("the class's picture reaches Gemini next to the prompt; anything but a JPEG is refused", async () => {
  const real = globalThis.fetch;
  process.env.GEMINI_API_KEY = "test-key";
  let sent: any;
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body));
    return new Response(`data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "hi" }] } }] })}\n\n`, { headers: { "content-type": "text/event-stream" } });
  }) as typeof fetch;
  try {
    const body = { task: "answer", language: "en", question: "What's that?", slide: { number: 1, title: "T", bullets: [], notes: "", isTitleSlide: false }, passages: [], outline: ["T"], history: [], offerResume: true };
    const post = (picture?: object) => POST(new Request("http://test/api/ai", { method: "POST", body: JSON.stringify({ ...body, picture }) }));
    await (await post({ mime: "image/jpeg", data: "aGk=" })).text();
    const parts = sent.contents.flatMap((c: any) => c.parts);
    expect(parts[0].inlineData).toEqual({ mimeType: "image/jpeg", data: "aGk=" });
    expect(parts[1].text).toContain("PICTURE ON THIS SLIDE");
    await (await post()).text();
    expect(JSON.stringify(sent.contents)).not.toContain("PICTURE ON THIS SLIDE");
    expect((await post({ mime: "image/svg+xml", data: "aGk=" })).status).toBe(400);
  } finally {
    globalThis.fetch = real;
  }
});
