// Saving and exporting a finished quiz.
import type { QuizResult } from "./types";

const HISTORY_KEY = "practice-history";

export function saveHistory(topic: string, results: QuizResult[]) {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]") as unknown[];
    h.push({
      at: new Date().toISOString(),
      topic,
      score: results.filter((r) => r.correct).length,
      total: results.length,
      answers: results.map((r) => ({ q: r.question.prompt, reply: r.reply, correct: r.correct })),
    });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(-50)));
  } catch {
    /* storage unavailable */
  }
}

export function downloadCsv(results: QuizResult[]) {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const rows = [["Câu", "Câu hỏi", "Học sinh trả lời", "Đúng/Sai", "Đáp án"], ...results.map((r, i) => [String(i + 1), r.question.prompt, r.reply, r.correct ? "Đúng" : "Sai", r.question.answer])];
  const blob = new Blob(["\ufeff" + rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `luyen-tap-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function scoreLine(score: number, total: number) {
  if (score === total) return `Tuyệt vời! Bạn đúng cả ${total} câu luôn!`;
  if (score >= total / 2) return `Giỏi lắm! Bạn đúng ${score} trên ${total} câu. Xem lại các câu sai bên dưới nhé.`;
  return `Bạn đúng ${score} trên ${total} câu. Không sao, mình ôn lại các câu sai rồi thử lần nữa nhé!`;
}
