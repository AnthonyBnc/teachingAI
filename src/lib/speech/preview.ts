// Plays a short sample sentence in a voice, so a voice can be heard before it is chosen.
// Works for the browser's voices, the VietTTS server voices ("__cloud__:<id>") and the silent voice.
import type { Language } from "@/lib/types";
import { synthesize } from "./synth";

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
  cloudPrefix: string;
  /** VieNeu server voices ("vieneu:<id>"). */
  serverPrefix: string;
  silentUri: string;
  /** The voice is a recording already made: play the start of it. */
  recordingUrl?: string;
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

  if (o.recordingUrl) {
    const audio = new Audio(o.recordingUrl);
    audio.playbackRate = o.rate;
    audio.volume = o.volume;
    const t = setTimeout(() => (audio.pause(), finish()), 8000);
    audio.onended = () => finish();
    audio.play().catch((e: Error) => finish(e.message));
    return () => {
      live = false;
      clearTimeout(t);
      audio.pause();
    };
  }

  const isCloud = uri.startsWith(`${o.cloudPrefix}:`);
  if (isCloud || uri.startsWith(o.serverPrefix)) {
    const voice = isCloud ? uri.slice(o.cloudPrefix.length + 1) : uri.slice(o.serverPrefix.length);
    let audio: HTMLAudioElement | null = null;
    let url = "";
    synthesize(text, voice)
      .then(async (blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        audio = new Audio(url);
        audio.playbackRate = o.rate;
        audio.volume = o.volume;
        audio.onended = () => finish();
        audio.onerror = () => finish("audio could not be played");
        await audio.play();
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") finish(e.message);
      });
    return () => {
      live = false;
      audio?.pause();
      if (url) URL.revokeObjectURL(url);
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
