// Narration engine. Plays a list of text segments sentence by sentence and tracks the exact
// playback position (segment + character), so it can pause, resume, change speed or volume
// and be interrupted by a question without losing its place or regenerating any text.
//
// Backends:
//  - BrowserSpeechBackend: the Web Speech API (speechSynthesis), when the browser has voices.
//  - SimulatedSpeechBackend: a silent, timed word-by-word playback for browsers without voices.
//  - RecordedSpeechBackend (recorded.ts): audio made beforehand for a lesson's slides.

export interface SpeakOptions {
  rate: number;
  volume: number;
  voice: SpeechSynthesisVoice | null;
  lang: string;
}

export interface UtteranceHandle {
  cancel(): void;
  /** Backends that can change speed or volume mid-utterance implement these. */
  setRate?(rate: number): void;
  setVolume?(volume: number): void;
}

export interface SpeakCallbacks {
  onBoundary(charIndex: number): void;
  onEnd(): void;
  /** Buffered backends call this when sound actually starts (after the audio has loaded). */
  onStart?(): void;
}

export interface SpeechBackend {
  readonly kind: "browser" | "simulated" | "recorded";
  /**
   * A buffered backend has to fetch audio before it can speak. Until it calls onStart the
   * narrator treats the sentence as loading: the position does not advance and lips stay still.
   */
  readonly buffered?: boolean;
  speak(text: string, opts: SpeakOptions, cb: SpeakCallbacks): UtteranceHandle;
  /** Fetches audio for a sentence that is about to be spoken, so it starts without a gap. */
  prefetch?(text: string, opts: SpeakOptions): void;
  /** The current loudness of the playing audio, 0..1, for backends that play real audio (null: not measurable now). */
  level?(): number | null;
}

export class BrowserSpeechBackend implements SpeechBackend {
  readonly kind = "browser" as const;
  speak(text: string, opts: SpeakOptions, cb: { onBoundary(i: number): void; onEnd(): void }): UtteranceHandle {
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = opts.rate;
    u.volume = opts.volume;
    u.lang = opts.voice?.lang ?? opts.lang;
    if (opts.voice) u.voice = opts.voice;
    let live = true;
    u.onboundary = (e) => live && e.name !== "sentence" && cb.onBoundary(e.charIndex);
    u.onend = () => live && ((live = false), cb.onEnd());
    u.onerror = (e) => {
      if (!live) return;
      live = false;
      if (e.error !== "interrupted" && e.error !== "canceled") cb.onEnd();
    };
    // Chrome can drop an utterance queued in the same tick as cancel(); defer slightly.
    const t = setTimeout(() => live && synth.speak(u), 60);
    return {
      cancel() {
        live = false;
        clearTimeout(t);
        synth.cancel();
      },
    };
  }
}

export class SimulatedSpeechBackend implements SpeechBackend {
  readonly kind = "simulated" as const;
  speak(text: string, opts: SpeakOptions, cb: { onBoundary(i: number): void; onEnd(): void }): UtteranceHandle {
    const words: { index: number; len: number }[] = [];
    const re = /\S+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) words.push({ index: m.index, len: m[0].length });
    let rate = opts.rate;
    let i = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const step = () => {
      if (i >= words.length) {
        timer = null;
        cb.onEnd();
        return;
      }
      const w = words[i++];
      cb.onBoundary(w.index);
      // ~165 words per minute at 1x, longer words take a little longer.
      const ms = (60000 / 165 / rate) * (0.65 + Math.min(w.len, 12) * 0.055) + (/[.,;:!?]$/.test(text.slice(w.index, w.index + w.len)) ? 160 / rate : 0);
      timer = setTimeout(step, ms);
    };
    timer = setTimeout(step, 40);
    return {
      cancel() {
        if (timer) clearTimeout(timer);
        timer = null;
      },
      setRate(r: number) {
        rate = r; // applies from the next word, playback continues uninterrupted
      },
      setVolume() {
        /* silent backend */
      },
    };
  }
}

export type JobState = "playing" | "paused" | "suspended";
export type JobResult = "done" | "cancelled";

interface Job {
  id: number;
  tag: string;
  segments: string[];
  /** Silence after each segment, in ms at normal speed. */
  pauses: number[];
  seg: number;
  char: number;
  state: JobState;
  /** An open job is still being written (streamed); it waits for more text instead of finishing. */
  open: boolean;
  resolve: (r: JobResult) => void;
}

export interface NarrationProgress {
  jobId: number;
  tag: string;
  seg: number;
  char: number;
  state: JobState;
  /** Number of jobs waiting underneath the active one (e.g. a lesson interrupted by a question). */
  depth: number;
  /** A buffered backend is fetching the audio of the current sentence. */
  loading: boolean;
  /** A pause between two segments: nothing is being said. */
  holding: boolean;
}

const CHARS_PER_SECOND = 14; // used to estimate position when a voice reports no word boundaries

function sentenceEnd(text: string, from: number, complete = true): number {
  // While text is still streaming in, a sentence counts as finished only once whitespace follows
  // its full stop (so "3." in "3.5" or a half-written word isn't spoken early).
  const re = complete ? /[.!?]["”')\]]*(?=\s|$)/g : /[.!?]["”')\]]*(?=\s)/g;
  re.lastIndex = from + 1;
  const m = re.exec(text);
  return m ? m.index + m[0].length : complete ? text.length : -1;
}

function snapToWordStart(text: string, pos: number): number {
  let p = Math.max(0, Math.min(pos, text.length));
  while (p > 0 && /\S/.test(text[p - 1])) p--;
  return p;
}

export class Narrator {
  private backend: SpeechBackend;
  private stack: Job[] = [];
  private nextId = 1;
  private utter: { job: Job; start: number; end: number; handle: UtteranceHandle; startedAt: number; boundary: number | null; loading: boolean } | null = null;
  /** The pause going on after a segment. */
  private hold: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(p: NarrationProgress | null) => void>();
  private opts: SpeakOptions = { rate: 1, volume: 0.8, voice: null, lang: "en" };

  constructor(backend: SpeechBackend) {
    this.backend = backend;
  }

  get backendKind() {
    return this.backend.kind;
  }

  /** The backend's current audio loudness (0..1), or null when it plays no measurable audio. */
  level(): number | null {
    if (!this.backend.level) return null;
    return this.utter && !this.utter.loading ? this.backend.level() : 0;
  }

  setBackend(backend: SpeechBackend) {
    if (backend.kind === this.backend.kind) return;
    const top = this.top;
    const wasPlaying = top?.state === "playing";
    if (wasPlaying) this.halt();
    this.backend = backend;
    if (wasPlaying) this.startUtterance();
  }

  subscribe(fn: (p: NarrationProgress | null) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private get top(): Job | undefined {
    return this.stack[this.stack.length - 1];
  }

  private emit() {
    const top = this.top;
    const loading = !!this.utter && this.utter.job === top && this.utter.loading;
    const p = top ? { jobId: top.id, tag: top.tag, seg: top.seg, char: top.char, state: top.state, depth: this.stack.length - 1, loading, holding: this.hold !== null } : null;
    this.listeners.forEach((l) => l(p));
  }

  /** Starts a new narration on top of any current one. The current one is suspended at its exact position. */
  play(segments: string[], tag: string, autoplay = true, open = false, pauses: number[] = []): { id: number; done: Promise<JobResult> } {
    if (this.top?.state === "playing") {
      this.halt();
      this.top.state = "suspended";
    } else if (this.top) {
      this.top.state = "suspended";
    }
    let resolve!: (r: JobResult) => void;
    const done = new Promise<JobResult>((r) => (resolve = r));
    const job: Job = { id: this.nextId++, tag, segments, pauses, seg: 0, char: 0, state: autoplay ? "playing" : "paused", open, resolve };
    this.stack.push(job);
    if (autoplay) this.startUtterance();
    this.emit();
    return { id: job.id, done };
  }

  /**
   * Tells a streaming job that its segments array (mutated in place by the caller) has grown.
   * Speech continues as soon as another complete sentence is available.
   */
  update(jobId: number) {
    const top = this.top;
    if (top?.id === jobId && top.state === "playing" && !this.utter && !this.hold) this.startUtterance();
  }

  /** Marks a streaming job as fully written, so it finishes once everything has been spoken. */
  close(jobId: number) {
    const job = this.stack.find((j) => j.id === jobId);
    if (!job) return;
    job.open = false;
    this.update(jobId);
  }

  get activeTag(): string | null {
    return this.top?.tag ?? null;
  }

  /** The current sentence's audio is still being fetched (buffered backends). */
  get loading(): boolean {
    return !!this.utter && this.utter.loading;
  }

  get activeState(): JobState | null {
    return this.top?.state ?? null;
  }

  pause() {
    const top = this.top;
    if (!top || top.state !== "playing") return;
    this.halt();
    top.state = "paused";
    this.emit();
  }

  /** Continues the top narration from where it stopped. */
  resume() {
    const top = this.top;
    if (!top || top.state === "playing") return;
    top.state = "playing";
    this.startUtterance();
    this.emit();
  }

  /** Restart the top narration from a given position (used by "Repeat explanation"). */
  seek(seg: number, char = 0) {
    const top = this.top;
    if (!top) return;
    const wasPlaying = top.state === "playing";
    if (wasPlaying) this.halt();
    top.seg = Math.max(0, Math.min(seg, top.segments.length - 1));
    top.char = char;
    if (wasPlaying) this.startUtterance();
    this.emit();
  }

  cancelTop() {
    const top = this.top;
    if (!top) return;
    if (top.state === "playing") this.halt();
    this.stack.pop();
    top.resolve("cancelled");
    this.emit();
  }

  cancelAll() {
    this.halt();
    const jobs = this.stack.splice(0);
    jobs.reverse().forEach((j) => j.resolve("cancelled"));
    this.emit();
  }

  setRate(rate: number) {
    this.opts.rate = rate;
    this.applyLive((h) => h.setRate?.(rate), !!this.utter?.handle.setRate);
  }

  setVolume(volume: number) {
    this.opts.volume = volume;
    this.applyLive((h) => h.setVolume?.(volume), !!this.utter?.handle.setVolume);
  }

  setVoice(voice: SpeechSynthesisVoice | null, lang: string) {
    this.opts.voice = voice;
    this.opts.lang = lang;
    this.applyLive(() => undefined, false);
  }

  /** Apply a setting without losing the playback position. */
  private applyLive(live: (h: UtteranceHandle) => void, supported: boolean) {
    if (!this.utter) return;
    if (supported) {
      live(this.utter.handle);
      return;
    }
    // speechSynthesis cannot change an utterance in flight: stop at the current word and
    // continue from that same word with the new setting. The text is never regenerated.
    this.halt();
    this.startUtterance();
  }

  /** Stops audio and records the exact position reached in the current job. */
  private halt() {
    if (this.hold) clearTimeout(this.hold);
    this.hold = null;
    const u = this.utter;
    if (!u) return;
    this.utter = null;
    u.handle.cancel();
    const text = u.job.segments[u.job.seg] ?? "";
    let pos: number;
    if (u.loading) pos = u.start;
    else if (u.boundary !== null) pos = u.start + u.boundary;
    else pos = u.start + Math.floor(((performance.now() - u.startedAt) / 1000) * CHARS_PER_SECOND * this.opts.rate);
    u.job.char = snapToWordStart(text, Math.min(pos, u.end));
  }

  private startUtterance() {
    const job = this.top;
    if (!job || job.state !== "playing") return;
    // Skip empty segments / trailing whitespace. The last segment of an open job may still grow.
    const canAdvance = () => job.seg < job.segments.length - 1 || !job.open;
    while (job.seg < job.segments.length && job.char >= job.segments[job.seg].trimEnd().length && canAdvance()) {
      job.seg++;
      job.char = 0;
    }
    if (job.seg >= job.segments.length) {
      if (!job.open) this.finish(job);
      return; // an open job waits for update() / close()
    }
    const text = job.segments[job.seg];
    while (job.char < text.length && /\s/.test(text[job.char])) job.char++;
    const start = job.char;
    const end = sentenceEnd(text, start, !(job.open && job.seg === job.segments.length - 1));
    if (end < 0 || end <= start) return; // wait for the rest of this sentence
    const chunk = text.slice(start, end);
    const u = {
      job,
      start,
      end,
      startedAt: performance.now(),
      boundary: null as number | null,
      loading: !!this.backend.buffered,
      handle: null as unknown as UtteranceHandle,
    };
    this.utter = u;
    u.handle = this.backend.speak(chunk, this.opts, {
      onStart: () => {
        if (this.utter !== u || !u.loading) return;
        u.loading = false;
        u.startedAt = performance.now();
        this.emit();
      },
      onBoundary: (i) => {
        if (this.utter !== u) return;
        u.boundary = i;
        job.char = start + i;
        this.emit();
      },
      onEnd: () => {
        if (this.utter !== u) return;
        this.utter = null;
        job.char = end;
        const pause = end >= text.trimEnd().length ? (job.pauses[job.seg] ?? 0) : 0;
        if (pause) {
          // The position stays at the end of this segment; pausing the lesson here ends the silence.
          this.hold = setTimeout(() => {
            this.hold = null;
            this.startUtterance();
          }, pause / this.opts.rate);
          this.emit();
          return;
        }
        if (job.char >= text.trimEnd().length && (job.seg < job.segments.length - 1 || !job.open)) {
          job.seg++;
          job.char = 0;
        }
        this.emit();
        this.startUtterance();
      },
    });
    this.emit();
    if (this.backend.prefetch) {
      const next = this.nextChunk(job, end);
      if (next) this.backend.prefetch(next, this.opts);
    }
  }

  /** The sentence that follows the one ending at `end` in the current segment, if already written. */
  private nextChunk(job: Job, end: number): string | null {
    let seg = job.seg;
    let from = end;
    let text = job.segments[seg] ?? "";
    if (from >= text.trimEnd().length) {
      seg++;
      from = 0;
      text = job.segments[seg] ?? "";
    }
    while (from < text.length && /\s/.test(text[from])) from++;
    if (from >= text.length) return null;
    const last = seg === job.segments.length - 1;
    const stop = sentenceEnd(text, from, !(job.open && last));
    return stop > from ? text.slice(from, stop) : null;
  }

  private finish(job: Job) {
    const idx = this.stack.indexOf(job);
    if (idx >= 0) this.stack.splice(idx, 1);
    job.resolve("done");
    // A narration that was interrupted underneath stays suspended until explicitly resumed.
    this.emit();
  }
}

export function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.resolve([]);
  const synth = window.speechSynthesis;
  const now = synth.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      synth.removeEventListener("voiceschanged", done);
      resolve(synth.getVoices());
    };
    synth.addEventListener("voiceschanged", done);
    setTimeout(done, timeoutMs);
  });
}
