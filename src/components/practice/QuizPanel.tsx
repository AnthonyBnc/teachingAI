"use client";
// The quiz part of the bottom panel: topic choice, answer options/box, feedback and results.
import { Check, Download, Ear, Lightbulb, Loader2, MessageCircleQuestion, RotateCcw, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { downloadCsv } from "./results";
import { AnswerBox } from "./ui";
import type { Mic } from "./useMic";
import type { Quiz } from "./useQuiz";

interface Props {
  quiz: Quiz;
  mic: Mic;
  reply: string;
  setReply(v: string): void;
  autoListen: boolean;
  setAutoListen(v: boolean): void;
  plus: boolean;
  onUnlock(): void;
  /** Opens the exercise library. */
  onLibrary(): void;
}

export function QuizPanel({ quiz, mic, reply, setReply, autoListen, setAutoListen, plus, onUnlock, onLibrary }: Props) {
  const { phase, q, last } = quiz;

  if (phase === "setup")
    return (
      <div className="flex flex-col gap-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <div className={cn("flex items-start justify-between gap-2 rounded-2xl border-2 px-4 py-3", quiz.useDemo ? "border-indigo-500 bg-indigo-50" : "border-slate-200 hover:border-slate-300")}>
            <button onClick={() => quiz.setUseDemo(true)} className="min-w-0 flex-1 text-left">
              <div className="font-semibold">{quiz.bank.title}</div>
              <div className="text-sm text-slate-500">{quiz.bank.meta}</div>
            </button>
            <button onClick={onLibrary} className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Chọn từ kho bài tập
            </button>
          </div>
          {!plus ? (
            <button onClick={onUnlock} className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50/60 px-4 py-2.5 text-left hover:bg-amber-50">
              <div className="flex items-center gap-1.5 font-semibold">
                <Sparkles className="h-4 w-4 text-amber-500" /> Chủ đề bất kỳ <span className="rounded-full bg-amber-500 px-2 text-xs text-white">Plus</span>
              </div>
              <div className="text-sm text-slate-500">AI soạn câu hỏi, chấm và giải thích</div>
            </button>
          ) : (
            <div className={cn("rounded-2xl border-2 px-4 py-2.5", !quiz.useDemo ? "border-indigo-500 bg-indigo-50" : "border-slate-200")} onClick={() => quiz.setUseDemo(false)}>
              <div className="flex items-center gap-1.5 font-semibold">
                <Sparkles className="h-4 w-4 text-indigo-500" /> Chủ đề khác
              </div>
              <input
                value={quiz.topic}
                onChange={(e) => {
                  quiz.setTopic(e.target.value);
                  quiz.setUseDemo(false);
                }}
                placeholder="VD: Định luật Newton, thì hiện tại hoàn thành…"
                className="mt-1 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
              />
            </div>
          )}
        </div>
        <button onClick={() => void quiz.start()} className="h-12 rounded-2xl bg-indigo-600 text-base font-semibold text-white shadow hover:bg-indigo-500">
          Bắt đầu luyện tập
        </button>
      </div>
    );

  if (phase === "loading")
    return (
      <div className="flex h-14 items-center justify-center gap-2 text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin" /> Đang soạn câu hỏi…
      </div>
    );

  if (phase === "feedback" && last)
    return (
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className={cn("flex flex-1 items-start gap-2.5 rounded-2xl px-4 py-3", last.correct ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-900")}>
          <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white", last.correct ? "bg-emerald-500" : "bg-rose-500")}>
            {last.correct ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
          </span>
          <div className="text-sm">
            <div className="font-semibold">Bạn trả lời: {last.reply}</div>
            {!last.correct && <div>Đáp án: {last.question.answer}</div>}
          </div>
        </div>
        <button onClick={() => void quiz.next()} className="h-12 rounded-2xl bg-indigo-600 px-6 font-semibold text-white shadow hover:bg-indigo-500">
          {quiz.index + 1 < quiz.questions.length ? "Câu tiếp theo" : "Xem kết quả"}
        </button>
      </div>
    );

  if (phase === "done") return <QuizResults quiz={quiz} plus={plus} />;

  if (!q) return null;
  const busy = phase === "checking" || phase === "chatting";
  return (
    <div className="flex flex-col gap-2.5">
      {q.options && !quiz.askMode && (
        <div className="grid grid-cols-2 gap-2">
          {q.options.map((o, k) => (
            <button
              key={o}
              disabled={busy}
              onClick={() => void quiz.submit(o)}
              className="flex min-h-11 items-center gap-2 rounded-2xl border-2 border-slate-200 bg-white px-2 py-1.5 text-left text-sm font-medium sm:gap-3 sm:px-3 sm:text-base hover:border-indigo-400 hover:bg-indigo-50 disabled:opacity-60"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700 sm:h-7 sm:w-7 sm:text-sm">{"ABCD"[k]}</span>
              {o}
            </button>
          ))}
        </div>
      )}
      <AnswerBox
        mic={mic}
        value={reply}
        onChange={setReply}
        onSubmit={(v) => void quiz.submit(v)}
        busy={busy}
        placeholder={
          quiz.askMode
            ? "Bạn muốn hỏi mèo điều gì?"
            : q.options
              ? plus
                ? "Nói hoặc gõ A, B, C, D… (hoặc hỏi mèo)"
                : "Nói hoặc gõ A, B, C, D…"
              : plus
                ? "Nói hoặc gõ câu trả lời… (hoặc hỏi mèo)"
                : "Nói hoặc gõ câu trả lời…"
        }
        sendLabel={quiz.askMode ? "Hỏi" : "Gửi"}
      />
      <div className="flex flex-wrap items-center gap-2 px-1 text-sm">
        {plus && (
          <button
            onClick={() => quiz.setAskMode(!quiz.askMode)}
            className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium", quiz.askMode ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}
          >
            <MessageCircleQuestion className="h-4 w-4" /> {quiz.askMode ? "Đang hỏi mèo, bấm để quay lại trả lời" : "Hỏi mèo"}
          </button>
        )}
        {plus && !quiz.askMode && (
          <button
            onClick={() => void quiz.hint()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-200 disabled:opacity-60"
          >
            <Lightbulb className="h-4 w-4" /> Gợi ý
          </button>
        )}
        {mic.supported && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-slate-600">
            <input type="checkbox" checked={autoListen} onChange={(e) => setAutoListen(e.target.checked)} className="accent-teal-500" />
            <Ear className="h-4 w-4" /> Tự nghe sau khi hỏi
          </label>
        )}
        {mic.error && <span className="text-rose-600">{mic.error}</span>}
      </div>
    </div>
  );
}

function QuizResults({ quiz, plus }: { quiz: Quiz; plus: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="scroll-thin max-h-[32vh] overflow-y-auto rounded-2xl border border-slate-200">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">Câu hỏi</th>
              <th className="px-3 py-2">Bạn trả lời</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {quiz.results.map((r, i) => (
              <tr key={i} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2 text-slate-400">{i + 1}</td>
                <td className="px-3 py-2">{r.question.prompt}</td>
                <td className="px-3 py-2">
                  {r.reply}
                  {!r.correct && <div className="text-xs text-slate-500">Đáp án: {r.question.answer}</div>}
                </td>
                <td className="px-3 py-2">{r.correct ? <Check className="h-4 w-4 text-emerald-500" /> : <X className="h-4 w-4 text-rose-500" />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void quiz.start()} className="flex h-11 items-center gap-1.5 rounded-2xl bg-indigo-600 px-5 font-semibold text-white hover:bg-indigo-500">
          <RotateCcw className="h-4 w-4" /> Luyện lại
        </button>
        {plus && quiz.results.some((r) => !r.correct) && (
          <button onClick={quiz.retryWrong} className="flex h-11 items-center gap-1.5 rounded-2xl bg-amber-500 px-5 font-semibold text-white hover:bg-amber-400">
            <RotateCcw className="h-4 w-4" /> Ôn lại câu sai
          </button>
        )}
        {plus && (
          <button onClick={() => downloadCsv(quiz.results)} className="flex h-11 items-center gap-1.5 rounded-2xl border-2 border-slate-200 px-5 font-semibold text-slate-700 hover:border-slate-300">
            <Download className="h-4 w-4" /> Tải câu trả lời (CSV)
          </button>
        )}
        <button onClick={quiz.changeTopic} className="flex h-11 items-center rounded-2xl px-4 font-medium text-slate-600 hover:bg-slate-100">
          Đổi chủ đề
        </button>
      </div>
    </div>
  );
}
