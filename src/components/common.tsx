"use client";
import { BookOpen, Presentation, StickyNote } from "lucide-react";
import type { SourceRef } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator } from "./lesson-context";
import { Tip } from "./ui/tooltip";

/** Source references for AI output. Textbook chips open the cited page in the textbook viewer. */
export function SourceChips({ sources, className }: { sources: SourceRef[]; className?: string }) {
  const orch = useOrchestrator();
  const vi = useLesson().settings.uiLanguage === "vi";
  if (!sources.length) return null;
  const seen = new Set<string>();
  const unique = sources.filter((s) => {
    const k = s.kind === "slide" ? `s${s.slide}${s.part}` : `t${s.page}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {unique.map((s, i) =>
        s.kind === "slide" ? (
          <button
            key={i}
            onClick={() => orch.setCenterTab(orch.getState().plan === "pro" ? "classroom" : "slides")}
            className="inline-flex items-center gap-1 rounded-md border border-orange-400/20 bg-orange-400/[0.08] px-1.5 py-0.5 text-[12.5px] font-medium text-orange-200/90 hover:bg-orange-400/15 cursor-pointer"
          >
            {s.part === "notes" ? <StickyNote className="h-3 w-3" /> : <Presentation className="h-3 w-3" />}
            Slide {s.slide + 1}
            {s.part === "notes" ? (vi ? " ghi chú" : " notes") : ""}
          </button>
        ) : (
          <Tip
            key={i}
            content={
              <span>
                <span className="font-semibold text-slate-100">
                  {vi ? "tr." : "p."} {s.page}
                  {s.heading ? ` · ${s.heading}` : ""}
                </span>
                <span className="mt-1 block text-slate-400">&ldquo;{s.snippet}&rdquo;</span>
              </span>
            }
          >
            <button
              onClick={() => orch.openTextbookPage(s.page, s.snippet)}
              className="inline-flex items-center gap-1 rounded-md border border-sky-400/20 bg-sky-400/[0.08] px-1.5 py-0.5 text-[12.5px] font-medium text-sky-200/90 hover:bg-sky-400/15 cursor-pointer"
            >
              <BookOpen className="h-3 w-3" />
              {vi ? "Sách tr." : "Textbook p."} {s.page}
            </button>
          </Tip>
        ),
      )}
    </div>
  );
}

/** Text with karaoke-style highlighting of the word currently being spoken. */
export function NarratedText({ text, char, mode, className, light }: { text: string; char: number; mode: "active" | "done" | "pending"; className?: string; light?: boolean }) {
  if (mode !== "active") {
    return <span className={cn(mode === "done" ? "text-slate-300" : "text-slate-400", className)}>{text}</span>;
  }
  let start = Math.min(char, text.length);
  while (start > 0 && /\S/.test(text[start - 1])) start--;
  let end = start;
  while (end < text.length && /\S/.test(text[end])) end++;
  return (
    <span className={className}>
      <span className={light ? "text-slate-900" : "text-slate-100"}>{text.slice(0, start)}</span>
      <span className={light ? "rounded bg-[#fde68a] px-0.5 text-slate-900" : "rounded bg-indigo-400/25 px-0.5 text-white shadow-[0_0_0_1px_rgba(129,140,248,0.35)]"}>{text.slice(start, end)}</span>
      <span className="text-slate-400">{text.slice(end)}</span>
    </span>
  );
}

export function SectionLabel({ children, icon, right }: { children: React.ReactNode; icon?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 px-0.5">
      <div className="section-label flex shrink-0 whitespace-nowrap items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        {icon}
        {children}
      </div>
      {right}
    </div>
  );
}
