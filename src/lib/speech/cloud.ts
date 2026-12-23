// Narration with an AI voice (a NghiTTS voice run in the browser, or a VietTTS server voice; see
// synth.ts). Each sentence is turned into audio and
// played in an <audio> element: speed and volume change live, and the reading position (for the
// captions and the lip sync) is estimated from how far the audio has played. If the voice can't
// be used (model missing, server off), narration falls back to the browser's voice.
import type { SpeakCallbacks, SpeakOptions, SpeechBackend, UtteranceHandle } from "./narrator";
import { synthesize } from "./synth";


const CACHE_SIZE = 80;

export class CloudSpeechBackend implements SpeechBackend {
  readonly kind = "cloud" as const;
  readonly buffered = true;
  /** Audio already fetched, by language and text: pausing and repeating don't spend credits again. */
  private cache = new Map<string, Promise<string>>();
  private failed = false;

  constructor(
    private fallback: () => SpeechBackend,
    private onFailure: (reason: string) => void,
    /** The AI voice chosen in the app ("piper.<model>" or a VietTTS voice id). */
    private voice: () => string,
  ) {}

  /** Try the AI voice again (after the user picks a voice). */
  reset() {
    this.failed = false;
  }

  private audioUrl(text: string, lang: string): Promise<string> {
    const voice = this.voice();
    const key = `${voice}|${lang}|${text}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const p = synthesize(text, voice, lang).then((blob) => URL.createObjectURL(blob));
    this.cache.set(key, p);
    p.catch(() => this.cache.delete(key));
    if (this.cache.size > CACHE_SIZE) {
      const [oldKey, old] = this.cache.entries().next().value as [string, Promise<string>];
      this.cache.delete(oldKey);
      void old.then((u) => URL.revokeObjectURL(u)).catch(() => {});
    }
    return p;
  }

  speak(text: string, opts: SpeakOptions, cb: SpeakCallbacks): UtteranceHandle {
    if (this.failed) return this.fallback().speak(text, opts, cb);
    let live = true;
    let rate = opts.rate;
    let volume = opts.volume;
    let audio: HTMLAudioElement | null = null;
    let inner: UtteranceHandle | null = null;
    const words: number[] = [];
    const re = /\S+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) words.push(m.index);

    // Hand this sentence to the browser voice (the service stays on for the next one).
    const useFallback = () => {
      if (!live || inner) return;
      audio?.pause();
      audio = null;
      cb.onStart?.();
      inner = this.fallback().speak(text, { ...opts, rate, volume }, cb);
    };

    this.audioUrl(text, opts.lang).then(
      (url) => {
        if (!live) return;
        const a = new Audio(url);
        audio = a;
        a.playbackRate = rate;
        a.volume = volume;
        let w = 0;
        const progress = () => {
          if (!live || audio !== a || !a.duration || !isFinite(a.duration)) return;
          const pos = (a.currentTime / a.duration) * text.length;
          while (w < words.length && words[w] <= pos) cb.onBoundary(words[w++]);
        };
        a.ontimeupdate = progress;
        a.onended = () => {
          if (!live || audio !== a) return;
          live = false;
          cb.onEnd();
        };
        a.onerror = useFallback;
        a.onplaying = () => cb.onStart?.();
        a.play().catch(useFallback);
      },
      (e: Error) => {
        if (!live) return;
        // The server is off or failing: use the browser voice from now on.
        this.failed = true;
        this.onFailure(e.message);
        useFallback();
      },
    );

    return {
      cancel() {
        live = false;
        audio?.pause();
        audio = null;
        inner?.cancel();
      },
      setRate(r: number) {
        rate = r;
        if (audio) audio.playbackRate = r;
        inner?.setRate?.(r);
      },
      setVolume(v: number) {
        volume = v;
        if (audio) audio.volume = v;
        inner?.setVolume?.(v);
      },
    };
  }
}
