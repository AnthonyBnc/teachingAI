// Downloading the Pro teacher's 3D model. It is fetched once per window and kept in memory, and
// the download can start early (as soon as the Pro plan is chosen), before the classroom opens.
// This module has no three.js import, so the setup screen can start the download cheaply.
export const TEACHER_MODEL_URL = "/models/teacher.vrm";

let download: Promise<ArrayBuffer> | null = null;
let progress = 0;
const listeners = new Set<(p: number) => void>();

function setProgress(p: number) {
  progress = p;
  listeners.forEach((l) => l(p));
}

/** The model's bytes (downloaded once; a failed download is retried on the next call). */
export function fetchTeacherModel(): Promise<ArrayBuffer> {
  download ??= (async () => {
    const res = await fetch(TEACHER_MODEL_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get("content-length")) || 0;
    if (!res.body || !total) {
      const buf = await res.arrayBuffer();
      setProgress(1);
      return buf;
    }
    // Read it in pieces to show progress. (A compressed response can be longer than its length header.)
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      setProgress(Math.min(0.99, got / total));
    }
    const out = new Uint8Array(got);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    setProgress(1);
    return out.buffer;
  })().catch((e) => {
    download = null;
    setProgress(0);
    throw e;
  });
  return download;
}

/** Starts the download in the background, if it hasn't started. */
export function prefetchTeacherModel() {
  fetchTeacherModel().catch(() => {});
}

/** Download progress, 0..1 (called now and on every change). */
export function onTeacherModelProgress(fn: (p: number) => void): () => void {
  listeners.add(fn);
  fn(progress);
  return () => listeners.delete(fn);
}
