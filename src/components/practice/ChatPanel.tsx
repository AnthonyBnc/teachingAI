"use client";
import { cn } from "@/lib/utils";
import { AnswerBox } from "./ui";
import { CHAT_SUGGESTIONS, type CatChat } from "./useCatChat";
import type { Mic } from "./useMic";

export function ChatPanel({ chat, mic, reply, setReply }: { chat: CatChat; mic: Mic; reply: string; setReply(v: string): void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="scroll-thin flex min-h-0 flex-1 flex-col justify-end gap-1.5 overflow-y-auto px-1">
        {chat.log.length === 0 && <p className="text-center text-sm text-slate-500">Bấm micro rồi nói, gõ câu hỏi, hoặc chọn một câu gợi ý bên dưới.</p>}
        {chat.log.length > 0 && (
          chat.log.map((m, i) => (
            <div key={i} className={cn("max-w-[85%] rounded-2xl px-3 py-1.5 text-sm", m.who === "me" ? "self-end bg-indigo-600 text-white" : "self-start bg-slate-100 text-slate-800")}>
              {m.text}
            </div>
          ))
        )}
        {chat.busy && <div className="self-start rounded-2xl bg-slate-100 px-3 py-1.5 text-sm text-slate-500">Mèo đang nghĩ…</div>}
      </div>
      <AnswerBox mic={mic} value={reply} onChange={setReply} onSubmit={(v) => void chat.send(v)} busy={chat.busy} placeholder="Hỏi mèo bất cứ điều gì về bài học…" sendLabel="Hỏi" />
      <div className="flex flex-wrap gap-1.5 px-1">
        {CHAT_SUGGESTIONS.map((t) => (
          <button key={t} disabled={chat.busy} onClick={() => void chat.send(t)} className="rounded-full bg-slate-100 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-200 disabled:opacity-50">
            {t}
          </button>
        ))}
        {mic.error && <span className="text-sm text-rose-600">{mic.error}</span>}
      </div>
    </div>
  );
}
