// Plays a lesson whose slides were read aloud beforehand (one audio file per slide, see
// prep/voiceover.ts). The narrator asks for one sentence at a time; the file simply keeps playing
// through them, so the reading sounds natural, and a pause continues from the exact moment. Where a
// sentence starts and ends is estimated from its share of the text (as for the other voices, only
// the captions depend on it). Anything that isn't in the slide's recording, such as an answer to a
// student, is read by the `other` voice.
import { LoudnessMeter } from "./meter";
import type { SpeakCallbacks, SpeakOptions, SpeechBackend, UtteranceHandle } from "./narrator";

export interface Recording {
  text: string;
  url: string;
}

/** The narrator steps back to the start of a word when it pauses: this near still means "continue". */
const NEAR = 60;

/** Where `sentence` is in the recording: the first place from just before `cursor`, else the first one. */
export function locate(text: string, sentence: string, cursor: number): number {
  const at = text.indexOf(sentence, Math.max(0, Math.floor(cursor) - NEAR));
  return at >= 0 ? at : text.indexOf(sentence);
}

export class RecordedSpeechBackend implements SpeechBackend {
  readonly kind = "recorded" as const;
  readonly buffered = true;
  private meter = new LoudnessMeter();
  private files = new Map<string, Promise<HTMLAudioElement>>();
  private broken = new Set<string>();
  private el: HTMLAudioElement | null = null;
  private url = "";
  /** How far the open recording has been played, in characters. */
  private cursor = 0;
  /** The sentence being played from a recording. */
  private active: object | null = null;

  constructor(
    private slide: () => { now?: Recording; next?: Recording },
    private other: SpeechBackend,
    private onFailure: (reason: string) => void,
  ) {}

  level(): number | null {
    return this.active ? this.meter.level() : (this.other.level?.() ?? null);
  }

  private load(r: Recording): Promise<HTMLAudioElement> {
    let p = this.files.get(r.url);
    if (!p) {
      p = (async () => {
        const res = await fetch(r.url);
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
        const el = new Audio(URL.createObjectURL(await res.blob()));
        el.preload = "auto";
        el.preservesPitch = true;
        await new Promise<void>((ok, fail) => {
          el.onloadedmetadata = () => ok();
          el.onerror = () => fail(new Error("audio could not be played"));
        });
        await this.meter.connect(el);
        return el;
      })();
      this.files.set(r.url, p);
      p.catch(() => this.files.delete(r.url));
    }
    return p;
  }

  prefetch(text: string, opts: SpeakOptions) {
    const { now, next } = this.slide();
    if (next && !this.broken.has(next.url)) this.load(next).catch(() => undefined);
    if (!now || this.broken.has(now.url) || !now.text.includes(text)) this.other.prefetch?.(text, opts);
  }

  speak(text: string, opts: SpeakOptions, cb: SpeakCallbacks): UtteranceHandle {
    const { now } = this.slide();
    const start = now && !this.broken.has(now.url) ? locate(now.text, text, now.url === this.url ? this.cursor : 0) : -1;
    if (!now || start < 0) return this.speakOther(text, opts, cb);

    const me = (this.active = {});
    const live = () => this.active === me;
    const end = start + text.length;
    const last = end >= now.text.trimEnd().length;
    const words = [...text.matchAll(/\S+/g)].map((m) => m.index);
    let { rate, volume } = opts;
    let timer: ReturnType<typeof setInterval> | undefined;
    let el: HTMLAudioElement | null = null;
    let fallback: UtteranceHandle | null = null;

    const track = () => {
      if (!live() || !el) return;
      const at = el.ended ? now.text.length : (el.currentTime / el.duration) * now.text.length;
      this.cursor = at;
      const word = words.findLast((w) => start + w <= at);
      if (word !== undefined) cb.onBoundary(word);
      if (last ? !el.ended : at < end) return;
      clearInterval(timer);
      this.active = null;
      this.cursor = end;
      cb.onEnd();
      // The next sentence, if there is one, has started by now and the file plays on.
      if (!this.active) el.pause();
    };
    const fail = (e: unknown) => {
      if (!live()) return;
      this.broken.add(now.url);
      this.active = null;
      this.onFailure((e as Error).message);
      fallback = this.speakOther(text, { ...opts, rate, volume }, cb);
    };

    this.load(now)
      .then(async (audio) => {
        if (!live()) return;
        if (this.el !== audio) this.el?.pause();
        const goesOn = this.url === now.url && start <= this.cursor + 3 && start >= this.cursor - NEAR;
        el = this.el = audio;
        this.url = now.url;
        if (!goesOn) audio.currentTime = (start / now.text.length) * audio.duration;
        audio.playbackRate = rate;
        audio.volume = volume;
        if (audio.paused && !(goesOn && audio.ended)) await audio.play();
        if (!live()) return;
        cb.onStart?.();
        cb.onBoundary(0);
        // A timer, not animation frames: those stop when the class window is in the background.
        timer = setInterval(track, 50);
      })
      .catch(fail);

    return {
      cancel: () => {
        clearInterval(timer);
        fallback?.cancel();
        if (!live()) return;
        this.active = null;
        el?.pause();
      },
      setRate(r) {
        rate = r;
        if (el) el.playbackRate = r;
        fallback?.setRate?.(r);
      },
      setVolume(v) {
        volume = v;
        if (el) el.volume = v;
        fallback?.setVolume?.(v);
      },
    };
  }

  private speakOther(text: string, opts: SpeakOptions, cb: SpeakCallbacks): UtteranceHandle {
    this.active = null;
    this.el?.pause();
    if (!this.other.buffered) cb.onStart?.();
    return this.other.speak(text, opts, cb);
  }
}
