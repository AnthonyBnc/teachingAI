// Reads a text aloud with a Gemini voice (the same GEMINI_API_KEY as the lessons):
//   GET                     -> { configured }
//   POST { text, voice }    -> the audio file
// Nothing is kept here: the browser stores what it asked for (lib/gemini-voice/client.ts).
import { GoogleGenAI, Modality } from "@google/genai";
import { BudgetExceeded, checkBudget, record } from "@/lib/ai/usage";
import { GEMINI_VOICES, MAX_CHARS } from "@/lib/gemini-voice/voices";
import { toWav } from "@/lib/gemini-voice/wav";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const env = (name: string) => process.env[name]?.trim() || "";
const TRIES = 2;
const TIMEOUT_MS = 140_000;

const STYLE = "Read the following aloud as a kind teacher speaking to her class: warm, clear and unhurried, in natural American English. Read only the text itself.";

const fail = (status: number, error: string, retryAfter?: number) => Response.json({ error }, { status, headers: retryAfter === undefined ? undefined : { "retry-after": String(retryAfter) } });

export async function GET() {
  return Response.json({ configured: !!env("GEMINI_API_KEY") }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  // A form on another site can't send JSON without the browser asking first.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return fail(415, "Expected JSON");
  const body = (await req.json().catch(() => null)) as { text?: unknown; voice?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const voice = GEMINI_VOICES.find((v) => v.name === body?.voice)?.name;
  if (!text || !voice) return fail(400, "text and voice required");
  if (text.length > MAX_CHARS) return fail(413, `Lời giảng dài hơn ${MAX_CHARS} ký tự`);
  const apiKey = env("GEMINI_API_KEY");
  if (!apiKey) return fail(503, "not configured");
  const model = env("GEMINI_TTS_MODEL") || "gemini-3.8-flash-tts";
  const ai = new GoogleGenAI({ apiKey });

  let last = "Gemini không trả về âm thanh";
  for (let attempt = 0; attempt < TRIES; attempt++) {
    try {
      await checkBudget("voice");
      const res = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: `${STYLE}\n\n${text}` }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { languageCode: "en-US", voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
          // Not tied to the page: a closed page would throw away audio that is paid for either way.
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        },
      });
      await record(model, "voice", res.usageMetadata);
      const candidate = res.candidates?.[0];
      const parts = (candidate?.content?.parts ?? []).flatMap((p) => (p.inlineData?.data ? [p.inlineData] : []));
      // Cut off at the length limit: half a slide read aloud is worse than an error.
      if (candidate?.finishReason === "MAX_TOKENS") return fail(422, "Lời giảng quá dài cho một lần đọc");
      if (parts.length) {
        const { data, type } = toWav(Buffer.concat(parts.map((p) => Buffer.from(p.data!, "base64"))), parts[0].mimeType);
        return new Response(new Uint8Array(data), { headers: { "content-type": type, "cache-control": "no-store" } });
      }
      const blocked = res.promptFeedback?.blockReason;
      if (blocked) return fail(422, `Gemini từ chối đọc nội dung này (${blocked})`);
      // Now and then the model answers with text instead of audio; asking again usually works.
    } catch (e) {
      // The app's own cap and Gemini's daily quota won't lift in a minute, so not a 429: those are retried.
      if (e instanceof BudgetExceeded) return fail(403, e.message);
      const { status, message = "" } = e as { status?: number; message?: string };
      console.warn(`[api/voice] ${model}: ${message.replaceAll(apiKey, "***").slice(0, 300)}`);
      if (status === 429) {
        if (/per_?day/i.test(message)) return fail(403, "Đã hết lượt đọc hôm nay của khóa Gemini");
        return fail(429, "Gemini đang nhận quá nhiều yêu cầu", Math.ceil(Number(/retry(?:Delay\W+| in )([\d.]+)s/i.exec(message)?.[1] ?? 20)));
      }
      if (status === 404) return fail(422, `Khóa Gemini không dùng được model ${model} (kiểm tra GEMINI_TTS_MODEL)`);
      if (status === 401 || status === 403 || /api key/i.test(message)) return fail(403, "Gemini không nhận khóa API (kiểm tra GEMINI_API_KEY)");
      if (status && status < 500) return fail(422, `Gemini không đọc được đoạn này (lỗi ${status})`);
      if ((e as Error).name === "TimeoutError" || /abort|timeout/i.test(message)) return fail(504, "Gemini đọc quá lâu chưa xong");
      last = "Gemini đang gặp sự cố, thầy cô thử lại sau";
    }
  }
  return fail(502, last);
}
