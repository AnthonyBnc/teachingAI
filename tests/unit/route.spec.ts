import { expect, test } from "@playwright/test";
import { GET, POST } from "@/app/api/ai/route";

// The route is exercised with a fake Gemini API behind a mocked fetch, so no key or network is used.

type Call = { model: string; thinking: string; maxTokens?: number };
type Handler = (call: Call & { signal?: AbortSignal }) => Response | Promise<Response>;
let calls: Call[] = [];
const realFetch = globalThis.fetch;

function fakeGemini(handler: Handler) {
  calls = [];
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    if (!u.includes("generativelanguage.googleapis.com")) return realFetch(url, init);
    const body = JSON.parse(String(init?.body ?? "{}"));
    const call = { model: u.match(/models\/([^:]+)/)?.[1] ?? "?", thinking: body.generationConfig?.thinkingConfig?.thinkingLevel ?? "none" };
    calls.push({ ...call, maxTokens: body.generationConfig?.maxOutputTokens });
    return handler({ ...call, signal: init?.signal ?? undefined });
  }) as typeof fetch;
}

const sse = (...texts: string[]) =>
  texts.map((text) => `data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text }] } }] })}\n\n`).join("");
const ok = (...texts: string[]) => new Response(sse(...texts), { status: 200, headers: { "content-type": "text/event-stream" } });
const fail = (code: number, status: string, message: string) =>
  new Response(JSON.stringify({ error: { code, message, status } }), { status: code, headers: { "content-type": "application/json" } });
/** Never answers until the request is aborted. */
const hang = (signal?: AbortSignal) =>
  new Promise<Response>((_, reject) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));

const answerBody = {
  task: "answer",
  language: "en",
  question: "What is photosynthesis?",
  slide: { number: 1, title: "Photosynthesis", bullets: [], notes: "", isTitleSlide: false },
  passages: [],
  outline: ["Photosynthesis"],
  history: [],
  offerResume: true,
};
const post = (body: unknown = answerBody) => POST(new Request("http://test/api/ai", { method: "POST", body: JSON.stringify(body) }));

function setEnv(vars: Record<string, string>) {
  for (const k of Object.keys(process.env)) if (k.startsWith("GEMINI_")) delete process.env[k];
  Object.assign(process.env, { GEMINI_API_KEY: "test-key", ...vars });
}

test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test("GET reports whether a key is configured, without revealing it", async () => {
  setEnv({ GEMINI_MODEL: "model-get" });
  const status = await GET().json();
  expect(status).toEqual({ configured: true, provider: "gemini", model: "model-get" });
  delete process.env.GEMINI_API_KEY;
  expect((await GET().json()).configured).toBe(false);
});

test("rejects invalid requests and a missing key", async () => {
  setEnv({});
  expect((await post({ task: "nonsense" })).status).toBe(400);
  delete process.env.GEMINI_API_KEY;
  const res = await post();
  expect(res.status).toBe(503);
  expect((await res.json()).error).toMatch(/GEMINI_API_KEY is not set/);
});

test("streams Gemini's text back", async () => {
  setEnv({ GEMINI_MODEL: "model-ok" });
  fakeGemini(() => ok("@@ concept | sources: none\n", "Plants make sugar from light."));
  const res = await post();
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("@@ concept | sources: none\nPlants make sugar from light.");
  expect(calls).toEqual([{ model: "model-ok", thinking: "MINIMAL", maxTokens: 1024 }]); // answers use minimal thinking
});

test("a rejected thinking level steps down once and is remembered", async () => {
  setEnv({ GEMINI_MODEL: "model-thinking" });
  fakeGemini(({ thinking }) => (thinking === "MINIMAL" ? fail(400, "INVALID_ARGUMENT", "Thinking level MINIMAL is not supported.") : ok("Fine.")));
  expect(await (await post()).text()).toBe("Fine.");
  expect(calls.map((c) => c.thinking)).toEqual(["MINIMAL", "LOW"]);
  calls = [];
  await (await post()).text();
  expect(calls.map((c) => c.thinking)).toEqual(["LOW"]); // no retry on later requests
});

test("without a thinking level, the reply gets room for the model's own thinking", async () => {
  setEnv({ GEMINI_MODEL: "model-nothink", GEMINI_THINKING_LEVEL: "OFF" });
  fakeGemini(() => ok("Fine."));
  await (await post()).text();
  expect(calls[0].thinking).toBe("none");
  expect(calls[0].maxTokens).toBeGreaterThanOrEqual(8192);
});

test("refuses requests sent by other websites", async () => {
  setEnv({ GEMINI_MODEL: "model-xsite" });
  fakeGemini(() => ok("Should not be called."));
  const res = await POST(new Request("http://test/api/ai", { method: "POST", body: JSON.stringify(answerBody), headers: { "sec-fetch-site": "cross-site" } }));
  expect(res.status).toBe(403);
  expect(calls).toHaveLength(0);
  const same = await POST(new Request("http://test/api/ai", { method: "POST", body: JSON.stringify(answerBody), headers: { "sec-fetch-site": "same-origin" } }));
  expect(same.status).toBe(200);
});

test("an overloaded model is retried once, then reported clearly", async () => {
  setEnv({ GEMINI_MODEL: "model-busy" });
  fakeGemini(() => fail(503, "UNAVAILABLE", "This model is currently experiencing high demand."));
  const res = await post();
  expect(res.status).toBe(503);
  expect((await res.json()).error).toMatch(/overloaded/);
  expect(calls.map((c) => c.model)).toEqual(["model-busy", "model-busy"]);
});

test("a temporary failure that clears on retry succeeds", async () => {
  setEnv({ GEMINI_MODEL: "model-blip" });
  let n = 0;
  fakeGemini(() => (n++ === 0 ? fail(500, "INTERNAL", "Internal error.") : ok("Recovered.")));
  expect(await (await post()).text()).toBe("Recovered.");
});

test("the fallback model answers when the main one is overloaded", async () => {
  setEnv({ GEMINI_MODEL: "model-main", GEMINI_FALLBACK_MODEL: "model-backup" });
  fakeGemini(({ model }) => (model === "model-main" ? fail(503, "UNAVAILABLE", "High demand.") : ok("From the backup.")));
  expect(await (await post()).text()).toBe("From the backup.");
  expect(calls.map((c) => c.model)).toEqual(["model-main", "model-main", "model-backup"]);
});

test("a model that doesn't start answering in time is abandoned", async () => {
  setEnv({ GEMINI_MODEL: "model-slow", GEMINI_ANSWER_TIMEOUT_SECONDS: "0.3" });
  fakeGemini(({ signal }) => hang(signal));
  const started = Date.now();
  const res = await post();
  expect(res.status).toBe(504);
  expect((await res.json()).error).toMatch(/didn't start answering/);
  expect(Date.now() - started).toBeLessThan(2000);
  expect(calls).toHaveLength(1); // a timeout is not retried on the same model
});

test("a slow main model hands over to the fallback model", async () => {
  setEnv({ GEMINI_MODEL: "model-slow2", GEMINI_FALLBACK_MODEL: "model-quick", GEMINI_ANSWER_TIMEOUT_SECONDS: "0.3" });
  fakeGemini(({ model, signal }) => (model === "model-slow2" ? hang(signal) : ok("Quick answer.")));
  expect(await (await post()).text()).toBe("Quick answer.");
});

test("a reply that stalls mid-stream ends with an error line", async () => {
  setEnv({ GEMINI_MODEL: "model-stall", GEMINI_STALL_SECONDS: "0.3" });
  fakeGemini(({ signal }) => {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(sse("@@ concept | sources: none\nStarted.")));
        signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  });
  const text = await (await post()).text();
  expect(text).toContain("Started.");
  expect(text).toMatch(/@@ error \| Gemini stopped sending text mid-reply/);
});

test("error messages never include anything that looks like an API key", async () => {
  setEnv({ GEMINI_MODEL: "model-err" });
  fakeGemini(() => fail(400, "INVALID_ARGUMENT", "Bad argument near AIzaSyA1234567890abcdefghijklmnop"));
  const { error } = await (await post()).json();
  expect(error).toContain("Gemini error 400");
  expect(error).not.toContain("AIza");
});
