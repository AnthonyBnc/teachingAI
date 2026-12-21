"use client";
import { useEffect, useRef } from "react";
import { LipSync } from "@/lib/speech/lipsync";
import { useOrchestrator } from "./lesson-context";

/**
 * A LipSync fed from the narrator: the sentence being spoken, the reported word position and
 * whether speech is playing. Call `sample()` on it every animation frame.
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
      lip.update(n.texts[n.seg] ?? "", n.char, n.state === "playing", s.settings.rate);
    };
    push();
    return orch.subscribe(push);
  }, [orch]);
  return ref.current;
}
