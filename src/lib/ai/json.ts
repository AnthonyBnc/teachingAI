// Server only: asks Gemini for a JSON reply (thinking kept low, a fallback model if one fails).
import { GoogleGenAI, MediaResolution, ThinkingLevel, type GenerateContentConfig, type Part } from "@google/genai";
import { DEFAULT_MODEL } from "./default-model";
import { checkBudget, record } from "./usage";

const env = (name: string) => process.env[name]?.trim() || "";
let client: GoogleGenAI | null = null;

export async function askJson<T>(prompt: string | Part[], maxTokens: number, opts: { timeoutMs?: number; tag?: string; thinking?: ThinkingLevel[]; task?: string; /** Waits (ms) before asking again when Google is overloaded. */ retryMs?: number[] } = {}): Promise<T> {
  const apiKey = env("GEMINI_API_KEY");
  if (!apiKey) throw new Error("not configured");
  const task = opts.task ?? opts.tag ?? "ai";
  // Over the daily cap: refused before anything is spent.
  await checkBudget(task);
  client ??= new GoogleGenAI({ apiKey });
  const models = [env("GEMINI_MODEL") || DEFAULT_MODEL, env("GEMINI_FALLBACK_MODEL")].filter(Boolean);
  let last: unknown;
  for (const model of [...new Set(models)]) {
    // Thinking tokens count against the output limit, so keep them low; models that reject a
    // level get the next one, then no setting at all.
    const waits = [...(opts.retryMs ?? [1200])];
    const levels = [...(opts.thinking ?? [ThinkingLevel.MINIMAL, ThinkingLevel.LOW]), null];
    for (let i = 0; i < levels.length; i++) {
      const level = levels[i];
      try {
        const config: GenerateContentConfig = { responseMimeType: "application/json", maxOutputTokens: maxTokens, temperature: 0.4, abortSignal: AbortSignal.timeout(opts.timeoutMs ?? 25_000) };
        // Enough to tell what a small picture shows, at a fraction of the tokens.
        if (typeof prompt !== "string") config.mediaResolution = MediaResolution.MEDIA_RESOLUTION_MEDIUM;
        if (level) config.thinkingConfig = { thinkingLevel: level };
        const res = await client.models.generateContent({ model, contents: prompt, config });
        await record(model, task, res.usageMetadata);
        const text = (res.text ?? "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "").trim();
        if (!text) throw new Error("Gemini returned an empty reply");
        return JSON.parse(text) as T;
      } catch (e) {
        last = e;
        const msg = String((e as Error)?.message ?? e);
        console.warn(`[${opts.tag ?? "ai"}] ${model}${level ? ` (thinking ${level})` : ""}: ${msg.slice(0, 200)}`);
        const wait = [500, 502, 503, 504].includes((e as { status?: number })?.status ?? 0) ? waits.shift() : undefined;
        if (wait !== undefined) {
          await new Promise((r) => setTimeout(r, wait));
          i -= 1; // the same request again
        } else if (!/thinking/i.test(msg)) break; // otherwise only a rejected thinking level is worth another try
      }
    }
  }
  throw last instanceof Error ? last : new Error("Gemini failed");
}
