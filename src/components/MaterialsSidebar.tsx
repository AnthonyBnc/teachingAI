"use client";
import { useRef } from "react";
import { AlertCircle, BookOpen, Check, CheckCircle2, Database, FileSearch, FileText, Loader2, PenLine, Presentation, Upload } from "lucide-react";
import type { MaterialMeta } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator, useT } from "./lesson-context";
import { SectionLabel } from "./common";
import { Button } from "./ui/button";
import { Tip } from "./ui/tooltip";

export function MaterialsSidebar() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const slides = s.deck.slides;
  const done = s.completedSlides.length;
  const pct = slides.length ? Math.round((done / slides.length) * 100) : 0;
  // One row per page (the best-scoring passage on it).
  const retrieved = Object.values(
    s.retrieved.reduce<Record<number, (typeof s.retrieved)[number] & { hits: number }>>((acc, r) => {
      const prev = acc[r.page];
      acc[r.page] = prev ? { ...prev, score: Math.max(prev.score, r.score), hits: prev.hits + 1 } : { ...r, hits: 1 };
      return acc;
    }, {}),
  ).sort((a, b) => b.score - a.score);
  const maxScore = Math.max(1, ...retrieved.map((r) => r.score));

  return (
    <aside className="flex min-h-0 flex-col gap-3 overflow-hidden">
      <MaterialsPanel className="panel" />
      <div className="panel flex min-h-0 flex-1 flex-col p-3">
        <SectionLabel right={<span className="text-[11px] font-semibold tabular-nums text-slate-300">{pct}%</span>}>{t.lessonProgress}</SectionLabel>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-700" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-1 text-[10.5px] text-slate-500">
          {t.slidesTaught(done, slides.length || "–")}
        </div>
        <ol className="scroll-thin mt-2 min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
          {slides.map((sl) => {
            const active = sl.index === s.slideIndex;
            const complete = s.completedSlides.includes(sl.index);
            return (
              <li key={sl.index}>
                <button
                  onClick={() => orch.goToSlide(sl.index)}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                    active ? "bg-indigo-400/10 text-white" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] font-semibold tabular-nums",
                      complete ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-300" : active ? "border-indigo-400 text-indigo-200" : "border-white/15 text-slate-500",
                    )}
                  >
                    {complete ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : sl.index + 1}
                  </span>
                  <span className="truncate">{sl.title}</span>
                  {active && s.running && <span className="ml-auto h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-indigo-400" />}
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="panel shrink-0 p-3">
        <SectionLabel icon={<FileSearch className="h-3 w-3" />}>{t.retrievedTitle}</SectionLabel>
        {retrieved.length === 0 ? (
          <p className="mt-2 text-[11px] text-slate-500">{t.retrievedEmpty}</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {retrieved.map((r, i) => (
              <li key={i}>
                <Tip content={t.passagesTip(r.hits, r.score.toFixed(2))} side="right">
                  <button onClick={() => orch.openTextbookPage(r.page)} className="group flex w-full cursor-pointer items-center gap-2 text-left">
                    <BookOpen className="h-3 w-3 shrink-0 text-sky-400/70" />
                    <span className="w-8 shrink-0 text-[11px] tabular-nums text-slate-300">{s.settings.uiLanguage === "vi" ? "tr." : "p."} {r.page}</span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-slate-500 group-hover:text-slate-300">{r.heading}</span>
                    <span className="h-1 w-10 shrink-0 overflow-hidden rounded-full bg-white/[0.06]">
                      <span className="block h-full rounded-full bg-sky-400/70" style={{ width: `${(r.score / maxScore) * 100}%` }} />
                    </span>
                  </button>
                </Tip>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}


/** The textbook and presentation cards with upload, reset and "no slides" actions. */
export function MaterialsPanel({ className, compact }: { className?: string; compact?: boolean }) {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const pdfInput = useRef<HTMLInputElement>(null);
  const pptInput = useRef<HTMLInputElement>(null);
  const slides = s.deck.slides;
  const derived = !!s.deck.derived;
  return (
    <div className={cn("flex flex-col gap-2.5 p-3", className)}>
      <SectionLabel icon={<Database className="h-3 w-3" />}>{t.lessonMaterials}</SectionLabel>

      <MaterialCard
        meta={s.textbook}
        kind="PDF"
        icon={<FileText className="h-4 w-4" />}
        tone="rose"
        summary={s.textbook.status === "ready" ? t.pagesSummary(s.textbook.pageCount, s.textbook.chunkCount) : t.pagesUnknown(s.textbook.pageCount || "–")}
        role={t.textbookRole}
        replaceLabel={t.replaceTextbook}
        onReplace={() => pdfInput.current?.click()}
        onRestore={() => orch.restoreSample("textbook")}
      />
      <input ref={pdfInput} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => e.target.files?.[0] && orch.replaceTextbook(e.target.files[0]).finally(() => (e.target.value = ""))} />

      {!compact && (
        <>
          <MaterialCard
            meta={derived ? { ...s.deck, fileName: t.chalkboardMode } : s.deck}
            kind="PPTX"
            icon={derived ? <PenLine className="h-4 w-4" /> : <Presentation className="h-4 w-4" />}
            tone="orange"
            summary={derived ? t.noSlidesSummary(slides.length - 1) : s.deck.status === "ready" ? t.slidesSummary(slides.length, slides.filter((x) => x.notes).length) : t.slidesUnknown}
            role={t.slidesRole}
            replaceLabel={t.replacePresentation}
            onReplace={() => pptInput.current?.click()}
            onRestore={() => orch.restoreSample("deck")}
            restoreLabel={derived ? t.useDemoSlides : undefined}
          />
          <input
            ref={pptInput}
            type="file"
            accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && orch.replaceDeck(e.target.files[0]).finally(() => (e.target.value = ""))}
          />
          {!derived && s.deck.status === "ready" && s.textbook.status === "ready" && (
            <button onClick={() => orch.removeDeck()} className="flex cursor-pointer items-center gap-1.5 px-0.5 text-left text-[10.5px] text-slate-500 hover:text-slate-200">
              <PenLine className="h-3 w-3" /> {t.removeSlides}
            </button>
          )}
        </>
      )}

      {(s.textbook.source === "sample" || s.deck.source === "sample") && <p className="px-0.5 text-[10.5px] leading-relaxed text-slate-500">{t.demoNote}</p>}
    </div>
  );
}

function MaterialCard({
  meta,
  kind,
  icon,
  tone,
  summary,
  role,
  replaceLabel,
  onReplace,
  onRestore,
  restoreLabel,
}: {
  meta: MaterialMeta;
  kind: string;
  icon: React.ReactNode;
  tone: "rose" | "orange";
  summary: string;
  role: string;
  replaceLabel: string;
  onReplace: () => void;
  onRestore: () => void;
  /** Shown as a button to go back to the demo file, e.g. when teaching without slides. */
  restoreLabel?: string;
}) {
  const t = useT();
  const busy = meta.status === "uploading" || meta.status === "extracting" || meta.status === "indexing";
  const toneCls = tone === "rose" ? "from-rose-500/25 to-rose-600/10 text-rose-300 ring-rose-400/20" : "from-orange-500/25 to-orange-600/10 text-orange-300 ring-orange-400/20";
  return (
    <div className="rounded-xl border border-white/[0.06] bg-black/20 p-2.5">
      <div className="flex items-start gap-2.5">
        <div className={cn("relative flex h-10 w-9 shrink-0 flex-col items-center justify-center rounded-md bg-gradient-to-b ring-1", toneCls)}>
          {icon}
          <span className="mt-0.5 text-[8px] font-bold tracking-wide">{kind}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-medium text-slate-100" title={meta.fileName}>
            {meta.fileName || t.noFile}
          </div>
          <div className="text-[10.5px] text-slate-500">{role}</div>
          <div className="mt-0.5 text-[11px] text-slate-400">{summary}</div>
        </div>
        <Tip content={replaceLabel}>
          <Button size="iconSm" variant="ghost" onClick={onReplace} disabled={busy} aria-label={replaceLabel}>
            <Upload className="!h-3.5 !w-3.5" />
          </Button>
        </Tip>
      </div>
      <div className="mt-2 flex items-center gap-1.5 text-[10.5px]">
        {meta.status === "ready" && (
          <>
            <CheckCircle2 className="h-3 w-3 text-emerald-400" />
            <span className="text-emerald-300/90">{t.processed}</span>
            <span className="truncate text-slate-500">· {meta.detail}</span>
            {meta.source === "upload" && (
              <button onClick={onRestore} className="ml-auto shrink-0 cursor-pointer text-[10px] text-slate-500 hover:text-slate-200">
                {restoreLabel ?? t.resetToDemo}
              </button>
            )}
            {meta.source === "sample" && <span className="ml-auto shrink-0 rounded bg-white/[0.06] px-1.5 py-px text-[9.5px] font-medium uppercase tracking-wide text-slate-400">{t.demoFile}</span>}
          </>
        )}
        {busy && (
          <>
            <Loader2 className="h-3 w-3 animate-spin text-indigo-300" />
            <span className="truncate text-slate-400">{meta.detail}</span>
          </>
        )}
        {meta.status === "error" && (
          <>
            <AlertCircle className="h-3 w-3 shrink-0 text-rose-400" />
            <span className="min-w-0 flex-1 text-rose-300">{meta.error}</span>
            <button onClick={onRestore} className="shrink-0 cursor-pointer text-slate-400 underline-offset-2 hover:text-white hover:underline">
              {t.useDemoFile}
            </button>
          </>
        )}
      </div>
      {busy && (
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="h-full rounded-full bg-indigo-400 transition-all duration-300" style={{ width: `${Math.round(meta.progress * 100)}%` }} />
        </div>
      )}
    </div>
  );
}
