"use client";
// The cat's speech line, its voice (chosen and remembered) and reading aloud.
import { useCallback, useEffect, useRef, useState } from "react";
import { practiceVoices, speak, stopSpeaking, type VoiceOption } from "./speech";

const VOICE_KEY = "practice-voice";

export function useCatVoice(greeting: string) {
  const [line, setLine] = useState(greeting);
  const [speaking, setSpeaking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [voices, setVoices] = useState<VoiceOption[]>([{ id: "browser", name: "Giọng trình duyệt" }]);
  const [voice, setVoiceState] = useState("browser");
  const voiceRef = useRef(voice);
  voiceRef.current = voice;

  useEffect(() => {
    void practiceVoices().then((list) => {
      setVoices(list);
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(VOICE_KEY);
      } catch {}
      setVoiceState(saved && list.some((v) => v.id === saved) ? saved : list[0].id);
    });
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
