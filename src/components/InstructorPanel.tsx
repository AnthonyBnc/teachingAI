"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, CornerDownLeft, GraduationCap, HelpCircle, Info, Mic, Pause, Play, Radio, SendHorizontal, Sparkles, Square, User, Waypoints, X } from "lucide-react";
import type { FeedItem, LessonStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator } from "./lesson-context";
import { NarratedText, SectionLabel, SourceChips } from "./common";
import { Button } from "./ui/button";
import { Tip } from "./ui/tooltip";

export const STATUS_META: Record<LessonStatus, { label: string; dot: string; pill: string }> = {
  idle: { label: "Idle", dot: "bg-slate-400", pill: "bg-slate-400/10 text-slate-300 ring-slate-400/20" },
  preparing: { label: "Preparing", dot: "bg-amber-400 animate-pulse", pill: "bg-amber-400/10 text-amber-200 ring-amber-400/25" },
  teaching: { label: "Teaching", dot: "bg-emerald-400 animate-pulse", pill: "bg-emerald-400/10 text-emerald-200 ring-emerald-400/25" },
  listening: { label: "Listening", dot: "bg-teal-400 animate-pulse", pill: "bg-teal-400/10 text-teal-200 ring-teal-400/25" },
  paused: { label: "Paused", dot: "bg-sky-400", pill: "bg-sky-400/10 text-sky-200 ring-sky-400/25" },
  answering: { label: "Answering Question", dot: "bg-violet-400 animate-pulse", pill: "bg-violet-400/10 text-violet-200 ring-violet-400/25" },
};

const TAG_LABEL: Record<string, string> = {
  lesson: "Lesson narration",
  repeat: "Repeating explanation",
  further: "Further explanation",
  answer: "Answering a student",
  closing: "Closing the lesson",
};

const SAMPLE_QUESTIONS = ["Why are leaves green?", "What does RuBisCO do?", "Where does the oxygen come from?"];

export function InstructorPanel() {
  const s = useLesson();
  return (
    <aside className="panel flex min-h-0 flex-col overflow-hidden">
      <InstructorHeader />
      <LiveCaption />
      {s.resumeCountdown !== null && <ResumeOffer />}
      <Feed />
      <QuestionInput />
    </aside>
  );
}

function InstructorHeader() {
  const s = useLesson();
  const speaking = s.narration.state === "playing";
  const meta = STATUS_META[s.status];
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-white/[0.06] p-3">
      <div className="relative h-12 w-12 shrink-0">
        {speaking && <span className="ring-pulse absolute inset-0 rounded-full bg-indigo-400/40" />}
        {s.status === "answering" && <span className="ring-pulse absolute inset-0 rounded-full bg-violet-400/40" />}
        <div className="relative flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-indigo-400 via-violet-500 to-fuchsia-500 shadow-[0_8px_24px_-8px_rgba(139,92,246,0.7)] ring-2 ring-white/10">
          <GraduationCap className="h-6 w-6 text-white" />
        </div>
        <span className={cn("absolute bottom-0 right-0 h-3 w-3 rounded-full ring-2 ring-[#10151f]", meta.dot)} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold text-white">AI Instructor</span>
          <span className={cn("rounded-full px-2 py-px text-[10.5px] font-medium ring-1", meta.pill)}>{meta.label}</span>
        </div>
        <div className="mt-0.5 truncate text-[11.5px] text-slate-400" title={s.activity}>
          {s.activity}
        </div>
      </div>
      <div className={cn("flex h-6 items-end gap-[3px] pr-1", !speaking && "opacity-25")}>
        {[0, 1, 2, 3, 4].map((k) => (
          <span key={k} className={cn("w-[3px] rounded-full bg-indigo-300", speaking ? "eq-bar" : "")} style={{ height: speaking ? 22 : 6, animationDelay: `${k * 0.12}s` }} />
        ))}
      </div>
    </div>
  );
}

function sentenceAt(text: string, char: number): { sentence: string; offset: number } {
  const ends = [...text.matchAll(/[.!?]["”')\]]*(?=\s|$)/g)].map((m) => m.index! + m[0].length);
  let start = 0;
  for (const e of ends) {
    if (char < e) return { sentence: text.slice(start, e).trimStart(), offset: start + (text.slice(start, e).length - text.slice(start, e).trimStart().length) };
    start = e;
  }
  const rest = text.slice(start);
  return { sentence: rest.trimStart(), offset: start + (rest.length - rest.trimStart().length) };
}

function LiveCaption() {
  const s = useLesson();
  const n = s.narration;
  const text = n.texts[n.seg] ?? "";
  const { sentence, offset } = useMemo(() => sentenceAt(text, n.char), [text, n.char]);
  const isAnswer = n.tag === "answer";

  return (
    <div className="shrink-0 border-b border-white/[0.06] p-3">
      <SectionLabel
        icon={<Radio className="h-3 w-3" />}
        right={
          n.tag ? (
            <span className={cn("text-[10.5px] font-medium", isAnswer ? "text-violet-300" : "text-indigo-300")}>
              {TAG_LABEL[n.tag] ?? n.tag}
              {n.state === "paused" && " · paused"}
              {n.state === "suspended" && " · on hold"}
              {n.depth > 0 && " · lesson on hold"}
            </span>
          ) : null
        }
      >
        Now speaking
      </SectionLabel>
      <div
        className={cn(
          "mt-2 min-h-[74px] rounded-xl border px-3 py-2.5 text-[13.5px] leading-relaxed transition-colors",
          !n.tag ? "border-white/[0.06] bg-white/[0.02]" : isAnswer ? "border-violet-400/25 bg-violet-400/[0.06]" : "border-indigo-400/25 bg-indigo-400/[0.06]",
        )}
      >
        {n.tag && sentence ? (
          <NarratedText text={sentence} char={n.char - offset} mode="active" />
        ) : s.waitCountdown !== null ? (
          <WaitIndicator />
        ) : (
          <span className="text-slate-500">{s.running ? s.activity : "The instructor's spoken words appear here as captions."}</span>
        )}
      </div>
    </div>
  );
}

function WaitIndicator() {
  const s = useLesson();
  const pct = s.waitTotal ? (s.waitCountdown ?? 0) / s.waitTotal : 0;
  const r = 14;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-3">
      <svg width="36" height="36" className="-rotate-90 shrink-0">
        <circle cx="18" cy="18" r={r} stroke="rgba(255,255,255,0.08)" strokeWidth="3" fill="none" />
        <circle cx="18" cy="18" r={r} stroke="#a78bfa" strokeWidth="3" fill="none" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} strokeLinecap="round" className="transition-[stroke-dashoffset] duration-200" />
      </svg>
      <div>
        <div className="text-[13px] text-slate-200">Waiting for student responses</div>
        <div className="text-[11px] text-slate-500">
          {Math.ceil(s.waitCountdown ?? 0)}s left · answer the check question or ask anything below
        </div>
      </div>
    </div>
  );
}

function ResumeOffer() {
  const s = useLesson();
  const orch = useOrchestrator();
  return (
    <div className="feed-enter mx-3 mt-3 flex shrink-0 items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-medium text-emerald-100">Resume the lesson?</div>
        <div className="text-[10.5px] text-emerald-200/60">
          Continuing where narration stopped in {Math.ceil(s.resumeCountdown ?? 0)}s. Ask a follow-up to keep the floor.
        </div>
      </div>
      <Button size="sm" variant="success" onClick={() => orch.resume()}>
        <Play className="!h-3 !w-3" /> Resume
      </Button>
      <Button size="sm" variant="ghost" onClick={() => orch.pause()}>
        <Pause className="!h-3 !w-3" /> Hold
      </Button>
    </div>
  );
}

function Feed() {
  const s = useLesson();
  const ref = useRef<HTMLDivElement>(null);
  const last = s.feed[s.feed.length - 1];
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [s.feed.length, last?.text.length]);

  const questions = s.feed.filter((f) => f.kind === "student").length;
  const answers = s.feed.filter((f) => f.kind === "answer").length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-3 pt-3">
        <SectionLabel icon={<Waypoints className="h-3 w-3" />} right={<span className="text-[10.5px] tabular-nums text-slate-500">{questions} questions · {answers} responses</span>}>
          Class interaction
        </SectionLabel>
      </div>
      <div ref={ref} className="scroll-thin min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5">
        {s.feed.length === 0 && (
          <div className="rounded-lg border border-dashed border-white/[0.08] p-4 text-center text-[11.5px] leading-relaxed text-slate-500">
            Student questions, the instructor&apos;s check questions, answers and teaching decisions will appear here.
          </div>
        )}
        {s.feed.map((f) => (
          <FeedRow key={f.id} item={f} />
        ))}
      </div>
    </div>
  );
}

function FeedRow({ item }: { item: FeedItem }) {
  const time = new Date(item.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (item.kind === "system") {
    const decision = item.author === "decision";
    return (
      <div className={cn("feed-enter flex items-start gap-1.5 px-1 text-[11px] leading-snug", decision ? "text-amber-200/80" : "text-slate-500")}>
        {decision ? <Sparkles className="mt-px h-3 w-3 shrink-0 text-amber-300" /> : <Info className="mt-px h-3 w-3 shrink-0" />}
        <span>
          {decision && <span className="font-semibold text-amber-200">AI decision · </span>}
          {item.text}
        </span>
      </div>
    );
  }
  if (item.kind === "student") {
    return (
      <div className="feed-enter flex justify-end">
        <div className="max-w-[88%]">
          <div className="mb-0.5 flex items-center justify-end gap-1 text-[10px] text-teal-300/80">
            {item.author?.includes("spoken") ? <Mic className="h-3 w-3" /> : <User className="h-3 w-3" />} {item.author ?? "Student"} · slide {item.slide + 1} · {time}
          </div>
          <div className="rounded-2xl rounded-tr-sm border border-teal-400/20 bg-teal-400/10 px-3 py-2 text-[12.5px] leading-relaxed text-teal-50">{item.text}</div>
        </div>
      </div>
    );
  }
  if (item.kind === "check") {
    return (
      <div className="feed-enter rounded-xl border border-violet-400/25 bg-gradient-to-b from-violet-400/[0.09] to-violet-400/[0.03] px-3 py-2">
        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-violet-300">
          <HelpCircle className="h-3 w-3" /> Check for understanding · slide {item.slide + 1}
        </div>
        <div className="text-[12.5px] leading-relaxed text-slate-100">{item.text}</div>
        {item.sources && <SourceChips sources={item.sources} className="mt-1.5" />}
      </div>
    );
  }
  return (
    <div className="feed-enter flex gap-2">
      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-400 to-violet-500">
        <Bot className="h-3.5 w-3.5 text-white" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-0.5 text-[10px] text-indigo-300/80">AI Instructor · {item.streaming ? "composing…" : time}</div>
        <div className="rounded-2xl rounded-tl-sm border border-indigo-400/20 bg-indigo-400/[0.08] px-3 py-2 text-[12.5px] leading-relaxed text-slate-100">
          <span className={cn(item.streaming && "caret")}>{item.text || " "}</span>
          {!item.streaming && item.sources && item.sources.length > 0 && <SourceChips sources={item.sources} className="mt-2" />}
          {!item.streaming && item.sources?.length === 0 && <div className="mt-1.5 text-[10px] text-slate-500">No supporting source found in the lesson materials</div>}
        </div>
      </div>
    </div>
  );
}

function QuestionInput() {
  const s = useLesson();
  const orch = useOrchestrator();
  const [value, setValue] = useState("");
  const demoTyping = s.demo.active && s.demo.draft.length > 0;
  const ready = s.textbook.status === "ready" && s.deck.status === "ready";
  const submit = () => {
    if (!value.trim() || !ready) return;
    orch.askQuestion(value);
    setValue("");
  };
  const listening = s.listening.active;
  return (
    <div className="shrink-0 border-t border-white/[0.06] p-3">
      {listening && <ListeningPanel />}
      {s.listening.error && !listening && (
        <div className="mb-2 flex items-start gap-2 rounded-lg border border-rose-400/20 bg-rose-400/[0.06] px-2.5 py-1.5 text-[11px] text-rose-200">
          <span className="flex-1">{s.listening.error}</span>
          <button onClick={() => orch.clearListeningError()} className="cursor-pointer text-rose-300/70 hover:text-rose-100" aria-label="Dismiss">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      {s.textbook.source === "sample" && !value && !demoTyping && !listening && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              disabled={!ready}
              onClick={() => orch.askQuestion(q)}
              className="cursor-pointer rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10.5px] text-slate-400 hover:border-teal-400/30 hover:text-teal-200 disabled:opacity-40"
            >
              {q}
            </button>
          ))}
        </div>
      )}
      <div className={cn("flex items-end gap-2 rounded-xl border bg-black/25 p-1.5 pl-3 transition-colors focus-within:border-teal-400/40", demoTyping ? "border-teal-400/40" : "border-white/[0.08]")}>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-[9.5px] font-semibold uppercase tracking-wider text-teal-400/70">{demoTyping ? "Demo student (scripted) is typing…" : "Student"}</span>
          <textarea
            rows={1}
            value={demoTyping ? s.demo.draft : value}
            readOnly={demoTyping}
            onChange={(e) => {
              setValue(e.target.value);
              orch.noteTyping();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={s.openCheck ? "Answer the check question, or ask the instructor…" : "Ask the instructor a question…"}
            className="max-h-24 resize-none bg-transparent py-0.5 text-[13px] text-slate-100 placeholder:text-slate-600 focus:outline-none"
            aria-label="Student question"
          />
        </div>
        <Tip
          content={
            s.listening.supported
              ? "Ask by voice. The instructor pauses and listens; the question is sent when you stop speaking. In Chrome and Edge, audio is processed by the browser's online speech service."
              : "Voice questions need a browser with speech recognition (Chrome, Edge or Safari)."
          }
        >
          <Button
            size="icon"
            variant="secondary"
            onClick={() => (listening ? orch.stopListening() : orch.startListening())}
            disabled={!ready || demoTyping || s.answering}
            aria-label={listening ? "Stop listening" : "Ask by voice"}
            className={cn("h-8 w-8", listening && "border-teal-400/50 bg-teal-400/15 text-teal-200", !s.listening.supported && "opacity-50")}
          >
            <Mic className="!h-3.5 !w-3.5" />
          </Button>
        </Tip>
        <Button size="icon" variant="primary" onClick={submit} disabled={!value.trim() || !ready} aria-label="Send question" className="h-8 w-8 bg-gradient-to-b from-teal-400 to-teal-600 shadow-none hover:from-teal-300 hover:to-teal-500">
          <SendHorizontal className="!h-3.5 !w-3.5" />
        </Button>
      </div>
      <div className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-600">
        <CornerDownLeft className="h-2.5 w-2.5" /> Enter to send, or tap the mic to ask aloud. The instructor pauses and answers from the slides and textbook.
      </div>
    </div>
  );
}

function ListeningPanel() {
  const s = useLesson();
  const orch = useOrchestrator();
  return (
    <div className="feed-enter mb-2 rounded-xl border border-teal-400/30 bg-teal-400/[0.07] p-2.5">
      <div className="flex items-center gap-2.5">
        <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
          <span className="ring-pulse absolute inset-0 rounded-full bg-teal-400/40" />
          <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-teal-500 text-white">
            <Mic className="h-4 w-4" />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-medium text-teal-100">Listening… the instructor has paused</div>
          <div className="text-[10.5px] text-teal-200/60">Speak your question. It is sent when you stop talking.</div>
        </div>
        <Button size="sm" variant="success" onClick={() => orch.stopListening()}>
          <Square className="!h-3 !w-3" /> Done
        </Button>
        <Button size="iconSm" variant="ghost" onClick={() => orch.cancelListening()} aria-label="Cancel voice question">
          <X className="!h-3.5 !w-3.5" />
        </Button>
      </div>
      <p className={cn("mt-2 min-h-[20px] rounded-lg bg-black/20 px-2.5 py-1.5 text-[12.5px]", s.listening.interim ? "text-slate-100" : "text-slate-500")}>
        {s.listening.interim || "Waiting for speech…"}
      </p>
    </div>
  );
}
