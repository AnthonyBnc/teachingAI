import { expect, test } from "@playwright/test";
import { lesson, openApp } from "./helpers";

test("the 3D teacher page shows the classroom's teacher, who gestures and waves when tapped", async ({ page }) => {
  const errors: string[] = [];
  const models: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => /\.(vrm|glb)$/.test(new URL(r.url()).pathname) && models.push(new URL(r.url()).pathname));
  await page.goto("/studio");
  const view = page.getByTestId("studio-teacher");
  await expect(view).toHaveAttribute("data-state", "ready", { timeout: 90_000 });
  expect(models).toContain("/models/teacher.vrm");
  expect(models).not.toContain("/teacher/teacher.glb");

  await page.getByRole("button", { name: "Giảng bài" }).click();
  await expect(view).toHaveAttribute("data-gesture", "explain");
  await page.getByRole("img", { name: /Cô giáo 3D/ }).click();
  await expect(view).toHaveAttribute("data-gesture", "wave");
  await expect(view).toHaveAttribute("data-gesture", "rest");

  // Every outfit, hairstyle and extra can be put on, and the choice is kept.
  for (const name of ["Ngang vai", "Buộc đuôi ngựa", "Áo ngắn tay"]) await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByLabel("Hoa thêu trên tà áo")).toBeDisabled();
  await page.getByRole("button", { name: "Áo dài", exact: true }).click();
  await page.getByRole("button", { name: "Tím", exact: true }).click();
  await page.getByRole("button", { name: "Bạc", exact: true }).click();
  for (const name of ["Cầm sách", "Đeo kính"]) await page.getByLabel(name).check();
  await expect(page.getByLabel("Hoa thêu trên tà áo")).toBeChecked();
  await expect(page.getByLabel("Độ giống ảnh")).toBeDisabled(); // no photo yet
  await page.reload();
  await expect(view).toHaveAttribute("data-state", "ready", { timeout: 90_000 });
  for (const name of ["Buộc đuôi ngựa", "Áo dài", "Tím", "Bạc"]) await expect(page.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Đeo kính")).toBeChecked();

  // Leaving the page frees the view without errors.
  await page.getByRole("link", { name: "Soạn bài cho cô giảng" }).click();
  await expect(page).toHaveURL(/\/prep$/);
  expect(errors).toEqual([]);
});

test("Pro: the classroom's teacher wears the look saved in the studio, and changes when it changes", async ({ page }) => {
  test.slow(); // the 3D classroom renders in software on CI
  const warnings: string[] = [];
  page.on("console", (m) => m.type() !== "log" && /own look/.test(m.text()) && warnings.push(m.text()));
  page.on("pageerror", (e) => warnings.push(e.message));
  const save = (look: object) => page.evaluate((l) => localStorage.setItem("teacher-look", JSON.stringify(l)), look);
  await page.addInitScript(() => localStorage.setItem("teacher-look", JSON.stringify({ hair: "pony", outfit: "aodai", book: true })));
  await openApp(page, { classroom: true });
  const room = page.getByTestId("classroom");
  await expect(room).toHaveAttribute("data-teacher", "ready", { timeout: 90_000 });
  await expect(room).toHaveAttribute("data-outfit", "aodai");
  // She still walks to the board and points in it.
  await lesson(page, "startLesson");
  await expect(room).toHaveAttribute("data-gesture", "point", { timeout: 120_000 });
  await lesson(page, "stop");

  // The same teacher is kept between lessons: she takes the new look, and her own when it is chosen again.
  for (const [look, outfit] of [
    [{ hair: "shoulder", outfit: "tee" }, "tee"],
    [{}, "jacket"],
  ] as const) {
    await lesson(page, "setCenterTab", "slides");
    await expect(room).toHaveCount(0);
    await save(look);
    await lesson(page, "setCenterTab", "classroom");
    await expect(room).toHaveAttribute("data-teacher", "ready", { timeout: 60_000 });
    await expect(room).toHaveAttribute("data-outfit", outfit);
  }
  expect(warnings).toEqual([]);
});
