import { expect, test, type Page } from "@playwright/test";
import { lastFeed, lesson, state, until } from "./helpers";

// The VieNeu-TTS voice: /api/tts is faked in the browser (a tone per sentence), so the test needs no
// model. It checks that the server voice is picked for Vietnamese, plays sentence by sentence with
// the next sentence fetched ahead, and that the browser voice takes over when the server fails.

/** A 16-bit mono WAV tone, `seconds` long. */
function toneWav(seconds: number, rate = 8000): Buffer {
  const n = Math.max(1, Math.round(seconds * rate));
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / rate)), 44 + i * 2);
  return buf;
}

async function fakeVoiceServer(page: Page, opts: { fail?: () => boolean } = {}) {
  const spoken: string[] = [];
  await page.route("**/api/tts", async (route) => {
    const req = route.request();
    if (req.method() === "GET") {
      return route.fulfill({ json: { configured: true, online: true, model: "VieNeu-TTS (test)", voices: [{ id: "Binh", name: "Bình (nam miền Bắc)" }] } });
    }
    const { text, voice } = req.postDataJSON() as { text: string; voice: string };
    expect(voice).toBe("Binh");
    if (opts.fail?.()) return route.fulfill({ status: 502, json: { error: "synthesis failed: test" } });
    spoken.push(text);
    // Short audio so the test runs quickly: about 40 characters per second.
    return route.fulfill({ status: 200, contentType: "audio/wav", body: toneWav(Math.min(2, 0.2 + text.length / 40)) });
  });
  return spoken;
}

async function open(page: Page) {
  await page.goto("/?plan=pro&lang=vi&screen=class");
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  await lesson(page, "setCenterTab", "slides");
  // The teacher's click on Start gives the page permission to play sound.
  await page.mouse.click(5, 300);
}

test("VieNeu voice: picked for Vietnamese, plays sentence by sentence and fetches the next one ahead", async ({ page }) => {
  const spoken = await fakeVoiceServer(page);
  await open(page);
  await until(page, `s.engine === "server" && s.settings.voiceURI === "vieneu:Binh"`);
  await expect(page.getByTestId("voice-engine")).toHaveText(/Giọng VieNeu/);

  await lesson(page, "startLesson");
  // The first sentence's audio is playing (no longer loading) and the next one was already fetched.
  await until(page, `s.narration.state === "playing" && s.narration.loading === false && s.narration.texts.length > 0`);
  await expect.poll(() => spoken.length).toBeGreaterThanOrEqual(2);
  // Captions move with the audio and later sentences are spoken in order.
  await until(page, `s.narration.char > 0 || s.narration.seg > 0`);
  await expect.poll(() => spoken.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(4);
  const s = await state(page);
  const text = s.narration.texts.join(" ");
  expect(spoken.slice(0, 3).every((t) => text.includes(t) || s.feed.some((f) => f.text?.includes(t)))).toBe(true);
  // Lips follow the real audio in this window.
  await expect.poll(() => page.evaluate(() => (window as any).__lesson.audioLevel()), { timeout: 10_000 }).toBeGreaterThan(0);
  await lesson(page, "stop");
});

test("VieNeu voice: when the server fails, the lesson continues with another voice and says why", async ({ page }) => {
  let failing = false;
  await fakeVoiceServer(page, { fail: () => failing });
  await open(page);
  await until(page, `s.engine === "server"`);
  failing = true;
  await lesson(page, "startLesson");
  await until(page, `s.engine !== "server"`, 30_000);
  const s = await state(page);
  expect(s.tts.error).toContain("synthesis failed");
  expect(lastFeed(s, "system").text).toMatch(/VieNeu/);
  // Narration goes on with the fallback voice.
  await until(page, `s.narration.state === "playing" && (s.narration.char > 0 || s.narration.seg > 0)`);
  await lesson(page, "stop");
});
