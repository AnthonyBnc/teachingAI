"use client";
// The Standard plan's study cat. It picks a pose for what it is doing (listening, thinking,
// talking, reacting to a tap, dozing off) and shows it with the 3D cat (Cat3D.tsx). The drawn
// poses in public/mascot are shown while the 3D cat loads, and instead of it where WebGL is not
// available; there a drawn mouth over the talking pose follows the speech (lib/speech/lipsync.ts).
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useLipSync } from "./use-lipsync";

export const POSES = ["idle", "talk", "greet", "idle-work", "idle-read", "listen", "think", "happy", "laugh", "dash", "dizzy", "sleep"] as const;
export type Pose = (typeof POSES)[number];

const REACTIONS: Pose[] = ["laugh", "greet", "happy", "laugh", "greet", "dash"];
const IDLE_VARIANTS: Pose[] = ["idle-work", "idle-read"];
const SLEEP_AFTER_MS = 60_000;

const Cat3D = lazy(() => import("./Cat3D"));

export interface MascotProps {
  speaking: boolean;
  thinking: boolean;
  listening: boolean;
  typing: boolean;
  /** Increments on every tap. */
  poke: number;
  /** Changes whenever something happens in the conversation (keeps the cat awake). */
  activity: unknown;
  onPoke: () => void;
  onWake: () => void;
  label: string;
  sleepingLabel: string;
  className?: string;
}

export function Mascot({ speaking, thinking, listening, typing, poke, activity, onPoke, onWake, label, sleepingLabel, className }: MascotProps) {
  const [reaction, setReaction] = useState<{ pose: Pose; until: number } | null>(null);
  const [afterglow, setAfterglow] = useState(false);
  const [greeting, setGreeting] = useState(true);
  const [idleVariant, setIdleVariant] = useState<Pose | null>(null);
  const [sleeping, setSleeping] = useState(false);
  const lastActive = useRef(0);
  const pokes = useRef<number[]>([]);
  const wasSpeaking = useRef(false);

  // Greet when the chat opens.
  useEffect(() => {
    lastActive.current = performance.now();
    const t = setTimeout(() => setGreeting(false), 2600);
    return () => clearTimeout(t);
  }, []);

  // Anything happening keeps the cat awake.
  useEffect(() => {
    lastActive.current = performance.now();
    setSleeping(false);
  }, [speaking, thinking, listening, typing, poke, activity]);

  // A tap: a short reaction; many taps in a row make it dizzy.
  useEffect(() => {
    if (!poke) return;
    const now = performance.now();
    pokes.current = [...pokes.current.filter((t) => now - t < 3000), now];
    const pose = pokes.current.length >= 4 ? "dizzy" : REACTIONS[Math.floor(Math.random() * REACTIONS.length)];
    setReaction({ pose, until: now + (pose === "dizzy" ? 2200 : 1200) });
  }, [poke]);

  // Happy for a moment after it finishes talking.
  useEffect(() => {
    if (wasSpeaking.current && !speaking) {
      setAfterglow(true);
      const t = setTimeout(() => setAfterglow(false), 1500);
      wasSpeaking.current = speaking;
      return () => clearTimeout(t);
    }
    wasSpeaking.current = speaking;
  }, [speaking]);

  // Fidgets while idle, and dozes off when left alone.
  useEffect(() => {
    const iv = setInterval(() => {
      const now = performance.now();
      setReaction((r) => (r && r.until < now ? null : r));
      if (now - lastActive.current > SLEEP_AFTER_MS) setSleeping(true);
    }, 250);
    const fidget = setInterval(() => {
      setIdleVariant(IDLE_VARIANTS[Math.floor(Math.random() * IDLE_VARIANTS.length)]);
      setTimeout(() => setIdleVariant(null), 4500);
    }, 15000);
    return () => {
      clearInterval(iv);
      clearInterval(fidget);
    };
  }, []);

  const pose: Pose = listening
    ? "listen"
    : reaction
      ? reaction.pose
      : speaking
        ? "talk"
        : thinking
          ? "think"
          : typing
            ? "listen"
            : afterglow
              ? "happy"
              : greeting
                ? "greet"
                : sleeping
                  ? "sleep"
                  : (idleVariant ?? "idle");

  const [flat, setFlat] = useState(false);
  const drawn = <DrawnCat pose={pose} />;

  // Re-trigger the little "pop" whenever the pose changes.
  const [popKey, setPopKey] = useState(0);
  const prevPose = useRef(pose);
  useEffect(() => {
    if (prevPose.current !== pose) {
      prevPose.current = pose;
      setPopKey((k) => k + 1);
    }
  }, [pose]);

  return (
    <button
      type="button"
      onClick={() => (sleeping ? (setSleeping(false), (lastActive.current = performance.now()), onWake()) : onPoke())}
      aria-label={sleeping ? sleepingLabel : label}
      data-pose={pose}
      className={cn("group relative block cursor-pointer select-none outline-none", className)}
    >
      {flat ? (
        <div key={popKey} className={cn("relative h-full w-full", reaction ? "cat-squish" : "cat-pop")}>
          {drawn}
        </div>
      ) : (
        <div className="relative h-full w-full">
          <Suspense fallback={drawn}>
            <Cat3D pose={pose} onFail={() => setFlat(true)} />
          </Suspense>
        </div>
      )}
      {/* Soft floor shadow */}
      <div className="pointer-events-none absolute bottom-[10%] left-1/2 -z-10 h-6 w-[62%] -translate-x-1/2 rounded-[50%] bg-[#0000004d] blur-md" />
    </button>
  );
}

/** The drawn cat: one picture per pose, with a talking mouth over the talking pose. */
function DrawnCat({ pose }: { pose: Pose }) {
  return (
    <div className={cn("relative h-full w-full", pose === "talk" ? "cat-talk" : pose !== "sleep" ? "cat-breathe" : "")}>
      {POSES.map((p) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={p}
          src={`/mascot/${p}.webp`}
          alt=""
          draggable={false}
          className={cn("absolute inset-0 h-full w-full object-contain object-bottom transition-opacity duration-150", p === pose ? "opacity-100" : "opacity-0")}
        />
      ))}
      {pose === "talk" && <TalkingMouth />}
    </div>
  );
}

/**
 * The mouth drawn over talk.png (whose own mouth sits around x 205, y 139 in its 410 x 370
 * viewBox). A fur-coloured patch hides the drawn mouth; the new one follows the lip sync.
 */
function TalkingMouth() {
  const lip = useLipSync();
  const inner = useRef<SVGEllipseElement>(null);
  const tongue = useRef<SVGEllipseElement>(null);
  const closed = useRef<SVGPathElement>(null);
  const root = useRef<SVGSVGElement>(null);

  useEffect(() => {
    let raf = 0;
    const frame = () => {
      const v = lip.sample();
      const open = v.open;
      const round = Math.min(1, v.ou + v.oh * 0.6);
      const wide = Math.min(1, v.ee + v.ih * 0.8);
      const rx = 5.5 + wide * 2.5 - round * 2;
      const ry = 1 + open * 8;
      inner.current?.setAttribute("rx", rx.toFixed(2));
      inner.current?.setAttribute("ry", ry.toFixed(2));
      inner.current?.setAttribute("cy", (131 + ry).toFixed(2));
      tongue.current?.setAttribute("rx", (rx * 0.62).toFixed(2));
      tongue.current?.setAttribute("ry", Math.max(0, ry * 0.42).toFixed(2));
      tongue.current?.setAttribute("cy", (131 + ry * 1.55).toFixed(2));
      tongue.current?.setAttribute("opacity", open > 0.25 ? "1" : "0");
      closed.current?.setAttribute("opacity", open < 0.12 ? "1" : "0");
      inner.current?.setAttribute("opacity", open < 0.12 ? "0" : "1");
      root.current?.setAttribute("data-mouth", open.toFixed(2));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [lip]);

  return (
    <svg ref={root} viewBox="0 0 410 370" preserveAspectRatio="xMidYMax meet" className="pointer-events-none absolute inset-0 h-full w-full" data-testid="cat-mouth" aria-hidden>
      <defs>
        <filter id="fur-blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1" />
        </filter>
      </defs>
      {/* Hide the mouth drawn in the artwork */}
      <ellipse cx="205" cy="139" rx="12" ry="10.5" fill="#ffeccc" filter="url(#fur-blur)" />
      {/* Nose-to-mouth line */}
      <path d="M204 121 L204 131" stroke="#5b2a14" strokeWidth="1.5" strokeLinecap="round" />
      {/* Closed: a little cat smile */}
      <path ref={closed} d="M197 131 Q200.5 135.5 204 131 Q207.5 135.5 211 131" fill="none" stroke="#5b2a14" strokeWidth="1.5" strokeLinecap="round" />
      {/* Open */}
      <ellipse ref={inner} cx="204" cy="133" rx="6" ry="1.5" fill="#7c2a10" stroke="#4a1d0c" strokeWidth="1.3" />
      <ellipse ref={tongue} cx="204" cy="135" rx="4" ry="1" fill="#f2907c" />
    </svg>
  );
}
