import { expect, test } from "@playwright/test";
import { ask, cites, lastFeed, lesson, openApp, state, until } from "./helpers";

// The full lesson flow with the simulated instructor (no Gemini key).

test("loads the demo materials in simulated mode", async ({ page }) => {
  const { errors } = await openApp(page);
  const s = await state(page);
  expect(s.textbook.status).toBe("ready");
  expect(s.textbook.pageCount).toBe(9);
  expect(s.deck.slides).toHaveLength(8);
  expect(s.status).toBe("idle");
  expect(s.model.engine).toBe("simulated");
  await expect(page.getByText("Simulated AI · keyword retrieval")).toBeVisible();
  expect(errors).toEqual([]);
});

test("start, pause keeps the exact position, resume continues", async ({ page }) => {
  const { errors } = await openApp(page);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.status === "preparing"`);
  await until(page, `s.narration.tag === "lesson" && s.narration.char > 10`);
  expect((await state(page)).status).toBe("teaching");

  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const paused = (await state(page)).narration;
  await page.waitForTimeout(1200);
  const later = await state(page);
  expect(later.status).toBe("paused");
  expect([later.narration.seg, later.narration.char]).toEqual([paused.seg, paused.char]);

  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await until(page, `s.narration.state === "playing" && (s.narration.seg > ${paused.seg} || s.narration.char > ${paused.char})`);
  expect((await state(page)).status).toBe("teaching");
  expect(errors).toEqual([]);
});

test("a student question interrupts, is answered from the textbook, and the lesson resumes where it stopped", async ({ page }) => {
  await openApp(page);
  await lesson(page, "goToSlide", 3);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.narration.tag === "lesson" && s.narration.seg >= 1`);

  await ask(page, "Where does the oxygen released by plants come from?");
  await until(page, `s.status === "answering"`);
  const interrupted = (await state(page)).narration;
  await until(page, `s.resumeCountdown !== null`);
  const s = await state(page);
  const answer = lastFeed(s, "answer");
  expect(answer.text).toMatch(/water/i);
  expect(cites(answer.sources)).toContain("page 5");
  expect(answer.text).toMatch(/continue/i); // offers to resume

  await page.getByRole("button", { name: "Resume", exact: true }).first().click();
  await until(page, `s.narration.tag === "lesson" && s.narration.state === "playing"`);
  const resumed = (await state(page)).narration;
  expect(resumed.seg).toBe(interrupted.seg);
  expect(resumed.char).toBeGreaterThanOrEqual(interrupted.char - 30); // back to the same sentence
});

test("an answer to the check question gets feedback, and a follow-up question gets a new answer", async ({ page }) => {
  await openApp(page, { rate: 4 });
  await lesson(page, "goToSlide", 3);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.phase === "wait"`, 90_000);
  expect((await state(page)).openCheck).not.toBeNull();

  await ask(page, "it comes from water");
  await until(page, `s.resumeCountdown !== null`);
  let s = await state(page);
  expect(lastFeed(s, "answer").text).toMatch(/right|correct|exactly/i);
  expect(s.openCheck).toBeNull();

  await ask(page, "What does RuBisCO do?");
  await until(page, `s.feed.filter(f => f.kind === "answer").length === 2 && !s.answering`);
  await ask(page, "what is RuBP");
  await until(page, `s.feed.filter(f => f.kind === "answer").length === 3 && !s.answering`);
  s = await state(page);
  const [rubisco, rubp] = s.feed.filter((f) => f.kind === "answer").slice(1).map((f) => f.text);
  expect(rubisco).toMatch(/RuBisCO/);
  expect(rubp).toMatch(/RuBP/);
  expect(rubp).not.toBe(rubisco);
});

test("a question the materials don't cover is declined rather than invented", async ({ page }) => {
  await openApp(page);
  await ask(page, "Who invented the microscope?");
  await until(page, `s.feed.some(f => f.kind === "answer") && !s.answering`);
  const answer = lastFeed(await state(page), "answer");
  expect(answer.text).toMatch(/beyond what|doesn't cover|does not cover|not covered|can't give you a sourced/i);
  expect(cites(answer.sources).filter((c) => c.startsWith("page"))).toEqual([]);
});

test("explain further, citation opens the textbook, repeat, and stop", async ({ page }) => {
  await openApp(page, { rate: 4 });
  await lesson(page, "goToSlide", 3);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.phase === "wait"`, 90_000);

  await page.getByRole("button", { name: "Explain Further" }).click();
  await until(page, `(s.explanations[3]?.segments ?? []).some(x => x.kind === "further")`);

  await page.getByRole("button", { name: /Textbook p\. \d/ }).first().click();
  await until(page, `s.centerTab === "textbook"`);
  expect((await state(page)).textbookPage).toBeGreaterThan(1);

  await page.getByRole("button", { name: "Repeat" }).click();
  await until(page, `s.narration.tag === "lesson" && s.narration.seg === 0`);

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await until(page, `s.status === "idle" && !s.running && s.narration.tag === null`);
});

test("changing speed and volume keeps the position", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.narration.tag === "lesson" && s.narration.char > 20`);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const before = (await state(page)).narration;
  await lesson(page, "setRate", 1.5);
  await lesson(page, "setVolume", 0.3);
  const after = await state(page);
  expect([after.narration.seg, after.narration.char]).toEqual([before.seg, before.char]);
  expect(after.settings.rate).toBe(1.5);
  expect(after.settings.volume).toBe(0.3);
});

test("teaching language switches the instructor's phrasing", async ({ page }) => {
  await openApp(page, { rate: 4 });
  await lesson(page, "setLanguage", "es");
  await lesson(page, "goToSlide", 4);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.narration.tag === "lesson"`);
  const text = (await state(page)).explanations[4].segments.map((x) => x.text).join(" ");
  expect(text).toMatch(/libro de texto|Veamos|Comprobemos/);
});

test("guided demo asks a question, answers it, and resumes by itself", async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page, { rate: 3 });
  await page.getByRole("button", { name: "Guided demo" }).click();
  await until(page, `s.demo.draft.length > 20`, 90_000);
  await until(page, `s.status === "answering"`);
  await until(page, `s.resumeCountdown !== null`, 60_000);
  await until(page, `s.resumeCountdown === null && s.narration.tag === "lesson"`, 30_000);
  expect(lastFeed(await state(page), "answer").text).toMatch(/water/i);
});
