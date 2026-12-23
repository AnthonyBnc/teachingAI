"use client";
// The setup screen, modelled on PowerPoint's normal view: slide thumbnails on the left, the selected
// slide and its speaker notes in the middle, and the settings pane on the right. "Present" starts the
// slide show: on the projector (second screen) while this device becomes the coordinator's console,
// or on this screen when there is no second one.
import { useEffect, useState } from "react";
import { Check, Crown, GraduationCap, Languages, MessageCircle, Info, Mic2, MonitorPlay, Play, Signal, SlidersHorizontal, Sparkles, StickyNote } from "lucide-react";
import type { Difficulty, Language, Plan } from "@/lib/types";
import { LANGUAGE_LABELS } from "@/lib/ai/phrases";
import { SIMULATED_VOICE } from "@/lib/orchestrator/state";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator, useT } from "./lesson-context";
import { SlideCanvas } from "./SlideCanvas";
import { MaterialsPanel } from "./MaterialsSidebar";
import { AiEngineBadge, LanguageToggle } from "./AppControls";
import { SectionLabel } from "./common";
import { Button } from "./ui/button";
import { Slider } from "./ui/slider";
import { Tip } from "./ui/tooltip";
import { hasSecondScreen } from "@/lib/projector";
import { Select, SelectContent, SelectGroup, SelectGroupLabel, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export type Monitor = "auto" | "window" | "this";

export function SetupScreen({
  onPresent,
  monitor,
  onMonitor,
  notice,
}: {
  /** Starts the slide show (Pro: from slide 1, or from the selected slide). */
  onPresent: (fromStart: boolean) => void;
  monitor: Monitor;
  onMonitor: (m: Monitor) => void;
  notice: string | null;
}) {
  const s = useLesson();
  const t = useT();
  const pro = s.plan === "pro";
  const ready = s.textbook.status === "ready" && s.deck.status === "ready";
  const slides = s.deck.slides;
  const [second, setSecond] = useState(false);
  useEffect(() => setSecond(hasSecondScreen()), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // F5 / Shift+F5, as in PowerPoint.
      if (e.key !== "F5") return;
      e.preventDefault();
      if (ready) onPresent(!e.shiftKey);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="flex min-h-[100dvh] flex-col gap-2 p-2 sm:gap-3 sm:p-3 lg:h-screen lg:min-h-[640px]" data-plan={s.plan} data-screen="setup">
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 px-1 sm:gap-4 lg:h-12 lg:flex-nowrap">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-[0_6px_20px_-6px_rgba(99,102,241,0.8)]">
            <GraduationCap className="h-4.5 w-4.5 text-white" />
          </div>
          <div className="leading-tight">
            <div className="text-[14px] font-semibold tracking-tight text-white">{t.appName}</div>
            <div className="hidden text-[10.5px] text-slate-500 sm:block">{t.tagline}</div>
          </div>
        </div>
        <div className="hidden h-7 w-px bg-white/[0.08] lg:block" />
        <div className="hidden min-w-0 leading-tight lg:block">
          <div className="flex items-center gap-2 text-[13px] font-medium text-slate-200">
            <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" /> {t.setup.title}
            <span className="truncate text-slate-500">· {slides[0]?.title ?? t.loadingLesson}</span>
          </div>
          <div className="truncate text-[10.5px] text-slate-500">{t.setup.subtitle}</div>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <LanguageToggle />
          <div className="hidden items-center gap-1.5 md:flex">
            <Tip side="bottom" className="max-w-xs" content={t.present.monitorHint(second)}>
              <span className="flex cursor-help items-center gap-1 text-slate-500" data-testid="monitor-hint">
                <MonitorPlay className="h-4 w-4" />
                <Info className="h-3 w-3" />
              </span>
            </Tip>
              <Select value={monitor} onValueChange={(v) => onMonitor(v as Monitor)}>
                <SelectTrigger className="w-[190px]" aria-label={t.present.monitor}>
                  <span className="text-slate-500">{t.present.monitor}:</span>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">{t.present.monitorAuto}</SelectItem>
                  <SelectItem value="window">{t.present.monitorWindow}</SelectItem>
                  <SelectItem value="this">{t.present.monitorThis}</SelectItem>
                </SelectContent>
              </Select>
          </div>
          {pro && (
            <Button variant="secondary" onClick={() => onPresent(false)} disabled={!ready} title="Shift+F5" className="hidden sm:inline-flex">
              {t.setup.presentFromCurrent(s.slideIndex + 1)}
            </Button>
          )}
          <Button variant="primary" onClick={() => onPresent(true)} disabled={!ready} className="px-4" data-testid="start-class">
            <Play /> {pro ? t.setup.presentFromStart : t.setup.startChat}
            <kbd className="ml-1 hidden rounded bg-white/15 px-1 text-[10px] font-medium lg:inline">{t.setup.startHint}</kbd>
          </Button>
        </div>
      </header>

      {/* Wide screens: slide rail, preview and settings side by side. Phones and tablets: the preview,
          then the settings, then the slides. */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-2 sm:gap-3 lg:grid-cols-[minmax(168px,208px)_minmax(0,1fr)_minmax(320px,360px)]">
        <SlideRail />
        <SlidePreview />
        <SettingsPane withPlan />
      </main>
      {notice && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-6" role="alert">
          <div className="max-w-xl rounded-xl bg-rose-500/90 px-4 py-2 text-[13px] text-white shadow-xl">{notice}</div>
        </div>
      )}
    </div>
  );
}

/** The settings: plan (setup only), materials, AI and voice. Also shown beside the presenter view. */
export function SettingsPane({ withPlan = false, className }: { withPlan?: boolean; className?: string }) {
  const t = useT();
  return (
    <aside className={cn("panel scroll-thin flex min-h-0 flex-col gap-1 overflow-y-auto", className)} aria-label={t.settings}>
      {withPlan && <PlanCards />}
      <MaterialsPanel />
      <AiSettings />
      <VoiceSettings />
    </aside>
  );
}

/** PowerPoint's slide pane: numbered thumbnails, the selected one outlined, taught ones ticked. */
function SlideRail() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const slides = s.deck.slides;
  return (
    <nav className="panel flex min-h-0 flex-col p-3 max-lg:order-last max-lg:max-h-[50svh]" aria-label={t.setup.slides}>
      <SectionLabel right={<span className="text-[11px] tabular-nums text-slate-400">{slides.length || "–"}</span>}>{t.setup.slides}</SectionLabel>
      <ol className="scroll-thin mt-2 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {slides.map((sl) => {
          const active = sl.index === s.slideIndex;
          const done = s.completedSlides.includes(sl.index);
          return (
            <li key={sl.index} className="flex items-start gap-2">
              <span className={cn("w-4 shrink-0 pt-0.5 text-right text-[11px] tabular-nums", active ? "font-semibold text-indigo-200" : "text-slate-500")}>{sl.index + 1}</span>
              <button
                onClick={() => orch.goToSlide(sl.index)}
                aria-label={t.setup.selectSlide(sl.index + 1)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "relative min-w-0 flex-1 cursor-pointer overflow-hidden rounded-[4px] ring-1 transition-all",
                  active ? "ring-2 ring-indigo-400 shadow-[0_0_0_4px_rgba(99,102,241,0.15)]" : "opacity-75 ring-white/10 hover:opacity-100",
                )}
              >
                <SlideCanvas slide={sl} total={slides.length} footer="" thumbnail />
                {done && (
                  <span className="absolute right-1 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** The selected slide, large, with its speaker notes underneath. */
function SlidePreview() {
  const s = useLesson();
  const t = useT();
  const slides = s.deck.slides;
  const slide = slides[s.slideIndex];
  const footer = slides[0] ? `${slides[0].title}${slides[0].bullets[1] ? ` · ${slides[0].bullets[1]}` : ""}` : s.deck.fileName;
  return (
    <section className="panel flex min-h-0 flex-col overflow-hidden max-lg:order-first">
      <div className="flex min-h-0 flex-1 items-center justify-center bg-[#0b0f17]/60 p-3 sm:p-6">
        <div className="w-full" style={{ maxWidth: "min(100%, calc((100vh - 300px) * 16 / 9))" }}>
          {slide ? (
            <div className="overflow-hidden rounded-md shadow-[0_20px_50px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/10" data-testid="setup-slide">
              <SlideCanvas slide={slide} total={slides.length} footer={footer} />
            </div>
          ) : (
            <div className="flex aspect-video items-center justify-center rounded-md border border-dashed border-white/10 text-sm text-slate-500">
              {s.deck.status === "error" ? s.deck.error : t.loadingPresentation}
            </div>
          )}
        </div>
      </div>
      <div className="shrink-0 border-t border-white/[0.06] p-3">
        <SectionLabel icon={<StickyNote className="h-3 w-3" />}>{t.setup.notes}</SectionLabel>
        <p className="scroll-thin mt-1.5 max-h-24 overflow-y-auto text-[12.5px] leading-relaxed text-slate-300">
          {s.deck.derived ? t.setup.chalkboardNote : slide?.notes || <span className="text-slate-500">{t.setup.noNotes}</span>}
        </p>
      </div>
    </section>
  );
}

function PlanCards() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const plans: { id: Plan; label: string; body: string; icon: React.ReactNode }[] = [
    { id: "standard", label: t.planStandard, body: t.setup.planStandardBody, icon: <MessageCircle className="h-4 w-4" /> },
    { id: "pro", label: t.planPro, body: t.setup.planProBody, icon: <Crown className="h-4 w-4" /> },
  ];
  return (
    <div className="p-3">
      <SectionLabel>{t.setup.plan}</SectionLabel>
      <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label={t.planLabel}>
        {plans.map((p) => {
          const on = s.plan === p.id;
          return (
            <button
              key={p.id}
              role="radio"
              aria-checked={on}
              aria-label={p.label}
              onClick={() => orch.setPlan(p.id, false)}
              className={cn(
                "cursor-pointer rounded-xl border p-2.5 text-left transition-colors",
                on
                  ? p.id === "pro"
                    ? "border-amber-400/50 bg-amber-400/[0.08]"
                    : "border-teal-400/50 bg-teal-400/[0.08]"
                  : "border-white/[0.06] bg-black/20 hover:border-white/15",
              )}
            >
              <div className={cn("flex items-center gap-1.5 text-[12.5px] font-semibold", on ? (p.id === "pro" ? "text-amber-200" : "text-teal-200") : "text-slate-300")}>
                {p.icon} {p.label}
                {on && <Check className="ml-auto h-3.5 w-3.5" />}
              </div>
              <p className="mt-1 text-[10.5px] leading-snug text-slate-400">{p.body}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AiSettings() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const { settings, model } = s;
  const gemini = model.engine === "gemini";
  return (
    <div className="space-y-2.5 p-3">
      <SectionLabel icon={<Sparkles className="h-3 w-3" />}>{t.setup.ai}</SectionLabel>
      <Field label={t.setup.aiModel}>
        <div className="flex">
          <AiEngineBadge />
        </div>
        <p className="text-[10.5px] leading-relaxed text-slate-500">{gemini ? t.engine.geminiExplain : t.engine.simulatedExplain}</p>
        {!model.gemini?.configured && <p className="text-[10.5px] leading-relaxed text-amber-200/80">{t.engine.geminiOff}</p>}
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t.teachingLanguage}>
          <Select value={settings.language} onValueChange={(v) => orch.setLanguage(v as Language)}>
            <SelectTrigger className="w-full" aria-label={t.teachingLanguage}>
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
        </Field>
        <Field label={t.difficulty}>
          <Select value={settings.difficulty} onValueChange={(v) => orch.setDifficulty(v as Difficulty)}>
            <SelectTrigger className="w-full" aria-label={t.difficulty}>
              <Signal className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="beginner">{t.level.beginner}</SelectItem>
              <SelectItem value="intermediate">{t.level.intermediate}</SelectItem>
              <SelectItem value="advanced">{t.level.advanced}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
    </div>
  );
}

function VoiceSettings() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const { settings } = s;
  const prefix = LANGUAGE_LABELS[settings.language].bcp47;
  const serverVoices = s.voices.filter((v) => v.server);
  const browserVoices = s.voices.filter((v) => !v.server);
  const voicesForLang = browserVoices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
  const otherVoices = browserVoices.filter((v) => !voicesForLang.includes(v));
  const onServer = s.engine === "server";
  return (
    <div className="space-y-2.5 p-3">
      <SectionLabel icon={<Mic2 className="h-3 w-3" />}>{t.setup.voice}</SectionLabel>
      <Field label={t.voice}>
        <Select value={settings.voiceURI ?? SIMULATED_VOICE} onValueChange={(v) => orch.setVoice(v)}>
          <SelectTrigger className="w-full" aria-label={t.voice}>
            <Mic2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <SelectValue placeholder={t.voice} />
          </SelectTrigger>
          <SelectContent className="w-[300px]">
            {serverVoices.length > 0 && (
              <SelectGroup>
                <SelectGroupLabel>{t.serverVoices}</SelectGroupLabel>
                {serverVoices.map((v) => (
                  <SelectItem key={v.uri} value={v.uri}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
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
        {s.tts.configured && !s.tts.online && s.tts.error && (
          <p data-testid="tts-status" className="text-[10.5px] leading-relaxed text-amber-200/80">
            {t.ttsOffline(s.tts.error)}
          </p>
        )}
        {s.tts.online && s.tts.error && !onServer && (
          <p data-testid="tts-status" className="text-[10.5px] leading-relaxed text-amber-200/80">
            {t.ttsFailedNote(s.tts.error)}
          </p>
        )}
        {onServer && settings.language !== "vi" && <p className="text-[10.5px] leading-relaxed text-amber-200/80">{t.ttsViOnly}</p>}
      </Field>
      <Field label={t.speed(settings.rate.toFixed(2).replace(/0$/, ""))}>
        <Slider min={0.5} max={2} step={0.05} value={[settings.rate]} onValueChange={([v]) => orch.setRate(v)} aria-label={t.speakingSpeed} />
      </Field>
      <Field label={t.volume(Math.round(settings.volume * 100))}>
        <Slider min={0} max={1} step={0.01} value={[settings.volume]} onValueChange={([v]) => orch.setVolume(v)} aria-label={t.volumeAria} />
      </Field>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] text-slate-400">{label}</div>
      {children}
    </div>
  );
}
