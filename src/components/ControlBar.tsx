"use client";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, ShieldCheck, Square, Volume1, Volume2, VolumeX, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator, useT } from "./lesson-context";
import { Button } from "./ui/button";
import { Tip } from "./ui/tooltip";

export function ControlBar() {
  const s = useLesson();
  const orch = useOrchestrator();
  const t = useT();
  const ready = s.textbook.status === "ready" && s.deck.status === "ready";
  const canPause = !s.paused && (s.running || s.narration.state === "playing");
  const canResume = s.paused || s.resumeCountdown !== null;
  const hasExplanation = !!s.explanations[s.slideIndex]?.complete;
  const { settings } = s;
  const VolIcon = settings.volume === 0 ? VolumeX : settings.volume < 0.5 ? Volume1 : Volume2;

  return (
    <footer className="panel flex shrink-0 items-stretch gap-0 overflow-x-auto px-2 py-2 scroll-thin max-lg:sticky max-lg:bottom-2 max-lg:z-20 max-lg:bg-slate-950/95 max-lg:backdrop-blur">
      <Tip content={t.coordinatorTip}>
        <div className="flex shrink-0 flex-col justify-center gap-0.5 border-r border-white/[0.06] pl-2 pr-3 2xl:pr-4">
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-amber-300/90">
            <ShieldCheck className="h-4 w-4 2xl:h-3.5 2xl:w-3.5" /> <span className="hidden 2xl:inline">{t.coordinator}</span>
          </div>
          <div className="hidden text-[10.5px] text-slate-500 2xl:block">{t.overrideAi}</div>
        </div>
      </Tip>

      <Group label={t.groupLesson}>
        <Tip content={t.startTip}>
          <Button variant="primary" onClick={() => orch.startLesson()} disabled={!ready || s.running} className="min-w-[104px] px-3">
            <Play /> {t.startLesson}
          </Button>
        </Tip>
        <Tip content={t.pauseTip}>
          <Button size="icon" onClick={() => orch.pause()} disabled={!canPause} aria-label={t.pause}>
            <Pause />
          </Button>
        </Tip>
        <Tip content={t.resumeTip}>
          <Button size="icon" onClick={() => orch.resume()} disabled={!canResume} aria-label={t.resume} className={cn(canResume && "border-emerald-400/30 text-emerald-300")}>
            <Play />
          </Button>
        </Tip>
        <Tip content={t.stopTip}>
          <Button size="icon" variant="danger" onClick={() => orch.stop()} disabled={!s.running && !s.narration.state} aria-label={t.stop}>
            <Square className="!h-3.5 !w-3.5" />
          </Button>
        </Tip>
      </Group>

      <Group label={t.groupSlides}>
        <Tip content={t.prevTip}>
          <Button size="icon" onClick={() => orch.prev()} disabled={!ready || s.slideIndex === 0} aria-label={t.previousSlide}>
            <ChevronLeft />
          </Button>
        </Tip>
        <div className="flex h-9 min-w-[56px] flex-col items-center justify-center rounded-lg bg-black/20 px-2">
          <span className="text-[13px] font-semibold tabular-nums text-slate-100">
            {s.deck.slides.length ? s.slideIndex + 1 : "–"}
            <span className="text-slate-500">/{s.deck.slides.length || "–"}</span>
          </span>
        </div>
        <Tip content={t.nextTip}>
          <Button size="icon" onClick={() => orch.next()} disabled={!ready || s.slideIndex >= s.deck.slides.length - 1} aria-label={t.nextSlide}>
            <ChevronRight />
          </Button>
        </Tip>
      </Group>

      <Group label={t.groupInstructor}>
        <Tip content={t.repeatTip}>
          <Button onClick={() => orch.repeatExplanation()} disabled={!hasExplanation}>
            <RotateCcw /> {t.repeat}
          </Button>
        </Tip>
        <Tip content={t.furtherTip}>
          <Button onClick={() => orch.explainFurther()} disabled={!hasExplanation || s.answering}>
            <Wand2 /> {t.explainFurther}
          </Button>
        </Tip>
      </Group>

      <Group label={t.volume(Math.round(settings.volume * 100))} last>
        <Tip content={t.mute}>
          <Button size="icon" onClick={() => orch.setVolume(settings.volume > 0 ? 0 : 0.8)} aria-label={t.mute}>
            <VolIcon />
          </Button>
        </Tip>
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
