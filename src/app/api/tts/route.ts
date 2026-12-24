// Server-side bridge to the text-to-speech service (VieNeu-TTS, see tts-server/). The browser only
// talks to this route; the service's address and optional token stay on the server.
//
//   GET  /api/tts  -> TtsStatus: whether a service is configured, whether it answers, its voices
//   POST /api/tts  -> audio (WAV) for { text, voice }
//
// Environment:
//   VIENEU_TTS_URL              base URL of the service, e.g. http://127.0.0.1:8001 (unset: off)
//   VIENEU_TTS_TOKEN            optional; sent as "Authorization: Bearer …" to the service
//   VIENEU_TTS_TIMEOUT_SECONDS  longest wait for one sentence's audio (default 20)
import { TTS_MAX_CHARS, type TtsRequest, type TtsStatus } from "@/lib/speech/server-tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const env = (name: string) => process.env[name]?.trim() || "";
const baseUrl = () => env("VIENEU_TTS_URL").replace(/\/+$/, "");
const timeoutMs = () => {
  const v = Number(process.env.VIENEU_TTS_TIMEOUT_SECONDS);
  return Number.isFinite(v) && v > 0 ? v * 1000 : 20_000;
};
const HEALTH_TIMEOUT_MS = 4_000;
const MAX_BODY = 8_000; // bytes
const MAX_AUDIO = 20 * 1024 * 1024; // bytes
// Voice ids are names such as "Hải Đăng" (VieNeu 3.x) or "Binh" (1.x).
const VOICE_ID = /^[\p{L}\p{M}\p{N}_ .'-]{1,64}$/u;

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const token = env("VIENEU_TTS_TOKEN");
  return token ? { ...extra, authorization: `Bearer ${token}` } : extra;
}

const errorJson = (status: number, error: string) => Response.json({ error }, { status });

export async function GET(): Promise<Response> {
  const base = baseUrl();
  if (!base) return Response.json({ configured: false, online: false, voices: [] } satisfies TtsStatus);
  try {
    const res = await fetch(`${base}/health`, { headers: headers(), signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS), cache: "no-store" });
    if (!res.ok) throw new Error(`the service answered ${res.status}`);
    const data = (await res.json()) as { model?: unknown; voices?: unknown };
    const voices = Array.isArray(data.voices)
      ? data.voices
          .filter((v): v is { id: string; name?: string } => typeof v?.id === "string" && VOICE_ID.test(v.id))
          .map((v) => ({ id: v.id, name: typeof v.name === "string" && v.name ? v.name.slice(0, 80) : v.id }))
      : [];
    return Response.json({ configured: true, online: true, model: typeof data.model === "string" ? data.model.slice(0, 120) : undefined, voices } satisfies TtsStatus);
  } catch (err) {
    console.warn(`[api/tts] health check of ${where(base)} failed:`, err);
    return Response.json({ configured: true, online: false, voices: [], error: describe(err, base) } satisfies TtsStatus);
  }
}

export async function POST(req: Request): Promise<Response> {
  const base = baseUrl();
  if (!base) return errorJson(503, "VIENEU_TTS_URL is not set");
  const raw = await req.text();
  if (raw.length > MAX_BODY) return errorJson(413, "Request too large");
  let body: Partial<TtsRequest>;
  try {
    body = JSON.parse(raw);
  } catch {
    return errorJson(400, "Invalid JSON");
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const voice = typeof body.voice === "string" ? body.voice : "";
  if (!text) return errorJson(400, "Missing text");
  if (text.length > TTS_MAX_CHARS) return errorJson(413, `Text longer than ${TTS_MAX_CHARS} characters`);
  if (!VOICE_ID.test(voice)) return errorJson(400, "Invalid voice");

  let res: Response;
  try {
    res = await fetch(`${base}/tts`, {
      method: "POST",
      headers: headers({ "content-type": "application/json" }),
      body: JSON.stringify({ text, voice } satisfies TtsRequest),
      signal: AbortSignal.timeout(timeoutMs()),
    });
  } catch (err) {
    console.warn(`[api/tts] synthesis request to ${where(base)} failed:`, err);
    return errorJson(504, describe(err, base));
  }
  if (!res.ok) {
    let msg = `The TTS service answered ${res.status}`;
    try {
      const j = (await res.json()) as { error?: unknown };
      if (typeof j.error === "string" && j.error) msg = j.error.slice(0, 300);
    } catch {
      /* not JSON */
    }
    return errorJson(res.status >= 500 ? 502 : res.status, msg);
  }
  const type = res.headers.get("content-type") ?? "";
  if (!/^audio\//.test(type)) return errorJson(502, "The TTS service did not return audio");
  const audio = await res.arrayBuffer();
  if (!audio.byteLength || audio.byteLength > MAX_AUDIO) return errorJson(502, "The TTS service returned no usable audio");
  return new Response(audio, { status: 200, headers: { "content-type": type, "cache-control": "private, max-age=3600" } });
}

/** host:port of the service, for messages (never the token or any credentials in the URL). */
function where(base: string): string {
  try {
    return new URL(base).host;
  } catch {
    return "VIENEU_TTS_URL";
  }
}

/**
 * Node's fetch says only "fetch failed"; the reason is in err.cause (with both IPv4 and IPv6 tried,
 * in cause.errors). Turn it into something the user can act on.
 */
function describe(err: unknown, base: string): string {
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string; errors?: { code?: string }[] } };
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return `the service at ${where(base)} took too long to answer`;
  const cause = e?.cause;
  const codes = [cause?.code, ...(cause?.errors ?? []).map((x) => x?.code)].filter((c): c is string => !!c);
  const at = where(base);
  if (codes.includes("ECONNREFUSED")) return `nothing is listening at ${at} (connection refused). Is the service running on that address and port?`;
  if (codes.includes("ENOTFOUND") || codes.includes("EAI_AGAIN")) return `the host in VIENEU_TTS_URL (${at}) could not be found`;
  if (codes.includes("ETIMEDOUT") || codes.includes("UND_ERR_CONNECT_TIMEOUT")) return `connecting to ${at} timed out (a firewall, or the wrong address?)`;
  if (codes.some((c) => c.startsWith("ERR_SSL") || c === "EPROTO") && base.startsWith("https:"))
    return `VIENEU_TTS_URL starts with https://, but the service at ${at} speaks plain http. Use http://${at}`;
  if (codes.includes("ECONNRESET") || codes.includes("UND_ERR_SOCKET")) return `the service at ${at} closed the connection`;
  const detail = codes.length ? codes.join(", ") : cause?.message;
  return `${e?.message || String(err)}${detail ? ` (${detail})` : ""} at ${at}`.slice(0, 240);
}
