// Waiting for a TTSForFree job. One request at a time: the next status check is only planned once
// the last one has answered, so checks never overlap. Checking never creates anything.
import type { JobKind, JobStatus } from "./protocol";

/** A failed call to this app's /api/ttsforfree. */
export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status; 0 when no answer came. */
    readonly status = 0,
    /** Seconds the server asked to wait. */
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Worth asking again: too many requests, a server problem, or no answer. */
export const canRetry = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500);

const MAX_WAIT = 60_000;
/** Retry-After when given; otherwise 5, 10, 20… seconds, at most a minute, less up to a quarter. */
export function backoff(attempt: number, retryAfter: number | undefined, base = 5000, random = Math.random): number {
  // Waiting less than asked would only bring another refusal, so jitter is added on top here.
  if (retryAfter !== undefined) return retryAfter * 1000 + random() * 1000;
  return Math.min(MAX_WAIT, base * 2 ** attempt) * (1 - random() * 0.25);
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => {
      clearTimeout(t);
      reject(signal!.reason);
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

export type PollResult =
  | { state: "done" }
  /** The server says the job failed: final. */
  | { state: "error"; message?: string }
  /** No result: too slow, or the status can't be read. The job may still finish; check again later. */
  | { state: "stalled"; reason: "timeout" | "unreachable" | "refused"; message?: string };

export interface PollOptions {
  kind: JobKind;
  id: string;
  signal: AbortSignal;
  fetchStatus(kind: JobKind, id: string, signal: AbortSignal): Promise<JobStatus>;
  onStatus?(s: JobStatus): void;
  /** Check at once (a job from before a page refresh) instead of after the first interval. */
  immediate?: boolean;
  intervalMs?: number;
  timeoutMs?: number;
  /** Failed checks in a row before giving up. */
  maxFailures?: number;
}

/** Resolves with how the job ended; rejects only when `signal` is aborted. */
export async function pollJob({ kind, id, signal, fetchStatus, onStatus, immediate, intervalMs = 5000, timeoutMs = 10 * 60_000, maxFailures = 6 }: PollOptions): Promise<PollResult> {
  const until = Date.now() + timeoutMs;
  let failures = 0;
  let wait = immediate ? 0 : intervalMs;
  for (;;) {
    if (Date.now() + wait > until) {
      await sleep(Math.max(0, until - Date.now()), signal);
      return { state: "stalled", reason: "timeout" };
    }
    await sleep(wait, signal);
    try {
      const s = await fetchStatus(kind, id, signal);
      signal.throwIfAborted();
      if (s.state === "done") return { state: "done" };
      if (s.state === "error") return { state: "error", message: s.message };
      onStatus?.(s);
      failures = 0;
      wait = intervalMs;
    } catch (e) {
      signal.throwIfAborted();
      const message = (e as Error).message;
      if (!canRetry(e)) return { state: "stalled", reason: "refused", message };
      if (++failures >= maxFailures) return { state: "stalled", reason: "unreachable", message };
      wait = backoff(failures - 1, (e as ApiError).retryAfter, intervalMs);
    }
  }
}
