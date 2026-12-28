import { expect, test } from "@playwright/test";
import { GET, POST } from "@/app/api/ttsforfree/[...op]/route";
import { findClip, narration, Voiceover, type VoiceoverApi } from "@/lib/prep/voiceover";
import { locate } from "@/lib/speech/recorded";
import { ApiError, backoff, pollJob, type PollOptions } from "@/lib/ttsforfree/poll";
import { readAudioUrl, readLimits, readStatus, statusPath, type JobStatus } from "@/lib/ttsforfree/protocol";

// TTSForFree behind a mocked fetch: no key, network or credits are used.

const KEY = "ttsff-secret-key";
const VOICE = "v1:a+b/c== ";
const realFetch = globalThis.fetch;
let seen: { url: string; method: string; key: string | null; body: any }[] = [];

function fake(handler: (path: string) => unknown) {
  seen = [];
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    seen.push({ url: u, method: init?.method ?? "GET", key: new Headers(init?.headers).get("x-api-key"), body: init?.body ? JSON.parse(String(init.body)) : null });
    const r = handler(u.replace("https://api.ttsforfree.com", ""));
    return r instanceof Response ? r : Response.json(r);
  }) as typeof fetch;
}
const ctx = (path: string) => ({ params: Promise.resolve({ op: path.split("?")[0].split("/") }) });
const get = (path: string, headers?: HeadersInit) => GET(new Request(`http://test/api/ttsforfree/${path}`, { headers }), ctx(path));
const post = (path: string, body: unknown, type = "application/json") => POST(new Request(`http://test/api/ttsforfree/${path}`, { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) }), ctx(path));

// This file's tests share globalThis.fetch.
test.describe.configure({ mode: "serial" });
test.beforeEach(() => void (process.env.TTSFORFREE_API_KEY = KEY));
test.afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.TTSFORFREE_API_KEY;
});

test("without a key every call says so and nothing is sent", async () => {
  delete process.env.TTSFORFREE_API_KEY;
  fake(() => ({}));
  for (const r of [await get("languages"), await post("jobs", { text: "Chào", voice: VOICE })]) {
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "not configured" });
  }
  expect(seen).toHaveLength(0);
});

test("languages, limits and voices come from the live lists, with voice tokens untouched", async () => {
  fake((p) =>
    p.includes("GetListLanguage") ? { Id: 1, Data: [{ Id: 1, Code: "vi", Name: "Vietnamese", NameVi: "Tiếng Việt" }, { Code: "vi", Name: "lặp" }, { Name: "không mã" }] }
    : p.includes("GetConfigMaxLength") ? { Id: 1, Data: 5000, RemainingCharacters: 1200, LimitBlocksMultiVoice: 9 }
    : p.includes("GetListVoice") ? { Id: 1, TotalRows: 2, Data: [{ VoiceName: VOICE, FreindlyName: "Mai", LanguageCode: "vi", CanUse: true, BaseCreditsPerCharacter: 1.5 }, ...(p.includes("pageSize=2") ? [{ VoiceName: "v1:pro", FreindlyName: "Lan", CanUse: false }] : [])] }
    : p.includes("GetMyFavorites") ? { Id: 1, Data: [{ Voice: "v1:fav", VoiceShortName: "vi-VN-HoaiMyNeural", FriendlyName: "Hoài My" }] }
    : { Data: { Voices: [{ VoiceName: "v1:mine", DisplayName: "Cô Lan" }] } },
  );
  expect(await (await get("languages")).json()).toEqual({ languages: [{ code: "vi", name: "Tiếng Việt" }] });
  expect(await (await get("limits")).json()).toEqual({ maxChars: 5000, remaining: 1200 });
  expect((await (await get("voices?lang=vi")).json()).voices).toEqual([{ voice: VOICE, name: "Mai", lang: "vi", credits: 1.5 }, { voice: "v1:pro", name: "Lan", locked: true }]);
  expect((await (await get("favorites")).json()).voices[0]).toEqual({ voice: "v1:fav", name: "Hoài My" });
  expect((await (await get("custom")).json()).voices[0]).toMatchObject({ voice: "v1:mine", name: "Cô Lan" });
  expect(seen[2].url).toBe("https://api.ttsforfree.com/api/Common/GetListVoice?lang=vi&type=singlevoice");
  expect(seen.every((s) => s.key === KEY)).toBe(true);

  await get(`voice?name=${encodeURIComponent(VOICE)}`);
  expect(new URL(seen.at(-1)!.url).searchParams.get("voiceName")).toBe(VOICE);
});

test("a reply of an unknown shape is an error to retry, not an empty list", async () => {
  fake(() => ({ Data: "?" }));
  expect((await get("voices?lang=vi")).status).toBe(502);
  expect(readLimits({ LimitBlocksMultiVoice: 9 }).maxChars).toBeNull();
});

test("one text and one voice go to CreateBy; status is read from the endpoint of the job's kind", async () => {
  fake((p) => (p.includes("CreateBy") ? { Id: 12345, Message: "Proccessing", Status: "PENDING", Data: "", ExpectUrl: "https://cdn.test/not-yet.mp3" } : { Id: 12345, Status: "PENDING", ExpectUrl: "https://cdn.test/not-yet.mp3" }));
  expect(await (await post("jobs", { text: " Chào các em. ", voice: VOICE })).json()).toEqual({ id: "12345" });
  expect(seen[0]).toMatchObject({ url: "https://api.ttsforfree.com/api/TTS/CreateBy", method: "POST", body: { Texts: "Chào các em.", Voice: VOICE } });
  await get("status/12345?kind=single");
  await get("status/12345?kind=multi");
  await get("status/12345?kind=srt");
  expect(seen.slice(1).map((s) => s.url.split("ttsforfree.com")[1])).toEqual(["/api/TTS/Status/12345", "/api/TTS/Multi/Status/12345", "/api/TTS/Multi/Status/12345"]);
  expect(statusPath("srt", "x")).toBe("/api/TTS/Multi/Status/x");
});

test("bad requests never reach TTSForFree, and a create without an id is an error", async () => {
  fake(() => ({ Message: "Success" }));
  expect((await post("jobs", { text: "", voice: VOICE })).status).toBe(400);
  expect((await post("jobs", { text: "Chào", voice: "" })).status).toBe(400);
  expect((await post("jobs", { text: "Chào", voice: VOICE }, "text/plain")).status).toBe(415);
  expect((await get("status/..%2Fx")).status).toBe(400);
  expect((await get("history")).status).toBe(404);
  expect(seen).toHaveLength(0);
  expect((await post("jobs", { text: "Chào", voice: VOICE })).status).toBe(502);
});

test("errors keep the server's message and Retry-After, never the key", async () => {
  fake(() => Response.json({ Message: `slow down ${KEY}` }, { status: 429, headers: { "retry-after": "7" } }));
  const r = await get("languages");
  expect(r.status).toBe(429);
  expect(r.headers.get("retry-after")).toBe("7");
  const { error } = await r.json();
  expect(error).toContain("slow down");
  expect(error).not.toContain(KEY);
  fake(() => ({ Id: -1, Message: "Không đủ credit" }));
  const c = await post("jobs", { text: "Chào", voice: VOICE });
  expect([c.status, (await c.json()).error]).toEqual([422, "Không đủ credit"]);
  fake(() => new Response("Invalid signature or timestamp.", { status: 400 }));
  const wrongKey = await get("languages");
  expect(wrongKey.status).toBe(401);
  expect((await wrongKey.json()).error).toContain("kiểm tra TTSFORFREE_API_KEY");
});

test("statuses: only SUCCESS/200 is complete, ERROR/-100 is final, the rest waits", () => {
  const s = (o: object) => readStatus(o).state;
  expect([s({ Status: "SUCCESS" }), s({ StatusId: 200 }), s({ Status: "success" })]).toEqual(["done", "done", "done"]);
  expect([s({ Status: "ERROR" }), s({ StatusId: -100, Status: "x" })]).toEqual(["error", "error"]);
  expect([s({ Status: "PENDING" }), s({ StatusId: 100 }), s({ StatusId: 150 }), s({})]).toEqual(Array(4).fill("pending"));
  const url = "https://cdn.test/a.mp3";
  expect(readAudioUrl({ StatusId: 150, Data: url })).toBeNull();
  expect(readAudioUrl({ Status: "PENDING", ExpectUrl: url })).toBeNull();
  expect(readAudioUrl({ StatusId: 200, Data: url })).toBe(url);
  expect(readAudioUrl({ Status: "SUCCESS", FinalAudioUrl: url })).toBe(url);
  expect(readAudioUrl({ Status: "SUCCESS", Data: "http://insecure.test/a.mp3" })).toBeNull();
});

test("the audio is passed on without sending the key to the file's address", async () => {
  fake((p) => (p.includes("/Status/") ? { Status: "SUCCESS", Data: "https://cdn.test/a.mp3" } : new Response("mp3", { headers: { "content-type": "audio/mpeg", "content-length": "3" } })));
  const r = await get("audio/12345?download=bai 1.mp3");
  expect(await r.text()).toBe("mp3");
  expect(r.headers.get("content-disposition")).toBe('attachment; filename="bai-1.mp3"');
  expect(seen.map((s) => s.key)).toEqual([KEY, null]);
  fake(() => ({ StatusId: 100 }));
  expect((await get("audio/12345")).status).toBe(409);
});

// ---------------------------------------------------------------- waiting for a job
type Step = JobStatus["state"] | ApiError;
function poll(steps: Step[], extra: Partial<PollOptions> = {}) {
  const calls: number[] = [];
  let open = 0;
  const ctrl = new AbortController();
  const run = pollJob({
    kind: "single", id: "j", signal: ctrl.signal, intervalMs: 10, ...extra,
    async fetchStatus() {
      expect(++open, "checks don't overlap").toBe(1);
      calls.push(Date.now());
      await new Promise((r) => setTimeout(r, 15)); // slower than the interval
      open--;
      const s = steps[Math.min(calls.length - 1, steps.length - 1)];
      if (s instanceof Error) throw s;
      return { state: s, message: s === "error" ? "Giọng không hỗ trợ" : undefined };
    },
  });
  return { run, calls, ctrl };
}

test("polling goes on through pending states until the job succeeds", async () => {
  const p = poll(["pending", "pending", "done"]);
  expect(await p.run).toEqual({ state: "done" });
  expect(p.calls).toHaveLength(3);
});

test("a failed job is final and carries the server's message", async () => {
  const p = poll(["pending", "error"]);
  expect(await p.run).toEqual({ state: "error", message: "Giọng không hỗ trợ" });
  expect(p.calls).toHaveLength(2);
});

test("polling gives up after its time, and stops at once when cancelled", async () => {
  expect(await poll(["pending"], { timeoutMs: 80 }).run).toEqual({ state: "stalled", reason: "timeout" });
  const p = poll(["pending"]);
  setTimeout(() => p.ctrl.abort(), 40);
  await expect(p.run).rejects.toThrow();
  const n = p.calls.length;
  await new Promise((r) => setTimeout(r, 60));
  expect(p.calls).toHaveLength(n);
});

test("429 waits as long as asked; server errors back off; a refusal isn't repeated", async () => {
  const p = poll([new ApiError("busy", 429, 0.2), new ApiError("down", 503), "done"]);
  expect(await p.run).toEqual({ state: "done" });
  expect(p.calls[1] - p.calls[0]).toBeGreaterThanOrEqual(200);
  const no = poll([new ApiError("khóa sai", 401)]);
  expect(await no.run).toEqual({ state: "stalled", reason: "refused", message: "khóa sai" });
  expect(no.calls).toHaveLength(1);
  expect(await poll([new ApiError("down")], { maxFailures: 3, intervalMs: 1 }).run).toMatchObject({ reason: "unreachable" });

  expect(backoff(0, 9, 5000, () => 0)).toBe(9000);
  expect([0, 1, 2, 9].map((n) => backoff(n, undefined, 5000, () => 0))).toEqual([5000, 10000, 20000, 60000]);
  expect(backoff(0, undefined, 5000, () => 1)).toBe(3750);
});

// ---------------------------------------------------------------- the lesson's voice
function memory(full = false) {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error("full");
      m.set(k, v);
    },
  };
}
function maker(api: Partial<VoiceoverApi>, storage = memory()) {
  const created: string[] = [];
  const full: VoiceoverApi = {
    createJob: async (text) => `job-${text}`,
    getStatus: async () => ({ state: "done" }),
    ...api,
  };
  const make = full.createJob;
  full.createJob = (t, v) => (created.push(t), make(t, v));
  const v = new Voiceover("l1", full, () => undefined, storage, { intervalMs: 5, maxFailures: 2 });
  return { v, created, storage };
}
const stateOf = (v: Voiceover, text: string) => findClip(v.audio, text, "V")?.state;

test("double clicks, a second tab and unchanged slides don't create another paid job", async () => {
  const a = maker({});
  a.v.generate(["A", "B", "C", "A"], "V");
  a.v.generate(["A", "B", "C"], "V");
  const tab = maker({}, a.storage);
  tab.v.generate(["A"], "V");
  await expect.poll(() => ["A", "B", "C"].map((t) => stateOf(a.v, t))).toEqual(["done", "done", "done"]);
  a.v.generate(["A", "B", "D"], "V");
  await expect.poll(() => stateOf(a.v, "D")).toBe("done");
  expect(a.created.sort()).toEqual(["A", "B", "C", "D"]);
  expect(tab.created).toEqual([]);
});

test("after a refresh the wait goes on with the same job", async () => {
  const before = maker({ getStatus: async () => ({ state: "pending" }) });
  before.v.generate(["A"], "V");
  await expect.poll(() => stateOf(before.v, "A")).toBe("waiting");
  before.v.dispose();

  const checked: string[] = [];
  const after = maker({ getStatus: async (_k, id) => (checked.push(id), { state: "done" }) }, before.storage);
  after.v.resume();
  await expect.poll(() => stateOf(after.v, "A")).toBe("done");
  expect(checked).toEqual(["job-A"]);
  expect(after.created).toEqual([]);
});

test("a create that got no answer is not repeated until the teacher asks", async () => {
  let lost = true;
  const a = maker({
    createJob: async (t) => {
      if (lost) throw new ApiError("no answer", 504);
      return `job-${t}`;
    },
  });
  a.v.generate(["A"], "V");
  await expect.poll(() => stateOf(a.v, "A")).toBe("unknown");
  a.v.generate(["A"], "V");
  await new Promise((r) => setTimeout(r, 30));
  expect(a.created).toEqual(["A"]);
  lost = false;
  a.v.remake("A", "V");
  await expect.poll(() => stateOf(a.v, "A")).toBe("done");
  expect(a.created).toEqual(["A", "A"]);
});

test("a page closed while asking leaves the slide in doubt, not asked again", () => {
  const storage = memory();
  maker({ createJob: () => new Promise(() => {}) }, storage).v.generate(["A"], "V");
  const after = maker({}, storage);
  after.v.resume();
  expect(stateOf(after.v, "A")).toBe("unknown");
  expect(after.created).toEqual([]);
});

test("failed status checks stall the slide; checking again creates nothing", async () => {
  let down = true;
  const a = maker({
    getStatus: async () => {
      if (down) throw new ApiError("down", 503);
      return { state: "done" };
    },
  });
  a.v.generate(["A"], "V");
  await expect.poll(() => stateOf(a.v, "A")).toBe("stalled");
  down = false;
  a.v.recheck("job-A");
  await expect.poll(() => stateOf(a.v, "A")).toBe("done");
  expect(a.created).toEqual(["A"]);
});

test("creating retries after 429 only; a refusal is an error; no storage means no job", async () => {
  let n = 0;
  const busy = maker({
    createJob: async () => {
      if (n++ < 2) throw new ApiError("busy", 429, 0);
      return "job";
    },
  });
  busy.v.generate(["A"], "V");
  await expect.poll(() => stateOf(busy.v, "A"), { timeout: 5000 }).toBe("done");
  const poor = maker({ createJob: () => Promise.reject(new ApiError("Không đủ credit", 422)) });
  poor.v.generate(["A"], "V");
  await expect.poll(() => findClip(poor.v.audio, "A", "V")).toMatchObject({ state: "error", message: "Không đủ credit" });
  expect(poor.created).toHaveLength(1);
  const full = maker({}, memory(true));
  full.v.generate(["A"], "V");
  await expect.poll(() => stateOf(full.v, "A")).toBe("error");
  expect(full.created).toEqual([]);
});

test("stopping keeps the jobs already made and creates no more", async () => {
  const a = maker({ getStatus: async () => ({ state: "pending" }) });
  a.v.generate(["A", "B", "C", "D"], "V");
  await expect.poll(() => a.created.length).toBe(2);
  a.v.cancel();
  await new Promise((r) => setTimeout(r, 40));
  expect(a.created).toEqual(["A", "B"]);
  expect(["A", "B"].map((t) => stateOf(a.v, t))).toEqual(["stalled", "stalled"]);
});

test("a slide is read as the class says it, and sentences are found where the reading is", () => {
  const text = narration({ title: "", bullets: [], teach: ["Chào các em.", " "], question: { prompt: "Khí gì?", options: ["Oxi", "Nitơ"], answer: "Oxi" } });
  expect(text).toBe("Chào các em. Khí gì? A. Oxi; B. Nitơ");
  const long = `Giỏi lắm. ${"x".repeat(200)} Giỏi lắm. Hết.`;
  expect(locate(long, "Giỏi lắm.", 0)).toBe(0);
  expect(locate(long, "Giỏi lắm.", 205)).toBe(211);
  expect(locate(long, "Khác.", 0)).toBe(-1);
});
