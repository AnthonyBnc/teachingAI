"use client";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Loader2, Minus, Plus, Quote } from "lucide-react";
import type { RenderTask } from "pdfjs-dist";
import { openPdf } from "@/lib/materials/pdf";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator } from "./lesson-context";
import { Button } from "./ui/button";

export function TextbookViewer() {
  const s = useLesson();
  const vi = s.settings.uiLanguage === "vi";
  const orch = useOrchestrator();
  const { textbook } = s;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [rendering, setRendering] = useState(false);
  const [width, setWidth] = useState(600);
  const cited = new Set(
    Object.values(s.explanations).flatMap((e) => e.segments.flatMap((sg) => sg.sources.filter((x) => x.kind === "textbook").map((x) => (x as { page: number }).page))),
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!textbook.url || textbook.status !== "ready") return;
    let task: RenderTask | null = null;
    let cancelled = false;
    setRendering(true);
    (async () => {
      const doc = await openPdf(textbook.url!);
      const page = await doc.getPage(Math.min(s.textbookPage, doc.numPages));
      if (cancelled || !canvasRef.current) return;
      const base = page.getViewport({ scale: 1 });
      const cssScale = (Math.min(width - 32, 820) / base.width) * zoom;
      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: cssScale * dpr });
      const canvas = canvasRef.current;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.style.width = `${viewport.width / dpr}px`;
      canvas.style.height = `${viewport.height / dpr}px`;
      task = page.render({ canvas, viewport });
      await task.promise.catch(() => undefined);
      if (!cancelled) setRendering(false);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [textbook.url, textbook.status, s.textbookPage, width, zoom]);

  if (textbook.status !== "ready") {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
        {textbook.status === "error" ? textbook.error : <Loader2 className="h-5 w-5 animate-spin" />}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      {/* Outline */}
      <aside className="scroll-thin hidden w-[200px] shrink-0 overflow-y-auto border-r border-white/[0.06] p-2 xl:block">
        <div className="px-2 pb-2 pt-1 text-[12px] font-semibold uppercase tracking-wider text-slate-500">{vi ? "Trang" : "Pages"}</div>
        {textbook.pages.map((p) => (
          <button
            key={p.page}
            onClick={() => orch.setTextbookPage(p.page)}
            className={cn(
              "flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors",
              p.page === s.textbookPage ? "bg-sky-400/10 text-sky-100" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200",
            )}
          >
            <span className="w-4 shrink-0 tabular-nums text-slate-500">{p.page}</span>
            <span className="line-clamp-2 flex-1">{p.heading || `${vi ? "Trang" : "Page"} ${p.page}`}</span>
            {cited.has(p.page) && <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" title={vi ? "Giáo viên đã trích dẫn" : "Cited by the instructor"} />}
          </button>
        ))}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/[0.06] px-3">
          <div className="flex items-center gap-1">
            <Button size="iconSm" variant="ghost" onClick={() => orch.setTextbookPage(s.textbookPage - 1)} disabled={s.textbookPage <= 1} aria-label={vi ? "Trang trước" : "Previous page"}>
              <ChevronLeft />
            </Button>
            <span className="min-w-[80px] text-center text-[13px] tabular-nums text-slate-400">
              Page {s.textbookPage} of {textbook.pageCount}
            </span>
            <Button size="iconSm" variant="ghost" onClick={() => orch.setTextbookPage(s.textbookPage + 1)} disabled={s.textbookPage >= textbook.pageCount} aria-label={vi ? "Trang sau" : "Next page"}>
              <ChevronRight />
            </Button>
          </div>
          <div className="flex items-center gap-1">
            {rendering && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin text-slate-500" />}
            <Button size="iconSm" variant="ghost" onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))} aria-label={vi ? "Thu nhỏ" : "Zoom out"}>
              <Minus />
            </Button>
            <span className="w-10 text-center text-[13px] tabular-nums text-slate-400">{Math.round(zoom * 100)}%</span>
            <Button size="iconSm" variant="ghost" onClick={() => setZoom((z) => Math.min(2, z + 0.15))} aria-label={vi ? "Phóng to" : "Zoom in"}>
              <Plus />
            </Button>
          </div>
        </div>
        {s.textbookSnippet && (
          <div className="mx-3 mt-3 flex shrink-0 gap-2 rounded-lg border border-sky-400/20 bg-sky-400/[0.06] px-3 py-2 text-[13px] text-sky-100/90">
            <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-300" />
            <div>
              <div className="mb-0.5 text-[12px] font-semibold uppercase tracking-wider text-sky-300/80">{vi ? `Đoạn giáo viên trích dẫn · trang ${s.textbookPage}` : `Passage cited by the instructor · page ${s.textbookPage}`}</div>
              &ldquo;{s.textbookSnippet}&rdquo;
            </div>
          </div>
        )}
        <div ref={wrapRef} className="scroll-thin min-h-0 flex-1 overflow-auto bg-[#f5faf8] p-4">
          <canvas ref={canvasRef} className="mx-auto block rounded-sm bg-[#fff] shadow-[0_4px_18px_#1f2a441f]" />
          <div className="mt-3 flex items-center justify-center gap-1.5 text-[12.5px] text-slate-500">
            <BookOpen className="h-3 w-3" /> {vi ? "Hiển thị bằng pdf.js từ" : "Rendered with pdf.js from"} {textbook.fileName}
          </div>
        </div>
      </div>
    </div>
  );
}
