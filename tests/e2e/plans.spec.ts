import { expect, test } from "@playwright/test";
import { lastFeed, lesson, openApp, state, until } from "./helpers";

// The two demo plans: Standard (chat with the study cat) and Pro (3D classroom teacher).

test("Standard: the study cat waits, then answers a Vietnamese question from the textbook while its mouth moves", async ({ page }) => {
  const { errors } = await openApp(page, { plan: "standard", lang: "vi", rate: 1 });
  // It greets in the chat but does not start teaching.
  await expect(page.getByTestId("chat-history")).toContainText("mèo AI");
  let s = await state(page);
  expect(s.running).toBe(false);
  expect(s.textbook.fileName).toContain("quang-hop");

  // The 3D study cat (public/models/cat.glb) replaces the drawn one once loaded.
  await expect(page.locator("[data-cat=ready]")).toBeAttached({ timeout: 60_000 });

  await page.getByLabel("Câu hỏi của học sinh").fill("Quang hợp là gì?");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-pose=talk]")).toBeVisible();
  // The mouth opens and closes while it speaks.
  const mouths = new Set<string>();
  for (let i = 0; i < 25; i++) {
    const m = await page.getByTestId("cat-mouth").getAttribute("data-mouth").catch(() => null);
    if (m) mouths.add(m);
    await page.waitForTimeout(60);
  }
  expect([...mouths].some((m) => Number(m) > 0.15)).toBe(true);
  expect(mouths.size).toBeGreaterThan(2);

  await until(page, "!s.answering && s.narration.state === null");
  s = await state(page);
  const answer = lastFeed(s, "answer");
  expect(answer.text).toContain("Quang hợp là quá trình");
  expect(answer.sources?.some((x) => x.kind === "textbook")).toBe(true);
  expect(s.running).toBe(false);
  expect(errors).toEqual([]);
});

test("Standard: quick actions stay on the topic just discussed, and the cat says mình/bạn", async ({ page }) => {
  await openApp(page, { plan: "standard", lang: "vi" });
  const box = page.getByLabel("Câu hỏi của học sinh");
  const answers = (s: Awaited<ReturnType<typeof state>>) => s.feed.filter((f) => f.kind === "answer").length;
  const ask = async (send: () => Promise<void>) => {
    const before = answers(await state(page));
    await send();
    await until(page, `!s.answering && s.feed.filter((f) => f.kind === 'answer').length > ${before}`);
    return lastFeed(await state(page), "answer").text;
  };
  const teacher = /(^|\s)(em|cô|các em)(\s|[,.!?])/i;

  const first = await ask(async () => {
    await box.fill("Vì sao lá cây có màu xanh?");
    await page.keyboard.press("Enter");
  });
  expect(first).toContain("xanh lục");
  expect(first).not.toMatch(teacher);

  const quick = page.getByTestId("quick-actions");
  const summary = await ask(() => quick.getByRole("button", { name: "Tóm tắt" }).click());
  expect(summary).toContain("Mình tóm tắt nhanh");
  expect(summary).toContain("xanh lục");
  expect(summary).not.toContain("Tóm tắt đầu vào");

  const quiz = await ask(() => quick.getByRole("button", { name: "Đố mình" }).click());
  expect(quiz).toMatch(/^Đố bạn nè!/);
  expect(quiz).not.toMatch(/bước sóng/);
  expect((await state(page)).openCheck).not.toBeNull();

  const verdict = await ask(async () => {
    await box.fill("sắc tố màu xanh lục hấp thụ ánh sáng cho quang hợp");
    await page.keyboard.press("Enter");
  });
  expect(verdict).toMatch(/^(Chính xác|Bạn đúng một phần|Chưa đúng lắm)/);
  expect(verdict).not.toMatch(teacher);
  expect((await state(page)).openCheck).toBeNull();
});

test("Standard: small talk gets a friendly reply, and tapping the cat makes it react", async ({ page }) => {
  await openApp(page, { plan: "standard", lang: "en" });
  await page.getByLabel("Student question").fill("Hi there!");
  await page.keyboard.press("Enter");
  await until(page, "!s.answering && s.feed.filter((f) => f.kind === 'answer').length >= 2");
  const s = await state(page);
  const reply = lastFeed(s, "answer");
  expect(reply.text).toMatch(/study cat|ask me/i);
  expect(reply.sources ?? []).toEqual([]);

  await until(page, "s.narration.state === null");
  const before = s.poke;
  await page.getByRole("button", { name: "Tap the cat" }).click();
  expect((await state(page)).poke).toBe(before + 1);
  await expect(page.locator("[data-pose]")).not.toHaveAttribute("data-pose", "idle");
});

test("with one screen, the slide show fills this screen and Esc ends it; the plan is chosen in setup, without a Vietnamese option", async ({ page }) => {
  test.slow(); // presenting opens the 3D classroom, which renders in software on CI
  const { errors } = await openApp(page, { plan: "pro", lang: "en", screen: "setup" });
  // Setup, like PowerPoint's normal view: slide thumbnails, the selected slide with its notes, and the settings.
  await expect(page.locator("[data-screen=setup]")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Select slide/ })).toHaveCount(8);
  await page.getByRole("button", { name: "Select slide 4" }).click();
  expect((await state(page)).slideIndex).toBe(3);
  await expect(page.getByText((await state(page)).deck.slides[3].notes.slice(0, 40))).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Lesson" })).toHaveCount(0);

  // "From slide 4" starts the lesson there; with no second screen, the slide show fills this screen.
  await page.getByRole("button", { name: "From slide 4" }).click();
  await expect(page.locator("[data-screen=class]")).toBeVisible();
  await until(page, "s.running && s.slideIndex === 3");
  expect(new URL(page.url()).searchParams.get("screen")).toBe("class");
  await expect(page.getByRole("button", { name: "Start Lesson" })).toBeVisible();

  // Esc goes back to setup and pauses the lesson.
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-screen=setup]")).toBeVisible();
  expect((await state(page)).paused).toBe(true);

  // The plan is chosen in setup. Vietnamese is not among the languages.
  await page.getByRole("radio", { name: "Standard" }).click();
  expect((await state(page)).plan).toBe("standard");
  await expect(page.getByRole("radio", { name: "vi", exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Teaching language" }).click();
  await expect(page.getByRole("option")).toHaveText(["English", "Español", "Français"]);
  await page.screenshot({ path: test.info().outputPath("setup.png") });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Start chat/i }).click();
  await expect(page.getByLabel("Student question")).toBeVisible();
  await page.getByTestId("back-to-setup").click();
  await page.getByRole("radio", { name: "Pro" }).click();
  // F5 presents from the beginning, as in PowerPoint.
  await page.keyboard.press("F5");
  await expect(page.getByRole("button", { name: "Start Lesson" })).toBeVisible();
  await until(page, "s.running");
  expect((await state(page)).slideIndex).toBe(0);
  // The choice is remembered. ("/" alone is the landing page; ?mode=class opens the class app.)
  await page.goto("/?mode=class&lang=vi");
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  const s = await state(page);
  expect(s.plan).toBe("pro");
  expect(s.settings.uiLanguage).toBe("en");
  await expect(page.locator("[data-screen=setup]")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Pro: the classroom board shows the slide, or a chalkboard when the slides are removed", async ({ page }) => {
  // The 3D classroom renders in software on CI machines without a GPU, which slows everything down.
  test.slow();
  await openApp(page, { classroom: true });
  const room = page.getByTestId("classroom");
  await expect(room).toBeVisible();
  await expect(room).toHaveAttribute("data-board", "slide");
  await expect(room).toHaveAttribute("data-teacher", /ready|error/, { timeout: 90_000 });

  await lesson(page, "removeDeck");
  let s = await state(page);
  expect(s.deck.derived).toBe(true);
  expect(s.deck.slides.length).toBeGreaterThan(2);
  await expect(room).toHaveAttribute("data-board", "chalkboard");
  await expect(page.getByText("No slides · chalkboard").first()).toBeVisible();

  // The lesson still runs, teaching the topics taken from the textbook.
  await lesson(page, "goToSlide", 1);
  await lesson(page, "startLesson");
  await until(page, "s.narration.tag === 'lesson' && s.narration.state === 'playing'", 180_000);
  s = await state(page);
  expect(s.explanations[1].segments.length).toBeGreaterThan(1);
  await expect(page.getByTestId("classroom-caption")).toBeVisible();

  await lesson(page, "stop");
  await lesson(page, "restoreSample", "deck");
  await until(page, "s.deck.status === 'ready' && !s.deck.derived", 120_000);
  await expect(room).toHaveAttribute("data-board", "slide");
});
