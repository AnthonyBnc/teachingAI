// Browser side: calls this app's /api/ttsforfree, which holds the API key.
import { ApiError } from "./poll";
import type { JobKind, JobStatus, TtsLanguage, TtsLimits, TtsVoice } from "./protocol";

const BASE = "/api/ttsforfree";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/${path}`, { cache: "no-store", ...init });
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    throw new ApiError("Không kết nối được máy chủ");
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    const after = Number(res.headers.get("retry-after") ?? NaN);
    throw new ApiError(body.error ?? `HTTP ${res.status}`, res.status, Number.isFinite(after) ? after : undefined);
  }
  return body;
}
const post = (path: string, body: object) => call<Record<string, unknown>>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const getLanguages = (signal?: AbortSignal) => call<{ languages: TtsLanguage[] }>("languages", { signal }).then((r) => r.languages);
export const getLimits = (signal?: AbortSignal) => call<TtsLimits>("limits", { signal });
export const getVoices = (lang: string, signal?: AbortSignal) => call<{ voices: TtsVoice[] }>(`voices?lang=${encodeURIComponent(lang)}`, { signal }).then((r) => r.voices);
export const getFavorites = (signal?: AbortSignal) => call<{ voices: TtsVoice[] }>("favorites", { signal }).then((r) => r.voices);
export const getCustomVoices = (signal?: AbortSignal) => call<{ voices: TtsVoice[] }>("custom", { signal }).then((r) => r.voices);
export const getVoice = (voice: string, signal?: AbortSignal) => call<TtsVoice>(`voice?name=${encodeURIComponent(voice)}`, { signal });
export const setFavorite = (voice: string, on: boolean) => post("favorite", { voice, on });
/** Creates one paid job. Not cancellable on purpose: its id must be kept once it exists. */
export const createJob = (text: string, voice: string) => post("jobs", { text, voice }).then((r) => String(r.id));
export const getStatus = (kind: JobKind, id: string, signal?: AbortSignal) => call<JobStatus>(`status/${encodeURIComponent(id)}?kind=${kind}`, { signal });
/** The audio of a finished job, fetched by its id: the address TTSForFree gives may expire. */
export const audioUrl = (id: string) => `${BASE}/audio/${encodeURIComponent(id)}`;
