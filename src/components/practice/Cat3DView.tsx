"use client";
// The 3D cat on the practice stage: the study cat model (public/models/cat.glb, the same one as in
// the Standard chat), with its mouth following the practice voice. Tapping it makes it react.
// Falls back (onFail) when WebGL isn't available.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { mouthOpen } from "./speech";
import type { Pose } from "./types";

const Cat3DScene = lazy(() => import("../Cat3D").then((m) => ({ default: m.Cat3DScene })));
const mouth = () => ({ open: mouthOpen() });
/** Tap reactions, in turn: a wave, a laugh, a spin. */
const REACTIONS: Pose[] = ["greet", "laugh", "dizzy"];

export function Cat3DView({ pose, speaking, onFail }: { pose: Pose; speaking: boolean; onFail(): void }) {
  const [reaction, setReaction] = useState<Pose | null>(null);
  const turn = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const poke = () => {
    const r = REACTIONS[turn.current++ % REACTIONS.length];
    setReaction(r);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setReaction(null), r === "dizzy" ? 1800 : 1300);
  };

  return (
    <div
      onClick={poke}
      className="pointer-events-auto relative h-full w-full cursor-pointer"
      aria-label="Mèo học tập 3D, bấm vào để mèo phản ứng"
      role="img"
      data-pose={reaction ?? pose}
    >
      <Suspense fallback={null}>
        <Cat3DScene pose={reaction ?? pose} speaking={speaking && !reaction} mouth={mouth} onFail={onFail} />
      </Suspense>
    </div>
  );
}
