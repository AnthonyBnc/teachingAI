// Text to speech through a VietTTS server (https://github.com/dangvansam/viet-tts), using its
// OpenAI-compatible endpoint. The browser sends one sentence at a time and gets audio back.
// Without VIETTTS_URL the app keeps using the browser's voices.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const env = (name: string) => process.env[name]?.trim() || "";
/** Where the VietTTS server runs, e.g. http://localhost:8298 or a tunnel to a GPU machine. */
const baseUrl = () => env("VIETTTS_URL").replace(/\/+$/, "");
/** The voice chosen first; the coordinator can pick another built-in voice in the app. */
const defaultVoice = () => env("VIETTTS_VOICE") || "quynh";
const MAX_CHARS = 1200;

/**
 * Built-in voices left out: they imitate real people or copyrighted characters, which a teaching
 * product shouldn't use.
 */
const EXCLUDED = new Set(["son-tung-mtp", "nsnd-le-chuc", "nguyen-ngoc-ngan", "diep-chi", "doremon", "jack-sparrow"]);

/** VietTTS's built-in voices (from its README), used when the server doesn't list them. */
const KNOWN: { id: string; gender: "F" | "M" }[] = [
  { id: "quynh", gender: "F" },
  { id: "nu-nhe-nhang", gender: "F" },
  { id: "atuan", gender: "M" },
  { id: "cdteam", gender: "M" },
  { id: "cross_lingual_prompt", gender: "F" },
  { id: "zero_shot_prompt", gender: "F" },
  ...Array.from({ length: 12 }, (_, i) => ({ id: `speechify_${i + 1}`, gender: "F" as const })),
];
const GENDER = new Map(KNOWN.map((v) => [v.id, v.gender]));

interface TtsVoice {
  id: string;
  gender: "F" | "M" | null;
}

async function listVoices(url: string): Promise<TtsVoice[]> {
  try {
    const res = await fetch(`${url}/v1/voices`, { headers: { Authorization: "Bearer viet-tts" }, signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const data = (await res.json()) as unknown;
      // Accept a list of names, a list of objects, or { voices: [...] } / { data: [...] }.
      const raw = Array.isArray(data) ? data : ((data as { voices?: unknown[]; data?: unknown[] }).voices ?? (data as { data?: unknown[] }).data ?? []);
      const ids = raw
        .map((v) => (typeof v === "string" ? v : typeof v === "object" && v ? String((v as { name?: unknown; id?: unknown }).name ?? (v as { id?: unknown }).id ?? "") : ""))
        .map((s) => s.replace(/\.(wav|mp3)$/i, "").trim())
        .filter((s) => s && !/^\d+$/.test(s));
      if (ids.length) return ids.filter((id) => !EXCLUDED.has(id)).map((id) => ({ id, gender: GENDER.get(id) ?? null }));
    }
  } catch {
    // Fall back to the known list below.
  }
  return KNOWN.map((v) => ({ id: v.id, gender: v.gender }));
}

export async function GET() {
  const url = baseUrl();
  if (!url) return Response.json({ configured: false, provider: "viettts", voices: [], defaultVoice: null });
  const voices = await listVoices(url);
  const def = voices.some((v) => v.id === defaultVoice()) ? defaultVoice() : (voices[0]?.id ?? defaultVoice());
  return Response.json({ configured: true, provider: "viettts", voices, defaultVoice: def });
}

export async function POST(request: Request) {
  // Refuse requests from other websites.
  if (request.headers.get("sec-fetch-site") === "cross-site") return Response.json({ error: "Cross-site requests are not allowed." }, { status: 403 });
  const url = baseUrl();
  if (!url) return Response.json({ error: "VIETTTS_URL is not set on the server." }, { status: 503 });
  let body: { text?: unknown; voice?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_CHARS) return Response.json({ error: "Invalid text." }, { status: 400 });
  const asked = typeof body.voice === "string" ? body.voice : "";
  const voice = /^[a-z0-9_-]{1,40}$/i.test(asked) && !EXCLUDED.has(asked) ? asked : defaultVoice();

  let res: Response;
  try {
    res = await fetch(`${url}/v1/audio/speech`, {
      method: "POST",
      // VietTTS doesn't check the key yet; it expects this placeholder.
      headers: { Authorization: "Bearer viet-tts", "Content-Type": "application/json" },
      body: JSON.stringify({ model: "tts-1", input: text, voice }),
      signal: request.signal,
    });
  } catch (e) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.warn("[api/tts] VietTTS unreachable:", (e as Error).message);
    return Response.json({ error: "The VietTTS server can't be reached." }, { status: 502 });
  }
  if (!res.ok) {
    console.warn(`[api/tts] VietTTS error ${res.status}`);
    return Response.json({ error: `VietTTS error ${res.status}.` }, { status: 502 });
  }
  return new Response(res.body, { headers: { "Content-Type": res.headers.get("content-type") || "audio/wav", "Cache-Control": "no-store" } });
}
