"use client";
// Controls shared by the setup and class screens: plan, interface language and AI engine.
import { AlertTriangle, Cpu, Info, Sparkles } from "lucide-react";
import type { UiLanguage } from "@/lib/types";
import type { AiEngine } from "@/lib/orchestrator/lesson";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator, useT } from "./lesson-context";
import { Select, SelectContent, SelectItem, SelectTrigger } from "./ui/select";
import { Tip } from "./ui/tooltip";

export function LanguageToggle() {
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

export function AiEngineBadge() {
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
      <span className="hidden sm:inline">{gemini ? t.engine.badgeGemini(model.label) : t.engine.badgeSimulated}</span>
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
