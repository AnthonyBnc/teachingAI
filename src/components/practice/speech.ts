// Reading the cat's lines aloud in practice mode: the browser's Vietnamese voice ("browser"), or
// nothing ("off").
export interface VoiceOption {
  id: string;
  name: string;
}

export const VOICES: VoiceOption[] = [
  { id: "browser", name: "Giọng trình duyệt" },
  { id: "off", name: "Tắt tiếng" },
];

let rate = 1;
/** Reading speed (Plus): 0.75 slow … 1.25 fast. */
export function setSpeechRate(r: number) {
  rate = r;
}
let token = 0;

let browserTalking = false;

/** How open the cat's mouth should be right now (0..1): the browser's voice can't be measured, so it's simulated. */
export function mouthOpen(): number {
  if (!browserTalking) return 0;
  const t = performance.now() / 1000;
  return Math.max(0, 0.45 * Math.sin(t * 15) + 0.3 * Math.sin(t * 23.3) + 0.2);
}

export function stopSpeaking() {
  token++;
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

/** Reads text aloud; resolves when done or stopped. */
export async function speak(text: string, voice: string): Promise<void> {
  stopSpeaking();
  if (voice !== "off" && text.trim()) await browserSpeak(text, token);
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
