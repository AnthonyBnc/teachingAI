// Plays a short sample sentence in a voice, so a voice can be heard before it is chosen.
// Works for the browser's voices, a lesson's own recording and the silent voice.
import type { Language } from "@/lib/types";

export const VOICE_SAMPLE: Record<Language, string> = {
  vi: "Chào các em, hôm nay chúng ta cùng tìm hiểu bài học mới nhé.",
  en: "Hello everyone, today we are going to explore a new lesson together.",
  es: "Hola a todos, hoy vamos a descubrir juntos una lección nueva.",
  fr: "Bonjour à tous, aujourd'hui nous allons découvrir ensemble une nouvelle leçon.",
};

interface PreviewOptions {
  browserVoices: SpeechSynthesisVoice[];
  language: Language;
  rate: number;
  volume: number;
  silentUri: string;
  /** The voice is a recording already made: play the start of it. */
  recording?: () => Promise<Blob>;
}

/** Starts the sample; `done` is called once with an error message if it couldn't play. Returns stop(). */
export function previewVoice(uri: string, o: PreviewOptions, done: (error?: string) => void): () => void {
  const text = VOICE_SAMPLE[o.language] ?? VOICE_SAMPLE.vi;
  let live = true;
  const finish = (error?: string) => {
    if (!live) return;
    live = false;
    done(error);
  };

  if (uri === o.silentUri) {
    const t = setTimeout(() => finish(), 900);
    return () => {
      clearTimeout(t);
      live = false;
    };
  }

  if (o.recording) {
    const audio = new Audio();
    audio.volume = o.volume;
    const t = setTimeout(() => (audio.pause(), finish()), 8000);
    audio.onended = () => finish();
    o.recording()
      .then((blob) => {
        if (!live) return;
        audio.src = URL.createObjectURL(blob);
        audio.playbackRate = o.rate;
        return audio.play();
      })
      .catch((e: Error) => finish(e.message));
    return () => {
      live = false;
      clearTimeout(t);
      audio.pause();
    };
  }

  // A browser voice.
  const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  const v = o.browserVoices.find((x) => x.voiceURI === uri);
  if (!synth || !v) {
    finish("voice not available");
    return () => {};
  }
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v;
  u.lang = v.lang;
  u.rate = o.rate;
  u.volume = o.volume;
  u.onend = () => finish();
  u.onerror = (e) => finish(e.error === "interrupted" || e.error === "canceled" ? undefined : e.error);
  synth.speak(u);
  return () => {
    live = false;
    synth.cancel();
  };
}
