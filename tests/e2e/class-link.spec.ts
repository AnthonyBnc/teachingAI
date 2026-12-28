import { expect, test, type Page } from "@playwright/test";
import { draftPlanData } from "@/lib/prep/script";
import { addVersion, approve, newLesson } from "@/lib/prep/workflow";
import { state, until } from "./helpers";

// Soạn bài → setup → class, and back to the script.

const make = (id: string, title: string, approved: boolean) => {
  const base = newLesson("Plan", "pro", draftPlanData(`Bài: ${title}`, { title, subject: "Science", grade: "Lớp 5" }), "draft");
  const written = addVersion(base, [{ id: "a1", name: title, type: "knowledge", minutes: 5, objectiveIds: [], students: "", expected: "", resources: [], parts: [{ title, bullets: ["Point"], teach: ["Hello everyone.", `Today we learn about ${title}.`] }] }], "teacher", "");
  return { ...(approved ? approve(written) : written), id };
};
const ready = async (page: Page, title: string) => {
  await page.waitForFunction((t) => (window as any).__lesson?.ready && (window as any).__lesson.getState().deck.slides[0]?.title === t, title, { timeout: 60_000 });
};

test("a prepared lesson goes through setup to the class, and back to its script", async ({ page }, info) => {
  await page.addInitScript((lessons) => {
    if (!localStorage.getItem("prep-lessons-moved")) for (const l of lessons) localStorage.setItem(`prep-lesson:${l.id}`, JSON.stringify(l));
    localStorage.setItem("prep-lessons-moved", "1");
  }, [make("les1", "Volcanoes", true), make("les2", "Rivers", true), make("les3", "Deserts", false)]);

  // From the sidebar: the demo, with the prepared lessons in the list; a draft can't be taught yet.
  await page.goto("/?plan=pro");
  await ready(page, "Photosynthesis");
  const picker = page.getByRole("combobox", { name: "Lesson", exact: true });
  await expect(picker).toHaveText("Demo lesson");
  await expect(page.getByRole("link", { name: "Edit this lesson" })).toHaveCount(0);
  await picker.click();
  await expect(page.getByRole("option", { name: /Deserts · script not approved yet/ })).toBeDisabled();
  await page.getByRole("option", { name: "Rivers" }).click();
  await ready(page, "Rivers");
  await expect(picker).toHaveText("Rivers");

  await page.screenshot({ path: info.outputPath("setup.png") });

  // To its script and out again with "Lên lớp": setup opens on that lesson.
  await page.getByRole("link", { name: "Edit this lesson" }).click();
  await page.waitForURL(/\/prep\?session=/);
  const box = page.locator("form textarea").nth(1);
  await expect(box).toHaveValue(/Today we learn about Rivers/);
  await page.screenshot({ path: info.outputPath("prep.png") });
  await box.fill("Welcome back.\nRivers carry water to the sea.");
  await page.getByRole("button", { name: "Duyệt kịch bản" }).click();
  await expect(page.getByRole("button", { name: "Lên lớp với cô giáo", exact: true })).toBeEnabled();

  // The browser's Back finds the new script too.
  await page.goBack();
  await ready(page, "Rivers");
  expect((await state(page)).deck.slides[0].notes).toContain("Rivers carry water");
  await page.goForward();
  await page.getByRole("button", { name: "Lên lớp với cô giáo", exact: true }).click();
  await ready(page, "Rivers");
  await expect(page.locator("[data-screen=setup]")).toBeVisible();

  await page.getByTestId("start-class").click();
  await expect(page.locator("[data-screen=class]")).toBeVisible();
  await until(page, `s.running && s.deck.slides[0].title === "Rivers"`);
  await page.getByTestId("back-to-setup").click();
  await expect(picker).toHaveText("Rivers");

  // The sidebar's class link and the list both lead back to the demo.
  await page.getByRole("link", { name: "Lên lớp với cô giáo AI" }).click();
  await ready(page, "Photosynthesis");
  await expect(picker).toHaveText("Demo lesson");
});
