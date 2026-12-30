import { expect, type Page } from "@playwright/test";
import type { LessonState } from "@/lib/orchestrator/lesson";

/**
 * Opens the app, waits for both demo materials, and uses the timed (silent) voice at double speed.
 * By default it opens the class screen of the Pro plan in English on the Presentation tab; pass
 * plan/lang/classroom to change that (Vietnamese is only for prepared lessons, so it goes with a lesson name), or screen: "setup" for the setup screen.
 */
export async function openApp(
  page: Page,
  opts: { rate?: number; plan?: "standard" | "pro"; lang?: "vi" | "en"; classroom?: boolean; screen?: "setup" | "class" } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/?plan=${opts.plan ?? "pro"}${opts.lang === "vi" ? "&lang=vi&lesson=none" : ""}${opts.screen === "setup" ? "" : "&screen=class"}`);
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  await page.evaluate((rate) => {
    const L = (window as any).__lesson;
    L.setVoice("__simulated__");
    L.setRate(rate);
  }, opts.rate ?? 2);
  // Most tests check the 2D slide view; the 3D classroom is tested on its own (and is slow without a GPU).
  if (!opts.classroom) await page.evaluate(() => (window as any).__lesson.setCenterTab("slides"));
  return { errors };
}

/** The orchestrator's current state (only plain data). */
export function state(page: Page): Promise<LessonState> {
  return page.evaluate(() => JSON.parse(JSON.stringify((window as any).__lesson.getState())));
}

/** Calls an orchestrator method in the page. */
export function lesson(page: Page, method: string, ...args: unknown[]) {
  return page.evaluate(([m, a]) => (window as any).__lesson[m as string](...(a as unknown[])), [method, args] as const);
}

/** Waits until a predicate over the orchestrator state holds (the predicate runs in the page). */
export async function until(page: Page, predicate: string, timeout = 60_000) {
  await page.waitForFunction(`(() => { const s = window.__lesson.getState(); return ${predicate}; })()`, null, { timeout, polling: 50 });
}

export async function ask(page: Page, text: string) {
  await page.getByLabel("Student question").fill(text);
  await page.keyboard.press("Enter");
}

export function lastFeed(s: LessonState, kind: string) {
  const item = [...s.feed].reverse().find((f) => f.kind === kind);
  expect(item, `a feed item of kind ${kind}`).toBeTruthy();
  return item!;
}

export const cites = (sources: LessonState["feed"][number]["sources"] = []) =>
  sources.map((s) => (s.kind === "slide" ? `slide ${s.slide + 1}` : `page ${s.page}`));

export interface GeminiStubOptions {
  /** HTTP status for POSTs; anything but 200 returns { error } with `error` as the message. */
  status?: number;
  error?: string;
  /** Delay before the first chunk, and the chunking of the reply. */
  firstChunkMs?: number;
  chunkSize?: number;
  chunkDelayMs?: number;
  /** Tasks for which the reply is empty (no text at all), e.g. ["explain"]. */
  emptyFor?: string[];
}

/**
 * Replaces /api/ai in the page with a fake Gemini that streams scripted replies, and records
 * every request in window.__aiRequests. Replies cite page 99, which was never sent, to check that
 * invalid citations are dropped.
 */
export async function stubGemini(page: Page, opts: GeminiStubOptions = {}) {
  await page.addInitScript((o: GeminiStubOptions) => {
    const realFetch = window.fetch.bind(window);
    const w = window as any;
    w.__aiRequests = [];
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).endsWith("/api/ai")) return realFetch(input, init);
      if (init?.method !== "POST") {
        return new Response(JSON.stringify({ configured: true, provider: "gemini", model: "stub-model" }), { headers: { "Content-Type": "application/json" } });
      }
      const body = JSON.parse(String(init.body));
      const rec = { ...body, startedAt: performance.now(), endedAt: null as number | null, aborted: false };
      w.__aiRequests.push(rec);
      if (o.status && o.status !== 200) {
        return new Response(JSON.stringify({ error: o.error ?? "stub failure" }), { status: o.status, headers: { "Content-Type": "application/json" } });
      }
      const n = body.slide.number;
      const page = body.passages[0]?.page ?? 1;
      let reply: string;
      if (body.task === "explain") {
        reply =
          `@@ intro | sources: slide ${n}\n[${body.language}] Now for slide ${n}, ${body.slide.title}.\n` +
          `@@ concept | bullet: 1 | sources: slide ${n}, page ${page}, page 99\nThe first point is explained on page ${page} of the textbook.\n` +
          (body.picture ? `@@ concept | bullet: picture | sources: slide ${n}\nLook at the picture on the board.\n` : "") +
          `@@ question | sources: slide ${n}\nWhat is the main idea of slide ${n}?\n`;
      } else if (body.task === "answer") {
        reply =
          body.openCheck && !/\?\s*$/.test(body.question)
            ? `@@ assessment | good\n@@ recap | sources: page ${page}\nExactly right, well done.\n@@ closing | sources: none\nShall we carry on?\n`
            : `@@ concept | sources: page ${page}, slide ${n}\nThe textbook covers this on page ${page}. Earlier exchanges: ${body.history.length}.\n` +
              `@@ concept | sources: none\nThat is the short version of the answer.\n` +
              (body.offerResume ? `@@ closing | sources: none\nReady to continue?\n` : "");
      } else {
        reply = `@@ further | sources: page ${page}\nGoing deeper, here is more detail.\n`;
      }
      if (o.emptyFor?.includes(body.task)) reply = "";
      const enc = new TextEncoder();
      const size = Math.max(1, o.chunkSize ?? reply.length);
      const stream = new ReadableStream<Uint8Array>({
        async start(c) {
          await new Promise((r) => setTimeout(r, o.firstChunkMs ?? 100));
          for (let i = 0; i < reply.length; i += size) {
            if (init.signal?.aborted) {
              rec.aborted = true;
              c.error(new DOMException("Aborted", "AbortError"));
              return;
            }
            c.enqueue(enc.encode(reply.slice(i, i + size)));
            if (o.chunkDelayMs) await new Promise((r) => setTimeout(r, o.chunkDelayMs));
          }
          rec.endedAt = performance.now();
          c.close();
        },
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/plain" } });
    };
  }, opts);
}

export function aiRequests(page: Page): Promise<any[]> {
  return page.evaluate(() => (window as any).__aiRequests);
}
