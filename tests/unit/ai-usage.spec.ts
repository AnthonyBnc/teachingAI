import { expect, test } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The daily AI cap: each reply's tokens are priced and added to today; at the cap, calls are refused.

test("tokens are priced per model and the day's spend stops AI at the cap", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ai-usage-"));
  const cwd = process.cwd();
  process.chdir(dir);
  process.env.AI_DAILY_LIMIT_VND = "26000"; // = $1 at 26 000 đ/$
  delete process.env.AI_DAILY_LIMIT_USD;
  try {
    const { checkBudget, record, report, BudgetExceeded } = await import("@/lib/ai/usage");
    await checkBudget("answer");
    // 100k prompt + 50k answer + 50k thinking on a standard-priced model ($1.5 / $7.5 per 1M).
    await record("some-new-model", "answer", { promptTokenCount: 100_000, candidatesTokenCount: 50_000, thoughtsTokenCount: 50_000 });
    let r = await report();
    expect(r.today.usd).toBeCloseTo(0.15 + 0.75, 5);
    expect(r.today.input + r.today.output + r.today.thinking).toBe(200_000);
    expect(r.limit.usd).toBeCloseTo(1, 5);
    expect(r.blocked).toBe(false);
    await record("some-new-model", "explain", { promptTokenCount: 0, candidatesTokenCount: 20_000 });
    r = await report();
    expect(r.blocked).toBe(true);
    expect(r.today.byTask.explain.calls).toBe(1);
    await expect(checkBudget("answer")).rejects.toBeInstanceOf(BudgetExceeded);
    await expect(checkBudget("answer")).rejects.toThrow(/hết hạn mức AI hôm nay \(26\.000đ\)/);
  } finally {
    process.chdir(cwd);
    delete process.env.AI_DAILY_LIMIT_VND;
  }
});
