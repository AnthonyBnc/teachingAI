"use client";
// The mouth drawn over talk.webp (its own mouth sits around x 205, y 139 in a 410 x 370 view):
// a fur-coloured patch hides it, and the new mouth opens and closes with the voice (speech.ts).
import { useEffect, useRef } from "react";
import { mouthOpen } from "./speech";

export function CatMouth() {
  const inner = useRef<SVGEllipseElement>(null);
  const tongue = useRef<SVGEllipseElement>(null);
  const closed = useRef<SVGPathElement>(null);

  useEffect(() => {
    let raf = 0;
    let open = 0;
    const frame = () => {
      const target = mouthOpen();
      open += (target - open) * (target > open ? 0.6 : 0.35); // opens fast, closes a bit slower
      const ry = 1 + open * 8;
      const rx = 5.5 + open * 1.5;
      inner.current?.setAttribute("rx", rx.toFixed(2));
      inner.current?.setAttribute("ry", ry.toFixed(2));
      inner.current?.setAttribute("cy", (131 + ry).toFixed(2));
      inner.current?.setAttribute("opacity", open < 0.1 ? "0" : "1");
      tongue.current?.setAttribute("rx", (rx * 0.62).toFixed(2));
      tongue.current?.setAttribute("ry", Math.max(0, ry * 0.42).toFixed(2));
      tongue.current?.setAttribute("cy", (131 + ry * 1.55).toFixed(2));
      tongue.current?.setAttribute("opacity", open > 0.25 ? "1" : "0");
      closed.current?.setAttribute("opacity", open < 0.1 ? "1" : "0");
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <svg viewBox="0 0 410 370" preserveAspectRatio="xMidYMax meet" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <filter id="practice-fur-blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1" />
        </filter>
      </defs>
      <ellipse cx="205" cy="139" rx="12" ry="10.5" fill="#ffeccc" filter="url(#practice-fur-blur)" />
      <path d="M204 121 L204 131" stroke="#5b2a14" strokeWidth="1.5" strokeLinecap="round" />
      <path ref={closed} d="M197 131 Q200.5 135.5 204 131 Q207.5 135.5 211 131" fill="none" stroke="#5b2a14" strokeWidth="1.5" strokeLinecap="round" />
      <ellipse ref={inner} cx="204" cy="133" rx="6" ry="1.5" fill="#7c2a10" stroke="#4a1d0c" strokeWidth="1.3" />
      <ellipse ref={tongue} cx="204" cy="135" rx="4" ry="1" fill="#f2907c" />
    </svg>
  );
}
