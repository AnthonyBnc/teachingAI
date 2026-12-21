"use client";
import { ChevronLeft, ChevronRight, Gauge, Languages, Mic2, Pause, Play, RotateCcw, ShieldCheck, Signal, Square, Volume1, Volume2, VolumeX, Wand2 } from "lucide-react";
import type { Difficulty, Language } from "@/lib/types";
import { LANGUAGE_LABELS } from "@/lib/ai/phrases";
import { SIMULATED_VOICE } from "@/lib/orchestrator/lesson";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator, useT } from "./lesson-context";
import { Button } from "./ui/button";
import { Select, SelectContent, SelectGroup, SelectGroupLabel, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Slider } from "./ui/slider";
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

  const voicesForLang = s.voices.filter((v) => v.lang.toLowerCase().startsWith(LANGUAGE_LABELS[settings.language].bcp47));
  const otherVoices = s.voices.filter((v) => !voicesForLang.includes(v));

  return (
    <footer className="panel flex shrink-0 items-stretch gap-0 overflow-x-auto px-2 py-2 scroll-thin">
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

      <Group label={t.speed(settings.rate.toFixed(2).replace(/0$/, ""))}>
        <Gauge className="h-4 w-4 shrink-0 text-slate-500" />
        <Slider className="w-[68px] 2xl:w-[84px]" min={0.5} max={2} step={0.05} value={[settings.rate]} onValueChange={([v]) => orch.setRate(v)} aria-label={t.speakingSpeed} />
      </Group>

      <Group label={t.volume(Math.round(settings.volume * 100))}>
        <button onClick={() => orch.setVolume(settings.volume > 0 ? 0 : 0.8)} className="cursor-pointer text-slate-500 hover:text-slate-200" aria-label={t.mute}>
          <VolIcon className="h-4 w-4" />
        </button>
        <Slider className="w-[62px] 2xl:w-[76px]" min={0} max={1} step={0.01} value={[settings.volume]} onValueChange={([v]) => orch.setVolume(v)} aria-label={t.volumeAria} />
      </Group>

      <Group label={t.voice}>
        <Select value={settings.voiceURI ?? SIMULATED_VOICE} onValueChange={(v) => orch.setVoice(v)}>
          <SelectTrigger className="w-[136px] 2xl:w-[150px]" aria-label={t.voice}>
            <Mic2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <SelectValue placeholder={t.voice} />
          </SelectTrigger>
          <SelectContent className="w-[280px]">
            {voicesForLang.length > 0 && (
              <SelectGroup>
                <SelectGroupLabel>{t.voicesFor(LANGUAGE_LABELS[settings.language].label)}</SelectGroupLabel>
                {voicesForLang.map((v) => (
                  <SelectItem key={v.uri} value={v.uri}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            {otherVoices.length > 0 && (
              <SelectGroup>
                <SelectGroupLabel>{t.otherVoices}</SelectGroupLabel>
                {otherVoices.slice(0, 40).map((v) => (
                  <SelectItem key={v.uri} value={v.uri}>
                    {v.name} ({v.lang})
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            <SelectGroup>
              <SelectGroupLabel>{t.fallback}</SelectGroupLabel>
              <SelectItem value={SIMULATED_VOICE}>{t.silentVoice}</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </Group>

      <Group label={t.languageLevel} last>
        <Select value={settings.language} onValueChange={(v) => orch.setLanguage(v as Language)}>
          <SelectTrigger className="w-[118px]" aria-label={t.teachingLanguage}>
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
          <SelectTrigger className="w-[132px]" aria-label={t.difficulty}>
            <Signal className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="beginner">{t.level.beginner}</SelectItem>
            <SelectItem value="intermediate">{t.level.intermediate}</SelectItem>
            <SelectItem value="advanced">{t.level.advanced}</SelectItem>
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
