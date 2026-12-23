// Reads text aloud with a Piper/NghiTTS voice model, entirely in the browser (ONNX Runtime Web).
// Messages in:  { id, text, model, speed }   (model = file name in /piper/models/ without .onnx)
// Messages out: { id, wav: Blob }  or  { id, error: string }
// A model is loaded once (and kept in IndexedDB by model-cache.js), then reused.
import { PiperTTS, TextSplitterStream, RawAudio } from "./lib/piper-tts.js";

const loaded = new Map(); // model -> Promise<PiperTTS>

// Model files from public/piper/models/ if present, otherwise from nghitts.app.
const REMOTE = "https://nghitts.app/api/model/";

async function pickBase(model) {
  const local = `/piper/models/${encodeURIComponent(model)}`;
  try {
    const r = await fetch(`${local}.onnx.json`, { method: "HEAD" });
    if (r.ok) return local;
  } catch {}
  return `${REMOTE}${encodeURIComponent(model)}`;
}

function load(model) {
  if (!loaded.has(model)) {
    const p = pickBase(model).then((base) => PiperTTS.from_pretrained(`${base}.onnx`, `${base}.onnx.json`));
    p.catch(() => loaded.delete(model));
    loaded.set(model, p);
  }
  return loaded.get(model);
}

let queue = Promise.resolve();

self.addEventListener("message", (e) => {
  const { id, text, model, speed } = e.data;
  // One sentence at a time: ONNX sessions are not safe to run concurrently.
  queue = queue.then(async () => {
    try {
      const tts = await load(model);
      const streamer = new TextSplitterStream();
      await streamer.push(text);
      streamer.close();
      const parts = [];
      let rate = 22050;
      for await (const { audio } of tts.stream(streamer, { speakerId: 0, lengthScale: 1 / (speed || 1) })) {
        parts.push(audio.audio);
        rate = audio.sampling_rate;
      }
      const length = parts.reduce((n, a) => n + a.length, 0);
      const wave = new Float32Array(length);
      let off = 0;
      for (const a of parts) {
        wave.set(a, off);
        off += a.length;
      }
      let max = 1e-9;
      for (let i = 0; i < wave.length; i++) max = Math.max(max, Math.abs(wave[i]));
      if (max > 1) for (let i = 0; i < wave.length; i++) wave[i] /= max;
      self.postMessage({ id, wav: new RawAudio(wave, rate).toBlob() });
    } catch (err) {
      self.postMessage({ id, error: err?.message || String(err) });
    }
  });
});
