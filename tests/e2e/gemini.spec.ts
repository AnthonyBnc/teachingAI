import { expect, test } from "@playwright/test";
import { aiRequests, ask, cites, lastFeed, lesson, openApp, state, stubGemini, until } from "./helpers";

// The Gemini client, parser and orchestration, against a stubbed /api/ai (no key, no network).

test("teaches from Gemini's streamed explanation and drops invalid citations", async ({ page }) => {
  await stubGemini(page);
  const { errors } = await openApp(page, { rate: 4 });
  await until(page, `s.model.engine === "gemini"`);
  await expect(page.getByText(/Gemini \(stub-model\)/).first()).toBeVisible();

  await lesson(page, "goToSlide", 3);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.narration.tag === "lesson"`);
  const s = await state(page);
  const ex = s.explanations[3];
  expect(ex.segments.map((x) => x.kind)).toEqual(["intro", "concept", "question"]);
  expect(ex.segments[1].bulletIndex).toBe(0);
  const pages = cites(ex.segments[1].sources).filter((c) => c.startsWith("page"));
  expect(pages).not.toContain("page 99");
  expect(pages.length).toBe(1);
  expect(ex.checkQuestion?.text).toBe("What is the main idea of slide 4?");

  const [req] = await aiRequests(page);
  expect(req.task).toBe("explain");
  expect(req.slide.number).toBe(4);
  expect(req.passages.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("starts speaking an answer before Gemini has finished writing it", async ({ page }) => {
  await stubGemini(page, { firstChunkMs: 600, chunkSize: 10, chunkDelayMs: 120 });
  await openApp(page);
  await until(page, `s.model.engine === "gemini"`);
  await lesson(page, "goToSlide", 4);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.narration.tag === "lesson"`, 90_000);

  const asked = await page.evaluate(() => performance.now());
  await ask(page, "What does RuBisCO do?");
  await page.waitForFunction(() => (window as any).__lesson.getState().narration.tag === "answer", null, { polling: 20 });
  const speaking = await page.evaluate(() => performance.now());
  await until(page, `s.resumeCountdown !== null`);
  const answerReq = (await aiRequests(page)).find((r) => r.task === "answer");
  expect(answerReq.endedAt).not.toBeNull();
  expect(speaking).toBeLessThan(answerReq.endedAt); // speech began mid-stream
  expect(speaking - asked).toBeLessThan(3000);
});

test("sends the conversation and open check question, and handles an assessment", async ({ page }) => {
  await stubGemini(page);
  await openApp(page, { rate: 4 });
  await until(page, `s.model.engine === "gemini"`);
  await lesson(page, "goToSlide", 3);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.phase === "wait"`, 90_000);

  await ask(page, "Why does this happen?");
  await until(page, `s.resumeCountdown !== null`);
  await ask(page, "because of the light");
  await until(page, `s.feed.filter(f => f.kind === "answer").length === 2 && s.resumeCountdown !== null`);

  const answers = (await aiRequests(page)).filter((r) => r.task === "answer");
  expect(answers.map((r) => r.history.length)).toEqual([0, 1]);
  expect(answers[1].openCheck).toBe("What is the main idea of slide 4?");
  const s = await state(page);
  expect(lastFeed(s, "answer").text).toMatch(/Exactly right/);
  expect(s.openCheck).toBeNull();
});

test("prepares the next slide while the current one plays, and redoes it after a language change", async ({ page }) => {
  test.setTimeout(180_000);
  await stubGemini(page, { firstChunkMs: 2500 });
  await openApp(page, { rate: 4 });
  await until(page, `s.model.engine === "gemini"`);
  await lesson(page, "goToSlide", 1);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.slideIndex === 1 && s.phase === "narrate"`, 60_000);

  // Slide 3 is requested while slide 2 is still being narrated.
  await page.waitForFunction(() => (window as any).__aiRequests.some((r: any) => r.slide.number === 3), null, { timeout: 10_000 });
  expect((await state(page)).slideIndex).toBe(1);

  await lesson(page, "setLanguage", "es");
  await page.waitForFunction(() => (window as any).__aiRequests.some((r: any) => r.slide.number === 3 && r.language === "es"), null, { timeout: 10_000 });

  await until(page, `s.slideIndex === 2 && s.phase === "narrate"`, 90_000);
  const s = await state(page);
  expect(s.prepSteps.find((p) => p.id === "generate")?.detail).toMatch(/advance|previous slide/);
  expect(s.explanations[2].segments[0].text).toMatch(/^\[es\]/);
});

test("falls back to the simulated instructor when Gemini fails, and says so", async ({ page }) => {
  await stubGemini(page, { status: 503, error: "Gemini is overloaded right now (high demand at Google). Try again shortly." });
  await openApp(page);
  await until(page, `s.model.engine === "gemini"`);
  await ask(page, "Where does the oxygen released by plants come from?");
  await until(page, `s.feed.some(f => f.kind === "answer") && !s.answering`);
  const s = await state(page);
  expect(lastFeed(s, "answer").text).toMatch(/water/i); // simulated, grounded answer
  expect(s.feed.some((f) => f.kind === "system" && /overloaded/.test(f.text))).toBe(true);
  expect(s.model.engine).toBe("gemini"); // a temporary failure doesn't switch engines
});

test("an empty Gemini reply falls back to the simulated instructor, labelled as such", async ({ page }) => {
  await stubGemini(page, { emptyFor: ["explain"] });
  await openApp(page, { rate: 4 });
  await until(page, `s.model.engine === "gemini"`);
  await lesson(page, "goToSlide", 3);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.narration.tag === "lesson"`);
  const s = await state(page);
  const ex = s.explanations[3];
  expect(ex.segments.some((x) => x.text.trim().length > 20)).toBe(true); // the slide is still taught
  expect(ex.by).toEqual({ label: expect.stringMatching(/Simulated/), simulated: true });
  expect(s.feed.some((f) => f.kind === "system" && /empty reply/.test(f.text))).toBe(true);
  await until(page, `s.explanations[3].complete`);
  await expect(page.getByText(/Composed from slide 4.*simulated instructor/)).toBeVisible();
});

test("the coordinator can switch between Gemini and the simulated instructor", async ({ page }) => {
  await stubGemini(page);
  await openApp(page);
  await until(page, `s.model.engine === "gemini"`);
  await lesson(page, "setAiEngine", "simulated");
  let s = await state(page);
  expect(s.model.engine).toBe("simulated");
  expect(s.model.label).toMatch(/Simulated/);
  await lesson(page, "setAiEngine", "gemini");
  s = await state(page);
  expect(s.model.engine).toBe("gemini");
});


/** Records every detail the "generate" preparation step shows from now on. */
async function watchGenerateDetails(page: import("@playwright/test").Page) {
  await page.evaluate(() => {
    const w = window as any;
    w.__generateDetails = [];
    w.__lesson.subscribe(() => {
      const d = w.__lesson.getState().prepSteps.find((p: any) => p.id === "generate")?.detail;
      if (d && w.__generateDetails.at(-1) !== d) w.__generateDetails.push(d);
    });
  });
  return () => page.evaluate(() => (window as any).__generateDetails as string[]);
}

test("a slide explained before a language change is rewritten in the new language when revisited", async ({ page }) => {
  test.setTimeout(120_000);
  await stubGemini(page);
  await openApp(page, { rate: 4 });
  await until(page, `s.model.engine === "gemini"`);
  await lesson(page, "goToSlide", 3);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.phase === "wait"`, 90_000);
  expect((await state(page)).explanations[3].segments[0].text).toMatch(/^\[en\]/);

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const details = await watchGenerateDetails(page);
  await lesson(page, "setLanguage", "es");
  expect(lastFeed(await state(page), "system").text).toMatch(/explained again when revisited or repeated/);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.slideIndex === 3 && s.phase === "narrate"`, 60_000);

  const s = await state(page);
  expect(await details()).toContain("Rewriting for Español");
  expect(s.explanations[3].segments[0].text).toMatch(/^\[es\]/);
  expect(s.explanations[3].settings).toEqual({ language: "es", difficulty: "intermediate" });
  const explains = (await aiRequests(page)).filter((r) => r.task === "explain" && r.slide.number === 4);
  expect(explains.map((r) => r.language)).toEqual(["en", "es"]);
});

test("repeat after a difficulty change explains the slide again at the new level", async ({ page }) => {
  test.setTimeout(120_000);
  await stubGemini(page);
  await openApp(page, { rate: 4 });
  await until(page, `s.model.engine === "gemini"`);
  await lesson(page, "goToSlide", 3);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.phase === "wait"`, 90_000);

  const details = await watchGenerateDetails(page);
  await lesson(page, "setDifficulty", "beginner");
  await page.getByRole("button", { name: "Repeat" }).click();
  await until(page, `s.slideIndex === 3 && s.phase === "narrate" && s.explanations[3]?.settings?.difficulty === "beginner"`, 60_000);

  const s = await state(page);
  expect(await details()).toContain("Rewriting for beginner level");
  expect(s.feed.some((f) => f.author === "decision" && /settings changed/.test(f.text))).toBe(true);
  const explains = (await aiRequests(page)).filter((r) => r.task === "explain" && r.slide.number === 4);
  expect(explains.map((r) => r.difficulty)).toEqual(["intermediate", "beginner"]);
});

test("an unchanged slide is reused rather than generated again", async ({ page }) => {
  test.setTimeout(120_000);
  await stubGemini(page);
  await openApp(page, { rate: 4 });
  await until(page, `s.model.engine === "gemini"`);
  await lesson(page, "goToSlide", 3);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.phase === "wait"`, 90_000);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const details = await watchGenerateDetails(page);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.slideIndex === 3 && s.phase === "narrate"`, 60_000);

  expect(await details()).toContain("Reusing the explanation generated earlier");
  expect((await aiRequests(page)).filter((r) => r.task === "explain" && r.slide.number === 4)).toHaveLength(1);
});
