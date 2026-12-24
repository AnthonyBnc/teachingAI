import { expect, test } from "@playwright/test";
import { GET, POST } from "@/app/api/tts/route";

// /api/tts forwards to the VieNeu-TTS service (tts-server/server.py). The service is faked behind a
// mocked fetch, so no model or network is used.

const realFetch = globalThis.fetch;
type Seen = { url: string; auth: string | null; body: unknown };
let seen: Seen[] = [];

function fakeService(handler: (url: string) => Response | Promise<Response>) {
  seen = [];
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    const h = new Headers(init?.headers);
    seen.push({ url: u, auth: h.get("authorization"), body: init?.body ? JSON.parse(String(init.body)) : null });
    return handler(u);
  }) as typeof fetch;
}
const wav = () => new Response(new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]), { status: 200, headers: { "content-type": "audio/wav" } });
const post = (body: unknown) => POST(new Request("http://test/api/tts", { method: "POST", body: JSON.stringify(body) }));

test.beforeEach(() => {
  delete process.env.VIENEU_TTS_URL;
  delete process.env.VIENEU_TTS_TOKEN;
});
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test("GET reports no service when VIENEU_TTS_URL is unset", async () => {
  expect(await (await GET()).json()).toEqual({ configured: false, online: false, voices: [] });
  expect((await post({ text: "Xin chào.", voice: "Binh" })).status).toBe(503);
});

test("GET lists the service's voices and sends the token", async () => {
  process.env.VIENEU_TTS_URL = "http://tts.local:8001/";
  process.env.VIENEU_TTS_TOKEN = "secret";
  fakeService(() => Response.json({ ok: true, model: "VieNeu-TTS", voices: [{ id: "Binh", name: "Bình (nam miền Bắc)" }, { id: "bad id!" }] }));
  const status = await (await GET()).json();
  expect(status).toEqual({ configured: true, online: true, model: "VieNeu-TTS", voices: [{ id: "Binh", name: "Bình (nam miền Bắc)" }] });
  expect(seen[0]).toMatchObject({ url: "http://tts.local:8001/health", auth: "Bearer secret" });
  expect(JSON.stringify(status)).not.toContain("secret");
});

test("GET reports a service that is configured but down", async () => {
  process.env.VIENEU_TTS_URL = "http://tts.local:8001";
  fakeService(() => {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
  });
  const status = await (await GET()).json();
  expect(status).toMatchObject({ configured: true, online: false, voices: [] });
  expect(status.error).toContain("nothing is listening at tts.local:8001");
});

test("GET explains an https URL pointing at the plain-http service", async () => {
  process.env.VIENEU_TTS_URL = "https://127.0.0.1:8001";
  fakeService(() => {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ERR_SSL_PACKET_LENGTH_TOO_LONG" } });
  });
  const status = await (await GET()).json();
  expect(status.error).toContain("Use http://127.0.0.1:8001");
});

test("POST validates the request before calling the service", async () => {
  process.env.VIENEU_TTS_URL = "http://tts.local:8001";
  fakeService(wav);
  expect((await post({ text: "", voice: "Binh" })).status).toBe(400);
  expect((await post({ text: "Xin chào.", voice: "../etc" })).status).toBe(400);
  expect((await post({ text: "a".repeat(601), voice: "Binh" })).status).toBe(413);
  expect((await POST(new Request("http://test/api/tts", { method: "POST", body: "{nope" }))).status).toBe(400);
  expect(seen).toHaveLength(0);
});

test("POST returns the service's audio", async () => {
  process.env.VIENEU_TTS_URL = "http://tts.local:8001";
  fakeService(wav);
  const res = await post({ text: "  Xin chào các em. ", voice: "Binh" });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("audio/wav");
  expect(new Uint8Array(await res.arrayBuffer()).slice(0, 4)).toEqual(new Uint8Array([82, 73, 70, 70]));
  expect(seen[0]).toMatchObject({ url: "http://tts.local:8001/tts", auth: null, body: { text: "Xin chào các em.", voice: "Binh" } });
  // VieNeu 3.x voices are Vietnamese names with spaces.
  expect((await post({ text: "Xin chào.", voice: "Hải Đăng" })).status).toBe(200);
  expect(seen[1].body).toEqual({ text: "Xin chào.", voice: "Hải Đăng" });
});

test("POST passes on service errors without audio", async () => {
  process.env.VIENEU_TTS_URL = "http://tts.local:8001";
  fakeService(() => Response.json({ error: "synthesis failed: out of memory" }, { status: 500 }));
  let res = await post({ text: "Xin chào.", voice: "Binh" });
  expect(res.status).toBe(502);
  expect((await res.json()).error).toContain("out of memory");
  fakeService(() => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }));
  res = await post({ text: "Xin chào.", voice: "Binh" });
  expect(res.status).toBe(502);
});
