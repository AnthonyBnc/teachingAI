// Server only: asks Gemini for a JSON reply (thinking kept low, a fallback model if one fails).
import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig } from "@google/genai";
import { DEFAULT_MODEL } from "./default-model";
import { checkBudget, record } from "./usage";

const env = (name: string) => process.env[name]?.trim() || "";
let client: GoogleGenAI | null = null;

export async function askJson<T>(prompt: string, maxTokens: number, opts: { timeoutMs?: number; tag?: string; thinking?: ThinkingLevel[]; task?: string } = {}): Promise<T> {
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
    for (const level of [...(opts.thinking ?? [ThinkingLevel.MINIMAL, ThinkingLevel.LOW]), null]) {
      try {
        const config: GenerateContentConfig = { responseMimeType: "application/json", maxOutputTokens: maxTokens, temperature: 0.4, abortSignal: AbortSignal.timeout(opts.timeoutMs ?? 25_000) };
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
        if (!/thinking/i.test(msg)) break; // only a rejected thinking level is worth retrying here
      }
    }
  }
  throw last instanceof Error ? last : new Error("Gemini failed");
}
