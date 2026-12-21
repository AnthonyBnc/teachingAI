"use client";
// The Standard plan's study cat. It picks a pose for what it is doing (listening, thinking,
// talking, reacting to a tap, dozing off) and, while it talks, a drawn mouth over the talking
// pose opens and closes with the speech (see lib/speech/lipsync.ts).
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useLipSync } from "./use-lipsync";

export const POSES = ["idle", "talk", "greet", "idle-boba", "idle-read", "listen", "think", "idea", "happy", "laugh", "wink", "dash", "cheer", "dizzy", "sleep"] as const;
export type Pose = (typeof POSES)[number];

const REACTIONS: Pose[] = ["laugh", "wink", "cheer", "laugh", "wink", "dash"];
const IDLE_VARIANTS: Pose[] = ["idle-boba", "idle-read"];
const SLEEP_AFTER_MS = 60_000;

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
      <div key={popKey} className={cn("relative h-full w-full", reaction ? "cat-squish" : "cat-pop")}>
        <div className={cn("relative h-full w-full", pose === "talk" ? "cat-talk" : pose !== "sleep" ? "cat-breathe" : "")}>
          {POSES.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={p}
              src={`/mascot/${p}.svg`}
              alt=""
              draggable={false}
              className={cn("absolute inset-0 h-full w-full object-contain object-bottom transition-opacity duration-150", p === pose ? "opacity-100" : "opacity-0")}
            />
          ))}
          {pose === "talk" && <TalkingMouth />}
        </div>
      </div>
      {pose === "sleep" && (
        <div className="zzz pointer-events-none absolute right-[22%] top-[12%] text-2xl font-black text-sky-300">
          <span style={{ animationDelay: "0s" }}>z</span>
          <span style={{ animationDelay: "0.8s", left: 10 }}>z</span>
          <span style={{ animationDelay: "1.6s", left: 20 }}>Z</span>
        </div>
      )}
      {/* Soft floor shadow */}
      <div className="pointer-events-none absolute -bottom-2 left-1/2 -z-10 h-6 w-[62%] -translate-x-1/2 rounded-[50%] bg-black/30 blur-md" />
    </button>
  );
}

/**
 * The mouth drawn over talk.svg (whose own mouth sits around x 211, y 160 in its 366 x 329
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
      const rx = 12 + wide * 5 - round * 4;
      const ry = 2 + open * 15;
      inner.current?.setAttribute("rx", rx.toFixed(2));
      inner.current?.setAttribute("ry", ry.toFixed(2));
      inner.current?.setAttribute("cy", (144 + ry).toFixed(2));
      tongue.current?.setAttribute("rx", (rx * 0.62).toFixed(2));
      tongue.current?.setAttribute("ry", Math.max(0, ry * 0.42).toFixed(2));
      tongue.current?.setAttribute("cy", (144 + ry * 1.55).toFixed(2));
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
    <svg ref={root} viewBox="0 0 366 329" preserveAspectRatio="xMidYMax meet" className="pointer-events-none absolute inset-0 h-full w-full" data-testid="cat-mouth" aria-hidden>
      <defs>
        <filter id="fur-blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
      </defs>
      {/* Hide the mouth drawn in the artwork */}
      <ellipse cx="211" cy="161" rx="28" ry="28" fill="#feeed1" filter="url(#fur-blur)" />
      {/* Nose-to-mouth line */}
      <path d="M211 128 L211 140" stroke="#7a3a14" strokeWidth="2.4" strokeLinecap="round" />
      {/* Closed: a little cat smile */}
      <path ref={closed} d="M196 141 Q203.5 149 211 141 Q218.5 149 226 141" fill="none" stroke="#7a3a14" strokeWidth="2.6" strokeLinecap="round" />
      {/* Open */}
      <ellipse ref={inner} cx="211" cy="146" rx="12" ry="2" fill="#7c2a10" stroke="#5b2108" strokeWidth="2" />
      <ellipse ref={tongue} cx="211" cy="150" rx="7" ry="2" fill="#f2907c" />
    </svg>
  );
}
