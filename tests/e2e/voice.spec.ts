import { expect, test } from "@playwright/test";
import { lastFeed, lesson, openApp, state, until } from "./helpers";

// Speech recognition is replaced with a fake that streams words like the real browser API.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any;
    w.__sayText = "What does RuBisCO do in the Calvin cycle";
    class FakeRecognition {
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      private t: ReturnType<typeof setInterval> | undefined;
      start() {
        const words: string[] = w.__sayText.split(" ");
        let i = 0;
        this.t = setInterval(() => {
          i++;
          const final = i >= words.length;
          this.onresult?.({ resultIndex: 0, results: [{ isFinal: final, 0: { transcript: words.slice(0, i).join(" ") } }] });
          if (final) {
            clearInterval(this.t);
            setTimeout(() => this.onend?.(), 200);
          }
        }, 150);
      }
      stop() {
        clearInterval(this.t);
        this.onend?.();
      }
      abort() {
        clearInterval(this.t);
        this.onerror?.({ error: "aborted" });
        this.onend?.();
      }
    }
    w.SpeechRecognition = FakeRecognition;
  });
});

test("a spoken question pauses the lesson, shows the live transcript, and is answered", async ({ page }) => {
  await openApp(page);
  await lesson(page, "goToSlide", 4);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.narration.tag === "lesson" && s.narration.seg >= 1`);

  await page.getByRole("button", { name: "Ask by voice" }).click();
  await until(page, `s.status === "listening" && s.listening.interim.length > 0`);
  expect((await state(page)).narration.state).toBe("paused");

  await until(page, `s.resumeCountdown !== null`);
  const s = await state(page);
  const q = lastFeed(s, "student");
  expect(q.text).toBe("What does RuBisCO do in the Calvin cycle");
  expect(q.author).toMatch(/spoken/);
  expect(lastFeed(s, "answer").text).toMatch(/RuBisCO/);
});

test("cancelling a voice question resumes the lesson", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Start Lesson" }).click();
  await until(page, `s.narration.tag === "lesson" && s.narration.char > 5`);
  await page.getByRole("button", { name: "Ask by voice" }).click();
  await until(page, `s.status === "listening"`);
  await page.getByRole("button", { name: "Cancel voice question" }).click();
  await until(page, `s.status === "teaching" && s.narration.state === "playing"`);
  expect((await state(page)).feed.filter((f) => f.kind === "student")).toHaveLength(0);
});
