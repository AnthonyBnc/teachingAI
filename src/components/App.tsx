"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, Clock, Cpu, Crown, GraduationCap, Info, MessageCircle, PlayCircle, Sparkles, Volume2, VolumeX } from "lucide-react";
import type { Plan, UiLanguage } from "@/lib/types";
import type { AiEngine } from "@/lib/orchestrator/lesson";
import { Select, SelectContent, SelectItem, SelectTrigger } from "./ui/select";
import { cn, formatClock } from "@/lib/utils";
import { LessonProvider, useLesson, useOrchestrator, useT } from "./lesson-context";
import { ChatStage } from "./ChatStage";
import { MaterialsSidebar } from "./MaterialsSidebar";
import { PresentationViewer } from "./PresentationViewer";
import { InstructorPanel, STATUS_META } from "./InstructorPanel";
import { ControlBar } from "./ControlBar";
import { Button } from "./ui/button";
import { Tip, TooltipProvider } from "./ui/tooltip";

export function App() {
  return (
    <LessonProvider>
      <TooltipProvider>
        <Shell />
      </TooltipProvider>
    </LessonProvider>
  );
}

function Shell() {
  useShortcuts();
  const s = useLesson();
  const t = useT();
  useEffect(() => {
    document.documentElement.lang = s.settings.uiLanguage;
    document.title = t.appName;
  }, [s.settings.uiLanguage, t.appName]);
  return (
    <div className="flex h-screen min-h-[640px] flex-col gap-3 p-3" data-plan={s.plan}>
      <Header />
      {s.plan === "standard" ? (
        <ChatStage />
      ) : (
        <>
          <main className="grid min-h-0 flex-1 gap-3" style={{ gridTemplateColumns: "minmax(240px, 272px) minmax(0, 1fr) minmax(320px, 372px)" }}>
            <MaterialsSidebar />
            <PresentationViewer />
            <InstructorPanel />
          </main>
          <ControlBar />
        </>
      )}
    </div>
  );
}

function Header() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const pro = s.plan === "pro";
  const title = s.deck.slides[0];
  const meta = STATUS_META[s.status];
  const ready = s.textbook.status === "ready" && s.deck.status === "ready";

  return (
    <header className="flex h-12 shrink-0 items-center gap-4 px-1">
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-[0_6px_20px_-6px_rgba(99,102,241,0.8)]">
          <GraduationCap className="h-4.5 w-4.5 text-white" />
        </div>
        <div className="leading-tight">
          <div className="text-[14px] font-semibold tracking-tight text-white">{t.appName}</div>
          <div className="text-[10.5px] text-slate-500">{t.tagline}</div>
        </div>
      </div>
      <PlanSwitch />
      <div className="h-7 w-px bg-white/[0.08]" />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[13px] font-medium text-slate-200">{title ? title.title : t.loadingLesson}</div>
        <div className="truncate text-[10.5px] text-slate-500">{s.textbook.pages[0]?.heading ?? s.textbook.fileName}</div>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <div className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1", meta.pill)} data-testid="status-pill">
          <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
          {pro ? t.status[s.status] : s.narration.state === "playing" ? t.chatStatus.teaching : t.chatStatus[s.status]}
        </div>
        {pro && (
          <div className="flex items-center gap-1.5 rounded-full bg-white/[0.04] px-2.5 py-1 text-[11px] tabular-nums text-slate-400 ring-1 ring-white/[0.06]">
            <Clock className="h-3 w-3" />
            {s.startedAt ? formatClock(now - s.startedAt) : "00:00"}
          </div>
        )}
        <AiEngineBadge />
        <Tip side="bottom" content={s.engine === "browser" ? t.browserTtsHint : t.silentHint}>
          <div className="flex cursor-help items-center gap-1.5 rounded-full bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-400 ring-1 ring-white/[0.06]">
            {s.engine === "browser" ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
            {s.engine === "browser" ? t.browserTts : t.silentNarration}
          </div>
        </Tip>
        {pro && (
          <Tip side="bottom" content={t.guidedDemoHint}>
            <Button size="sm" variant="secondary" onClick={() => orch.runGuidedDemo()} disabled={!ready || s.demo.active} className="h-8">
              <PlayCircle className="!h-3.5 !w-3.5 text-indigo-300" />
              {s.demo.active ? s.demo.step || t.demoRunning : t.guidedDemo}
            </Button>
          </Tip>
        )}
        <LanguageToggle />
      </div>
    </header>
  );
}

function PlanSwitch() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const plans: { id: Plan; label: string; hint: string; icon: React.ReactNode }[] = [
    { id: "standard", label: t.planStandard, hint: t.planStandardHint, icon: <MessageCircle className="h-3.5 w-3.5" /> },
    { id: "pro", label: t.planPro, hint: t.planProHint, icon: <Crown className="h-3.5 w-3.5" /> },
  ];
  return (
    <div className="flex items-center rounded-full bg-white/[0.04] p-0.5 ring-1 ring-white/[0.08]" role="radiogroup" aria-label={t.planLabel}>
      {plans.map((p) => (
        <Tip key={p.id} side="bottom" content={p.hint}>
          <button
            role="radio"
            aria-checked={s.plan === p.id}
            onClick={() => orch.setPlan(p.id)}
            className={cn(
              "flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition-colors",
              s.plan === p.id
                ? p.id === "pro"
                  ? "bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950"
                  : "bg-gradient-to-b from-teal-400 to-teal-600 text-white"
                : "text-slate-400 hover:text-slate-200",
            )}
          >
            {p.icon}
            {p.label}
          </button>
        </Tip>
      ))}
    </div>
  );
}

function LanguageToggle() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const langs: UiLanguage[] = ["vi", "en"];
  return (
    <div className="flex items-center rounded-full bg-white/[0.04] p-0.5 ring-1 ring-white/[0.08]" role="radiogroup" aria-label={t.uiLanguage}>
      {langs.map((l) => (
        <button
          key={l}
          role="radio"
          aria-checked={s.settings.uiLanguage === l}
          onClick={() => orch.setUiLanguage(l)}
          className={cn(
            "cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase",
            s.settings.uiLanguage === l ? "bg-indigo-500 text-white" : "text-slate-400 hover:text-slate-200",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function useShortcuts() {
  const orch = useOrchestrator();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      // Leave keys alone while typing or operating a control (Space would also click a focused button).
      if (t.closest("input, textarea, [role=slider], [role=combobox], [role=listbox], button")) return;
      const s = orch.getState();
      if (s.plan !== "pro") return;
      if (e.key === " ") {
        e.preventDefault();
        if (s.paused || s.resumeCountdown !== null) orch.resume();
        else if (s.running || s.narration.state === "playing") orch.pause();
        else orch.startLesson();
      } else if (e.key === "ArrowRight") orch.next();
      else if (e.key === "ArrowLeft") orch.prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [orch]);
}

function AiEngineBadge() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const { model } = s;
  const gemini = model.engine === "gemini";
  const canGemini = !!model.gemini?.configured;
  const explain = (
    <div className="space-y-1.5">
      <div className="font-semibold text-slate-100">{gemini ? t.engine.instructorGemini(model.label) : t.engine.instructorSimulated}</div>
      <p>{gemini ? t.engine.geminiExplain : t.engine.simulatedExplain}</p>
      <p>{t.engine.fallbackNote}</p>
      {!canGemini && <p className="text-amber-200/90">{t.engine.geminiOff}</p>}
      {model.lastError && <p className="text-rose-300">{t.engine.lastError(model.lastError)}</p>}
    </div>
  );
  const pill = cn(
    "flex h-[26px] items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium ring-1",
    gemini ? "bg-indigo-400/[0.1] text-indigo-100 ring-indigo-400/30" : "bg-amber-400/[0.08] text-amber-200/90 ring-amber-400/20",
  );
  const content = (
    <>
      {model.lastError && gemini ? <AlertTriangle className="h-3 w-3 text-rose-300" /> : gemini ? <Sparkles className="h-3 w-3" /> : <Cpu className="h-3 w-3" />}
      {gemini ? t.engine.badgeGemini(model.label) : t.engine.badgeSimulated}
    </>
  );
  if (!canGemini) {
    return (
      <Tip side="bottom" className="max-w-sm" content={explain}>
        <div className={cn(pill, "cursor-help")}>
          {content}
          <Info className="h-3 w-3 opacity-60" />
        </div>
      </Tip>
    );
  }
  return (
    <Select value={model.engine} onValueChange={(v) => orch.setAiEngine(v as AiEngine)}>
      <Tip side="bottom" className="max-w-sm" content={explain}>
        <SelectTrigger className={cn(pill, "w-auto border-0 hover:brightness-125")} aria-label={t.engine.aria}>
          {content}
        </SelectTrigger>
      </Tip>
      <SelectContent className="w-[260px]">
        <SelectItem value="gemini">{model.gemini?.model ? `Gemini (${model.gemini.model})` : "Gemini"}</SelectItem>
        <SelectItem value="simulated">{t.engine.optionSimulated}</SelectItem>
      </SelectContent>
    </Select>
  );
}
