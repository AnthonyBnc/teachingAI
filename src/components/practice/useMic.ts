"use client";
// One spoken answer at a time through the browser's speech recognition (Vietnamese).
import { useCallback, useEffect, useRef, useState } from "react";
import { canListen, listen, stopSpeaking } from "./speech";

interface Handlers {
  /** The words heard so far. */
  onText(text: string): void;
  /** The finished answer. */
  onFinal(text: string): void;
}

export function useMic(handlers: Handlers) {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => setSupported(canListen()), []);
  useEffect(() => () => stopRef.current?.(), []);

  const start = useCallback(() => {
    if (stopRef.current || !canListen()) return;
    stopSpeaking(); // the cat stops talking so it doesn't hear itself
    setError(null);
    setRecording(true);
    stopRef.current = listen(
      (text, final) => {
        handlersRef.current.onText(text);
        if (final && text.trim()) handlersRef.current.onFinal(text);
      },
      (err) => {
        setRecording(false);
        stopRef.current = null;
        if (err) setError(err);
      },
    );
  }, []);

  const stop = useCallback(() => stopRef.current?.(), []);
  const toggle = () => (recording ? stop() : start());

  return { recording, error, setError, supported, start, stop, toggle };
}

export type Mic = ReturnType<typeof useMic>;
