"use client";
import { RotateCw, ThumbsDown, ThumbsUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { MicButton } from "./ui";
import type { Flashcards } from "./useFlashcards";
import type { Mic } from "./useMic";

export function FlashPanel({ cards, mic }: { cards: Flashcards; mic: Mic }) {
  const { current, flipped } = cards;
  return (
    <div className="flex flex-col gap-3">
      <button onClick={cards.flip} className={cn("min-h-[104px] rounded-2xl border-2 px-5 py-3 text-left transition", flipped ? "border-amber-300 bg-amber-50" : "border-indigo-200 bg-indigo-50/60 hover:border-indigo-300")}>
        <div className="text-xs font-semibold uppercase tracking-wider text-indigo-500">
          Thẻ {cards.card + 1}/{cards.total} · {flipped ? "Đáp án" : "Câu hỏi"} · bấm để lật
        </div>
        <div className="mt-1 text-lg font-semibold text-slate-800">{flipped ? current.answer : current.prompt}</div>
        {flipped && <div className="mt-0.5 text-sm text-slate-600">{current.explain}</div>}
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <MicButton mic={mic} small />
        <button onClick={cards.flip} className="flex h-11 items-center gap-1.5 rounded-2xl border-2 border-slate-200 px-4 font-semibold text-slate-700 hover:border-slate-300">
          <RotateCw className="h-4 w-4" /> Lật thẻ
        </button>
        <button onClick={() => cards.mark(false)} disabled={!flipped} className="flex h-11 items-center gap-1.5 rounded-2xl bg-rose-100 px-4 font-semibold text-rose-700 hover:bg-rose-200 disabled:opacity-40">
          <ThumbsDown className="h-4 w-4" /> Chưa nhớ
        </button>
        <button onClick={() => cards.mark(true)} disabled={!flipped} className="flex h-11 items-center gap-1.5 rounded-2xl bg-emerald-100 px-4 font-semibold text-emerald-700 hover:bg-emerald-200 disabled:opacity-40">
          <ThumbsUp className="h-4 w-4" /> Đã nhớ
        </button>
        <span className="ml-auto text-sm text-slate-500">
          Đã nhớ {cards.knownCount}/{cards.total}
        </span>
      </div>
      {mic.error && <p className="px-1 text-sm text-rose-600">{mic.error}</p>}
    </div>
  );
}
