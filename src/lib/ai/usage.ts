// Server only: what the Gemini calls cost, per day, and the daily cap. Every call records its
// tokens (prompt, answer and thinking, from Gemini's usageMetadata) and their price; once the day's
// spend reaches the cap, AI calls are refused until the next day (in AI_TIMEZONE).
//   AI_DAILY_LIMIT_USD=10        cap in US dollars, or
//   AI_DAILY_LIMIT_VND=260000    cap in đồng (converted with AI_USD_VND, default 26000)
//   AI_DAILY_LIMIT_TOKENS=       optional cap on tokens a day
//   AI_PRICE_INPUT_PER_M / AI_PRICE_OUTPUT_PER_M   USD per 1M tokens, if the table below is wrong
// The record is kept in .data/ai-usage.json, so it survives restarts.
import { promises as fs } from "node:fs";
import path from "node:path";

export interface DayUsage {
  day: string;
  calls: number;
  refused: number;
  input: number;
  output: number;
  thinking: number;
  usd: number;
  byTask: Record<string, { calls: number; tokens: number; usd: number }>;
}

export interface UsageReport {
  today: DayUsage;
  last7: DayUsage[];
  limit: { usd: number | null; vnd: number | null; tokens: number | null; usdVnd: number };
  /** 0..1 of the cap used (the larger of money and tokens). */
  used: number;
  blocked: boolean;
  timezone: string;
  resetsAt: string;
}

const FILE = path.join(process.cwd(), ".data", "ai-usage.json");
const KEEP_DAYS = 60;
const num = (name: string) => {
  const v = Number(process.env[name]?.trim());
  return Number.isFinite(v) && v > 0 ? v : null;
};
const tz = () => process.env.AI_TIMEZONE?.trim() || "Asia/Ho_Chi_Minh";
const usdVnd = () => num("AI_USD_VND") ?? 26_000;

/** Today in the configured time zone, as YYYY-MM-DD. */
export const dayKey = (at = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: tz(), year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/**
 * USD per 1M tokens (input, output including thinking) on the Gemini API's paid tier. The 3.6–3.8
 * Flash models have introductory prices until 31 Dec 2026, then standard ones; an unknown model is
 * priced like standard Flash so the cap errs on the safe side.
 */
function price(model: string, at = new Date()): { input: number; output: number } {
  const m = model.toLowerCase();
  const intro = at < new Date("2027-01-01T00:00:00Z");
  // Speech has its own prices: AI_PRICE_* are for the text model.
  if (/tts/.test(m)) return intro && /gemini-3\.8-flash-tts/.test(m) ? { input: 0.5, output: 9 } : { input: 1, output: 20 };
  const inEnv = num("AI_PRICE_INPUT_PER_M");
  const outEnv = num("AI_PRICE_OUTPUT_PER_M");
  if (inEnv && outEnv) return { input: inEnv, output: outEnv };
  if (/gemini-3\.[678]-flash/.test(m)) return intro ? { input: 0.75, output: 3.75 } : { input: 1.5, output: 7.5 };
  if (/gemini-3(\.0)?-flash/.test(m)) return { input: 0.5, output: 3 };
  if (/flash-lite/.test(m)) return { input: 0.1, output: 0.4 };
  if (/gemini-2\.5-flash/.test(m)) return { input: 0.3, output: 2.5 };
  if (/pro/.test(m)) return { input: 2, output: 12 };
  return { input: 1.5, output: 7.5 };
}

const empty = (day: string): DayUsage => ({ day, calls: 0, refused: 0, input: 0, output: 0, thinking: 0, usd: 0, byTask: {} });

let cache: Record<string, DayUsage> | null = null;
let writing: Promise<void> = Promise.resolve();

async function load(): Promise<Record<string, DayUsage>> {
  if (cache) return cache;
  try {
    cache = JSON.parse(await fs.readFile(FILE, "utf8")) as Record<string, DayUsage>;
  } catch {
    cache = {};
  }
  return cache;
}

function save(all: Record<string, DayUsage>) {
  const days = Object.keys(all).sort();
  for (const d of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete all[d];
  writing = writing
    .then(async () => {
      await fs.mkdir(path.dirname(FILE), { recursive: true });
      await fs.writeFile(FILE, JSON.stringify(all, null, 1));
    })
    .catch((e) => console.warn("[ai-usage] could not save:", (e as Error).message));
}

function limits() {
  const vnd = num("AI_DAILY_LIMIT_VND");
  const usd = num("AI_DAILY_LIMIT_USD") ?? (vnd ? vnd / usdVnd() : null);
  return { usd, vnd, tokens: num("AI_DAILY_LIMIT_TOKENS"), usdVnd: usdVnd() };
}

const usedOf = (d: DayUsage, l: ReturnType<typeof limits>) => Math.max(l.usd ? d.usd / l.usd : 0, l.tokens ? (d.input + d.output + d.thinking) / l.tokens : 0);

export class BudgetExceeded extends Error {
  status = 429;
  constructor(public report: UsageReport) {
    const l = report.limit;
    const cap = l.vnd ? `${Math.round(l.vnd).toLocaleString("vi-VN")}đ` : l.usd ? `$${l.usd}` : `${l.tokens?.toLocaleString("vi-VN")} token`;
    super(`Đã dùng hết hạn mức AI hôm nay (${cap}). Dịch vụ AI mở lại lúc 0h (${report.timezone}).`);
  }
}

export async function report(): Promise<UsageReport> {
  const all = await load();
  const today = all[dayKey()] ?? empty(dayKey());
  const l = limits();
  const used = usedOf(today, l);
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const k = dayKey(new Date(Date.now() - (6 - i) * 86_400_000));
    return all[k] ?? empty(k);
  });
  const tomorrow = dayKey(new Date(Date.now() + 86_400_000));
  return { today, last7, limit: l, used, blocked: used >= 1, timezone: tz(), resetsAt: `${tomorrow} 00:00` };
}

/** Throws BudgetExceeded once today's spend has reached the cap; call before each Gemini request. */
export async function checkBudget(task: string) {
  const r = await report();
  if (!r.blocked) return;
  const all = await load();
  const d = (all[r.today.day] ??= empty(r.today.day));
  d.refused += 1;
  save(all);
  console.warn(`[ai-usage] refused ${task}: daily cap reached`);
  throw new BudgetExceeded(r);
}

export interface TokenCounts {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
}

/** Adds one Gemini reply's tokens and cost to today. */
export async function record(model: string, task: string, usage: TokenCounts | undefined) {
  if (!usage) return;
  const input = usage.promptTokenCount ?? 0;
  const output = usage.candidatesTokenCount ?? 0;
  const thinking = usage.thoughtsTokenCount ?? 0;
  const p = price(model);
  const usd = (input * p.input + (output + thinking) * p.output) / 1_000_000;
  const all = await load();
  const k = dayKey();
  const d = (all[k] ??= empty(k));
  d.calls += 1;
  d.input += input;
  d.output += output;
  d.thinking += thinking;
  d.usd += usd;
  const t = (d.byTask[task] ??= { calls: 0, tokens: 0, usd: 0 });
  t.calls += 1;
  t.tokens += input + output + thinking;
  t.usd += usd;
  save(all);
}
