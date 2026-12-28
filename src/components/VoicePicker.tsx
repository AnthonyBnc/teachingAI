"use client";
// Choosing and trying voices: one list with the lesson's own recording, the browser's voices
// for the lesson language and the silent voice, each with a ▶ preview button.
// Used as a chip in the class header and as a field in the setup screen's voice settings.
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Play, Square, Volume2, VolumeX } from "lucide-react";
import { RECORDED_VOICE, SIMULATED_VOICE } from "@/lib/orchestrator/state";
import { voiceQuality } from "@/lib/orchestrator/core";
import { LANGUAGE_LABELS } from "@/lib/ai/phrases";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator, useT } from "./lesson-context";

export function VoicePicker({ variant = "chip", className }: { variant?: "chip" | "field"; className?: string }) {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const current = s.settings.voiceURI ?? SIMULATED_VOICE;
  const quality = (name: string) => voiceQuality({ name, default: false });
  const prefix = LANGUAGE_LABELS[s.settings.language].bcp47.slice(0, 2).toLowerCase();
  // The recording made for this lesson, then the browser's voices for the teaching language, best first.
  const recorded = s.voices.filter((v) => v.uri === RECORDED_VOICE);
  const browser = s.voices.filter((v) => v.uri !== RECORDED_VOICE && v.lang.toLowerCase().startsWith(prefix)).sort((a, b) => quality(b.name) - quality(a.name));
  // A basic-plan lesson from "Soạn bài" has the default voice only; the upgraded plan has them all.
  const offered = s.lessonTier === "standard" ? browser.slice(0, 1) : browser;
  const list = useRef<HTMLDivElement>(null);
  const currentName = current === SIMULATED_VOICE ? t.silentVoice : (s.voices.find((v) => v.uri === current)?.name ?? t.browserTts);

  // Close on a click outside or Escape; stop any preview when the list closes.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  // Open at the top, with the voice in use in view.
  useEffect(() => {
    if (!open || !list.current) return;
    list.current.scrollTop = 0;
    // In the setup screen the list opens inside the scrolling settings pane: bring all of it into view.
    if (variant === "field") list.current.parentElement?.scrollIntoView({ block: "nearest" });
    list.current.querySelector<HTMLElement>("[aria-pressed='true']")?.scrollIntoView({ block: "nearest" });
  }, [open, variant]);
  useEffect(() => {
    if (open) return;
    orch.stopVoicePreview();
    setPlaying(null);
  }, [open, orch]);

  const preview = (uri: string) => {
    setError(null);
    if (playing === uri) {
      orch.stopVoicePreview();
      setPlaying(null);
      return;
    }
    setPlaying(uri);
    orch.previewVoice(uri, (err) => {
      setPlaying((p) => (p === uri ? null : p));
      if (err) setError(t.voicePicker.failed(err));
    });
  };
  const choose = (uri: string) => {
    orch.setVoice(uri);
    setError(null);
  };

  const Row = ({ uri, name, lang }: { uri: string; name: string; lang?: string }) => {
    const on = uri === current;
    const isPlaying = playing === uri;
    return (
      <li className={cn("flex items-center gap-1 rounded-lg", on && "bg-indigo-500/15 ring-1 ring-indigo-400/30")}>
        <button onClick={() => choose(uri)} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-slate-200 hover:bg-white/[0.05]" aria-pressed={on}>
          <span className="flex h-4 w-4 shrink-0 items-center justify-center">{on && <Check className="h-3.5 w-3.5 text-indigo-300" />}</span>
          <span className="min-w-0 flex-1 truncate">{name}</span>
          {quality(name) >= 2 && <span className="shrink-0 text-[11px] text-amber-300" title={t.voicePicker.good}>★</span>}
          {lang && <span className="shrink-0 text-[11px] text-slate-500">{lang}</span>}
          {on && <span className="shrink-0 rounded-full bg-indigo-400/15 px-1.5 py-0.5 text-[10px] text-indigo-200">{t.voicePicker.current}</span>}
        </button>
        <button
          onClick={() => preview(uri)}
          aria-label={isPlaying ? t.voicePicker.stop : t.voicePicker.preview(name)}
          title={isPlaying ? t.voicePicker.stop : t.voicePicker.preview(name)}
          className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/[0.08] hover:text-white", isPlaying && "text-teal-300")}
        >
          {isPlaying ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3.5 w-3.5" />}
        </button>
      </li>
    );
  };

  const Group = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div className="py-1">
      <div className="px-2.5 pb-1 pt-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-slate-500">{label}</div>
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </div>
  );

  return (
    <div ref={root} className={cn("relative", variant === "field" && "w-full", className)}>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid={variant === "chip" ? "voice-engine" : "voice-picker"}
        className={cn(
          "flex items-center gap-1.5 text-slate-300 ring-1 ring-white/[0.08] hover:text-white",
          variant === "chip" ? "ui-pill h-[26px] rounded-full bg-white/[0.04] px-2.5 text-[11px] hover:bg-white/[0.08]" : "ui-field h-9 w-full rounded-lg bg-white/[0.04] px-3 text-[13px] hover:bg-white/[0.08]",
        )}
      >
        {s.engine === "simulated" ? <VolumeX className="h-3 w-3 shrink-0" /> : <Volume2 className={cn("h-3 w-3 shrink-0", s.engine === "recorded" && "text-teal-300")} />}
        <span className={cn("truncate", variant === "chip" ? "max-w-[180px]" : "flex-1 text-left")}>{variant === "chip" ? (s.engine === "recorded" ? currentName : s.engine === "browser" ? t.browserTts : t.silentNarration) : currentName}</span>
        <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t.voicePicker.title}
          className={cn(
            "absolute z-50 mt-2 w-[min(360px,calc(100vw-24px))] rounded-xl border border-white/[0.08] bg-slate-950/95 p-1.5 shadow-2xl backdrop-blur",
            variant === "chip" ? "right-0" : "left-0",
          )}
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[11.5px] leading-snug text-slate-400">{t.voicePicker.hint}</p>
          {error && <p className="mx-1.5 my-1 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[11.5px] text-rose-200">{error}</p>}
          <div ref={list} className="scroll-thin max-h-[min(420px,60vh)] overflow-y-auto pr-0.5">
            {recorded.length > 0 && (
              <Group label={t.recordedGroup}>
                <Row uri={RECORDED_VOICE} name={recorded[0].name} />
              </Group>
            )}
            <Group label={t.browserTts}>
              {offered.map((v) => (
                <Row key={v.uri} uri={v.uri} name={v.name} lang={v.lang} />
              ))}
              {!browser.some((v) => quality(v.name) >= 2) && <li className="mx-1 rounded-lg bg-white/[0.03] px-2.5 py-2 text-[11.5px] leading-snug text-slate-400">{t.voicePicker.betterTip}</li>}
            </Group>
            <Group label={t.fallback}>
              <Row uri={SIMULATED_VOICE} name={t.silentVoice} />
            </Group>
          </div>
        </div>
      )}
    </div>
  );
}
