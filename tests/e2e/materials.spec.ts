import { expect, test } from "@playwright/test";
import path from "node:path";
import { openApp, state, until } from "./helpers";

const samples = path.join(__dirname, "..", "..", "public", "samples");

test("uploading a PPTX replaces the deck, and it can be reset to the demo", async ({ page }, info) => {
  await openApp(page, { screen: "setup" });
  const copy = info.outputPath("my-deck.pptx");
  require("node:fs").copyFileSync(path.join(samples, "photosynthesis-lesson-demo.pptx"), copy);
  await page.locator("input[type=file][accept*=pptx]").setInputFiles(copy);
  await until(page, `s.deck.fileName === "my-deck.pptx" && s.deck.status === "ready"`);
  const s = await state(page);
  expect(s.deck.source).toBe("upload");
  expect(s.deck.slides).toHaveLength(8);
  expect(s.deck.slides[3].notes.length).toBeGreaterThan(0); // speaker notes extracted

  await page.getByRole("button", { name: "Reset to demo" }).first().click();
  await until(page, `s.deck.source === "sample" && s.deck.status === "ready"`);
});

test("an invalid PDF shows an error instead of crashing", async ({ page }, info) => {
  const { errors } = await openApp(page, { screen: "setup" });
  const bad = info.outputPath("bad.pdf");
  require("node:fs").writeFileSync(bad, "not a pdf");
  await page.locator("input[type=file][accept*=pdf]").setInputFiles(bad);
  await until(page, `s.textbook.fileName === "bad.pdf" && s.textbook.status === "error"`);
  expect((await state(page)).textbook.error).toMatch(/Could not read this PDF/);
  await expect(page.getByText(/Could not read this PDF/).first()).toBeVisible();
  expect(errors).toEqual([]);
});
