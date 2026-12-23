"use client";
// The 3D cat on the practice stage. Falls back (onFail) when WebGL isn't available.
import { useEffect, useRef } from "react";
import { Cat3D, type PokeKind } from "@/lib/cat3d/Cat3D";
import { mouthOpen } from "./speech";
import type { Pose } from "./types";

export function Cat3DView({ pose, speaking, onFail, onPoke }: { pose: Pose; speaking: boolean; onFail(): void; onPoke?(kind: PokeKind): void }) {
  const host = useRef<HTMLDivElement>(null);
  const cat = useRef<Cat3D | null>(null);
  const pokeRef = useRef(onPoke);
  pokeRef.current = onPoke;

  useEffect(() => {
    let c: Cat3D;
    try {
      c = new Cat3D();
    } catch {
      onFail();
      return;
    }
    c.mouth = mouthOpen;
    c.onPoke = (kind) => pokeRef.current?.(kind);
    cat.current = c;
    if (host.current) c.mount(host.current);
    return () => {
      c.dispose();
      cat.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!cat.current) return;
    cat.current.pose = pose === "idle-read" ? "idle" : pose;
    cat.current.talking = speaking;
  }, [pose, speaking]);

  return <div ref={host} className="pointer-events-auto h-full w-full cursor-pointer" aria-label="Mèo học tập 3D: bấm vào đầu, thân hoặc đuôi để mèo phản ứng, kéo ngang để xoay" role="img" />;
}
