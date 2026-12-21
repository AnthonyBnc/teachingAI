import { expect, test } from "@playwright/test";
import { lastFeed, openApp, state, until } from "./helpers";

// Presenting on a second screen: the slide show opens in its own window (the projector), and the
// teacher's window becomes the console. Headless Chromium has one screen, so "Separate window" is chosen.

async function presentInWindow(page: import("@playwright/test").Page, button: RegExp) {
  await page.getByRole("combobox", { name: "Present on" }).click();
  await page.getByRole("option", { name: "Separate window (projector)" }).click();
  const [projector] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: button }).click()]);
  await expect(projector.getByTestId("projector")).toBeVisible({ timeout: 30_000 });
  return projector;
}

test("Standard: the projector shows the cat and the conversation; the teacher's device asks and coordinates", async ({ page }) => {
  const { errors } = await openApp(page, { plan: "standard", screen: "setup" });
  const projector = await presentInWindow(page, /Start chatting/);
  const projectorErrors: string[] = [];
  projector.on("pageerror", (e) => projectorErrors.push(e.message));

  // The teacher's window is now the console: conversation with the input, and the settings.
  await expect(page.locator("[data-screen=presenter]")).toBeVisible();
  await expect(page.getByTestId("presenting-on")).toContainText("separate window");
  // The projector has the conversation but no typing box.
  await expect(projector.getByTestId("chat-conversation")).toBeVisible();
  await expect(projector.getByLabel("Student question")).toHaveCount(0);

  await page.getByLabel("Student question").fill("Why are leaves green?");
  await page.keyboard.press("Enter");
  await until(page, "!s.answering && s.feed.filter((f) => f.kind === 'answer').length >= 2");
  const answer = lastFeed(await state(page), "answer").text;
  await expect(projector.getByTestId("chat-conversation")).toContainText("Why are leaves green?");
  await expect(projector.getByTestId("chat-conversation")).toContainText(answer.slice(0, 30));

  // Tapping the cat on the board reaches the lesson in the teacher's window.
  const before = (await state(page)).poke;
  await projector.getByRole("button", { name: "Tap the cat" }).click();
  await until(page, `s.poke === ${before + 1}`);

  // Closing the projector window ends the slide show.
  await projector.close();
  await expect(page.locator("[data-screen=setup]")).toBeVisible();
  expect(errors).toEqual([]);
  expect(projectorErrors).toEqual([]);
});

test("Pro: the projector shows the 3D classroom while the console runs the lesson; ending closes it", async ({ page }) => {
  test.slow(); // the 3D classroom renders in software on CI
  await openApp(page, { screen: "setup" });
  await page.getByRole("button", { name: "Select slide 3" }).click();
  const projector = await presentInWindow(page, /^From slide 3/);
  await expect(projector.getByTestId("classroom")).toBeVisible();
  await expect(projector.getByTestId("classroom")).toHaveAttribute("data-board-title", (await state(page)).deck.slides[2].title, { timeout: 60_000 });

  // The console has the controls and the slide, but not the 3D classroom.
  await expect(page.locator("[data-screen=presenter]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Lesson" })).toBeVisible();
  await expect(page.getByTestId("classroom")).toHaveCount(0);
  await until(page, "s.running && s.slideIndex === 2");

  // Moving to the next slide on the console moves the board on the projector.
  await page.getByRole("button", { name: "Next slide" }).first().click();
  await expect(projector.getByTestId("classroom")).toHaveAttribute("data-board-title", (await state(page)).deck.slides[3].title);

  // Ending the slide show closes the projector window and pauses the lesson.
  await page.getByRole("button", { name: "End slide show" }).click();
  await expect(page.locator("[data-screen=setup]")).toBeVisible();
  await expect.poll(() => projector.isClosed()).toBe(true);
  expect((await state(page)).paused).toBe(true);
});
