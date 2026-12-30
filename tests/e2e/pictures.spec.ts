import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { aiRequests, lesson, openApp, state, stubGemini, until } from "./helpers";

// Pictures: taken out of an uploaded PowerPoint, or found for a prepared lesson (Commons is stubbed).

const root = path.join(__dirname, "..", "..", "public");
const drawing = fs.readFileSync(path.join(root, "mascot", "greet.png"));
const logo = fs.readFileSync(path.join(root, "mascot", "dizzy.png"));

/** The sample deck with a small logo on every slide and a picture on slide 4. */
async function deckWithPictures(file: string) {
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(root, "samples", "photosynthesis-lesson-demo.pptx")));
  zip.file("ppt/media/drawing.png", drawing);
  zip.file("ppt/media/logo.png", logo);
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pic = (id: string, alt: string, w: number, h: number) =>
    `<p:pic xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}"><p:nvPicPr><p:cNvPr id="99" name="x" descr="${alt}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm></p:spPr></p:pic>`;
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const main = name.endsWith("/slide4.xml");
    const rels = name.replace("slides/", "slides/_rels/") + ".rels";
    const rel = (id: string, to: string) => `<Relationship Id="${id}" Type="${R}/image" Target="../media/${to}"/>`;
    const old = await zip.file(rels)!.async("string");
    zip.file(rels, old.replace("</Relationships>", `${rel("rIdLogo", "logo.png")}${main ? rel("rIdPic", "drawing.png") : ""}</Relationships>`));
    const xml = await zip.file(name)!.async("string");
    zip.file(name, xml.replace("</p:spTree>", `${pic("rIdLogo", "logo", 2_500_000, 2_500_000)}${main ? pic("rIdPic", "A cat waving", 4_000_000, 4_000_000) : ""}</p:spTree>`));
  }
  fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer" }));
}

test("the main picture of a PowerPoint slide is on the board and Gemini sees it; a logo isn't", async ({ page }, info) => {
  await stubGemini(page);
  const { errors } = await openApp(page, { rate: 4, screen: "setup" });
  const file = info.outputPath("pictures.pptx");
  await deckWithPictures(file);
  await page.locator("input[type=file][accept*=pptx]").setInputFiles(file);
  await until(page, `s.deck.fileName === "pictures.pptx" && s.deck.status === "ready"`);
  let s = await state(page);
  expect(s.deck.slides.map((x) => !!x.visual?.image)).toEqual([false, false, false, true, false, false, false, false]);
  expect(s.deck.slides[3].visual!.query).toBe("A cat waving");

  await page.goto("about:blank").catch(() => undefined);
  await openApp(page, { rate: 4 });
  await page.evaluate(
    async ([data]) => (window as any).__lesson.replaceDeck(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], "pictures.pptx")),
    [fs.readFileSync(file).toString("base64")],
  );
  await until(page, `s.deck.fileName === "pictures.pptx" && s.deck.status === "ready"`);
  await lesson(page, "goToSlide", 3);
  await expect(page.getByAltText("A cat waving").first()).toBeVisible();
  await lesson(page, "startLesson");
  await until(page, `s.explanations[3]?.complete && s.explanations[4]?.complete`);
  s = await state(page);
  expect(s.explanations[3].segments.map((x) => x.bulletIndex ?? null)).toEqual([null, 0, -1, null]);
  const [four, five] = await aiRequests(page);
  expect(four.slide.number).toBe(4);
  expect(four.picture.mime).toBe("image/jpeg");
  expect(four.picture.data.length).toBeGreaterThan(1000);
  expect(five.picture).toBeUndefined();
  expect(errors).toEqual([]);
});

const data = { schema: 1, title: "Quang hợp", subject: "Sinh học", grade: "Lớp 11", minutes: 45, objectives: [{ id: "m1", text: "Nêu được khái niệm" }], activities: [{ id: "a1", name: "Khởi động", type: "warm_up", minutes: 5, content: ["Lá"] }], assessment: [], resources: [], warnings: [] };
const part = { title: "Leaves", bullets: ["Green"], teach: ["Here's a leaf.", "It makes food."], question: { prompt: "What does it make?", options: ["Food", "Rock"], answer: "Food" }, visual: { emoji: "🍃", query: "green leaf" } };
const written = [{ id: "a1", name: "Khởi động", type: "warm_up", minutes: 5, objectiveIds: ["m1"], students: "Nhìn", expected: "Food", resources: [], parts: [part, { ...part, title: "Roots", visual: { query: "roots" } }] }];

async function stubPictures(page: Page) {
  const asked: any[] = [];
  await page.route("**/w/api.php**", (r) => {
    const q = new URL(r.request().url()).searchParams.get("gsrsearch")!.split(" ")[0];
    const pages = Object.fromEntries([1, 2, 3, 4].map((n) => [n, { index: n, imageinfo: [{ thumburl: `https://upload.wikimedia.org/${q}/960px-${n}.png`, mime: "image/png", width: 900, height: 700, extmetadata: { Artist: { value: `Ann ${n}` }, LicenseShortName: { value: "CC0" } } }] }]));
    return r.fulfill({ json: { query: { pages } }, headers: { "access-control-allow-origin": "*" } });
  });
  await page.route("https://upload.wikimedia.org/**", (r) => r.fulfill({ body: drawing, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }));
  await page.route("**/api/lesson", (r) => {
    const body = r.request().postDataJSON();
    asked.push(body);
    const say = asked.filter((a) => a.task === "pictures").length > 1 ? "Look at the new edge." : "See the veins in the picture?";
    const replies: Record<string, object> = {
      analyze: { data },
      script: { activities: written, drafted: [] },
      check: { issues: [] },
      // The second picture suits the leaves; none suits the roots.
      pictures: { slides: body.slides?.map((s: any) => (s.title === "Leaves" ? { id: s.id, pick: 2, shows: "Một chiếc lá có gân.", say: [say], after: 1 } : { id: s.id, pick: 0, shows: "", say: [], after: 0 })) },
    };
    return r.fulfill({ json: replies[body.task] });
  });
  return asked;
}

test("a prepared lesson gets the picture Gemini chose, her line about it goes with it, and she points at it in class", async ({ page }) => {
  const asked = await stubPictures(page);
  await page.goto("/prep");
  await page.getByRole("button", { name: "Tạo phiên soạn bài mới" }).click();
  await page.getByLabel("Lớp học *").selectOption("Lớp 11");
  await page.getByRole("button", { name: "Bắt đầu soạn" }).click();
  await page.getByRole("button", { name: /^Kế hoạch bài dạy/ }).click();
  await page.getByText("Tùy chỉnh nâng cao").click();
  await page.getByRole("button", { name: "Gói nâng cấp" }).click();
  await page.getByRole("button", { name: /Dùng kế hoạch mẫu: Quang hợp/ }).click();
  await page.getByRole("button", { name: "Soạn bài dạy với AI" }).click();
  await page.getByRole("button", { name: "Xác nhận, viết kịch bản" }).click();

  const teach = page.locator('[data-field="teach"]');
  await expect(teach).toHaveValue("Here's a leaf.\nSee the veins in the picture?\nIt makes food.");
  await expect(page.getByText("Một chiếc lá có gân.")).toBeVisible();
  const first = asked.find((a) => a.task === "pictures");
  expect(first.slides.map((s: any) => s.pictures.length)).toEqual([3, 3]);

  // Another picture: the one before isn't offered again, and the line about it is replaced.
  await page.getByRole("button", { name: "Đổi hình" }).click();
  await expect(teach).toHaveValue("Here's a leaf.\nLook at the new edge.\nIt makes food.");
  await expect(page.locator("img[src$='960px-3.png']").first()).toBeVisible(); // 2 was turned down: 1, 3, 4
  // Without a picture nothing is said about one.
  await page.getByRole("button", { name: "Bỏ hình" }).click();
  await expect(teach).toHaveValue("Here's a leaf.\nIt makes food.");
  await page.getByRole("button", { name: "Tìm hình" }).click();
  await expect(teach).toHaveValue("Here's a leaf.\nLook at the new edge.\nIt makes food.");
  // Nothing suited the roots.
  await page.getByRole("button", { name: /^Roots/ }).click();
  await expect(page.getByRole("button", { name: "Tìm hình" })).toBeVisible();

  await page.getByRole("button", { name: "Duyệt kịch bản" }).click();
  await page.getByRole("button", { name: "Lên lớp với cô giáo" }).click();
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  await lesson(page, "setVoice", "__simulated__");
  await lesson(page, "setRate", 2);
  await lesson(page, "setCenterTab", "slides");
  await lesson(page, "startLesson");
  await until(page, `s.explanations[0]?.complete`);
  const s = await state(page);
  expect(s.explanations[0].segments.map((x) => [x.text.slice(0, 11), x.bulletIndex ?? null]).slice(0, 3)).toEqual([["Here's a le", null], ["Look at the", -1], ["It makes fo", null]]);
});
