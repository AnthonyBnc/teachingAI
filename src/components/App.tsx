"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, Clock, Cpu, GraduationCap, Info, PlayCircle, Sparkles, Volume2, VolumeX } from "lucide-react";
import type { AiEngine } from "@/lib/orchestrator/lesson";
import { Select, SelectContent, SelectItem, SelectTrigger } from "./ui/select";
import { cn, formatClock } from "@/lib/utils";
import { LessonProvider, useLesson, useOrchestrator } from "./lesson-context";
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
  return (
    <div className="flex h-screen min-h-[640px] flex-col gap-3 p-3">
      <Header />
      <main className="grid min-h-0 flex-1 gap-3" style={{ gridTemplateColumns: "minmax(240px, 272px) minmax(0, 1fr) minmax(320px, 372px)" }}>
        <MaterialsSidebar />
        <PresentationViewer />
        <InstructorPanel />
      </main>
      <ControlBar />
    </div>
  );
}

function Header() {
  const s = useLesson();
  const orch = useOrchestrator();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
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
          <div className="text-[14px] font-semibold tracking-tight text-white">AI Virtual Teacher</div>
          <div className="text-[10.5px] text-slate-500">Autonomous instructor · coordinator supervised</div>
        </div>
      </div>
      <div className="h-7 w-px bg-white/[0.08]" />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[13px] font-medium text-slate-200">{title ? title.title : "Loading lesson…"}</div>
        <div className="truncate text-[10.5px] text-slate-500">{title?.bullets.join(" · ")}</div>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <div className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1", meta.pill)}>
          <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
          {meta.label}
        </div>
        <div className="flex items-center gap-1.5 rounded-full bg-white/[0.04] px-2.5 py-1 text-[11px] tabular-nums text-slate-400 ring-1 ring-white/[0.06]">
          <Clock className="h-3 w-3" />
          {s.startedAt ? formatClock(now - s.startedAt) : "00:00"}
        </div>
        <AiEngineBadge />
        <Tip
          side="bottom"
          content={
            s.engine === "browser"
              ? "Narration uses your browser's speech synthesis voices."
              : "No browser voices are available (or the silent voice is selected), so narration is simulated silently with live captions."
          }
        >
          <div className="flex cursor-help items-center gap-1.5 rounded-full bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-400 ring-1 ring-white/[0.06]">
            {s.engine === "browser" ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
            {s.engine === "browser" ? "Browser TTS" : "Silent narration"}
          </div>
        </Tip>
        <Tip side="bottom" content="Scripted walkthrough: the AI teaches slide 4, a demo student asks a question mid-explanation, the AI answers with sources and resumes.">
          <Button size="sm" variant="secondary" onClick={() => orch.runGuidedDemo()} disabled={!ready || s.demo.active} className="h-8">
            <PlayCircle className="!h-3.5 !w-3.5 text-indigo-300" />
            {s.demo.active ? s.demo.step || "Demo running" : "Guided demo"}
          </Button>
        </Tip>
      </div>
    </header>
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
  const orch = useOrchestrator();
  const { model } = s;
  const gemini = model.engine === "gemini";
  const canGemini = !!model.gemini?.configured;
  const explain = (
    <div className="space-y-1.5">
      <div className="font-semibold text-slate-100">{gemini ? `Instructor: ${model.label}` : "Instructor: simulated (no LLM)"}</div>
      {gemini ? (
        <p>
          Explanations and answers are generated by Gemini on the server. Before each call, a local keyword (BM25) search over the PDF finds the relevant textbook passages, and only those
          passages are sent with the slide. Citations in Gemini&apos;s reply are checked against them; any page that wasn&apos;t retrieved is dropped.
        </p>
      ) : (
        <p>
          <b>No LLM is used.</b> A rule-based simulation composes explanations from the current slide and from textbook passages found by a local keyword (BM25) search over the PDF.
        </p>
      )}
      <p>If Gemini fails (key, quota or network), the simulated instructor answers instead and the interaction feed says so.</p>
      {!canGemini && (
        <p className="text-amber-200/90">
          Gemini is off: no GEMINI_API_KEY is set on the server. Add it to <code>.env.local</code> and restart to enable it.
        </p>
      )}
      {model.lastError && <p className="text-rose-300">Last Gemini error: {model.lastError}</p>}
    </div>
  );
  const pill = cn(
    "flex h-[26px] items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium ring-1",
    gemini ? "bg-indigo-400/[0.1] text-indigo-100 ring-indigo-400/30" : "bg-amber-400/[0.08] text-amber-200/90 ring-amber-400/20",
  );
  const content = (
    <>
      {model.lastError && gemini ? <AlertTriangle className="h-3 w-3 text-rose-300" /> : gemini ? <Sparkles className="h-3 w-3" /> : <Cpu className="h-3 w-3" />}
      {gemini ? `${model.label} · keyword retrieval` : "Simulated AI · keyword retrieval"}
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
        <SelectTrigger className={cn(pill, "w-auto border-0 hover:brightness-125")} aria-label="AI engine">
          {content}
        </SelectTrigger>
      </Tip>
      <SelectContent className="w-[260px]">
        <SelectItem value="gemini">{model.gemini?.model ? `Gemini (${model.gemini.model})` : "Gemini"}</SelectItem>
        <SelectItem value="simulated">Simulated instructor (no LLM)</SelectItem>
      </SelectContent>
    </Select>
  );
}
