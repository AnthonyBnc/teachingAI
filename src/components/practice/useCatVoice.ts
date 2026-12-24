"use client";
import { PIPER_PREFIX } from "@/lib/speech/synth";
// The cat's speech line, its voice (chosen and remembered) and reading aloud.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { practiceVoices, speak, stopSpeaking, type VoiceOption } from "./speech";

const VOICE_KEY = "practice-voice";

export function useCatVoice(greeting: string, plus = true) {
  const [line, setLine] = useState(greeting);
  const [speaking, setSpeaking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [all, setAll] = useState<VoiceOption[]>([{ id: "browser", name: "Giọng trình duyệt" }]);
  // Standard: two NghiTTS voices (+ browser, off); Plus: every NghiTTS and VieNeu voice.
  const voices = useMemo(() => (plus ? all : [...all.filter((v) => v.id.startsWith(PIPER_PREFIX)).slice(0, 2), ...all.filter((v) => v.id === "browser" || v.id === "off")]), [all, plus]);
  const [picked, setVoiceState] = useState<string | null>(null);
  const voice = picked && voices.some((v) => v.id === picked) ? picked : voices[0].id;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;

  useEffect(() => {
    void practiceVoices().then(setAll);
    try {
      setVoiceState(localStorage.getItem(VOICE_KEY));
    } catch {}
    return () => stopSpeaking();
  }, []);

  /** Shows the line in the bubble and reads it; resolves when done or stopped. */
  const say = useCallback(async (text: string) => {
    setLine(text);
    setSpeaking(true);
    await speak(text, voiceRef.current, setLoading);
    setSpeaking(false);
  }, []);

  const hush = useCallback(() => {
    stopSpeaking();
    setSpeaking(false);
  }, []);

  const setVoice = (id: string) => {
    setVoiceState(id);
    try {
      localStorage.setItem(VOICE_KEY, id);
    } catch {}
  };

  return { line, setLine, speaking, loading, voices, voice, setVoice, say, hush };
}

export type CatVoice = ReturnType<typeof useCatVoice>;
