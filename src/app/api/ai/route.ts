// Server-side LLM endpoint. The Gemini API key stays on the server (GEMINI_API_KEY); the browser
// only ever talks to this route.
//
//   GET  /api/ai  -> { configured, provider, model }
//   POST /api/ai  -> streamed text in the segment format described in src/lib/ai/protocol.ts
import { BudgetExceeded, checkBudget, record } from "@/lib/ai/usage";
import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig } from "@google/genai";
import { DEFAULT_MODEL } from "@/lib/ai/default-model";
import { buildPrompt, SYSTEM_PROMPT } from "@/lib/ai/prompts";
import type { AiRequest, AiStatus } from "@/lib/ai/protocol";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Settings are read per request (not at import) so they can be changed by tests and are
// always what the environment says.
const env = (name: string) => process.env[name]?.trim() || "";
const mainModel = () => env("GEMINI_MODEL") || DEFAULT_MODEL;
/** Optional second model, tried when the main one is overloaded, failing or too slow. */
const fallbackModel = () => env("GEMINI_FALLBACK_MODEL");

/**
 * A live lesson can't wait minutes for a reply. If Gemini hasn't started answering in time, or
 * stops sending text mid-reply, the request is abandoned (the browser then falls back).
 */
const seconds = (name: string, def: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v * 1000 : def;
};
const firstTextMs = (task: AiRequest["task"]) =>
  task === "answer" ? seconds("GEMINI_ANSWER_TIMEOUT_SECONDS", 10_000) : seconds("GEMINI_TIMEOUT_SECONDS", 20_000);
/** Longest gap allowed between chunks once text is flowing. */
const stallMs = () => seconds("GEMINI_STALL_SECONDS", 15_000);
const TOTAL_MS: Record<AiRequest["task"], number> = { answer: 45_000, explain: 90_000, further: 60_000 };

class GeminiTimeout extends Error {
  status = 504;
  constructor(message: string) {
    super(message);
    this.name = "GeminiTimeout";
  }
}
const MAX_BODY = 200_000; // bytes, without the picture
const MAX_PICTURE = 900_000; // base64 characters

/**
 * Thinking adds latency before the first word. Student answers use MINIMAL so the instructor can
 * start speaking quickly; slide explanations use LOW.
 * GEMINI_ANSWER_THINKING_LEVEL / GEMINI_THINKING_LEVEL override these (OFF sends no setting).
 */
function thinkingLevels(task: AiRequest["task"], model: string): (ThinkingLevel | null)[] {
  const fallback = task === "answer" ? "MINIMAL" : "LOW";
  const env = task === "answer" ? (process.env.GEMINI_ANSWER_THINKING_LEVEL ?? process.env.GEMINI_THINKING_LEVEL) : process.env.GEMINI_THINKING_LEVEL;
  const level = (env?.trim() || fallback).toUpperCase();
  if (level === "OFF" || level === "NONE") return [null];
  const value = (ThinkingLevel as Record<string, string>)[level] as ThinkingLevel | undefined;
  if (!value) return [null];
  // If the model rejects a level, step down to the next lowest it may accept, then to no setting.
  const order = ["MINIMAL", "LOW"].includes(level) ? [value, ThinkingLevel.LOW] : [value];
  return [...new Set(order), null].filter((l) => l === null || !rejectedLevels.has(`${model}:${l}`));
}

/** Thinking levels a model has rejected, remembered so later requests don't pay for a retry. */
const rejectedLevels = new Set<string>();

let client: GoogleGenAI | null = null;
function gemini(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  client ??= new GoogleGenAI({ apiKey });
  return client;
}

export function GET() {
  const status: AiStatus = { configured: !!process.env.GEMINI_API_KEY?.trim(), provider: "gemini", model: mainModel() };
  return Response.json(status, { headers: { "Cache-Control": "no-store" } });
}

function isValid(req: unknown): req is AiRequest {
  const r = req as AiRequest;
  return (
    !!r &&
    ["explain", "answer", "further"].includes(r.task) &&
    ["vi", "en", "es", "fr"].includes(r.language) &&
    !!r.slide &&
    typeof r.slide.title === "string" &&
    Array.isArray(r.passages) &&
    Array.isArray(r.outline) &&
    (r.picture === undefined || (r.picture?.mime === "image/jpeg" && typeof r.picture.data === "string" && r.picture.data.length <= MAX_PICTURE && /^[A-Za-z0-9+/]+={0,2}$/.test(r.picture.data))) &&
    (r.task !== "answer" || (typeof r.question === "string" && r.question.length <= 2000))
  );
}

/** Turns SDK errors into short messages that never include the key or the request. */
function describe(e: unknown, model = mainModel()): { status: number; message: string } {
  const err = e as { status?: number; message?: string };
  const status = typeof err.status === "number" ? err.status : 502;
  const raw = String(err.message ?? e);
  if (status === 400 && /api key/i.test(raw)) return { status: 401, message: "The Gemini API key was rejected. Check GEMINI_API_KEY." };
  if (status === 401 || status === 403) return { status, message: "The Gemini API key was rejected or lacks access to this model." };
  if (e instanceof GeminiTimeout) return { status, message: e.message };
  if (status === 404) return { status, message: `Gemini model "${model}" was not found. Set GEMINI_MODEL to a model your key can use.` };
  if (status === 429) return { status, message: "Gemini rate limit or quota reached. Try again shortly." };
  if (status === 503) return { status, message: "Gemini is overloaded right now (high demand at Google). Try again shortly." };
  const reason = geminiReason(raw, e);
  const code = typeof err.status === "number" ? `Gemini error ${err.status}` : "Gemini request failed";
  return { status: status >= 400 ? status : 502, message: reason ? `${code}: ${reason}` : `${code}.` };
}

/**
 * Pulls Gemini's own explanation out of an SDK error (often JSON nested inside JSON), so the
 * coordinator can see why a request failed. Anything that looks like an API key is removed.
 */
function geminiReason(raw: string, e: unknown): string {
  let msg = "";
  let cur: unknown = raw;
  for (let depth = 0; depth < 4 && typeof cur === "string"; depth++) {
    try {
      const j = JSON.parse(cur) as { error?: { message?: unknown } | string; message?: unknown };
      const next = typeof j.error === "object" ? j.error?.message : (j.error ?? j.message);
      if (typeof next !== "string") break;
      msg = next;
      cur = next;
    } catch {
      break;
    }
  }
  if (!msg) {
    const all = [...raw.matchAll(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/g)];
    msg = all.length ? all[all.length - 1][1] : raw.startsWith("{") ? "" : raw;
  }
  // Network failures carry the real cause underneath ("fetch failed" -> ECONNRESET, ENOTFOUND, ...).
  const cause = (e as { cause?: { code?: string; message?: string } })?.cause;
  if (/fetch failed/i.test(msg) && cause) msg = `${msg} (${cause.code ?? cause.message ?? "network error"})`;
  return msg
    .replace(/AIza[0-9A-Za-z_\-]{20,}/g, "[key]")
    .replace(/key=[^&\s"]+/gi, "key=[key]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

/** Temporary server-side problems at Google (overloaded, internal error, timeout). */
function isTransient(e: unknown): boolean {
  if (e instanceof GeminiTimeout) return false; // waiting again would only double the delay
  const st = (e as { status?: number }).status;
  return st === 500 || st === 502 || st === 503 || st === 504;
}

/** Worth switching to the fallback model: overloaded, failing, too slow, or unknown model. */
function tryOtherModel(e: unknown): boolean {
  const st = (e as { status?: number }).status;
  return e instanceof GeminiTimeout || st === 404 || st === 429 || (typeof st === "number" && st >= 500);
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

type Chunk = { text?: string; candidates?: { finishReason?: string }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } };

/**
 * Without a thinking level the model thinks as much as it likes, and thinking tokens count
 * against maxOutputTokens, so give the reply room to still be written in full.
 */
const UNCAPPED_THINKING_MAX_TOKENS = 8192;
interface Opened {
  model: string;
  iterator: AsyncIterator<Chunk>;
  first: IteratorResult<Chunk>;
  /** Aborts this attempt (used by the stall and total timers). */
  abort: AbortController;
}

/**
 * Starts one Gemini request and waits for its first chunk, so errors (and slow starts) surface
 * before anything is sent to the browser.
 */
async function openStream(ai: GoogleGenAI, model: string, req: AiRequest, base: GenerateContentConfig, clientSignal: AbortSignal): Promise<Opened> {
  const levels = thinkingLevels(req.task, model);
  for (let i = 0; ; i++) {
    const level = levels[i];
    const abort = new AbortController();
    let timeout: string | null = null;
    const onClient = () => abort.abort();
    clientSignal.addEventListener("abort", onClient, { once: true });
    const timer = setTimeout(() => {
      timeout = `Gemini (${model}) didn't start answering within ${Math.round(firstTextMs(req.task) / 1000)} s; it may be overloaded.`;
      abort.abort();
    }, firstTextMs(req.task));
    const config: GenerateContentConfig = { ...base, abortSignal: abort.signal };
    if (level) config.thinkingConfig = { thinkingLevel: level };
    else config.maxOutputTokens = Math.max(base.maxOutputTokens ?? 0, UNCAPPED_THINKING_MAX_TOKENS);
    try {
      const stream = await ai.models.generateContentStream({ model, contents: req.picture ? [{ inlineData: { mimeType: req.picture.mime, data: req.picture.data } }, { text: buildPrompt(req) }] : buildPrompt(req), config });
      const iterator = stream[Symbol.asyncIterator]();
      const first = await iterator.next();
      clearTimeout(timer);
      return { model, iterator, first, abort };
    } catch (e) {
      clearTimeout(timer);
      clientSignal.removeEventListener("abort", onClient);
      if (timeout) throw new GeminiTimeout(timeout);
      // Some models don't accept every thinking level: remember it and try the next one.
      const err = e as { status?: number; message?: string };
      if (!level || i === levels.length - 1 || err.status !== 400 || !/think/i.test(String(err.message))) throw e;
      rejectedLevels.add(`${model}:${level}`);
      const next = levels[i + 1];
      console.info(`[api/ai] ${model} doesn't accept thinking level ${level}; using ${next ?? "the model's default"} from now on. (${String(err.message).slice(0, 200)})`);
    }
  }
}

export async function POST(request: Request) {
  // Browsers mark requests sent by other websites; refuse them so a page you visit can't spend
  // your Gemini quota through this server. (Public deployments still need authentication.)
  if (request.headers.get("sec-fetch-site") === "cross-site") return Response.json({ error: "Cross-site requests are not allowed." }, { status: 403 });
  const ai = gemini();
  if (!ai) return Response.json({ error: "GEMINI_API_KEY is not set on the server." }, { status: 503 });

  const body = await request.text();
  if (body.length > MAX_BODY + MAX_PICTURE) return Response.json({ error: "Request too large." }, { status: 413 });
  let req: unknown;
  try {
    req = JSON.parse(body);
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  if (!isValid(req)) return Response.json({ error: "Invalid request." }, { status: 400 });
  if (body.length - (req.picture?.data.length ?? 0) > MAX_BODY) return Response.json({ error: "Request too large." }, { status: 413 });

  // Over the daily cap: refused before anything is spent.
  try {
    await checkBudget(req.task);
  } catch (e) {
    if (e instanceof BudgetExceeded) return Response.json({ error: e.message }, { status: 429 });
    throw e;
  }

  const base: GenerateContentConfig = {
    systemInstruction: SYSTEM_PROMPT,
    temperature: 0.6,
    // Answers are short; a lower cap also stops a runaway reply from holding up the lesson.
    maxOutputTokens: req.task === "answer" ? 1024 : 2048,
  };

  // Main model (with one quick retry if Google reports a temporary problem), then the optional
  // fallback model.
  const MODEL = mainModel();
  const FALLBACK_MODEL = fallbackModel();
  const plan = [MODEL, MODEL, ...(FALLBACK_MODEL && FALLBACK_MODEL !== MODEL ? [FALLBACK_MODEL] : [])];
  let opened: Opened | null = null;
  let lastError: unknown = null;
  let lastModel = MODEL;
  for (let i = 0; i < plan.length && !request.signal.aborted; i++) {
    const model = plan[i];
    const retrySame = i > 0 && model === plan[i - 1];
    if (retrySame && !isTransient(lastError)) continue;
    if (i > 0 && !retrySame && !tryOtherModel(lastError)) break;
    if (retrySame) await sleep(1200, request.signal);
    try {
      opened = await openStream(ai, model, req, base, request.signal);
      break;
    } catch (e) {
      lastError = e;
      lastModel = model;
      const st = (e as { status?: number }).status;
      const other = plan.find((m, j) => j > i && m !== model);
      const note = plan[i + 1] === model && isTransient(e) ? "retrying once" : other && tryOtherModel(e) ? `trying ${other}` : "giving up";
      console.warn(`[api/ai] ${model}: ${describe(e, model).message} (${st ?? "no status"}); ${note}`);
    }
  }
  if (request.signal.aborted) return new Response(null, { status: 499 });
  if (!opened) {
    const { status, message } = describe(lastError, lastModel);
    return Response.json({ error: message }, { status });
  }
  if (opened.model !== MODEL) console.info(`[api/ai] answered by fallback model ${opened.model}`);

  const { iterator, first, abort } = opened;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let reason: string | null = null;
      let stall: ReturnType<typeof setTimeout> | undefined;
      const arm = () => {
        clearTimeout(stall);
        stall = setTimeout(() => {
          reason = "Gemini stopped sending text mid-reply.";
          abort.abort();
        }, stallMs());
      };
      const total = setTimeout(() => {
        reason = "Gemini took too long to finish this reply.";
        abort.abort();
      }, TOTAL_MS[req.task]);
      // The last chunk carries the reply's token counts.
      let usage = first.done ? undefined : first.value.usageMetadata;
      try {
        if (!first.done && first.value.text) controller.enqueue(encoder.encode(first.value.text));
        if (!first.done && first.value.candidates?.[0]?.finishReason === "MAX_TOKENS") console.warn(`[api/ai] ${opened.model} hit the output token limit; the reply was cut short.`);
        if (!first.done) {
          arm();
          for (let r = await iterator.next(); !r.done; r = await iterator.next()) {
            arm();
            usage = r.value.usageMetadata ?? usage;
            if (r.value.text) controller.enqueue(encoder.encode(r.value.text));
            if (r.value.candidates?.[0]?.finishReason === "MAX_TOKENS") console.warn(`[api/ai] ${opened.model} hit the output token limit; the reply was cut short.`);
          }
        }
      } catch (e) {
        if (!request.signal.aborted) {
          const message = reason ?? describe(e, opened.model).message;
          console.warn("[api/ai] stream ended early:", message);
          controller.enqueue(encoder.encode(`\n@@ error | ${message}\n`));
        }
      } finally {
        clearTimeout(stall);
        clearTimeout(total);
        void record(opened.model, req.task, usage);
        controller.close();
      }
    },
    cancel() {
      abort.abort();
      void iterator.return?.();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
