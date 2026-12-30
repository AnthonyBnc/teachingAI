"use client";
import { useEffect, useRef, useState } from "react";
import { PICTURE, type Slide } from "@/lib/types";
import { cn } from "@/lib/utils";

const W = 960;
const H = 540;

/** Renders a slide from its extracted text using a fixed 16:9 template, scaled to fit its container. */
export function SlideCanvas({
  slide,
  total,
  footer,
  highlight,
  className,
  thumbnail,
}: {
  slide: Slide;
  total: number;
  footer: string;
  highlight?: number | null;
  className?: string;
  thumbnail?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(thumbnail ? 0.12 : 0.6);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} className={cn("slide-colors relative w-full overflow-hidden bg-white", className)} style={{ aspectRatio: `${W} / ${H}` }}>
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: W, height: H, transform: `scale(${scale})` }}>
        {slide.isTitleSlide ? <TitleLayout slide={slide} footer={footer} /> : <ContentLayout slide={slide} total={total} footer={footer} highlight={highlight} />}
      </div>
    </div>
  );
}

function TitleLayout({ slide, footer }: { slide: Slide; footer: string }) {
  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: "linear-gradient(135deg, #0f3d2e 0%, #14553f 55%, #1d6b4f 100%)" }}>
      <div className="absolute -right-24 -top-24 h-[420px] w-[420px] rounded-full" style={{ background: "radial-gradient(circle, rgba(163,230,53,0.22), transparent 65%)" }} />
      <div className="absolute -bottom-40 -left-20 h-[380px] w-[380px] rounded-full" style={{ background: "radial-gradient(circle, rgba(52,211,153,0.18), transparent 65%)" }} />
      <div className="absolute left-[72px] top-[150px] h-[6px] w-[90px] rounded-full bg-lime-300" />
      {(slide.visual?.image || slide.visual?.emoji) && (
        <div className="absolute bottom-[90px] right-[60px] top-[90px] grid w-[400px] place-items-center">
          {slide.visual.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={slide.visual.image} alt={slide.visual.query ?? ""} className="max-h-full max-w-full rounded-3xl object-contain shadow-2xl" />
          ) : (
            <span className="text-[200px] leading-none">{slide.visual.emoji}</span>
          )}
        </div>
      )}
      <div className={cn("absolute left-[72px] top-[178px]", slide.visual?.image || slide.visual?.emoji ? "right-[500px]" : "right-[72px]")}>
        <h1 className="text-[68px] font-bold leading-[1.05] tracking-tight text-white">{slide.title}</h1>
        <div className="mt-6 space-y-2">
          {slide.bullets.map((b, i) => (
            <p key={i} className={cn("text-white/85", i === 0 ? "text-[30px] font-medium" : "text-[20px] text-white/60")}>
              {b}
            </p>
          ))}
        </div>
      </div>
      <div className="absolute bottom-[34px] left-[72px] text-[14px] font-medium uppercase tracking-[0.2em] text-white/45">{footer}</div>
    </div>
  );
}

function ContentLayout({ slide, total, footer, highlight }: { slide: Slide; total: number; footer: string; highlight?: number | null }) {
  // Beside a picture the points get a narrow column (about 390 x 310 px): the text size that fits it.
  const fits = (size: number, gap: number) => slide.bullets.reduce((h, b) => h + Math.ceil((b.length * size * 0.52) / 390) * size * 1.375 + gap, 0) <= 320;
  const beside = !!slide.visual?.image;
  const many = slide.bullets.length > 5 || (beside && !fits(27, 22));
  const tiny = beside && many && !fits(22, 12);
  return (
    <div className="relative h-full w-full bg-white">
      <div className="absolute left-0 top-0 h-full w-[14px]" style={{ background: "linear-gradient(180deg, #14553f, #1d6b4f)" }} />
      <div className="absolute right-0 top-0 h-[120px] w-[260px]" style={{ background: "radial-gradient(circle at 100% 0%, rgba(132,204,22,0.16), transparent 70%)" }} />
      <div className="absolute left-[68px] right-[68px] top-[52px]">
        <h2 className="text-[42px] font-bold leading-tight tracking-tight text-[#0f2f24]">{slide.title}</h2>
        <div className="mt-4 h-[4px] w-[72px] rounded-full bg-[#5fae3a]" />
      </div>
      {slide.visual?.image ? (
        // The whole picture, never cropped: she may be talking about any part of it.
        <figure className="absolute bottom-[80px] right-[56px] top-[160px] flex w-[380px] flex-col items-center justify-center gap-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={slide.visual.image} alt={slide.visual.query ?? ""} className={cn("min-h-0 max-w-full rounded-2xl object-contain shadow-lg transition-shadow duration-500", highlight === PICTURE && "shadow-[0_0_0_8px_#f2b705]")} />
          {slide.visual.credit && <figcaption className="max-w-full truncate text-[11px] text-slate-500">{slide.visual.credit}</figcaption>}
        </figure>
      ) : (
        slide.visual?.emoji && <span className="absolute bottom-[70px] right-[70px] text-[110px] leading-none">{slide.visual.emoji}</span>
      )}
      <ul className={cn("absolute left-[68px] top-[170px]", slide.visual?.image ? "right-[462px]" : "right-[80px]", many ? "space-y-3" : "space-y-[22px]")}>
        {slide.bullets.map((b, i) => (
          <li key={i} className="flex items-start gap-5">
            <span className="mt-[13px] h-[10px] w-[10px] shrink-0 rotate-45 bg-[#5fae3a]" />
            <span
              className={cn(
                "rounded-md px-2 -mx-2 transition-all duration-500",
                tiny ? "text-[18px]" : many ? "text-[22px]" : "text-[27px]",
                "leading-snug text-[#273b33]",
                highlight === i && "bg-[#fff3c4] text-[#14231c] shadow-[0_0_0_4px_#fff3c4]",
              )}
            >
              {b}
            </span>
          </li>
        ))}
      </ul>
      <div className="absolute bottom-[26px] left-[68px] right-[48px] flex items-center justify-between border-t border-[#e6ece8] pt-3 text-[13px] text-[#7b8a83]">
        <span className="truncate">{footer}</span>
        <span className="tabular-nums">
          {slide.index + 1} / {total}
        </span>
      </div>
    </div>
  );
}
