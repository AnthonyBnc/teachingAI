// Turns one sentence into audio with an AI voice. Two kinds of AI voice share the "__cloud__:<id>"
// voice options:
//   - "piper.<model>": a NghiTTS (Piper) voice, run in the browser by public/piper/worker.js;
//   - anything else: a VietTTS server voice, through /api/tts.

export const PIPER_PREFIX = "piper.";

export interface PiperVoice {
  id: string; // model file name in public/piper/models/, without .onnx
  name: string;
  gender: "F" | "M" | null;
}

export function isPiperVoice(voice: string) {
  return voice.startsWith(PIPER_PREFIX);
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve(b: Blob): void; reject(e: Error): void }>();

function piperWorker(): Worker {
  if (worker) return worker;
  const w = new Worker("/piper/worker.js", { type: "module" });
  w.onmessage = (e: MessageEvent<{ id: number; wav?: Blob; error?: string }>) => {
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    if (e.data.wav) p.resolve(e.data.wav);
    else p.reject(new Error(e.data.error ?? "the voice could not read this sentence"));
  };
  w.onerror = (e) => {
    const err = new Error(e.message || "the voice engine could not start");
    for (const p of pending.values()) p.reject(err);
    pending.clear();
    worker = null;
  };
  worker = w;
  return w;
}

function piperSpeak(text: string, model: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    piperWorker().postMessage({ id, text, model, speed: 1 });
  });
}

async function serverSpeak(text: string, voice: string, lang?: string): Promise<Blob> {
  const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, lang, voice }) });
  if (!r.ok) {
    const msg = await r
      .json()
      .then((j: { error?: string }) => j.error)
      .catch(() => undefined);
    throw new Error(msg ?? `Text to speech failed (${r.status})`);
  }
  return r.blob();
}

/** Audio (WAV/MP3) for one sentence in an AI voice. */
export function synthesize(text: string, voice: string, lang?: string): Promise<Blob> {
  return isPiperVoice(voice) ? piperSpeak(text, voice.slice(PIPER_PREFIX.length)) : serverSpeak(text, voice, lang);
}

/** The NghiTTS voices listed in public/piper/voices.json (the worker downloads missing model files). */
export async function listPiperVoices(): Promise<PiperVoice[]> {
  try {
    const r = await fetch("/piper/voices.json", { cache: "no-store" });
    if (!r.ok) return [];
    const { voices } = (await r.json()) as { voices?: PiperVoice[] };
    return (voices ?? []).filter((v) => /^[\p{L}\p{N} ._()-]{1,60}$/u.test(v.id));
  } catch {
    return [];
  }
}
