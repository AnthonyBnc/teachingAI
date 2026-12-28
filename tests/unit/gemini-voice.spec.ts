import { expect, test } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { GET, POST } from "@/app/api/voice/route";
import { GEMINI_VOICES, looksVietnamese, MAX_CHARS } from "@/lib/gemini-voice/voices";
import { toWav } from "@/lib/gemini-voice/wav";
import { findClip, Voiceover, type VoiceoverApi } from "@/lib/prep/voiceover";
import { ApiError } from "@/lib/ttsforfree/poll";

// Gemini voices behind a mocked fetch: no key, network or quota is used.

const KEY = "gemini-secret-key";
const pcm = Buffer.from([1, 0, 2, 0]);
const spoken = (mimeType = "audio/L16;codec=pcm;rate=24000") => ({
  candidates: [{ content: { parts: [{ inlineData: { mimeType, data: pcm.toString("base64") } }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 100 },
});
const refusal = (code: number, message: string) => Response.json({ error: { code, message, status: "X" } }, { status: code });

const realFetch = globalThis.fetch;
const cwd = process.cwd();
let seen: { url: string; body: any }[] = [];
function fake(...replies: (object | Response)[]) {
  seen = [];
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    const r = replies[Math.min(seen.length, replies.length) - 1];
    return r instanceof Response ? r.clone() : Response.json(r);
  }) as typeof fetch;
}
const ask = (body: object = { text: "Hello class.", voice: "Sulafat" }) => POST(new Request("http://x/api/voice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

test.beforeEach(() => {
  process.chdir(mkdtempSync(path.join(tmpdir(), "voice-"))); // the usage record is written here
  process.env.GEMINI_API_KEY = KEY;
  delete process.env.GEMINI_TTS_MODEL;
});
test.afterEach(() => {
  process.chdir(cwd);
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch = realFetch;
});

test("a text is read by the chosen voice and comes back as a playable file", async () => {
  fake(spoken());
  const res = await ask();
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("audio/wav");
  const out = Buffer.from(await res.arrayBuffer());
  expect(out.subarray(0, 4).toString()).toBe("RIFF");
  expect(out.readUInt32LE(24)).toBe(24_000);
  expect(out.subarray(44)).toEqual(pcm);
  expect(seen).toHaveLength(1);
  expect(seen[0].url).toContain("models/gemini-3.8-flash-tts:generateContent");
  expect(seen[0].url).not.toContain(KEY);
  expect(seen[0].body.contents[0].parts[0].text).toMatch(/\n\nHello class\.$/);
  expect(seen[0].body.generationConfig).toMatchObject({ responseModalities: ["AUDIO"], speechConfig: { languageCode: "en-US", voiceConfig: { prebuiltVoiceConfig: { voiceName: "Sulafat" } } } });
});

test("a WAV or MP3 reply is passed on as it is", () => {
  const wav = toWav(pcm, "audio/L16;rate=16000").data;
  expect(wav.readUInt32LE(24)).toBe(16_000);
  expect(toWav(wav, "audio/wav")).toEqual({ data: wav, type: "audio/wav" });
  expect(toWav(wav, "")).toEqual({ data: wav, type: "audio/wav" });
  expect(toWav(pcm, "audio/mp3")).toEqual({ data: pcm, type: "audio/mp3" });
});

test("bad requests and a missing key never reach Gemini", async () => {
  fake(spoken());
  expect((await ask({ text: "A", voice: "Nobody" })).status).toBe(400);
  expect((await ask({ text: " ", voice: "Kore" })).status).toBe(400);
  expect((await ask({ text: "x".repeat(MAX_CHARS + 1), voice: "Kore" })).status).toBe(413);
  expect((await POST(new Request("http://x", { method: "POST", body: "{}" }))).status).toBe(415);
  expect(await (await GET()).json()).toEqual({ configured: true });
  delete process.env.GEMINI_API_KEY;
  expect(await (await GET()).json()).toEqual({ configured: false });
  expect((await ask()).status).toBe(503);
  expect(seen).toHaveLength(0);
});

test("a reply without audio is asked for once more; a cut-off reading is an error", async () => {
  fake({ candidates: [{ content: { parts: [{ text: "Xin chào" }] } }] }, spoken());
  expect((await ask()).status).toBe(200);
  expect(seen).toHaveLength(2);
  fake({ candidates: [] });
  expect((await ask()).status).toBe(502);
  expect(seen).toHaveLength(2);
  const cut = spoken();
  cut.candidates[0].finishReason = "MAX_TOKENS";
  fake(cut);
  expect((await ask()).status).toBe(422);
  expect(seen).toHaveLength(1);
});

test("too many requests says how long to wait; a used-up day and a wrong key don't ask for a retry", async () => {
  fake(refusal(429, 'Quota exceeded. "retryDelay": "31.5s"'));
  const busy = await ask();
  expect([busy.status, busy.headers.get("retry-after")]).toEqual([429, "32"]);
  fake(refusal(429, "Quota exceeded: GenerateRequestsPerDayPerProjectPerModel-FreeTier"));
  expect((await ask()).status).toBe(403);
  expect(seen).toHaveLength(1);
  fake(refusal(400, `API key not valid: ${KEY}`));
  const wrong = await ask();
  expect(wrong.status).toBe(403);
  expect(await wrong.text()).not.toContain(KEY);
  fake(refusal(404, "model not found"));
  expect((await (await ask()).json()).error).toContain("GEMINI_TTS_MODEL");
});

test("a Vietnamese text is told apart from an English one with a few Vietnamese words", () => {
  expect(looksVietnamese("Hôm nay chúng ta học bài quang hợp ở thực vật.")).toBe(true);
  expect(looksVietnamese("Number five is năm in Vietnamese. Let's count: one, two, three, four, five.")).toBe(false);
});

test("each voice is listed once", () => {
  expect(new Set(GEMINI_VOICES.map((v) => v.name)).size).toBe(30);
});

test("a Gemini recording is ready at once, never polled, and a failure can simply be made again", async () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  let down = true;
  let made = 0;
  const api: VoiceoverApi = {
    isDirect: (v) => v.startsWith("gemini:"),
    createJob: async () => {
      if (down) throw new ApiError("Gemini đang gặp sự cố", 502);
      return `gemini-${++made}`;
    },
    getStatus: () => Promise.reject(new Error("must not be asked")),
  };
  const v = new Voiceover("l1", api, () => undefined, storage, { intervalMs: 5 });
  const V = "gemini:Sulafat";
  v.generate(["A"], V);
  await expect.poll(() => findClip(v.audio, "A", V)).toMatchObject({ state: "error", message: "Gemini đang gặp sự cố" });
  down = false;
  v.generate(["A", "B", "C"], V);
  await expect.poll(() => v.audio.clips.map((c) => c.state)).toEqual(["done", "done", "done"]);
  v.generate(["A", "B", "C"], V);
  await new Promise((r) => setTimeout(r, 30));
  expect(made).toBe(3);
});
