import { expect, test } from "@playwright/test";
import { lesson, state, until } from "./helpers";

// "Soạn bài" from a lesson plan (Gemini's reply is stubbed), then the class it opens.

const built = {
  title: "Quang hợp",
  subject: "Sinh học",
  grade: "Lớp 11",
  objectives: [],
  slides: [
    { title: "Quang hợp", bullets: ["Khái niệm"], teach: ["Chào các em."], question: { prompt: "Quang hợp thải ra khí gì?", options: ["Nitơ", "Oxi", "Hiđro", "Heli"], answer: "Oxi", hint: "Đó là khí chúng ta hít vào để thở." } },
    { title: "Củng cố", bullets: ["Tóm tắt"], teach: ["Chúng ta đã học xong."] },
  ],
};

test("a lesson from a plan: the boxes keep what is typed, and the class asks, hints and marks", async ({ page }) => {
  await page.route("**/api/lesson", (r) => r.fulfill({ json: built }));
  await page.goto("/prep");
  await page.getByRole("button", { name: "Gói nâng cấp" }).click();
  await page.getByRole("button", { name: /Dùng kế hoạch mẫu/ }).click();
  await page.getByRole("button", { name: "AI soạn bài giảng chi tiết" }).click();

  // Spaces and new lines survive typing; empty lines go when the box loses focus.
  const boxes = page.locator("form textarea");
  await boxes.first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\nHai từ mới \n");
  await expect(boxes.first()).toHaveValue("Khái niệm\nHai từ mới \n");
  await boxes.last().click(); // the answer choices
  await expect(boxes.first()).toHaveValue("Khái niệm\nHai từ mới");
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" nhẹ");
  await expect(boxes.last()).toHaveValue("Nitơ\nOxi\nHiđro\nHeli nhẹ");

  await page.getByRole("button", { name: "Lên lớp với cô giáo" }).click();
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  await lesson(page, "setVoice", "__simulated__");
  await lesson(page, "setRate", 2);
  await lesson(page, "setCenterTab", "slides");
  await lesson(page, "startLesson");

  await until(page, `s.phase === "wait"`);
  let s = await state(page);
  expect(s.deck.slides[0].bullets).toEqual(["Khái niệm", "Hai từ mới"]);
  expect(s.feed.filter((f) => f.kind === "check").map((f) => f.text)).toEqual(["Quang hợp thải ra khí gì? A. Nitơ; B. Oxi; C. Hiđro; D. Heli nhẹ"]);

  await lesson(page, "askQuestion", "A");
  await until(page, `s.openCheck?.hinted && !s.answering`);
  s = await state(page);
  const hint = s.feed.filter((f) => f.kind === "answer").at(-1)!.text;
  expect(hint).toContain("khí chúng ta hít vào để thở");
  expect(hint).not.toContain("Oxi");
  expect(hint.split("hít vào để thở").length, "the hint is said once").toBe(2);

  await lesson(page, "askQuestion", "Em chọn B ạ");
  await until(page, `s.feed.filter((f) => f.kind === "answer").length === 2 && !s.answering`);
  s = await state(page);
  expect(s.feed.filter((f) => f.kind === "answer").at(-1)!.text).toContain("Đúng rồi");
  expect(s.openCheck).toBeNull();
});

test("a basic-plan lesson: students answer the teacher's question, but can't interrupt with their own", async ({ page }) => {
  await page.route("**/api/lesson", (r) => r.fulfill({ json: { ...built, slides: built.slides.map((s) => (s.question ? { ...s, question: { ...s.question, hint: undefined } } : s)) } }));
  await page.goto("/prep");
  await page.getByRole("button", { name: /Dùng kế hoạch mẫu/ }).click();
  await page.getByRole("button", { name: "AI soạn bài giảng chi tiết" }).click();
  await page.getByRole("button", { name: "Lên lớp với cô giáo" }).click();
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  await lesson(page, "setVoice", "__simulated__");
  await lesson(page, "setRate", 2);
  await lesson(page, "setCenterTab", "slides");
  await lesson(page, "startLesson");
  await until(page, `s.phase === "wait"`);

  await lesson(page, "askQuestion", "Vì sao lá cây có màu xanh?");
  await until(page, `s.feed.some((f) => f.kind === "system" && f.text.startsWith("Gói cơ bản"))`);
  expect((await state(page)).feed.filter((f) => f.kind === "answer")).toHaveLength(0);

  // No hint in this plan: a wrong answer gets the right one straight away.
  await lesson(page, "askQuestion", "câu D");
  await until(page, `s.feed.some((f) => f.kind === "answer") && !s.answering`);
  const s = await state(page);
  expect(s.feed.find((f) => f.kind === "answer")!.text).toContain("Đáp án đúng là B. Oxi");
  expect(s.openCheck).toBeNull();
});
