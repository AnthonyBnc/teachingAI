"use client";
// The study cat in 3D for the Standard chat (Mascot.tsx decides the pose). It uses the same cat
// as the practice pages (lib/cat3d/Cat3D.ts: public/models/cat.glb without the headset, shorter
// arms, a mouth under the nose that follows the speech, taps and drags).
import { useEffect, useRef } from "react";
import { Cat3D, type CatPose } from "@/lib/cat3d/Cat3D";
import type { Pose } from "./Mascot";
import { useLipSync } from "./use-lipsync";

/** How open the mouth is this frame (0..1). */
export type MouthSource = () => { open: number; round?: number; wide?: number };

/** The chat's poses, as the 3D cat's. */
const POSE: Record<Pose, CatPose> = {
  idle: "idle",
  talk: "talk",
  greet: "greet",
  "idle-work": "idle-read",
  "idle-read": "idle",
  listen: "listen",
  think: "think",
  happy: "happy",
  laugh: "laugh",
  dash: "laugh",
  dizzy: "dizzy",
  sleep: "sleep",
};

/** The study cat in the Standard chat, with the lesson's lip sync. */
export default function MascotCat3D({ pose, onFail }: { pose: Pose; onFail: () => void }) {
  const lip = useLipSync();
  const mouth = useRef<MouthSource>(() => ({ open: lip.sample().open }));
  return <Cat3DScene pose={pose} onFail={onFail} mouth={mouth.current} />;
}

/** The 3D cat. `mouth` is read every frame while it talks (pose "talk", or `speaking`). */
export function Cat3DScene({ pose, onFail, mouth, speaking = false }: { pose: Pose; onFail: () => void; mouth: MouthSource; speaking?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const cat = useRef<Cat3D | null>(null);
  const mouthRef = useRef(mouth);
  mouthRef.current = mouth;

  useEffect(() => {
    let c: Cat3D;
    try {
      c = new Cat3D();
    } catch {
      onFail();
      return;
    }
    c.mouth = () => mouthRef.current().open;
    const el = host.current;
    c.onReady = () => el && (el.dataset.cat = "ready");
    cat.current = c;
    if (host.current) c.mount(host.current);
    return () => {
      c.dispose();
      cat.current = null;
      if (el) delete el.dataset.cat;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const talking = pose === "talk" || speaking;
  useEffect(() => {
    const c = cat.current;
    if (!c) return;
    c.pose = POSE[pose];
    c.talking = talking;
    c.probe = talking ? probe.current : null;
  }, [pose, talking]);

  return (
    <div ref={host} className="absolute inset-0" data-testid="cat-3d">
      {talking && <span ref={probe} data-testid="cat-mouth" hidden />}
    </div>
  );
}
