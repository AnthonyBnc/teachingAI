// Calls to /api/practice (Gemini). Each returns something usable even when the AI is down.
import { DEMO_QUESTIONS, type PracticeQuestion } from "@/lib/practice/bank";

async function post<T>(body: Record<string, unknown>): Promise<{ data?: T; error?: string }> {
  try {
    const r = await fetch("/api/practice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json()) as T & { error?: string };
    return r.ok ? { data: j } : { error: j.error ?? `HTTP ${r.status}` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** What the cat says when the AI can't answer, with the reason so it can be fixed. */
export function aiDown(reason?: string) {
  return reason === "not configured"
    ? "Mình chưa được kết nối AI: cần thêm GEMINI_API_KEY vào .env.local rồi chạy lại app nhé."
    : `Mình chưa hỏi được AI lúc này${reason ? ` (${reason})` : ""}. Bạn thử lại sau chút nhé.`;
}

/** Questions on a topic written by the AI, or null if it couldn't. */
export async function generateQuestions(topic: string, count = 6): Promise<PracticeQuestion[] | null> {
  const { data } = await post<{ questions: PracticeQuestion[] }>({ task: "questions", topic, count });
  return data?.questions?.length ? data.questions : null;
}

/** The AI's verdict on an open answer, or null to keep the keyword grading. */
export async function checkAnswer(q: PracticeQuestion, reply: string, context: string): Promise<{ correct: boolean; feedback: string } | null> {
  const { data } = await post<{ correct: boolean; feedback: string }>({ task: "check", question: q.prompt, answer: q.answer, reply, context });
  return data ?? null;
}

/** The cat's answer to something the student asked. */
export async function askCat(message: string, opts: { question?: string; context?: string } = {}): Promise<string> {
  const { data, error } = await post<{ reply: string }>({ task: "chat", message, ...opts });
  return data ? data.reply || "Câu này mình chưa trả lời được, bạn hỏi cách khác nhé." : aiDown(error);
}

export const isDemo = (list: PracticeQuestion[]) => list === DEMO_QUESTIONS;
