"use client";
import { ChevronLeft, ChevronRight, Gauge, Languages, Mic2, Pause, Play, RotateCcw, ShieldCheck, Signal, Square, Volume1, Volume2, VolumeX, Wand2 } from "lucide-react";
import type { Difficulty, Language } from "@/lib/types";
import { LANGUAGE_LABELS } from "@/lib/ai/phrases";
import { SIMULATED_VOICE } from "@/lib/orchestrator/lesson";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator } from "./lesson-context";
import { Button } from "./ui/button";
import { Select, SelectContent, SelectGroup, SelectGroupLabel, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Slider } from "./ui/slider";
import { Tip } from "./ui/tooltip";

export function ControlBar() {
  const s = useLesson();
  const orch = useOrchestrator();
  const ready = s.textbook.status === "ready" && s.deck.status === "ready";
  const canPause = !s.paused && (s.running || s.narration.state === "playing");
  const canResume = s.paused || s.resumeCountdown !== null;
  const hasExplanation = !!s.explanations[s.slideIndex]?.complete;
  const { settings } = s;
  const VolIcon = settings.volume === 0 ? VolumeX : settings.volume < 0.5 ? Volume1 : Volume2;

  const voicesForLang = s.voices.filter((v) => v.lang.toLowerCase().startsWith(LANGUAGE_LABELS[settings.language].bcp47));
  const otherVoices = s.voices.filter((v) => !voicesForLang.includes(v));

  return (
    <footer className="panel flex shrink-0 items-stretch gap-0 overflow-x-auto px-2 py-2 scroll-thin">
      <Tip content="Coordinator controls: supervise and override the AI instructor">
        <div className="flex shrink-0 flex-col justify-center gap-0.5 border-r border-white/[0.06] pl-2 pr-3 2xl:pr-4">
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-amber-300/90">
            <ShieldCheck className="h-4 w-4 2xl:h-3.5 2xl:w-3.5" /> <span className="hidden 2xl:inline">Coordinator</span>
          </div>
          <div className="hidden text-[10.5px] text-slate-500 2xl:block">Override the AI</div>
        </div>
      </Tip>

      <Group label="Lesson">
        <Tip content="Start the AI-led lesson from the current slide">
          <Button variant="primary" onClick={() => orch.startLesson()} disabled={!ready || s.running} className="min-w-[104px] px-3">
            <Play /> Start Lesson
          </Button>
        </Tip>
        <Tip content="Pause (Space). The narration position is saved.">
          <Button size="icon" onClick={() => orch.pause()} disabled={!canPause} aria-label="Pause">
            <Pause />
          </Button>
        </Tip>
        <Tip content="Resume from the saved position (Space)">
          <Button size="icon" onClick={() => orch.resume()} disabled={!canResume} aria-label="Resume" className={cn(canResume && "border-emerald-400/30 text-emerald-300")}>
            <Play />
          </Button>
        </Tip>
        <Tip content="Stop the lesson and end the current narration">
          <Button size="icon" variant="danger" onClick={() => orch.stop()} disabled={!s.running && !s.narration.state} aria-label="Stop">
            <Square className="!h-3.5 !w-3.5" />
          </Button>
        </Tip>
      </Group>

      <Group label="Slides">
        <Tip content="Previous slide (←)">
          <Button size="icon" onClick={() => orch.prev()} disabled={!ready || s.slideIndex === 0} aria-label="Previous slide">
            <ChevronLeft />
          </Button>
        </Tip>
        <div className="flex h-9 min-w-[56px] flex-col items-center justify-center rounded-lg bg-black/20 px-2">
          <span className="text-[13px] font-semibold tabular-nums text-slate-100">
            {s.deck.slides.length ? s.slideIndex + 1 : "–"}
            <span className="text-slate-500">/{s.deck.slides.length || "–"}</span>
          </span>
        </div>
        <Tip content="Next slide (→)">
          <Button size="icon" onClick={() => orch.next()} disabled={!ready || s.slideIndex >= s.deck.slides.length - 1} aria-label="Next slide">
            <ChevronRight />
          </Button>
        </Tip>
      </Group>

      <Group label="Instructor">
        <Tip content="Replay this slide's explanation from the beginning (no regeneration)">
          <Button onClick={() => orch.repeatExplanation()} disabled={!hasExplanation}>
            <RotateCcw /> Repeat
          </Button>
        </Tip>
        <Tip content="Ask the AI to elaborate using more textbook detail">
          <Button onClick={() => orch.explainFurther()} disabled={!hasExplanation || s.answering}>
            <Wand2 /> Explain Further
          </Button>
        </Tip>
      </Group>

      <Group label={`Speed · ${settings.rate.toFixed(2).replace(/0$/, "")}x`}>
        <Gauge className="h-4 w-4 shrink-0 text-slate-500" />
        <Slider className="w-[68px] 2xl:w-[84px]" min={0.5} max={2} step={0.05} value={[settings.rate]} onValueChange={([v]) => orch.setRate(v)} aria-label="Speaking speed" />
      </Group>

      <Group label={`Volume · ${Math.round(settings.volume * 100)}%`}>
        <button onClick={() => orch.setVolume(settings.volume > 0 ? 0 : 0.8)} className="cursor-pointer text-slate-500 hover:text-slate-200" aria-label="Mute">
          <VolIcon className="h-4 w-4" />
        </button>
        <Slider className="w-[62px] 2xl:w-[76px]" min={0} max={1} step={0.01} value={[settings.volume]} onValueChange={([v]) => orch.setVolume(v)} aria-label="Volume" />
      </Group>

      <Group label="Voice">
        <Select value={settings.voiceURI ?? SIMULATED_VOICE} onValueChange={(v) => orch.setVoice(v)}>
          <SelectTrigger className="w-[136px] 2xl:w-[150px]" aria-label="Voice">
            <Mic2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <SelectValue placeholder="Voice" />
          </SelectTrigger>
          <SelectContent className="w-[280px]">
            {voicesForLang.length > 0 && (
              <SelectGroup>
                <SelectGroupLabel>{LANGUAGE_LABELS[settings.language].label} voices</SelectGroupLabel>
                {voicesForLang.map((v) => (
                  <SelectItem key={v.uri} value={v.uri}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            {otherVoices.length > 0 && (
              <SelectGroup>
                <SelectGroupLabel>Other voices</SelectGroupLabel>
                {otherVoices.slice(0, 40).map((v) => (
                  <SelectItem key={v.uri} value={v.uri}>
                    {v.name} ({v.lang})
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            <SelectGroup>
              <SelectGroupLabel>Fallback</SelectGroupLabel>
              <SelectItem value={SIMULATED_VOICE}>Silent simulated voice</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </Group>

      <Group label="Language & level" last>
        <Select value={settings.language} onValueChange={(v) => orch.setLanguage(v as Language)}>
          <SelectTrigger className="w-[118px]" aria-label="Teaching language">
            <Languages className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(LANGUAGE_LABELS) as Language[]).map((l) => (
              <SelectItem key={l} value={l}>
                {LANGUAGE_LABELS[l].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={settings.difficulty} onValueChange={(v) => orch.setDifficulty(v as Difficulty)}>
          <SelectTrigger className="w-[132px]" aria-label="Difficulty">
            <Signal className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="beginner">Beginner</SelectItem>
            <SelectItem value="intermediate">Intermediate</SelectItem>
            <SelectItem value="advanced">Advanced</SelectItem>
          </SelectContent>
        </Select>
      </Group>
    </footer>
  );
}

function Group({ label, children, last }: { label: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={cn("flex shrink-0 flex-col justify-center gap-1 px-2.5", !last && "border-r border-white/[0.06]")}>
      <div className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</div>
      <div className="flex items-center gap-1.5">{children}</div>
    </div>
  );
}
