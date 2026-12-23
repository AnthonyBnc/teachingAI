// Speech from a text-to-speech server (VieNeu-TTS) through the app's /api/tts route.
//
// The narrator hands over one sentence at a time. This backend fetches its audio (WAV), plays it
// with an <audio> element (so speed and volume change live, with the pitch kept) and reports
// progress as word boundaries estimated from the playback time. It also fetches the next
// sentence while the current one plays, so sentences follow each other without a gap, and
// measures the loudness of the audio so the teacher's and the cat's lips follow the real voice.

import type { SpeakCallbacks, SpeakOptions, SpeechBackend, UtteranceHandle } from "./narrator";

/** GET /api/tts */
export interface TtsStatus {
  /** VIENEU_TTS_URL is set on the server. */
  configured: boolean;
  /** The TTS service answered its health check. */
  online: boolean;
  model?: string;
  voices: { id: string; name: string }[];
  error?: string;
}

/** POST /api/tts body. */
export interface TtsRequest {
  text: string;
  voice: string;
}

export const TTS_MAX_CHARS = 600;
/** Voice ids for the server are stored in settings.voiceURI with this prefix. */
export const SERVER_VOICE_PREFIX = "vieneu:";

const CACHE_SIZE = 24;
/** A sentence that hasn't arrived by then counts as a failure (the narrator then falls back). */
const FETCH_TIMEOUT_MS = 25_000;

export class TtsError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
    this.name = "TtsError";
  }
}

export class ServerSpeechBackend implements SpeechBackend {
  readonly kind = "server" as const;
  readonly buffered = true;
  private cache = new Map<string, Promise<Blob>>();
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private samples: Float32Array<ArrayBuffer> | null = null;
  private playing = false;
  private failed = false;

  /**
   * @param voice the server's voice id (e.g. "Binh")
   * @param onFailure called once if the server can't produce audio; the narrator stays on the
   *   failed sentence until the caller switches to another backend.
   */
  constructor(
    readonly voice: string,
    private onFailure: (err: TtsError) => void,
    private endpoint = "/api/tts",
  ) {}

  prefetch(text: string) {
    void this.audio(text).catch(() => undefined);
  }

  level(): number {
    if (!this.playing || !this.analyser || !this.samples) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (let i = 0; i < this.samples.length; i++) sum += this.samples[i] * this.samples[i];
    const rms = Math.sqrt(sum / this.samples.length);
    // Speech RMS is roughly 0.02 (quiet) to 0.25 (loud).
    return Math.min(1, Math.max(0, (rms - 0.01) * 5));
  }

  speak(text: string, opts: SpeakOptions, cb: SpeakCallbacks): UtteranceHandle {
    let live = true;
    let el: HTMLAudioElement | null = null;
    let url: string | null = null;
    let frame = 0;
    let rate = opts.rate;
    const words: number[] = [];
    for (const m of text.matchAll(/\S+/g)) words.push(m.index ?? 0);
    let nextWord = 0;

    const cleanup = () => {
      cancelAnimationFrame(frame);
      this.playing = false;
      if (el) {
        el.onended = el.onerror = null;
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
      if (url) URL.revokeObjectURL(url);
      el = null;
      url = null;
    };

    const track = () => {
      if (!live || !el) return;
      const d = el.duration;
      if (Number.isFinite(d) && d > 0) {
        // Captions and lips follow the playback time; word starts are spread over the sentence.
        const at = Math.floor((el.currentTime / d) * text.length);
        let moved = false;
        while (nextWord < words.length && words[nextWord] <= at) {
          nextWord++;
          moved = true;
        }
        if (moved) cb.onBoundary(words[nextWord - 1]);
      }
      frame = requestAnimationFrame(track);
    };

    const fail = (err: unknown) => {
      if (!live) return;
      live = false;
      cleanup();
      this.reportFailure(err instanceof TtsError ? err : new TtsError(err instanceof Error ? err.message : String(err)));
    };

    this.audio(text)
      .then(async (blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        const audio = new Audio();
        el = audio;
        audio.preload = "auto";
        audio.preservesPitch = true;
        audio.src = url;
        audio.playbackRate = rate;
        audio.volume = opts.volume;
        await this.connect(audio);
        if (!live) return;
        audio.onended = () => {
          if (!live) return;
          live = false;
          cleanup();
          cb.onEnd();
        };
        audio.onerror = () => fail(new TtsError("The audio from the TTS server could not be played"));
        await audio.play();
        if (!live) return;
        this.playing = true;
        cb.onStart?.();
        cb.onBoundary(0);
        frame = requestAnimationFrame(track);
      })
      .catch(fail);

    return {
      cancel() {
        live = false;
        cleanup();
      },
      setRate(r: number) {
        rate = r;
        if (el) el.playbackRate = r;
      },
      setVolume(v: number) {
        if (el) el.volume = v;
      },
    };
  }

  private reportFailure(err: TtsError) {
    if (this.failed) return;
    this.failed = true;
    this.onFailure(err);
  }

  /** Audio for one sentence, shared by prefetch and speak. */
  private audio(text: string): Promise<Blob> {
    const key = text.trim();
    let p = this.cache.get(key);
    if (p) {
      // Keep recently used entries at the end of the map (least recently used go first).
      this.cache.delete(key);
      this.cache.set(key, p);
      return p;
    }
    p = this.request(key);
    this.cache.set(key, p);
    p.catch(() => this.cache.get(key) === p && this.cache.delete(key));
    while (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
    return p;
  }

  private async request(text: string): Promise<Blob> {
    const body: TtsRequest = { text: text.slice(0, TTS_MAX_CHARS), voice: this.voice };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(this.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        let msg = `TTS server error ${res.status}`;
        try {
          msg = ((await res.json()) as { error?: string }).error || msg;
        } catch {
          /* not JSON */
        }
        throw new TtsError(msg, res.status);
      }
      const blob = await res.blob();
      if (!blob.size) throw new TtsError("The TTS server returned no audio");
      return blob;
    } catch (err) {
      if (err instanceof TtsError) throw err;
      if ((err as Error)?.name === "AbortError") throw new TtsError("The TTS server took too long to answer");
      throw new TtsError(err instanceof Error ? err.message : String(err));
    } finally {
      clearTimeout(timer);
    }
  }

  /** Routes the audio through an analyser for lip sync, when Web Audio is allowed to run. */
  private async connect(audio: HTMLAudioElement) {
    try {
      if (!this.ctx) {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        this.ctx = new Ctx();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.samples = new Float32Array(this.analyser.fftSize);
        this.analyser.connect(this.ctx.destination);
      }
      if (this.ctx.state !== "running") {
        // A suspended context would silence the audio routed through it: only connect once it runs.
        const ctx: AudioContext = this.ctx;
        await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]);
        if ((ctx.state as AudioContextState) !== "running") return;
      }
      this.ctx.createMediaElementSource(audio).connect(this.analyser!);
    } catch {
      /* play the element directly; lips then follow the text */
    }
  }
}
