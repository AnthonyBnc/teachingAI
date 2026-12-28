"use client";
// The cat's speech line, its voice (chosen and remembered) and reading aloud.
import { useCallback, useEffect, useRef, useState } from "react";
import { speak, stopSpeaking, VOICES } from "./speech";

const VOICE_KEY = "practice-voice";

export function useCatVoice(greeting: string) {
  const [line, setLine] = useState(greeting);
  const [speaking, setSpeaking] = useState(false);
  const [picked, setVoiceState] = useState<string | null>(null);
  const voice = picked && VOICES.some((v) => v.id === picked) ? picked : VOICES[0].id;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;

  useEffect(() => {
    try {
      setVoiceState(localStorage.getItem(VOICE_KEY));
    } catch {}
    return () => stopSpeaking();
  }, []);

  /** Shows the line in the bubble and reads it; resolves when done or stopped. */
  const say = useCallback(async (text: string) => {
    setLine(text);
    setSpeaking(true);
    await speak(text, voiceRef.current);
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

  return { line, setLine, speaking, voices: VOICES, voice, setVoice, say, hush };
}

export type CatVoice = ReturnType<typeof useCatVoice>;
