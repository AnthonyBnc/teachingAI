// Server-side LLM endpoint. The Gemini API key stays on the server (GEMINI_API_KEY); the browser
// only ever talks to this route.
//
//   GET  /api/ai  -> { configured, provider, model }
//   POST /api/ai  -> streamed text in the segment format described in src/lib/ai/protocol.ts
import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig } from "@google/genai";
import { buildPrompt, SYSTEM_PROMPT } from "@/lib/ai/prompts";
import type { AiRequest, AiStatus } from "@/lib/ai/protocol";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
const MAX_BODY = 200_000; // bytes

/**
 * Thinking adds latency before the first word. Student answers use MINIMAL so the instructor can
 * start speaking quickly; slide explanations use LOW.
 * GEMINI_ANSWER_THINKING_LEVEL / GEMINI_THINKING_LEVEL override these (OFF sends no setting).
 */
function thinkingLevels(task: AiRequest["task"]): (ThinkingLevel | null)[] {
  const fallback = task === "answer" ? "MINIMAL" : "LOW";
  const env = task === "answer" ? (process.env.GEMINI_ANSWER_THINKING_LEVEL ?? process.env.GEMINI_THINKING_LEVEL) : process.env.GEMINI_THINKING_LEVEL;
  const level = (env?.trim() || fallback).toUpperCase();
  if (level === "OFF" || level === "NONE") return [null];
  const value = (ThinkingLevel as Record<string, string>)[level] as ThinkingLevel | undefined;
  if (!value) return [null];
  // If the model rejects a level, step down to the next lowest it may accept, then to no setting.
  const order = ["MINIMAL", "LOW"].includes(level) ? [value, ThinkingLevel.LOW] : [value];
  return [...new Set(order), null].filter((l) => l === null || !rejectedLevels.has(l));
}

/** Thinking levels this model has rejected, remembered so later requests don't pay for a retry. */
const rejectedLevels = new Set<ThinkingLevel>();

let client: GoogleGenAI | null = null;
function gemini(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  client ??= new GoogleGenAI({ apiKey });
  return client;
}

export function GET() {
  const status: AiStatus = { configured: !!process.env.GEMINI_API_KEY?.trim(), provider: "gemini", model: MODEL };
  return Response.json(status, { headers: { "Cache-Control": "no-store" } });
}

function isValid(req: unknown): req is AiRequest {
  const r = req as AiRequest;
  return (
    !!r &&
    ["explain", "answer", "further"].includes(r.task) &&
    ["en", "es", "fr"].includes(r.language) &&
    !!r.slide &&
    typeof r.slide.title === "string" &&
    Array.isArray(r.passages) &&
    Array.isArray(r.outline) &&
    (r.task !== "answer" || (typeof r.question === "string" && r.question.length <= 2000))
  );
}

/** Turns SDK errors into short messages that never include the key or the request. */
function describe(e: unknown): { status: number; message: string } {
  const err = e as { status?: number; message?: string };
  const status = typeof err.status === "number" ? err.status : 502;
  const raw = String(err.message ?? e);
  if (status === 400 && /api key/i.test(raw)) return { status: 401, message: "The Gemini API key was rejected. Check GEMINI_API_KEY." };
  if (status === 401 || status === 403) return { status, message: "The Gemini API key was rejected or lacks access to this model." };
  if (status === 404) return { status, message: `Gemini model "${MODEL}" was not found. Set GEMINI_MODEL to a model your key can use.` };
  if (status === 429) return { status, message: "Gemini rate limit or quota reached. Try again shortly." };
  return { status: status >= 400 ? status : 502, message: "The Gemini request failed." };
}

export async function POST(request: Request) {
  const ai = gemini();
  if (!ai) return Response.json({ error: "GEMINI_API_KEY is not set on the server." }, { status: 503 });

  const body = await request.text();
  if (body.length > MAX_BODY) return Response.json({ error: "Request too large." }, { status: 413 });
  let req: unknown;
  try {
    req = JSON.parse(body);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (!isValid(req)) return Response.json({ error: "Invalid request." }, { status: 400 });

  const config: GenerateContentConfig = {
    systemInstruction: SYSTEM_PROMPT,
    temperature: 0.6,
    // Answers are short; a lower cap also stops a runaway reply from holding up the lesson.
    maxOutputTokens: req.task === "answer" ? 1024 : 2048,
    abortSignal: request.signal,
  };
  const levels = thinkingLevels(req.task);
  const contents = buildPrompt(req);

  const open = async () => {
    const stream = await ai.models.generateContentStream({ model: MODEL, contents, config });
    const it = stream[Symbol.asyncIterator]();
    const head = await it.next(); // surface auth / model errors as a proper HTTP status
    return { it, head };
  };

  let iterator: AsyncIterator<{ text?: string }>;
  let first: IteratorResult<{ text?: string }>;
  try {
    for (let i = 0; ; i++) {
      const level = levels[i];
      if (level) config.thinkingConfig = { thinkingLevel: level };
      else delete config.thinkingConfig;
      try {
        ({ it: iterator, head: first } = await open());
        break;
      } catch (e) {
        // Some models don't accept every thinking level: remember it and try the next one.
        const err = e as { status?: number; message?: string };
        if (!level || i === levels.length - 1 || err.status !== 400 || !/think/i.test(String(err.message))) throw e;
        rejectedLevels.add(level);
        const next = levels[i + 1];
        console.info(`[api/ai] ${MODEL} doesn't accept thinking level ${level}; using ${next ?? "the model's default"} from now on. (${String(err.message).slice(0, 200)})`);
      }
    }
  } catch (e) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    const { status, message } = describe(e);
    console.error("[api/ai]", status, (e as Error)?.message);
    return Response.json({ error: message }, { status });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        if (!first.done && first.value.text) controller.enqueue(encoder.encode(first.value.text));
        if (!first.done) {
          for (let r = await iterator.next(); !r.done; r = await iterator.next()) {
            if (r.value.text) controller.enqueue(encoder.encode(r.value.text));
          }
        }
      } catch (e) {
        if (!request.signal.aborted) {
          console.error("[api/ai] stream", (e as Error)?.message);
          controller.enqueue(encoder.encode(`\n@@ error | ${describe(e).message}\n`));
        }
      } finally {
        controller.close();
      }
    },
    cancel() {
      void iterator.return?.();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
