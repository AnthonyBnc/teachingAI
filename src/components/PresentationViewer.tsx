"use client";
import { useEffect, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  FileSearch,
  HelpCircle,
  Layers,
  Lightbulb,
  Loader2,
  MessageSquareQuote,
  Presentation,
  Repeat2,
  School,
  ScanText,
  Sparkles,
  TriangleAlert,
  Wand2,
} from "lucide-react";
import type { Segment, SegmentKind } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator, useT } from "./lesson-context";
import { SlideCanvas } from "./SlideCanvas";
import { NarratedText, SourceChips } from "./common";
import { TextbookViewer } from "./TextbookViewer";
import { Button } from "./ui/button";

// three.js is only loaded when the Pro classroom is shown.
const Classroom3D = dynamic(() => import("./Classroom3D").then((m) => m.Classroom3D), { ssr: false, loading: () => <ClassroomLoading /> });

function ClassroomLoading() {
  const t = useT();
  return (
    <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin" /> {t.loadingClassroom}
    </div>
  );
}

/** The lesson view. In the presenter view the 3D classroom is on the projector, so its tab is hidden here. */
export function PresentationViewer({ presenter = false }: { presenter?: boolean }) {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const slides = s.deck.slides;
  const tab = presenter && s.centerTab === "classroom" ? "slides" : s.centerTab;
  const slide = slides[s.slideIndex];
  const footer = slides[0] ? `${slides[0].title}${slides[0].bullets[1] ? ` · ${slides[0].bullets[1]}` : ""}` : s.deck.fileName;

  // Highlight the bullet the instructor is currently elaborating.
  const highlight = useMemo(() => {
    const n = s.narration;
    if (n.tag !== "lesson" && n.tag !== "repeat") return null;
    const ex = s.explanations[s.slideIndex];
    const seg = ex?.segments.find((x) => x.id === n.segmentIds[n.seg]);
    return seg?.bulletIndex ?? null;
  }, [s.narration, s.explanations, s.slideIndex]);

  return (
    <section className="panel flex min-h-0 flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] px-3">
        <div className="flex items-center gap-1 rounded-lg bg-white/[0.04] p-0.5">
          {!presenter && (
            <TabButton active={tab === "classroom"} onClick={() => orch.setCenterTab("classroom")} icon={<School />}>
              {t.tabClassroom}
            </TabButton>
          )}
          <TabButton active={tab === "slides"} onClick={() => orch.setCenterTab("slides")} icon={<Presentation />}>
            {t.tabSlides}
          </TabButton>
          <TabButton active={tab === "textbook"} onClick={() => orch.setCenterTab("textbook")} icon={<BookOpen />}>
            {t.tabTextbook}
          </TabButton>
        </div>
        <div className="truncate text-xs text-slate-500">
          {tab !== "textbook" ? (
            slide ? (
              <span className="text-slate-300">
                {slide.title}
                {s.deck.derived && <span className="text-slate-500"> · {t.chalkboardMode}</span>}
              </span>
            ) : (
              t.noPresentation
            )
          ) : (
            s.textbook.fileName
          )}
        </div>
        {tab !== "textbook" ? (
          <div className="flex items-center gap-1">
            <Button size="iconSm" variant="ghost" onClick={() => orch.prev()} disabled={!slide || s.slideIndex === 0} aria-label={t.previousSlide}>
              <ChevronLeft />
            </Button>
            <span className="min-w-[52px] text-center text-xs tabular-nums text-slate-400">
              {slides.length ? `${s.slideIndex + 1} / ${slides.length}` : "–"}
            </span>
            <Button size="iconSm" variant="ghost" onClick={() => orch.next()} disabled={!slide || s.slideIndex >= slides.length - 1} aria-label={t.nextSlide}>
              <ChevronRight />
            </Button>
          </div>
        ) : (
          <div className="w-[120px]" />
        )}
      </div>

      {tab === "textbook" ? (
        <TextbookViewer />
      ) : tab === "classroom" ? (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <Classroom3D />
          {s.phase === "prepare" && s.running && (
            <div className="pointer-events-none absolute inset-x-3 top-3">
              <PrepSteps />
            </div>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Stage + thumbnails */}
          <div className="shrink-0 border-b border-white/[0.06] bg-[#0b0f17]/60 px-5 pb-3 pt-4">
            <div className="mx-auto w-full" style={{ maxWidth: "min(100%, calc((100vh - 560px) * 16 / 9))", minWidth: 360 }}>
              {slide ? (
                <div className="relative overflow-hidden rounded-md shadow-[0_20px_50px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/10">
                  <SlideCanvas slide={slide} total={slides.length} footer={footer} highlight={highlight} />
                  {s.narration.state === "playing" && (s.narration.tag === "lesson" || s.narration.tag === "repeat") && (
                    <div className="absolute right-2 top-2 flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" /> {t.aiPresenting}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex aspect-video items-center justify-center rounded-md border border-dashed border-white/10 text-sm text-slate-500">
                  {s.deck.status === "error" ? s.deck.error : t.loadingPresentation}
                </div>
              )}
            </div>
            {slides.length > 0 && (
              <div className="scroll-thin mt-3 flex gap-2 overflow-x-auto pb-1">
                {slides.map((sl) => {
                  const active = sl.index === s.slideIndex;
                  const done = s.completedSlides.includes(sl.index);
                  return (
                    <button
                      key={sl.index}
                      onClick={() => orch.goToSlide(sl.index)}
                      className={cn(
                        "group relative w-[104px] shrink-0 cursor-pointer overflow-hidden rounded-[5px] ring-1 transition-all",
                        active ? "ring-2 ring-indigo-400 shadow-[0_0_0_4px_rgba(99,102,241,0.15)]" : "opacity-60 ring-white/10 hover:opacity-100",
                      )}
                      aria-label={t.goToSlide(sl.index + 1)}
                    >
                      <SlideCanvas slide={sl} total={slides.length} footer="" thumbnail />
                      <span className="absolute bottom-0.5 left-1 rounded bg-black/60 px-1 text-[9px] font-semibold text-white">{sl.index + 1}</span>
                      {done && (
                        <span className="absolute right-1 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-white">
                          <Check className="h-2.5 w-2.5" strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <ExplanationPanel />
        </div>
      )}
    </section>
  );
}

function TabButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors [&_svg]:h-3.5 [&_svg]:w-3.5",
        active ? "bg-white/10 text-white shadow-sm" : "text-slate-400 hover:text-slate-200",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

const KIND_META: Record<SegmentKind, { icon: React.ReactNode; color: string }> = {
  intro: { icon: <Presentation />, color: "border-slate-500/40 text-slate-400" },
  concept: { icon: <Layers />, color: "border-indigo-400/50 text-indigo-300" },
  note: { icon: <TriangleAlert />, color: "border-amber-400/50 text-amber-300" },
  example: { icon: <Lightbulb />, color: "border-emerald-400/50 text-emerald-300" },
  question: { icon: <HelpCircle />, color: "border-violet-400/50 text-violet-300" },
  recap: { icon: <Repeat2 />, color: "border-cyan-400/50 text-cyan-300" },
  further: { icon: <Wand2 />, color: "border-fuchsia-400/50 text-fuchsia-300" },
  closing: { icon: <MessageSquareQuote />, color: "border-slate-500/40 text-slate-400" },
};

function ExplanationPanel() {
  const s = useLesson();
  const t = useT();
  const ex = s.explanations[s.slideIndex];
  const scrollRef = useRef<HTMLDivElement>(null);
  const n = s.narration;
  const narratingHere = (n.tag === "lesson" || n.tag === "repeat" || n.tag === "further") && ex?.segments.some((x) => x.id === n.segmentIds[n.seg]);
  const activeId = narratingHere ? n.segmentIds[n.seg] : null;
  const activeIdx = ex?.segments.findIndex((x) => x.id === activeId) ?? -1;
  const preparing = s.phase === "prepare" && s.running;

  useEffect(() => {
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-seg="${activeId}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeId]);

  useEffect(() => {
    if (preparing && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [preparing, ex?.streamedChars]);

  const pages = Array.from(new Set(ex?.segments.flatMap((sg) => sg.sources.filter((x) => x.kind === "textbook").map((x) => (x as { page: number }).page)) ?? [])).sort((a, b) => a - b);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-3">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-indigo-500/30 to-violet-500/20 text-indigo-200">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="text-[13px] font-semibold text-slate-100">{t.explanationTitle(s.slideIndex + 1)}</div>
            <div className="text-[10.5px] text-slate-500">
              {ex?.complete
                ? t.composedFrom(s.slideIndex + 1, pages, (ex.by ?? s.model).simulated ? t.simulatedInstructor : (ex.by ?? s.model).label)
                : preparing
                  ? t.working
                  : t.notYetTaught}
            </div>
          </div>
        </div>
        {ex?.complete && (
          <div className="text-[10.5px] tabular-nums text-slate-500">
            {t.segmentsWords(ex.segments.length, Math.round(ex.segments.reduce((a, b) => a + b.text.split(/\s+/).length, 0)))}
          </div>
        )}
      </div>

      <div ref={scrollRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {preparing && <PrepSteps />}
        {!ex && !preparing && (
          <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 text-center text-xs text-slate-500">
            <CircleDashed className="h-6 w-6 text-slate-600" />
            {t.notTaughtTitle}
            <span className="text-slate-600">{t.notTaughtHint}</span>
          </div>
        )}
        {ex && (
          <ol className="space-y-2">
            {ex.segments.map((sg, i) => (
              <SegmentRow
                key={sg.id}
                seg={sg}
                mode={sg.id === activeId ? "active" : activeIdx >= 0 && i < activeIdx ? "done" : activeIdx >= 0 ? "pending" : "done"}
                char={sg.id === activeId ? n.char : 0}
                streaming={!ex.complete && i === ex.segments.length - 1}
              />
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function SegmentRow({ seg, mode, char, streaming }: { seg: Segment; mode: "active" | "done" | "pending"; char: number; streaming: boolean }) {
  const meta = KIND_META[seg.kind];
  const t = useT();
  return (
    <li
      data-seg={seg.id}
      className={cn(
        "feed-enter rounded-lg border-l-2 px-3 py-2 transition-colors",
        meta.color.split(" ")[0],
        mode === "active" ? "bg-indigo-400/[0.07]" : "bg-white/[0.02]",
      )}
    >
      <div className={cn("mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider [&_svg]:h-3 [&_svg]:w-3", meta.color.split(" ")[1])}>
        {meta.icon}
        {t.kind[seg.kind]}
        {mode === "active" && (
          <span className="ml-1 flex items-end gap-[2px]">
            {[0, 1, 2].map((k) => (
              <span key={k} className="eq-bar inline-block h-2.5 w-[2px] rounded bg-current" style={{ animationDelay: `${k * 0.15}s` }} />
            ))}
          </span>
        )}
      </div>
      <p className={cn("text-[13px] leading-relaxed", streaming && "caret")}>
        <NarratedText text={seg.text} char={char} mode={mode} />
      </p>
      {!streaming && seg.sources.length > 0 && <SourceChips sources={seg.sources} className="mt-1.5" />}
    </li>
  );
}

function PrepSteps() {
  const s = useLesson();
  const t = useT();
  const icons = { analyse: <ScanText />, retrieve: <FileSearch />, generate: <Sparkles /> };
  return (
    <div className="mb-3 grid grid-cols-3 gap-2">
      {s.prepSteps.map((st) => (
        <div
          key={st.id}
          className={cn(
            "relative overflow-hidden rounded-lg border px-2.5 py-2 transition-all",
            st.state === "active" ? "border-indigo-400/40 bg-indigo-400/[0.07]" : st.state === "done" ? "border-emerald-400/20 bg-emerald-400/[0.04]" : "border-white/[0.06] bg-white/[0.02]",
          )}
        >
          {st.state === "active" && <div className="shimmer absolute inset-0" />}
          <div className="relative flex items-center gap-1.5 text-[11.5px] font-medium text-slate-200 [&_svg]:h-3.5 [&_svg]:w-3.5">
            {st.state === "done" ? <Check className="text-emerald-400" /> : st.state === "active" ? <Loader2 className="animate-spin text-indigo-300" /> : <span className="text-slate-600">{icons[st.id]}</span>}
            {st.label}
          </div>
          <div className="relative mt-0.5 truncate text-[10.5px] text-slate-500">{st.detail ?? t.pending}</div>
        </div>
      ))}
    </div>
  );
}
