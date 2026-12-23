"use client";
// Like PowerPoint: the setup screen (normal view) on the teacher's device, and a slide show the
// class sees. With a second screen (a projector), "Present" opens the slide show there, and the
// teacher's device becomes the presenter console: lesson controls, questions and settings. With one
// screen, the slide show fills this screen and Esc ends it. F5 presents from setup.
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, Clock, GraduationCap, PlayCircle, Settings2, Square, Volume2, VolumeX } from "lucide-react";
import { cn, formatClock } from "@/lib/utils";
import { LessonProvider, useLesson, useOrchestrator, useT } from "./lesson-context";
import { ChatConversation, ChatStage } from "./ChatStage";
import { PresentationViewer } from "./PresentationViewer";
import { InstructorPanel, STATUS_META } from "./InstructorPanel";
import { ControlBar } from "./ControlBar";
import { SettingsPane, SetupScreen, type Monitor } from "./SetupScreen";
import { openProjectorWindow, hasSecondScreen, ProjectorHost } from "@/lib/projector";
import { prefetchTeacherModel } from "@/lib/teacher-model";
import { prefetchCatModel } from "@/lib/cat-model";
import { AiEngineBadge, LanguageToggle } from "./AppControls";
import { Button } from "./ui/button";
import { Tip, TooltipProvider } from "./ui/tooltip";

/** setup; class: the slide show on this screen; presenter: the console while the projector shows the slide show. */
export type Screen = "setup" | "class" | "presenter";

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

const MONITOR_KEY = "ai-teacher-monitor";

function Shell() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const [screen, setScreen] = useScreen();
  const [monitor, setMonitorState] = useState<Monitor>("auto");
  const [placed, setPlaced] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const host = useRef<ProjectorHost | null>(null);
  const fullscreenShow = useRef(false);

  useEffect(() => {
    const m = window.localStorage.getItem(MONITOR_KEY);
    if (m === "auto" || m === "window" || m === "this") setMonitorState(m);
  }, []);
  const setMonitor = (m: Monitor) => {
    setMonitorState(m);
    try {
      window.localStorage.setItem(MONITOR_KEY, m);
    } catch {
      // Storage disabled: the choice just isn't remembered.
    }
  };
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(id);
  }, [notice]);

  // Pro: once the lesson materials are in, download the teacher model and the 3D code in the
  // background, so the classroom is ready (or nearly) by the time the slide show starts.
  const materialsReady = s.textbook.status === "ready" && s.deck.status === "ready";
  useEffect(() => {
    if (!materialsReady) return;
    const id = setTimeout(() => {
      // Start downloading the 3D character for the chosen plan while the user is still in setup.
      if (s.plan === "pro") {
        prefetchTeacherModel();
        void import("./Classroom3D");
      } else {
        prefetchCatModel();
        void import("./Cat3D");
      }
    }, 300);
    return () => clearTimeout(id);
  }, [s.plan, materialsReady]);

  useEffect(() => {
    document.documentElement.lang = s.settings.uiLanguage;
    const name = screen === "setup" ? t.setup.title : screen === "presenter" ? t.present.presenting : t.present.projectorTitle;
    document.title = `${name} · ${t.appName}`;
  }, [s.settings.uiLanguage, t, screen]);

  /** Ends the slide show, like Esc in PowerPoint: the lesson pauses where it is; the cat stops talking. */
  const endShow = useCallback(() => {
    const st = orch.getState();
    if (st.plan === "pro") {
      if (st.running || st.narration.state === "playing") orch.pause();
    } else if (st.narration.state || st.answering) orch.stop(false);
    if (st.listening.active) orch.cancelListening();
    host.current?.dispose();
    host.current = null;
    if (fullscreenShow.current && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    fullscreenShow.current = false;
    setScreen("setup");
  }, [orch, setScreen]);

  // Closing the teacher's window also ends the slide show on the projector.
  useEffect(() => {
    const close = () => host.current?.dispose();
    window.addEventListener("pagehide", close);
    return () => window.removeEventListener("pagehide", close);
  }, []);

  // Leaving full screen (Esc) ends a slide show shown on this screen.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement && fullscreenShow.current) endShow();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [endShow]);

  /** Pro: starts teaching from slide 1 or from the selected slide; Standard: the cat says hello. */
  const startLesson = (fromStart: boolean) => {
    const st = orch.getState();
    if (st.plan !== "pro") {
      orch.openChat();
      return;
    }
    if (fromStart) {
      if (st.running) orch.stop(false);
      orch.goToSlide(0);
      orch.startLesson();
    } else if (st.running) {
      if (st.paused || st.resumeCountdown !== null) orch.resume();
    } else orch.startLesson();
  };

  const present = async (fromStart: boolean) => {
    const st = orch.getState();
    if (st.textbook.status !== "ready" || st.deck.status !== "ready") return;
    const external = monitor === "window" || (monitor === "auto" && hasSecondScreen());
    if (!external) {
      orch.setCenterTab("classroom");
      startLesson(fromStart);
      setScreen("class");
      // Full screen, as a slide show; it still works (in the window) if the browser refuses.
      const el = document.documentElement;
      if (el.requestFullscreen) {
        el.requestFullscreen()
          .then(() => (fullscreenShow.current = true))
          .catch(() => {});
      }
      return;
    }
    host.current?.dispose();
    const h = new ProjectorHost(orch, () => {
      host.current = null;
      endShow();
    });
    const opened = await openProjectorWindow(h.url);
    if (!opened) {
      h.dispose();
      setNotice(t.present.blocked);
      return;
    }
    h.attach(opened.win);
    host.current = h;
    setPlaced(opened.placed);
    // The projector shows the 3D classroom; the console shows the slide and its explanation.
    if (st.plan === "pro") orch.setCenterTab("slides");
    startLesson(fromStart);
    setScreen("presenter");
  };

  useShortcuts(screen, endShow);

  if (screen === "setup") return <SetupScreen onPresent={(f) => void present(f)} monitor={monitor} onMonitor={setMonitor} notice={notice} />;
  if (screen === "presenter") return <PresenterView placed={placed} onEnd={endShow} />;
  return (
    <div className="flex min-h-[100dvh] flex-col gap-2 p-2 sm:gap-3 sm:p-3 max-lg:overflow-x-clip lg:h-screen lg:min-h-[640px]" data-plan={s.plan} data-screen="class">
      <ClassHeader onBack={endShow} />
      {s.plan === "standard" ? (
        <ChatStage />
      ) : (
        <>
          {/* Wide screens: the classroom beside the instructor panel. Phones and tablets: stacked. */}
          <main className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(300px,58svh)_minmax(540px,82svh)] gap-2 sm:gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] lg:grid-rows-1">
            <PresentationViewer />
            <InstructorPanel />
          </main>
          <ControlBar />
        </>
      )}
    </div>
  );
}

/**
 * The teacher's console while the projector shows the slide show (PowerPoint's presenter view):
 * the lesson controls, the questions and answers, and the settings.
 */
function PresenterView({ placed, onEnd }: { placed: boolean; onEnd: () => void }) {
  const s = useLesson();
  const t = useT();
  const pro = s.plan === "pro";
  const [settings, setSettings] = useState(!pro);
  const meta = STATUS_META[s.status];
  return (
    <div className="flex h-screen min-h-[640px] flex-col gap-3 p-3" data-plan={s.plan} data-screen="presenter">
      <header className="flex h-12 shrink-0 items-center gap-4 px-1">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-3 w-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-60" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-rose-500" />
          </span>
          <div className="leading-tight">
            <div className="text-[14px] font-semibold text-white">
              {t.present.presenting} · {pro ? t.planPro : t.planStandard}
            </div>
            <div className="text-[11px] text-slate-400" data-testid="presenting-on">
              {t.present.presentingOn(placed)} {t.present.projectorShows(pro)}
            </div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1", meta.pill)} data-testid="status-pill">
            <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
            {pro ? t.status[s.status] : s.narration.state === "playing" ? t.chatStatus.teaching : t.chatStatus[s.status]}
          </div>
          <AiEngineBadge />
          {pro && (
            <Button size="sm" variant={settings ? "primary" : "secondary"} className="h-8" onClick={() => setSettings(!settings)} aria-pressed={settings}>
              <Settings2 className="!h-3.5 !w-3.5" /> {t.settings}
            </Button>
          )}
          <LanguageToggle />
          <Button size="sm" variant="danger" className="h-8" onClick={onEnd}>
            <Square className="!h-3 !w-3" /> {t.present.end}
          </Button>
        </div>
      </header>
      {pro ? (
        <>
          <main
            className="grid min-h-0 flex-1 gap-3"
            style={{ gridTemplateColumns: settings ? "minmax(0, 1fr) minmax(300px, 360px) minmax(300px, 340px)" : "minmax(0, 1fr) minmax(320px, 380px)" }}
          >
            <PresentationViewer presenter />
            <InstructorPanel />
            {settings && <SettingsPane />}
          </main>
          <ControlBar />
        </>
      ) : (
        <main className="grid min-h-0 flex-1 gap-3" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(320px, 380px)" }}>
          <ChatConversation />
          <SettingsPane />
        </main>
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
    <header className="flex h-12 shrink-0 items-center gap-2 px-1 sm:gap-4">
      <Tip side="bottom" content={t.setup.backTip}>
        <Button size="sm" variant="secondary" onClick={onBack} className="h-8 shrink-0" data-testid="back-to-setup" aria-label={t.setup.back}>
          <ChevronLeft className="!h-3.5 !w-3.5" /> <span className="hidden sm:inline">{t.setup.back}</span>
        </Button>
      </Tip>
      <div className="hidden items-center gap-2.5 md:flex">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-[0_6px_20px_-6px_rgba(99,102,241,0.8)]">
          <GraduationCap className="h-4.5 w-4.5 text-white" />
        </div>
        <div className="leading-tight">
          <div className="text-[14px] font-semibold tracking-tight text-white">{t.appName}</div>
          <div className="text-[10.5px] text-slate-500">{pro ? t.planPro : t.planStandard}</div>
        </div>
      </div>
      <div className="hidden h-7 w-px bg-white/[0.08] md:block" />
      <div className="min-w-0 flex-1 leading-tight md:flex-none">
        <div className="truncate text-[13px] font-medium text-slate-200">{title ? title.title : t.loadingLesson}</div>
        <div className="truncate text-[10.5px] text-slate-500">{s.textbook.pages[0]?.heading ?? s.textbook.fileName}</div>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
        <div className={cn("hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 sm:flex", meta.pill)} data-testid="status-pill">
          <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
          {pro ? t.status[s.status] : s.narration.state === "playing" ? t.chatStatus.teaching : t.chatStatus[s.status]}
        </div>
        {pro && (
          <div className="hidden items-center gap-1.5 rounded-full md:flex bg-white/[0.04] px-2.5 py-1 text-[11px] tabular-nums text-slate-400 ring-1 ring-white/[0.06]">
            <Clock className="h-3 w-3" />
            {s.startedAt ? formatClock(now - s.startedAt) : "00:00"}
          </div>
        )}
        <AiEngineBadge />
        <Tip side="bottom" content={s.engine === "server" ? t.serverTtsHint : s.engine === "browser" ? t.browserTtsHint : t.silentHint}>
          <div data-testid="voice-engine" className="hidden cursor-help items-center gap-1.5 rounded-full bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-400 ring-1 ring-white/[0.06] xl:flex">
            {s.engine === "simulated" ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
            {s.engine === "server" ? t.serverTts : s.engine === "browser" ? t.browserTts : t.silentNarration}
          </div>
        </Tip>
        {pro && (
          <Tip side="bottom" content={t.guidedDemoHint}>
            <Button size="sm" variant="secondary" onClick={() => orch.runGuidedDemo()} disabled={!ready || s.demo.active} className="hidden h-8 lg:inline-flex">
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

function useShortcuts(screen: Screen, endShow: () => void) {
  const orch = useOrchestrator();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (screen !== "setup" && e.key === "Escape") {
        // Esc first closes an open menu, leaves a text box or cancels a voice question; then it ends the show.
        if (t.closest("input, textarea, [role=listbox], [role=menu], [role=dialog]") || orch.getState().listening.active) return;
        e.preventDefault();
        endShow();
        return;
      }
      if (screen === "setup") return;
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
  }, [orch, screen, endShow]);
}
