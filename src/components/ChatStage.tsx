"use client";
// Standard plan: a chat with the AI study cat. The cat doesn't teach on its own; it waits for the
// student, answers from the lesson materials, and talks with a moving mouth.
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, CircleHelp, Copy, Lightbulb, ListChecks, MessageCircle, Mic, Mic2, SendHorizontal, Settings2, Smile, Sparkles, Square, X } from "lucide-react";
import type { Difficulty, FeedItem } from "@/lib/types";
import { SIMULATED_VOICE } from "@/lib/orchestrator/state";
import { LANGUAGE_LABELS } from "@/lib/ai/phrases";
import { cn } from "@/lib/utils";
import { useLesson, useOrchestrator, useT } from "./lesson-context";
import { Mascot } from "./Mascot";
import { StageBackdrop } from "./StageBackdrop";
import { MaterialsPanel } from "./MaterialsSidebar";
import { ListeningPanel } from "./InstructorPanel";
import { NarratedText, SourceChips } from "./common";
import { Button } from "./ui/button";
import { Slider } from "./ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Tip } from "./ui/tooltip";

/** The sentence of `text` being spoken at `char`. */
function sentenceAt(text: string, char: number): { sentence: string; offset: number } {
  const ends = [...text.matchAll(/[.!?…]["”')\]]*(?=\s|$)/g)].map((m) => m.index! + m[0].length);
  let start = 0;
  for (const e of ends) {
    if (char < e) break;
    start = e;
  }
  const end = ends.find((e) => e > start) ?? text.length;
  const raw = text.slice(start, end);
  const lead = raw.length - raw.trimStart().length;
  return { sentence: raw.trim(), offset: start + lead };
}

export function ChatStage() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const [panel, setPanel] = useState<"materials" | "settings" | null>(null);
  const [typing, setTyping] = useState(false);
  const messageCount = s.feed.filter((f) => f.kind === "student" || f.kind === "answer" || f.kind === "further").length;

  const n = s.narration;
  const speaking = n.state === "playing" && !!n.tag;
  const text = n.texts[n.seg] ?? "";
  const { sentence, offset } = useMemo(() => sentenceAt(text, n.char), [text, n.char]);
  const lastFeed = s.feed[s.feed.length - 1];
  const catStatus: "idle" | "thinking" | "speaking" | "listening" = s.listening.active ? "listening" : speaking ? "speaking" : s.answering ? "thinking" : "idle";

  return (
    <main className="relative grid min-h-0 flex-1 gap-3" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(320px, 400px)" }}>
      {/* Stage */}
      <section className="chat-stage relative flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06]">
        <StageBackdrop />
        <div className="absolute right-3 top-3 z-20 flex gap-1.5">
          <Button size="sm" variant={panel === "materials" ? "primary" : "secondary"} onClick={() => setPanel(panel === "materials" ? null : "materials")} aria-pressed={panel === "materials"}>
            <BookOpen className="!h-3.5 !w-3.5" /> {t.materials}
          </Button>
          <Button size="sm" variant={panel === "settings" ? "primary" : "secondary"} onClick={() => setPanel(panel === "settings" ? null : "settings")} aria-pressed={panel === "settings"}>
            <Settings2 className="!h-3.5 !w-3.5" /> {t.settings}
          </Button>
        </div>

        <div className="absolute left-3 top-3 z-10 flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-slate-950/40 py-1.5 pl-1.5 pr-3 shadow-lg backdrop-blur" data-testid="cat-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mascot/idle.png" alt="" className="h-8 w-8 rounded-lg bg-amber-100/90 object-contain p-0.5" />
          <div className="leading-tight">
            <div className="text-[14px] font-semibold text-white">{t.companionName}</div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <span className={cn("status-dot h-1.5 w-1.5 rounded-full", catStatus === "idle" ? "bg-emerald-400" : catStatus === "thinking" ? "bg-amber-400" : "bg-teal-300")} data-active={catStatus !== "idle"} />
              {t.catStatus[catStatus]} · {t.companionRole}
            </div>
          </div>
        </div>

        {/* Speech bubble */}
        <div className="relative z-10 mx-auto mt-14 flex min-h-[96px] w-full max-w-xl items-end justify-center px-6">
          {speaking && sentence ? (
            <div key={`${n.seg}-${offset}`} className="bubble-in relative rounded-2xl bg-white px-4 py-3 text-[15px] leading-relaxed text-slate-800 shadow-xl" data-testid="speech-bubble">
              <NarratedText text={sentence} char={n.char - offset} mode="active" light />
              <span className="absolute -bottom-2 left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 bg-white" />
            </div>
          ) : s.answering ? (
            <div className="bubble-in rounded-2xl bg-white/90 px-4 py-2.5 text-slate-500 shadow-xl">
              <span className="typing-dots">
                <span>•</span>
                <span>•</span>
                <span>•</span>
              </span>
            </div>
          ) : null}
        </div>

        {/* The cat */}
        <div className="relative flex min-h-0 flex-1 items-end justify-center pb-6">
          <div aria-hidden className={cn("cat-glow pointer-events-none absolute bottom-[8%] left-1/2 h-[46%] w-[min(60vh,480px)] -translate-x-1/2 rounded-full", catStatus !== "idle" && "cat-glow-active")} />
          <div aria-hidden className="stage-sparkles pointer-events-none absolute inset-0">
            <span style={{ left: "18%", top: "30%" }} />
            <span style={{ left: "78%", top: "22%", animationDelay: "1.2s" }} />
            <span style={{ left: "70%", top: "55%", animationDelay: "2.4s" }} />
            <span style={{ left: "28%", top: "62%", animationDelay: "3.1s" }} />
          </div>
          <Mascot
            className="relative h-[min(56vh,440px)] w-[min(56vh,440px)] max-w-[80%] [filter:drop-shadow(0_12px_28px_rgba(0,0,0,0.45))_drop-shadow(0_0_1px_rgba(0,0,0,0.6))]"
            speaking={speaking}
            thinking={s.answering && !speaking}
            listening={s.listening.active}
            typing={typing}
            poke={s.poke}
            activity={lastFeed?.id}
            onPoke={() => orch.pokeCompanion("poke")}
            onWake={() => orch.pokeCompanion("wake")}
            label={t.tapToTalk}
            sleepingLabel={t.zzz}
          />
          {speaking && (
            <Button size="sm" variant="secondary" className="absolute bottom-4 right-4 z-10" onClick={() => orch.stop(false)}>
              <Square className="!h-3 !w-3" /> {t.stopSpeaking}
            </Button>
          )}
        </div>

        {panel && (
          <div className="absolute right-3 top-14 z-30 max-h-[calc(100%-4.5rem)] w-[320px] overflow-y-auto rounded-xl border border-white/[0.08] bg-slate-950/95 p-3 shadow-2xl backdrop-blur">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[12px] font-semibold text-slate-200">{panel === "materials" ? t.materials : t.settings}</span>
              <button className="cursor-pointer text-slate-500 hover:text-slate-200" onClick={() => setPanel(null)} aria-label={t.dismiss}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {panel === "materials" ? <MaterialsPanel compact /> : <ChatSettings />}
          </div>
        )}
      </section>

      {/* Conversation */}
      <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02]">
        <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-4 py-2.5">
          <MessageCircle className="h-3.5 w-3.5 text-teal-300" />
          <span className="text-[12px] font-semibold text-slate-200">{t.history}</span>
          {messageCount > 0 && <span className="ml-auto rounded-full bg-white/[0.06] px-2 py-0.5 text-[10.5px] text-slate-400">{t.messages(messageCount)}</span>}
        </div>
        <ChatHistory />
        <ChatInput onTyping={setTyping} />
      </section>
    </main>
  );
}

const QUICK_ACTIONS = [
  { key: "summary", Icon: ListChecks },
  { key: "example", Icon: Lightbulb },
  { key: "simpler", Icon: Smile },
  { key: "quiz", Icon: CircleHelp },
] as const;

function ChatHistory() {
  const s = useLesson();
  const items = s.feed.filter((f) => f.kind === "student" || f.kind === "answer" || f.kind === "further");
  const end = useRef<HTMLDivElement>(null);
  const last = items[items.length - 1];
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [items.length, last?.text]);
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" data-testid="chat-history">
      {items.length === 0 && <ChatEmpty />}
      {items.map((f) => (
        <ChatBubble key={f.id} item={f} />
      ))}
      <div ref={end} />
    </div>
  );
}

function ChatEmpty() {
  const t = useT();
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/mascot/greet.png" alt="" className="mb-3 h-20 w-20 rounded-2xl bg-amber-100/90 object-contain p-1 shadow-lg" />
      <div className="text-[13.5px] font-semibold text-slate-100">{t.chatEmptyTitle}</div>
      <div className="mt-1 max-w-[240px] text-[12px] leading-relaxed text-slate-400">{t.chatEmptyBody}</div>
    </div>
  );
}

function ChatBubble({ item }: { item: FeedItem }) {
  const t = useT();
  const mine = item.kind === "student";
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(item.text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className={cn("feed-enter group flex gap-2", mine ? "justify-end" : "justify-start")} data-role={mine ? "student" : "companion"}>
      {!mine && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/mascot/idle.png" alt="" className="mt-0.5 h-8 w-8 shrink-0 rounded-full bg-amber-100/90 object-contain p-0.5 ring-2 ring-amber-200/20" />
      )}
      <div className={cn("flex max-w-[85%] flex-col", mine ? "items-end" : "items-start")}>
        <div
          className={cn(
            "rounded-2xl px-3.5 py-2 text-[13.5px] leading-relaxed",
            mine
              ? "rounded-br-md bg-gradient-to-br from-teal-400 to-teal-600 text-white shadow-[0_6px_18px_-8px_rgba(45,212,191,0.7)]"
              : "rounded-bl-md border border-white/[0.07] bg-gradient-to-b from-white/[0.08] to-white/[0.04] text-slate-100",
          )}
        >
          {mine && item.author && item.author !== "Student" && <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/70">{t.author[item.author] ?? item.author}</div>}
          {item.text ||
            (item.streaming ? (
              <span className="typing-dots text-slate-400">
                <span>•</span>
                <span>•</span>
                <span>•</span>
              </span>
            ) : null)}
          {!mine && item.sources && item.sources.length > 0 && <SourceChips sources={item.sources} className="mt-1.5" />}
        </div>
        {!mine && item.text && !item.streaming && (
          <button
            onClick={copy}
            className="mt-1 flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-slate-500 opacity-0 transition-opacity hover:text-slate-200 focus:opacity-100 group-hover:opacity-100"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? t.copied : t.copy}
          </button>
        )}
      </div>
    </div>
  );
}

function ChatInput({ onTyping }: { onTyping: (v: boolean) => void }) {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const [value, setValue] = useState("");
  const ready = s.textbook.status === "ready" && s.deck.status === "ready";
  const listening = s.listening.active;
  const asked = s.feed.some((f) => f.kind === "student");
  const answered = s.feed.some((f) => f.kind === "answer" && !f.streaming && !!f.text);

  useEffect(() => {
    onTyping(value.trim().length > 0);
  }, [value, onTyping]);

  const send = (q: string) => {
    if (!q.trim() || !ready) return;
    orch.askQuestion(q);
    setValue("");
  };

  return (
    <div className="shrink-0 border-t border-white/[0.06] p-3">
      {listening && <ListeningPanel />}
      {s.listening.error && !listening && (
        <div className="mb-2 flex items-start gap-2 rounded-lg border border-rose-400/20 bg-rose-400/[0.06] px-2.5 py-1.5 text-[11px] text-rose-200">
          <span className="flex-1">{s.listening.error}</span>
          <button onClick={() => orch.clearListeningError()} className="cursor-pointer text-rose-300/70 hover:text-rose-100" aria-label={t.dismiss}>
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      {asked && answered && !listening && (
        <div className="mb-2 flex flex-wrap gap-1.5" data-testid="quick-actions">
          {QUICK_ACTIONS.map(({ key, Icon }) => (
            <button
              key={key}
              disabled={!ready || s.answering}
              onClick={() => send(t.quickActions[key].prompt)}
              className="flex cursor-pointer items-center gap-1 rounded-full border border-teal-400/20 bg-teal-400/[0.06] px-2.5 py-1 text-[11.5px] text-teal-100/90 transition-colors hover:border-teal-400/50 hover:bg-teal-400/[0.12] disabled:opacity-40"
            >
              <Icon className="h-3 w-3" />
              {t.quickActions[key].label}
            </button>
          ))}
        </div>
      )}
      {!asked && !value && !listening && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {t.chatSuggestions.map((q) => (
            <button
              key={q}
              disabled={!ready || s.answering}
              onClick={() => send(q)}
              className="flex cursor-pointer items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-slate-300 transition-colors hover:border-teal-400/30 hover:text-teal-200 disabled:opacity-40"
            >
              <Sparkles className="h-3 w-3 text-amber-300/80" />
              {q}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2 rounded-2xl border border-white/[0.08] bg-black/25 p-1.5 pl-3 focus-within:border-teal-400/40">
        <textarea
          rows={1}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            orch.noteTyping();
          }}
          onKeyDown={(e) => {
            // Vietnamese/CJK input methods also send Enter to finish a word; don't send the message then.
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(value);
            }
          }}
          placeholder={t.chatPlaceholder}
          aria-label={t.questionAria}
          className="max-h-24 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[13.5px] text-slate-100 placeholder:text-slate-600 focus:outline-none"
        />
        <Tip content={s.listening.supported ? t.voiceHint : t.voiceUnsupported}>
          <Button
            size="icon"
            variant="secondary"
            onClick={() => (listening ? orch.stopListening() : orch.startListening())}
            disabled={!ready || s.answering}
            aria-label={listening ? t.stopListening : t.askByVoice}
            className={cn("h-8 w-8", listening && "border-teal-400/50 bg-teal-400/15 text-teal-200", !s.listening.supported && "opacity-50")}
          >
            <Mic className="!h-3.5 !w-3.5" />
          </Button>
        </Tip>
        <Button size="icon" variant="primary" onClick={() => send(value)} disabled={!value.trim() || !ready} aria-label={t.sendQuestion} className="h-8 w-8 bg-gradient-to-b from-teal-400 to-teal-600 shadow-none hover:from-teal-300 hover:to-teal-500">
          <SendHorizontal className="!h-3.5 !w-3.5" />
        </Button>
      </div>
      <div className="mt-1.5 text-[10px] text-slate-600">{t.chatHint}</div>
    </div>
  );
}

function ChatSettings() {
  const s = useLesson();
  const t = useT();
  const orch = useOrchestrator();
  const { settings } = s;
  const lang = LANGUAGE_LABELS[settings.language];
  const prefix = lang.bcp47.toLowerCase().split("-")[0];
  const voices = s.voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
  return (
    <div className="space-y-3 text-[12px] text-slate-300">
      <label className="block space-y-1.5">
        <span>{t.speed(settings.rate.toFixed(2))}</span>
        <Slider min={0.5} max={2} step={0.05} value={[settings.rate]} onValueChange={([v]) => orch.setRate(v)} aria-label={t.speakingSpeed} />
      </label>
      <label className="block space-y-1.5">
        <span>{t.volume(Math.round(settings.volume * 100))}</span>
        <Slider min={0} max={1} step={0.01} value={[settings.volume]} onValueChange={([v]) => orch.setVolume(v)} aria-label={t.volumeAria} />
      </label>
      <div className="space-y-1.5">
        <span>{t.voice}</span>
        <Select value={settings.voiceURI ?? SIMULATED_VOICE} onValueChange={(v) => orch.setVoice(v)}>
          <SelectTrigger className="w-full" aria-label={t.voice}>
            <Mic2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <SelectValue placeholder={t.voice} />
          </SelectTrigger>
          <SelectContent className="w-[290px]">
            {voices.map((v) => (
              <SelectItem key={v.uri} value={v.uri}>
                {v.name}
              </SelectItem>
            ))}
            <SelectItem value={SIMULATED_VOICE}>{t.silentVoice}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <span>{t.difficulty}</span>
        <Select value={settings.difficulty} onValueChange={(v) => orch.setDifficulty(v as Difficulty)}>
          <SelectTrigger className="w-full" aria-label={t.difficulty}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="beginner">{t.level.beginner}</SelectItem>
            <SelectItem value="intermediate">{t.level.intermediate}</SelectItem>
            <SelectItem value="advanced">{t.level.advanced}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
