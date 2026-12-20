// Speech-to-text for spoken student questions, using the browser's SpeechRecognition API
// (Chrome, Edge, Safari). Note: Chrome and Edge send the audio to their vendor's cloud
// recognition service. A self-hosted or cloud STT service can replace this behind the
// same small interface.

export interface ListenCallbacks {
  onInterim(text: string): void;
  onFinal(text: string): void;
  onError(message: string): void;
  onEnd(): void;
}

export interface Listener {
  stop(): void;
  abort(): void;
}

type RecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function ctor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechRecognitionSupported(): boolean {
  return ctor() !== null;
}

const ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access was blocked. Allow the microphone for this site and try again.",
  "service-not-allowed": "Speech recognition is not allowed in this browser.",
  "no-speech": "No speech was heard. Tap the microphone and try again.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition needs an internet connection in this browser.",
  "language-not-supported": "Speech recognition does not support the selected language.",
};

/** Listens for one spoken question. Finishes after the speaker pauses, or when stop() is called. */
export function listenOnce(lang: string, cb: ListenCallbacks): Listener | null {
  const Ctor = ctor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = "";
  let latest = "";
  let delivered = false;
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    latest = (finalText + " " + interim).trim();
    cb.onInterim(latest);
  };
  rec.onerror = (e) => {
    if (e.error === "aborted") return;
    cb.onError(ERRORS[e.error] ?? `Speech recognition failed (${e.error}).`);
  };
  rec.onend = () => {
    const text = (finalText || latest).trim();
    if (text && !delivered) {
      delivered = true;
      cb.onFinal(text);
    }
    cb.onEnd();
  };
  rec.start();
  return {
    stop: () => rec.stop(),
    abort: () => {
      delivered = true;
      rec.abort();
    },
  };
}
