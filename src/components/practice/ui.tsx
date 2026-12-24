"use client";
// Building blocks of the practice screen.
import { useEffect, useState } from "react";
import { setSpeechRate } from "./speech";
import Link from "next/link";
import { ArrowLeft, Layers, ListChecks, Loader2, MessagesSquare, Mic, Send, Square, Volume2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Cat3DView } from "./Cat3DView";
import type { PokeKind } from "@/lib/cat3d/Cat3D";
import { CatMouth } from "./CatMouth";
import type { Activity, Pose } from "./types";
import type { CatVoice } from "./useCatVoice";
import type { Mic as MicState } from "./useMic";

export function MicButton({ mic, disabled, small }: { mic: MicState; disabled?: boolean; small?: boolean }) {
  return (
    <button
      type="button"
      onClick={mic.toggle}
      disabled={!mic.supported || disabled}
      aria-pressed={mic.recording}
      title={mic.supported ? (mic.recording ? "Dừng thu" : "Bấm để nói") : "Trình duyệt chưa hỗ trợ micro (dùng Chrome hoặc Edge)"}
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-full text-white shadow-lg transition disabled:opacity-40",
        small ? "h-12 w-12" : "h-16 w-16",
        mic.recording ? "bg-rose-500" : "bg-teal-500 hover:scale-105 hover:bg-teal-400",
      )}
    >
      {mic.recording && <span className="absolute inset-0 animate-ping rounded-full bg-rose-400/60" />}
      {mic.recording ? <Square className="relative h-6 w-6 fill-current" /> : <Mic className="h-7 w-7" />}
    </button>
  );
}

/** The text box with its send button, next to a big mic button. */
export function AnswerBox(props: { mic: MicState; value: string; onChange(v: string): void; onSubmit(v: string): void; busy: boolean; placeholder: string; sendLabel: string }) {
  const { mic, value, busy } = props;
  return (
    <div className="flex items-center gap-3">
      <MicButton mic={mic} disabled={busy} />
      <form
        className="flex min-w-0 flex-1 items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          props.onSubmit(value);
        }}
      >
        <input
          value={value}
          onChange={(e) => props.onChange(e.target.value)}
          disabled={busy}
          placeholder={mic.recording ? "Mình đang nghe…" : props.placeholder}
          className={cn("h-12 min-w-0 flex-1 rounded-full border-2 bg-white px-4 text-[15px] outline-none focus:border-indigo-400", mic.recording ? "border-rose-300" : "border-slate-200")}
        />
        <button
          type="submit"
          disabled={!value.trim() || busy}
          className="flex h-12 items-center gap-1.5 rounded-full bg-indigo-600 px-4 font-semibold text-white shadow hover:bg-indigo-500 disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          <span className="max-sm:hidden">{props.sendLabel}</span>
        </button>
      </form>
    </div>
  );
}

const ACTIVITIES = [
  { id: "quiz", label: "Hỏi đáp", Icon: ListChecks },
  { id: "flash", label: "Flashcard", Icon: Layers },
] as const;

/** A function in the top nav beside the activities; Plus ones are locked (link to Plus) on Standard. */
export interface NavTool {
  id: string;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  plus?: boolean;
  active?: boolean;
  disabled?: boolean;
  onClick(): void;
}

const navBtn = (on: boolean) => cn("flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-sm font-semibold transition sm:px-3.5", on ? "bg-indigo-600 text-white shadow" : "text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent");

/** Quiz / flashcards and the other functions, as a nav in the top bar. */
export function ActivityMenu({ value, onChange, tools = [], locked = false, onUnlock }: { value: Activity; onChange(a: Activity): void; tools?: NavTool[]; locked?: boolean; onUnlock?(): void }) {
  return (
    <nav className="no-scrollbar flex h-10 min-w-0 max-w-full gap-1 overflow-x-auto rounded-full bg-white/85 p-1 shadow-sm backdrop-blur" aria-label="Chọn hoạt động">
      {ACTIVITIES.map(({ id, label, Icon }) => (
        <button key={id} onClick={() => onChange(id)} aria-pressed={value === id} className={navBtn(value === id)}>
          <Icon className="h-4 w-4" /> <span className={cn(value !== id && "max-sm:hidden")}>{label}</span>
        </button>
      ))}
      {tools.map(({ id, label, Icon, plus, active, disabled, onClick }) =>
        plus && locked ? (
          <button key={id} onClick={onUnlock} title="Có trong bản Plus" className={navBtn(false)}>
            <Icon className="h-4 w-4 opacity-60" /> <span className="opacity-60 max-sm:hidden">{label}</span>
            <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold uppercase text-white">Plus</span>
          </button>
        ) : (
          <button key={id} onClick={onClick} disabled={disabled} aria-pressed={!!active} aria-label={label} className={navBtn(!!active)}>
            <Icon className="h-4 w-4" /> <span className={cn(!active && "max-sm:hidden")}>{label}</span>
          </button>
        ),
      )}
    </nav>
  );
}

export type Plan = "standard" | "plus";

/** Standard / Plus switch: Plus adds free chat with the cat. */
export function PlanSwitch({ plan, onChange }: { plan: Plan; onChange(p: Plan): void }) {
  return (
    <nav className="flex h-10 shrink-0 gap-1 rounded-full bg-white/85 p-1 shadow-sm backdrop-blur" aria-label="Chọn gói">
      {(["standard", "plus"] as const).map((p) => (
        <button key={p} onClick={() => onChange(p)} aria-pressed={plan === p} className={cn("flex h-8 items-center whitespace-nowrap rounded-full px-2.5 text-sm font-bold transition sm:px-3", plan === p ? (p === "plus" ? "bg-amber-500 text-white shadow" : "bg-slate-800 text-white shadow") : "text-slate-600 hover:bg-slate-100")}>
          {p === "plus" ? "Plus" : "Standard"}
        </button>
      ))}
    </nav>
  );
}

/** Plus: reading speed of the cat's voice. */
export function SpeedPicker() {
  const [r, setR] = useState(1);
  const choose = (v: number) => {
    setR(v);
    setSpeechRate(v);
  };
  return (
    <select value={r} onChange={(e) => choose(Number(e.target.value))} aria-label="Tốc độ đọc" className="h-10 rounded-full bg-white/80 px-3 text-sm font-medium text-slate-700 shadow-sm outline-none backdrop-blur max-sm:hidden">
      <option value={0.75}>Chậm 0.75×</option>
      <option value={1}>Tốc độ 1×</option>
      <option value={1.25}>Nhanh 1.25×</option>
    </select>
  );
}

export function TopBar({ cat, nav, progress, plan, extra }: { cat: CatVoice; nav?: React.ReactNode; progress?: React.ReactNode; plan?: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <header className="absolute inset-x-0 top-0 z-20 flex flex-wrap items-center gap-2 p-3 sm:flex-nowrap sm:p-4">
      <Link href="/" className="flex h-10 items-center gap-1.5 rounded-full bg-white/80 px-3.5 text-sm font-medium text-slate-700 shadow-sm backdrop-blur hover:bg-white">
        <ArrowLeft className="h-4 w-4" /> <span className="max-sm:hidden">Trang chủ</span>
      </Link>
      {plan}
      {/* phones: the activities get their own row (the chat button sits at its right end) */}
      <div className="flex min-w-0 max-sm:order-last max-sm:w-[calc(100%-56px)]">{nav}</div>
      <span className="max-md:hidden">{progress}</span>
      <div className="ml-auto" />
      {extra}
      <div className="flex h-10 items-center gap-1.5 rounded-full bg-white/80 pl-3 pr-1.5 shadow-sm backdrop-blur">
        {cat.loading ? <Loader2 className="h-4 w-4 animate-spin text-slate-500" /> : <Volume2 className="h-4 w-4 text-slate-500" />}
        <select
          value={cat.voice}
          onChange={(e) => cat.setVoice(e.target.value)}
          className="h-8 w-[22px] rounded-full bg-transparent pr-1 text-sm text-slate-700 outline-none sm:w-auto sm:max-w-[200px]"
          aria-label="Giọng đọc"
        >
          {cat.voices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </div>
    </header>
  );
}

/** Dots for the quiz questions: green right, red wrong, blue current. */
export function QuizProgress({ total, index, correct, done }: { total: number; index: number; correct: (boolean | undefined)[]; done: boolean }) {
  return (
    <div className="flex h-10 items-center gap-1.5 rounded-full bg-white/80 px-3.5 shadow-sm backdrop-blur" aria-label={`Câu ${index + 1} trên ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-2.5 w-2.5 rounded-full",
            correct[i] === true ? "bg-emerald-500" : correct[i] === false ? "bg-rose-500" : i === index && !done ? "bg-indigo-500 ring-2 ring-indigo-200" : "bg-slate-300",
          )}
        />
      ))}
      <span className="ml-1.5 text-sm font-semibold text-slate-700">
        {correct.filter(Boolean).length}/{total}
      </span>
    </div>
  );
}

export function SpeechBubble({ label, line, onRepeat }: { label?: string; line: string; onRepeat?: () => void }) {
  return (
    <div className="absolute inset-x-0 top-[116px] z-10 flex justify-center px-3 transition-[right] sm:top-[84px] [.chat-open_&]:lg:right-[420px]">
      <div className="relative max-w-[min(760px,94vw)] rounded-[28px] bg-white px-5 py-4 shadow-xl shadow-[#5a2c2a]/20 sm:px-7 sm:py-5">
        {label && <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-indigo-500">{label}</div>}
        <p className="text-[17px] font-medium leading-snug text-slate-800 sm:text-[21px]">{line}</p>
        {onRepeat && (
          <button onClick={onRepeat} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline">
            <Volume2 className="h-3.5 w-3.5" /> Nghe lại
          </button>
        )}
        <span className="absolute -bottom-3 left-1/2 h-6 w-6 -translate-x-1/2 rotate-45 rounded-sm bg-white" />
      </div>
    </div>
  );
}

export function CatStage({ pose, speaking, onPoke, allow3d = true }: { pose: Pose; speaking: boolean; onPoke?(kind: PokeKind): void; allow3d?: boolean }) {
  // Always the 3D cat; the 2D picture only if WebGL fails.
  const [mode, setMode] = useState<"3d" | "2d">(allow3d ? "3d" : "2d");
  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 bottom-[160px] top-[240px] z-0 flex items-end justify-center transition-[right] sm:bottom-[180px] sm:top-[210px] [.chat-open_&]:lg:right-[420px]">
        <style>{`@keyframes cat-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}@keyframes cat-talk{0%,100%{transform:translateY(0) scale(1)}50%{transform:translateY(-3px) scale(1.012)}}`}</style>
        {mode === "3d" ? (
          <div className="h-full w-full max-w-[700px] drop-shadow-[0_18px_24px_rgba(60,20,20,0.3)]">
            <Cat3DView pose={pose} speaking={speaking} onFail={() => setMode("2d")} onPoke={onPoke} />
          </div>
        ) : (
          <div
            className="relative aspect-[410/370] h-full max-h-[520px] max-w-[94vw]"
            style={{
              animation: speaking ? "cat-talk .45s ease-in-out infinite" : "cat-bob 3.2s ease-in-out infinite",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/mascot/${pose}.webp`} alt="Mèo học tập" className="absolute inset-0 h-full w-full object-contain object-bottom drop-shadow-[0_18px_24px_rgba(60,20,20,0.35)]" />
            {pose === "talk" && <CatMouth />}
          </div>
        )}
      </div>
    </>
  );
}

/** The round chat button in the bottom-right corner. */
export function ChatBubbleButton({ open, onClick, unread }: { open: boolean; onClick(): void; unread?: boolean }) {
  return (
    <button
      onClick={onClick}
      aria-expanded={open}
      aria-label={open ? "Đóng hỏi mèo" : "Hỏi mèo"}
      className="fixed bottom-5 right-5 z-40 flex h-16 items-center gap-2 rounded-full bg-indigo-600 pl-5 pr-6 font-semibold text-white shadow-xl transition hover:scale-105 hover:bg-indigo-500 max-sm:bottom-auto max-sm:right-3 max-sm:top-[62px] max-sm:h-11 max-sm:pl-3.5 max-sm:pr-4"
    >
      {open ? <X className="h-6 w-6" /> : <MessagesSquare className="h-6 w-6" />}
      <span className="max-sm:hidden">{open ? "Đóng" : "Hỏi mèo"}</span>
      {unread && !open && <span className="absolute right-1 top-1 h-3 w-3 rounded-full border-2 border-white bg-rose-500" />}
    </button>
  );
}

/** The chat drawer that slides in from the right. */
export function ChatDrawer({ open, onClose, children }: { open: boolean; onClose(): void; children: React.ReactNode }) {
  return (
    <aside
      aria-hidden={!open}
      className={cn(
        "fixed inset-y-0 right-0 z-30 flex w-full max-w-[420px] flex-col bg-white/95 shadow-2xl backdrop-blur transition-transform duration-300",
        open ? "translate-x-0" : "pointer-events-none translate-x-full",
      )}
    >
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mascot/happy.png" alt="" className="h-10 w-10 rounded-full bg-amber-100 object-contain" />
        <div className="flex-1">
          <div className="font-semibold">Hỏi mèo</div>
          <div className="text-xs text-slate-500">Hỏi bất cứ điều gì về bài học</div>
        </div>
        <button onClick={onClose} aria-label="Đóng" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col p-4 pb-24">{children}</div>
    </aside>
  );
}
