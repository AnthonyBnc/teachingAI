"use client";
// Two screens, as in PowerPoint: "Setup" (like the normal editing view: plan, materials, slides and
// AI settings) and the class screen (like Slide Show: the student talks with the AI). Esc goes back
// to setup; F5 starts presenting from setup.
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, Clock, GraduationCap, PlayCircle, Volume2, VolumeX } from "lucide-react";
import { cn, formatClock } from "@/lib/utils";
import { LessonProvider, useLesson, useOrchestrator, useT } from "./lesson-context";
import { ChatStage } from "./ChatStage";
import { PresentationViewer } from "./PresentationViewer";
import { InstructorPanel, STATUS_META } from "./InstructorPanel";
import { ControlBar } from "./ControlBar";
import { SetupScreen } from "./SetupScreen";
import { AiEngineBadge, LanguageToggle } from "./AppControls";
import { Button } from "./ui/button";
import { Tip, TooltipProvider } from "./ui/tooltip";

export type Screen = "setup" | "class";

export function App() {
  return (
    <LessonProvider>
      <TooltipProvider>
        <Shell />
      </TooltipProvider>
    </LessonProvider>
  );
}

/** The screen from the URL (?screen=class), so a reload or a shared link opens the same screen. */
function screenFromUrl(): Screen {
  if (typeof window === "undefined") return "setup";
  return new URLSearchParams(window.location.search).get("screen") === "class" ? "class" : "setup";
}

function useScreen() {
  const [screen, setScreenState] = useState<Screen>("setup");
  useEffect(() => {
    setScreenState(screenFromUrl());
    const onPop = () => setScreenState(screenFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const setScreen = useCallback((next: Screen) => {
    setScreenState(next);
    const url = new URL(window.location.href);
    if (next === "class") url.searchParams.set("screen", "class");
    else url.searchParams.delete("screen");
    // Entering the class adds a history entry, so the browser's Back button returns to setup.
    if (next === "class") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }, []);
  return [screen, setScreen] as const;
}

function Shell() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const [screen, setScreen] = useScreen();
  useEffect(() => {
    document.documentElement.lang = s.settings.uiLanguage;
    document.title = `${screen === "setup" ? t.setup.title : s.plan === "pro" ? t.tabClassroom : t.history} · ${t.appName}`;
  }, [s.settings.uiLanguage, t, screen, s.plan]);

  const leaveClass = useCallback(() => {
    const st = orch.getState();
    // Like ending a slide show: the lesson pauses where it is; the cat stops talking.
    if (st.plan === "pro") {
      if (st.running || st.narration.state === "playing") orch.pause();
    } else if (st.narration.state || st.answering) orch.stop(false);
    if (st.listening.active) orch.cancelListening();
    setScreen("setup");
  }, [orch, setScreen]);

  useShortcuts(screen, leaveClass);

  if (screen === "setup") return <SetupScreen onStart={() => setScreen("class")} />;
  return (
    <div className="flex h-screen min-h-[640px] flex-col gap-3 p-3" data-plan={s.plan} data-screen="class">
      <ClassHeader onBack={leaveClass} />
      {s.plan === "standard" ? (
        <ChatStage />
      ) : (
        <>
          <main className="grid min-h-0 flex-1 gap-3" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(320px, 380px)" }}>
            <PresentationViewer />
            <InstructorPanel />
          </main>
          <ControlBar />
        </>
      )}
    </div>
  );
}

function ClassHeader({ onBack }: { onBack: () => void }) {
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
      <Tip side="bottom" content={t.setup.backTip}>
        <Button size="sm" variant="secondary" onClick={onBack} className="h-8" data-testid="back-to-setup">
          <ChevronLeft className="!h-3.5 !w-3.5" /> {t.setup.back}
        </Button>
      </Tip>
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-[0_6px_20px_-6px_rgba(99,102,241,0.8)]">
          <GraduationCap className="h-4.5 w-4.5 text-white" />
        </div>
        <div className="leading-tight">
          <div className="text-[14px] font-semibold tracking-tight text-white">{t.appName}</div>
          <div className="text-[10.5px] text-slate-500">{pro ? t.planPro : t.planStandard}</div>
        </div>
      </div>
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

function useShortcuts(screen: Screen, leaveClass: () => void) {
  const orch = useOrchestrator();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (screen === "class" && e.key === "Escape") {
        // Esc first closes an open menu or cancels a voice question; only then leaves the class.
        if (t.closest("[role=listbox], [role=menu], [role=dialog]") || orch.getState().listening.active) return;
        e.preventDefault();
        leaveClass();
        return;
      }
      if (screen !== "class") return;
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
  }, [orch, screen, leaveClass]);
}
