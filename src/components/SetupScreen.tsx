"use client";
// The setup screen, modelled on PowerPoint's normal view: slide thumbnails on the left, the selected
// slide and its speaker notes in the middle, and the settings pane on the right. "Present" starts the
// slide show: on the projector (second screen) while this device becomes the coordinator's console,
// or on this screen when there is no second one.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Crown, Languages, MessageCircle, Info, Mic2, MonitorPlay, Play, Signal, Sparkles, StickyNote } from "lucide-react";
import type { Difficulty, Language, Plan } from "@/lib/types";
import { LANGUAGE_LABELS } from "@/lib/ai/phrases";
import { VoicePicker } from "./VoicePicker";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator, useT } from "./lesson-context";
import { SlideCanvas } from "./SlideCanvas";
import { MaterialsPanel } from "./MaterialsSidebar";
import { AiEngineBadge } from "./AppControls";
import { SectionLabel } from "./common";
import { FxaShell } from "./fx/FxaShell";
import { LessonPicker, usePrepared } from "./LessonPicker";
import { Surface } from "./ui/surface";
import { Slider } from "./ui/slider";
import { Tip } from "./ui/tooltip";
import { hasSecondScreen } from "@/lib/projector";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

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
  const prepared = usePrepared();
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
    <Surface value="fxa-light">
      <FxaShell bare at="/?plan=pro">
        <div className="fxa-light flex min-h-[100dvh] flex-col gap-3 p-3 sm:px-[clamp(16px,2vw,30px)] sm:py-4 lg:h-screen lg:min-h-[640px]" data-plan={s.plan} data-screen="setup">
          <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="min-w-0 max-w-full">
              <h1 className="flex min-w-0 items-center gap-1 text-[15px]">
                {prepared.current ? (
                  <Link href={prepared.current.href} className="shrink-0 font-medium text-[#3f5b55] hover:underline">
                    {t.setup.prep}
                  </Link>
                ) : (
                  <span className="shrink-0 font-medium text-[#3f5b55]">{t.setup.section}</span>
                )}
                <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
                <span className="shrink-0 font-semibold">{t.setup.title}</span>
                <span className="truncate text-[var(--mut)]">· {prepared.current?.lesson.data.title ?? slides[0]?.title ?? t.loadingLesson}</span>
              </h1>
              <p className="hidden truncate text-[13px] text-[var(--mut)] sm:block">{t.setup.subtitle}</p>
            </div>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              <div className="hidden items-center gap-1.5 md:flex">
                <Tip side="bottom" className="max-w-xs" content={t.present.monitorHint(second)}>
                  <span className="flex cursor-help items-center gap-1 text-[var(--mut)]" data-testid="monitor-hint">
                    <MonitorPlay className="h-5 w-5" />
                    <Info className="h-3.5 w-3.5" />
                  </span>
                </Tip>
                <Select value={monitor} onValueChange={(v) => onMonitor(v as Monitor)}>
                  <SelectTrigger className="w-[220px]" aria-label={t.present.monitor}>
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
                <button type="button" onClick={() => onPresent(false)} disabled={!ready} title="Shift+F5" className="fx-btn ghost !hidden whitespace-nowrap !px-4 sm:!inline-flex">
                  {t.setup.presentFromCurrent(s.slideIndex + 1)}
                </button>
              )}
              <button type="button" onClick={() => onPresent(true)} disabled={!ready} className="fx-btn whitespace-nowrap !px-4" data-testid="start-class">
                <Play className="h-4 w-4" /> {pro ? t.setup.presentFromStart : t.setup.startChat}
                <kbd className="hidden rounded bg-[#ffffff33] px-1.5 text-[11px] font-medium lg:inline">{t.setup.startHint}</kbd>
              </button>
            </div>
          </header>

          {/* Wide screens: slide rail, preview and settings side by side. Phones and tablets: the preview,
              then the settings, then the slides. */}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(150px,208px)_minmax(0,1fr)_minmax(300px,372px)]">
            <SlideRail />
            <SlidePreview />
            <SettingsPane
              top={
                <>
                  <LessonPicker {...prepared} />
                  <PlanCards />
                </>
              }
            />
          </div>
          {notice && (
            <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-6" role="alert">
              <div className="max-w-xl rounded-xl bg-[#a3271f] px-4 py-2.5 text-[14px] text-[#fff] shadow-xl">{notice}</div>
            </div>
          )}
        </div>
      </FxaShell>
    </Surface>
  );
}

/** The settings: the lesson and plan (`top`, setup only), materials, AI and voice. Also shown beside the presenter view. */
export function SettingsPane({ top, className }: { top?: React.ReactNode; className?: string }) {
  const t = useT();
  return (
    <aside className={cn("panel scroll-thin flex min-h-0 flex-col gap-1 overflow-y-auto", className)} aria-label={t.settings}>
      {top}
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
      <SectionLabel right={<span className="text-[13px] tabular-nums text-[var(--mut)]">{slides.length || "–"}</span>}>{t.setup.slides}</SectionLabel>
      <ol className="scroll-thin mt-2 min-h-0 flex-1 space-y-2.5 overflow-y-auto p-1.5 pl-0">
        {slides.map((sl) => {
          const active = sl.index === s.slideIndex;
          const done = s.completedSlides.includes(sl.index);
          return (
            <li key={sl.index} className="flex items-start gap-2">
              <span className={cn("w-4 shrink-0 pt-0.5 text-right text-[13px] tabular-nums", active ? "font-semibold text-[var(--tl)]" : "text-[var(--mut)]")}>{sl.index + 1}</span>
              <button
                onClick={() => orch.goToSlide(sl.index)}
                aria-label={t.setup.selectSlide(sl.index + 1)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "relative min-w-0 flex-1 cursor-pointer overflow-hidden rounded-lg ring-1 transition-all",
                  active ? "ring-2 ring-[var(--tl)] shadow-[0_0_0_4px_#456d6526]" : "ring-[var(--line)] hover:ring-[#9fbdb4]",
                )}
              >
                <SlideCanvas slide={sl} total={slides.length} footer="" thumbnail />
                {done && (
                  <span className="absolute right-1 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--tl)] text-[#fff]">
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
      <div className="flex min-h-0 flex-1 items-center justify-center bg-[#f5faf8] p-3 sm:p-6">
        <div className="w-full" style={{ maxWidth: "min(100%, calc((100vh - 300px) * 16 / 9))" }}>
          {slide ? (
            <div className="overflow-hidden rounded-xl shadow-[0_4px_18px_#1f2a441f] ring-1 ring-[var(--line)]" data-testid="setup-slide">
              <SlideCanvas slide={slide} total={slides.length} footer={footer} />
            </div>
          ) : (
            <div className="flex aspect-video items-center justify-center rounded-md border border-dashed border-[var(--line)] text-sm text-[var(--mut)]">
              {s.deck.status === "error" ? s.deck.error : t.loadingPresentation}
            </div>
          )}
        </div>
      </div>
      <div className="shrink-0 border-t border-[var(--line)] p-4">
        <SectionLabel icon={<StickyNote className="h-3 w-3" />}>{t.setup.notes}</SectionLabel>
        <p className="scroll-thin mt-1.5 max-h-24 overflow-y-auto text-[14px] leading-relaxed">
          {s.deck.derived ? t.setup.chalkboardNote : slide?.notes || <span className="text-[var(--mut)]">{t.setup.noNotes}</span>}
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
                "flex cursor-pointer flex-col items-stretch justify-start rounded-xl border-2 p-3 text-left transition-colors",
                on ? "border-[var(--tl)] bg-[#f5faf8]" : "border-[var(--line)] bg-[#fff] hover:border-[#cfe0da]",
              )}
            >
              <div className={cn("flex items-center gap-1.5 text-[15px] font-semibold", on && "text-[var(--tl)]")}>
                {p.icon} {p.label}
                {on && <Check className="ml-auto h-3.5 w-3.5" />}
              </div>
              <p className="mt-1 text-[13px] leading-snug text-[var(--mut)]">{p.body}</p>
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
        <p className="ui-note text-[10.5px] leading-relaxed text-slate-500">{gemini ? t.engine.geminiExplain : t.engine.simulatedExplain}</p>
        {!model.gemini?.configured && <p className="ui-note text-[10.5px] leading-relaxed text-amber-200/80">{t.engine.geminiOff}</p>}
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t.teachingLanguage}>
          <Select value={settings.language} onValueChange={(v) => orch.setLanguage(v as Language)}>
            <SelectTrigger className="w-full" aria-label={t.teachingLanguage}>
              <Languages className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {/* Vietnamese isn't offered; only a lesson whose script is in Vietnamese opens in it. */}
              {(Object.keys(LANGUAGE_LABELS) as Language[]).filter((l) => l !== "vi" || settings.language === "vi").map((l) => (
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
  return (
    <div className="space-y-2.5 p-3">
      <SectionLabel icon={<Mic2 className="h-3 w-3" />}>{t.setup.voice}</SectionLabel>
      <Field label={t.voice}>
        <VoicePicker variant="field" />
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
      <div className="ui-note text-[11px] text-slate-400">{label}</div>
      {children}
    </div>
  );
}
