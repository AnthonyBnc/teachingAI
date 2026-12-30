"use client";
import { useEffect, useRef } from "react";
import { LipSync } from "@/lib/speech/lipsync";
import { useOrchestrator } from "./lesson-context";

/**
 * A LipSync fed from the narrator: the sentence being spoken, the reported word position and
 * whether speech is playing, plus the audio loudness when the voice is real audio. Call `sample()` on it every animation frame.
 */
export function useLipSync(): LipSync {
  const orch = useOrchestrator();
  const ref = useRef<LipSync | null>(null);
  if (!ref.current) ref.current = new LipSync();
  useEffect(() => {
    const lip = ref.current!;
    const push = () => {
      const s = orch.getState();
      const n = s.narration;
      lip.update(n.texts[n.seg] ?? "", n.char, n.state === "playing" && !n.loading && !n.holding, s.settings.rate);
    };
    push();
    // The real voice's loudness, when the narrator plays audio in this window (not on the projector).
    lip.setLevelSource(() => orch.audioLevel?.() ?? null);
    const off = orch.subscribe(push);
    return () => {
      off();
      lip.setLevelSource(null);
    };
  }, [orch]);
  return ref.current;
}
