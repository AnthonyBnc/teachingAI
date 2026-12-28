// Browser side of the Gemini voices: asks /api/voice and keeps the audio in this browser
// (IndexedDB), because Gemini hands the file over once and stores nothing.
import { ApiError } from "@/lib/ttsforfree/poll";
import { geminiName, SAMPLE } from "./voices";

const DB = "lesson-recordings";
const STORE = "audio";
const ID = "gemini-";
export const isStoredId = (id: string) => id.startsWith(ID);

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction(STORE, mode);
      const r = work(t.objectStore(STORE));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => no(t.error ?? r.error);
    });
  } finally {
    db.close();
  }
}

export async function readStored(id: string): Promise<Blob> {
  const blob = await run<Blob | undefined>("readonly", (s) => s.get(id));
  if (!blob) throw new Error("Không còn bản ghi âm này trong trình duyệt");
  return blob;
}
export const removeStored = (id: string) => run("readwrite", (s) => s.delete(id));

export const geminiReady = (signal?: AbortSignal) =>
  fetch("/api/voice", { cache: "no-store", signal })
    .then((r) => r.json() as Promise<{ configured: boolean }>)
    .then((r) => r.configured);

async function read(text: string, voice: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch("/api/voice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, voice: geminiName(voice) }) });
    if (res.ok) return await res.blob();
  } catch {
    throw new ApiError("Không kết nối được máy chủ");
  }
  const { error } = (await res.json().catch(() => ({}))) as { error?: string };
  const after = Number(res.headers.get("retry-after") ?? NaN);
  throw new ApiError(error ?? `HTTP ${res.status}`, res.status, Number.isFinite(after) ? after : undefined);
}

/** Has a text read, stores the audio and returns its id. */
export async function recordText(text: string, voice: string): Promise<string> {
  const blob = await read(text, voice);
  const id = ID + crypto.randomUUID();
  try {
    await run("readwrite", (s) => s.put(blob, id));
  } catch {
    throw new ApiError("Trình duyệt không còn chỗ lưu âm thanh", 507);
  }
  return id;
}

/** A short greeting in a voice. Kept, so hearing it again costs nothing. */
export async function sampleOf(voice: string): Promise<Blob> {
  const key = `sample:${voice}`;
  const kept = await run<Blob | undefined>("readonly", (s) => s.get(key)).catch(() => undefined);
  if (kept) return kept;
  const blob = await read(SAMPLE, voice);
  await run("readwrite", (s) => s.put(blob, key)).catch(() => undefined);
  return blob;
}
