// A warm, slightly blurred room behind the cat: wall, wainscot, framed pictures, a café table
// with chairs and a door frame. Drawn in SVG so it stays sharp and light.
export function RoomBackdrop() {
  return (
    <svg className="absolute inset-0 h-full w-full scale-[1.03] blur-[3px]" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#eab996" />
          <stop offset="1" stopColor="#f3cfae" />
        </linearGradient>
        <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8a4b3b" />
          <stop offset="1" stopColor="#5a2c2a" />
        </linearGradient>
        <radialGradient id="glow" cx="0.45" cy="0.35" r="0.6">
          <stop offset="0" stopColor="#fff3e0" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff3e0" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#wall)" />
      {/* lighter lower wall with a soft wave */}
      <path d="M0 560 C 220 500, 420 470, 640 520 S 1080 600, 1300 540 S 1600 500, 1600 500 V 780 H 0 Z" fill="#f7dcc0" />
      <rect y="760" width="1600" height="16" fill="#f1e2d3" />
      <rect y="776" width="1600" height="124" fill="url(#floor)" />
      {/* pictures */}
      <rect x="330" y="300" width="230" height="170" rx="6" fill="#8b6f5c" />
      <rect x="344" y="314" width="202" height="142" fill="#f6c48d" />
      <path d="M344 420 Q 430 350 546 400 V 456 H 344 Z" fill="#6a9cb8" />
      <rect x="180" y="500" width="150" height="150" rx="6" fill="#d9a77d" />
      <rect x="196" y="516" width="118" height="118" fill="#fbe6cf" />
      <rect x="1090" y="330" width="140" height="190" rx="6" fill="#c98d6a" opacity="0.8" />
      <rect x="1104" y="344" width="112" height="162" fill="#f5d2b0" />
      {/* table and chairs */}
      <g fill="#6e3a31">
        <rect x="150" y="645" width="320" height="14" rx="6" />
        <rect x="302" y="659" width="16" height="125" />
        <rect x="250" y="780" width="120" height="10" rx="5" />
        <path d="M40 600 h22 v110 h90 v16 h-14 l-8 70 h-12 l6 -70 h-62 l-12 70 h-12 l10 -70 h-8 z" />
        <path d="M520 600 h-22 v110 h-90 v16 h14 l8 70 h12 l-6 -70 h62 l12 70 h12 l-10 -70 h8 z" />
        <rect x="980" y="655" width="260" height="14" rx="6" />
        <rect x="1102" y="669" width="16" height="115" />
      </g>
      {/* door frame on the right */}
      <rect x="1390" y="0" width="210" height="900" fill="#6b3734" />
      <rect x="1412" y="0" width="188" height="900" fill="#542a2b" />
      <rect width="1600" height="900" fill="url(#glow)" />
    </svg>
  );
}
