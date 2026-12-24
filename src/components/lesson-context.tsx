"use client";
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { LessonOrchestrator, type LessonState } from "@/lib/orchestrator/lesson";
import { STRINGS, type Strings } from "@/lib/i18n";

const Ctx = createContext<LessonOrchestrator | null>(null);

export function LessonProvider({ children }: { children: React.ReactNode }) {
  const [orch] = useState(() => new LessonOrchestrator());
  useEffect(() => {
    void orch.init();
    if (typeof window !== "undefined") (window as unknown as { __lesson?: LessonOrchestrator }).__lesson = orch;
  }, [orch]);
  return <Ctx.Provider value={orch}>{children}</Ctx.Provider>;
}

/** Provides an orchestrator made elsewhere (the projector window's stand-in for the teacher's). */
export function OrchestratorProvider({ orch, children }: { orch: LessonOrchestrator; children: React.ReactNode }) {
  return <Ctx.Provider value={orch}>{children}</Ctx.Provider>;
}

export function useOrchestrator(): LessonOrchestrator {
  const o = useContext(Ctx);
  if (!o) throw new Error("useOrchestrator must be used inside LessonProvider");
  return o;
}

export function useLesson(): LessonState {
  const o = useOrchestrator();
  return useSyncExternalStore(o.subscribe, o.getState, o.getState);
}

/** Interface texts in the current interface language. */
export function useT(): Strings {
  const o = useOrchestrator();
  const lang = useSyncExternalStore(
    o.subscribe,
    () => o.getState().settings.uiLanguage,
    () => o.getState().settings.uiLanguage,
  );
  return STRINGS[lang];
}
