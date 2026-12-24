// Reading the cat's lines aloud in practice mode: a NghiTTS voice ("piper.<id>"), the
// browser's Vietnamese voice ("browser"), or nothing ("off").
import { listPiperVoices, PIPER_PREFIX, synthesize } from "@/lib/speech/synth";

export interface VoiceOption {
  id: string;
  name: string;
}

/** NghiTTS voices, the VieNeu server's voices when it is running, the browser's voice, silence. */
export async function practiceVoices(): Promise<VoiceOption[]> {
  const [piper, server] = await Promise.all([
    listPiperVoices(),
    fetch("/api/tts", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ online?: boolean; voices?: { id: string; name: string }[] }>) : null))
      .catch(() => null),
  ]);
  const vieneu = server?.online ? (server.voices ?? []).map((v) => ({ id: v.id, name: `VieNeu · ${v.name}` })) : [];
  return [...piper.map((v) => ({ id: `${PIPER_PREFIX}${v.id}`, name: v.name })), ...vieneu, { id: "browser", name: "Giọng trình duyệt" }, { id: "off", name: "Tắt tiếng" }];
}

let audio: HTMLAudioElement | null = null;
let rate = 1;
/** Reading speed (Plus): 0.75 slow … 1.25 fast. */
export function setSpeechRate(r: number) {
  rate = r;
  if (audio) audio.playbackRate = r;
}
let token = 0;

// ---- lip sync: how open the cat's mouth should be right now (0..1)
let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
const samples = new Uint8Array(1024);
let browserTalking = false;

function connectAnalyser(a: HTMLAudioElement) {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    const src = ctx.createMediaElementSource(a);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    analyser.connect(ctx.destination);
  } catch {
    analyser = null;
  }
}

/** Mouth opening for the voice playing now: measured from the audio, or simulated for the browser voice. */
export function mouthOpen(): number {
  if (audio && !audio.paused && analyser) {
    analyser.getByteTimeDomainData(samples);
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
      const v = (samples[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / samples.length);
    return Math.max(0, Math.min(1, (rms - 0.015) * 7));
  }
  if (audio && !audio.paused) return 0.35 + 0.35 * Math.sin(performance.now() / 70);
  if (browserTalking) {
    const t = performance.now() / 1000;
    return Math.max(0, 0.45 * Math.sin(t * 15) + 0.3 * Math.sin(t * 23.3) + 0.2);
  }
  return 0;
}

export function stopSpeaking() {
  token++;
  audio?.pause();
  audio = null;
  browserTalking = false;
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}

function browserSpeak(text: string, my: number): Promise<void> {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    if (!synth || my !== token) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    const vi = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith("vi"));
    if (vi) u.voice = vi;
    u.lang = vi?.lang ?? "vi-VN";
    u.rate = rate;
    u.onstart = () => (browserTalking = true);
    u.onend = u.onerror = () => {
      browserTalking = false;
      resolve();
    };
    synth.speak(u);
  });
}

/** Reads text aloud; resolves when done or stopped. Falls back to the browser voice on errors. */
export async function speak(text: string, voice: string, onLoading?: (loading: boolean) => void): Promise<void> {
  stopSpeaking();
  const my = token;
  if (voice === "off" || !text.trim()) return;
  if (voice === "browser") return browserSpeak(text, my);
  try {
    onLoading?.(true);
    const blob = await synthesize(text, voice);
    onLoading?.(false);
    if (my !== token) return;
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    a.playbackRate = rate;
    audio = a;
    connectAnalyser(a);
    await new Promise<void>((resolve) => {
      a.onended = a.onerror = () => resolve();
      a.onpause = () => resolve();
      a.play().catch(() => resolve());
    });
    URL.revokeObjectURL(url);
  } catch {
    onLoading?.(false);
    if (my === token) await browserSpeak(text, my);
  }
}

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

export function canListen() {
  return typeof window !== "undefined" && !!((window as unknown as Record<string, unknown>).SpeechRecognition || (window as unknown as Record<string, unknown>).webkitSpeechRecognition);
}

/** Listens for one Vietnamese answer. onText gets the words so far; returns stop(). */
export function listen(onText: (text: string, final: boolean) => void, onEnd: (error?: string) => void): () => void {
  const w = window as unknown as Record<string, new () => Recognition>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    onEnd("Trình duyệt này chưa hỗ trợ nói để trả lời.");
    return () => {};
  }
  const r = new Ctor();
  r.lang = "vi-VN";
  r.interimResults = true;
  r.continuous = false;
  let error: string | undefined;
  r.onresult = (e) => {
    let text = "";
    let final = false;
    for (let i = 0; i < e.results.length; i++) {
      text += e.results[i][0].transcript;
      final ||= e.results[i].isFinal;
    }
    onText(text.trim(), final);
  };
  r.onerror = (e) => {
    error = e.error === "not-allowed" ? "Bạn cần cho phép dùng micro." : e.error === "no-speech" ? "Mình chưa nghe thấy gì, bạn thử lại nhé." : `Lỗi micro (${e.error}).`;
  };
  r.onend = () => onEnd(error);
  r.start();
  return () => r.stop();
}
