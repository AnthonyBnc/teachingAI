import { expect, test, type Page } from "@playwright/test";
import { draftPlanData } from "@/lib/prep/script";
import { addVersion, approve, newLesson } from "@/lib/prep/workflow";
import { lesson, state, until } from "./helpers";

// "Giọng đọc cho bài": an approved lesson read beforehand with TTSForFree. This app's /api/ttsforfree
// is faked in the browser (its route is covered by the unit tests), so nothing is spent.

const slides = [
  { title: "Quang hợp", bullets: ["Khái niệm"], teach: ["Chào các em.", "Hôm nay chúng ta học bài quang hợp ở thực vật."] },
  { title: "Củng cố", bullets: ["Tóm tắt"], teach: ["Chúng ta đã học xong bài hôm nay."] },
];
const part = (id: string, s: (typeof slides)[0]) => ({ id, name: s.title, type: "knowledge" as const, minutes: 5, objectiveIds: [], students: "", expected: "", resources: [], parts: [s] });
const base = newLesson("Kế hoạch", "pro", draftPlanData("Bài: Quang hợp", { title: "Quang hợp", subject: "Sinh học", grade: "Lớp 11" }), "draft");
const prepared = { ...approve(addVersion(base, [part("a1", slides[0]), part("a2", slides[1])], "teacher", "")), id: "les1" };

/** One second of tone for every 20 characters. */
function wav(seconds: number, rate = 8000) {
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / rate)), 44 + i * 2);
  return b;
}

async function fakeTts(page: Page) {
  const s = { jobs: [] as { text: string; voice: string }[], statuses: 0, ready: false, failVoices: 0, played: [] as string[], limit: 5000 };
  await page.route("**/api/ttsforfree/**", async (r) => {
    const url = new URL(r.request().url());
    const [op, id] = url.pathname.replace("/api/ttsforfree/", "").split("/");
    if (op === "jobs") {
      s.jobs.push(r.request().postDataJSON());
      return r.fulfill({ json: { id: `job-${s.jobs.length}` } });
    }
    if (op === "status") {
      s.statuses++;
      return r.fulfill({ json: s.ready ? { state: "done" } : { state: "pending" } });
    }
    if (op === "audio") {
      s.played.push(id);
      return r.fulfill({ contentType: "audio/wav", body: wav((s.jobs[Number(id.slice(4)) - 1]?.text.length ?? 40) / 20) });
    }
    if (op === "voices" && s.failVoices-- > 0) return r.fulfill({ status: 502, json: { error: "tạm hỏng" } });
    const en = url.searchParams.get("lang") === "en-US";
    const replies: Record<string, object> = {
      languages: { languages: [{ code: "en-US", name: "English" }, { code: "vi-VN", name: "Tiếng Việt" }] },
      limits: { maxChars: s.limit },
      voices: { voices: en ? [{ voice: "v1:jenny", name: "Jenny", credits: 1 }] : [{ voice: "v1:mai", name: "Mai", credits: 2 }, { voice: "v1:fav", name: "Lan" }] },
      favorites: { voices: [{ voice: "v1:fav", name: "Lan", lang: "vi-VN", credits: 3 }] },
      custom: { voices: [{ voice: "v1:own", name: "Giọng cô Hoa" }] },
      voice: { voice: url.searchParams.get("name"), name: "x", about: "Ấm áp", preview: "https://cdn.test/p.mp3" },
    };
    return r.fulfill({ json: replies[op] });
  });
  await page.addInitScript((l) => {
    if (localStorage.getItem("prep-lesson:les1")) return;
    localStorage.setItem("prep-lesson:les1", JSON.stringify(l));
    localStorage.setItem("prep-session:ses1", JSON.stringify({ id: "ses1", title: "Phiên", grade: "Lớp 11", subject: "Sinh học", lessonId: "les1", practice: [], createdAt: 1, updatedAt: 1 }));
  }, prepared);
  return s;
}
async function open(page: Page) {
  await page.goto("/prep?session=ses1");
  const panel = page.getByRole("region", { name: "Giọng đọc cho bài" });
  const tab = page.getByRole("button", { name: /Kế hoạch bài dạy & kịch bản giảng/ });
  await expect(panel.or(tab).first()).toBeVisible();
  if (!(await panel.isVisible())) await tab.click();
  await expect(panel).toBeVisible();
  return panel;
}

test("voices load by language in groups, with retry, cost and limits; a voice of another language is dropped", async ({ page }) => {
  const s = await fakeTts(page);
  s.failVoices = 1;
  const panel = await open(page);
  await expect(panel.getByRole("alert")).toContainText("tạm hỏng");
  await panel.getByRole("button", { name: "Thử lại" }).click();
  const lang = panel.getByLabel("Ngôn ngữ");
  const voice = panel.getByRole("combobox", { name: "Giọng", exact: true });
  await expect(lang).toHaveValue("vi-VN");
  await expect(voice).toBeEnabled();
  expect(await voice.locator("optgroup").evaluateAll((g) => g.map((x) => [(x as HTMLOptGroupElement).label, x.children.length]))).toEqual([["Giọng yêu thích", 1], ["Giọng của tôi", 1], ["Tất cả giọng", 1]]);

  await voice.selectOption("v1:mai");
  const chars = slides.map((x) => x.teach.join(" ").length).reduce((a, b) => a + b);
  await expect(panel).toContainText(`${chars} ký tự, khoảng ${chars * 2} credit`);
  await expect(panel).toContainText("Ấm áp");
  await expect(panel.getByLabel("Nghe thử giọng")).toHaveAttribute("src", "https://cdn.test/p.mp3");

  await lang.selectOption("en-US");
  await expect(voice).toBeEnabled();
  await expect(voice).toHaveValue("");
  await expect(panel.getByRole("button", { name: /Tạo giọng đọc/ })).toBeDisabled();

  s.limit = 40;
  await page.reload();
  await open(page);
  await expect(panel.getByRole("alert")).toContainText("slide 1 dài hơn 40 ký tự");
  expect(s.jobs).toHaveLength(0);
});

test("one job per slide, a refresh goes on waiting, and the class plays the recordings", async ({ page }) => {
  const s = await fakeTts(page);
  const panel = await open(page);
  await panel.getByRole("combobox", { name: "Giọng", exact: true }).selectOption("v1:own");
  await panel.getByRole("button", { name: "Tạo giọng đọc cho 2 slide" }).dblclick();
  await expect(panel.getByText("Đang tạo…").first()).toBeVisible();
  expect(s.jobs).toEqual(slides.map((x) => ({ text: x.teach.join(" "), voice: "v1:own" })));

  s.ready = true;
  await page.reload();
  await open(page);
  await expect(panel.getByText("(2/2 slide)")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Đã tạo đủ" })).toBeDisabled();
  await expect(panel.getByRole("link", { name: "Tải MP3" }).first()).toHaveAttribute("href", "/api/ttsforfree/audio/job-1?download=quang-hop-1.mp3");
  expect(s.jobs).toHaveLength(2);

  await page.getByRole("button", { name: "Lên lớp với cô giáo" }).click();
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  await until(page, `s.settings.voiceURI === "__recorded__"`);
  await lesson(page, "setCenterTab", "slides");
  await page.mouse.click(5, 300);
  await lesson(page, "startLesson");
  await until(page, `s.narration.state === "playing" && !s.narration.loading && s.narration.seg === 1 && s.narration.char > 5`);
  await expect.poll(() => page.evaluate(() => (window as any).__lesson.audioLevel())).toBeGreaterThan(0);
  expect(s.played).toContain("job-1");

  // A pause keeps the place, and the reading goes on from it.
  await lesson(page, "pause");
  const { seg, char } = (await state(page)).narration;
  expect(await page.evaluate(() => (window as any).__lesson.audioLevel())).not.toBeGreaterThan(0);
  await lesson(page, "resume");
  await until(page, `s.narration.seg === ${seg} && s.narration.char > ${char}`);
  await until(page, `s.phase === "complete" || s.slideIndex === 1 && s.narration.state === "playing" && !s.narration.loading`);
  expect(new Set(s.played)).toEqual(new Set(["job-1", "job-2"]));
  expect(s.jobs).toHaveLength(2);
});
