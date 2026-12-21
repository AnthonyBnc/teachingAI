// Standard plan: a cozy study room behind the cat (window at night, bookshelf, plant, lamp).
// Drawn in muted colours so the cat and the speech bubble stay the focus.
const BOOKS = [
  { x: 0, w: 14, h: 52, c: "#7c6fd6" },
  { x: 16, w: 10, h: 44, c: "#2fb5a3" },
  { x: 28, w: 16, h: 56, c: "#e0a24a" },
  { x: 46, w: 12, h: 40, c: "#d7697a" },
  { x: 60, w: 14, h: 50, c: "#5b8fd9" },
  { x: 76, w: 10, h: 46, c: "#94a3b8" },
  { x: 88, w: 16, h: 54, c: "#2fb5a3" },
  { x: 106, w: 12, h: 42, c: "#e0a24a" },
];
const STARS: [number, number, number][] = [
  [258, 92, 1.6], [300, 140, 1.1], [352, 84, 1.3], [392, 168, 1], [440, 110, 1.7], [478, 150, 1.1], [286, 196, 1], [462, 204, 1.3],
];

export function StageBackdrop() {
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id="bd-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e2a55" />
          <stop offset="1" stopColor="#3a3570" />
        </linearGradient>
        <radialGradient id="bd-moon" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff7d6" />
          <stop offset="1" stopColor="#fde68a" />
        </radialGradient>
        <radialGradient id="bd-moonglow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fde68a" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fde68a" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="bd-lamp" cx="0.5" cy="0" r="1">
          <stop offset="0" stopColor="#fbbf24" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fbbf24" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="bd-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a2440" />
          <stop offset="1" stopColor="#1a1628" />
        </linearGradient>
      </defs>

      {/* Wall stripes */}
      <g opacity="0.05" stroke="#ffffff" strokeWidth="2">
        {Array.from({ length: 14 }, (_, i) => (
          <line key={i} x1={i * 90 + 20} y1="0" x2={i * 90 + 20} y2="624" />
        ))}
      </g>

      {/* Window */}
      <g opacity="0.92">
        <rect x="226" y="58" width="290" height="230" rx="14" fill="#2b2547" />
        <rect x="240" y="72" width="262" height="202" rx="8" fill="url(#bd-sky)" />
        <circle cx="440" cy="130" r="70" fill="url(#bd-moonglow)" />
        <circle cx="440" cy="130" r="26" fill="url(#bd-moon)" />
        <circle cx="450" cy="122" r="5" fill="#f5d27a" opacity="0.5" />
        <circle cx="432" cy="140" r="3.5" fill="#f5d27a" opacity="0.5" />
        {STARS.map(([x, y, r], i) => (
          <circle key={i} className="bd-star" cx={x} cy={y} r={r} fill="#fff" style={{ animationDelay: `${i * 0.7}s` }} />
        ))}
        {/* hills */}
        <path d="M240 250 Q300 214 360 238 T480 226 L502 232 L502 274 L240 274 Z" fill="#232046" />
        <rect x="368" y="72" width="6" height="202" fill="#2b2547" />
        <rect x="240" y="170" width="262" height="6" fill="#2b2547" />
        <rect x="216" y="282" width="310" height="14" rx="5" fill="#3a3358" />
        {/* curtains */}
        <path d="M206 50 Q236 170 214 312 L196 312 L196 50 Z" fill="#7c6fd6" opacity="0.35" />
        <path d="M536 50 Q506 170 528 312 L546 312 L546 50 Z" fill="#7c6fd6" opacity="0.35" />
        <rect x="188" y="44" width="366" height="8" rx="4" fill="#4b4270" />
      </g>

      {/* Bookshelf */}
      <g transform="translate(860 150)" opacity="0.85">
        <rect x="-14" y="-10" width="232" height="380" rx="10" fill="#2b2547" />
        {[0, 1, 2].map((row) => (
          <g key={row} transform={`translate(0 ${row * 120})`}>
            <rect x="-6" y="98" width="216" height="10" rx="3" fill="#3f3762" />
            {BOOKS.map((b, i) => {
              const shift = (row * 3 + i) % BOOKS.length;
              const bk = BOOKS[shift];
              return <rect key={i} x={b.x + 6} y={98 - bk.h} width={b.w} height={bk.h} rx="2" fill={bk.c} opacity="0.75" />;
            })}
            {row === 1 && <circle cx="180" cy="80" r="16" fill="#2fb5a3" opacity="0.6" />}
            {row === 0 && <rect x="150" y="56" width="40" height="42" rx="6" fill="#e0a24a" opacity="0.5" />}
          </g>
        ))}
      </g>

      {/* Hanging plant */}
      <g opacity="0.85">
        <line x1="120" y1="0" x2="120" y2="120" stroke="#4b4270" strokeWidth="2" />
        <path d="M92 120 L148 120 L140 160 L100 160 Z" fill="#d7697a" opacity="0.8" />
        {[
          "M104 124 Q80 170 86 230",
          "M116 124 Q108 190 120 260",
          "M130 124 Q150 180 142 236",
          "M140 124 Q176 160 170 206",
        ].map((d, i) => (
          <path key={i} d={d} stroke="#2fb5a3" strokeWidth="3" fill="none" opacity="0.8" />
        ))}
        {[[86, 200], [120, 236], [142, 210], [168, 186], [94, 170], [112, 200]].map(([x, y], i) => (
          <ellipse key={i} cx={x} cy={y} rx="9" ry="5" fill="#34d399" opacity="0.7" transform={`rotate(${i % 2 ? 30 : -30} ${x} ${y})`} />
        ))}
      </g>

      {/* Desk lamp */}
      <g opacity="0.9">
        <path d="M640 470 L800 624 L480 624 Z" fill="url(#bd-lamp)" />
        <path d="M612 430 L668 430 L686 472 L594 472 Z" fill="#e0a24a" />
        <rect x="636" y="472" width="8" height="16" fill="#fde68a" opacity="0.8" />
      </g>

      {/* Floor */}
      <rect x="0" y="624" width="1200" height="176" fill="url(#bd-floor)" />
      <rect x="0" y="622" width="1200" height="4" fill="#3f3762" />
      <ellipse cx="600" cy="700" rx="330" ry="46" fill="#7c6fd6" opacity="0.12" />
      <ellipse cx="600" cy="700" rx="250" ry="32" fill="#7c6fd6" opacity="0.1" />
      {/* books on floor */}
      <g transform="translate(160 590)" opacity="0.8">
        <rect x="0" y="22" width="90" height="12" rx="3" fill="#5b8fd9" />
        <rect x="8" y="10" width="76" height="12" rx="3" fill="#e0a24a" />
        <rect x="4" y="0" width="70" height="10" rx="3" fill="#d7697a" />
      </g>
    </svg>
  );
}
