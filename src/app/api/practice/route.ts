// Practice mode AI (Gemini):
//   POST { task: "questions", topic, count }            -> { questions: PracticeQuestion[] }
//   POST { task: "check", question, answer, reply }     -> { correct: boolean, feedback: string }
// Without GEMINI_API_KEY, or if Gemini fails, it answers 503 and the page uses its built-in set
// and keyword grading instead.
import { GoogleGenAI, ThinkingLevel, type GenerateContentConfig } from "@google/genai";
import type { PracticeQuestion } from "@/lib/practice/bank";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const env = (name: string) => process.env[name]?.trim() || "";
let client: GoogleGenAI | null = null;

async function askJson<T>(prompt: string, maxTokens: number): Promise<T> {
  const apiKey = env("GEMINI_API_KEY");
  if (!apiKey) throw new Error("not configured");
  client ??= new GoogleGenAI({ apiKey });
  const models = [env("GEMINI_MODEL") || "gemini-2.5-flash", env("GEMINI_FALLBACK_MODEL")].filter(Boolean);
  let last: unknown;
  for (const model of [...new Set(models)]) {
    // Short replies: as little thinking as the model allows (thinking tokens count against the
    // output limit and could leave no room for the answer). Models that reject it get no setting.
    for (const level of [ThinkingLevel.MINIMAL, ThinkingLevel.LOW, null]) {
      try {
        const config: GenerateContentConfig = { responseMimeType: "application/json", maxOutputTokens: maxTokens, temperature: 0.4, abortSignal: AbortSignal.timeout(25_000) };
        if (level) config.thinkingConfig = { thinkingLevel: level };
        const res = await client.models.generateContent({ model, contents: prompt, config });
        const text = (res.text ?? "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "").trim();
        if (!text) throw new Error("Gemini returned an empty reply");
        return JSON.parse(text) as T;
      } catch (e) {
        last = e;
        const msg = String((e as Error)?.message ?? e);
        console.warn(`[api/practice] ${model}${level ? ` (thinking ${level})` : ""}: ${msg.slice(0, 200)}`);
        if (!/thinking/i.test(msg)) break; // only a rejected thinking level is worth retrying here
      }
    }
  }
  throw last instanceof Error ? last : new Error("Gemini failed");
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function cleanQuestions(raw: unknown): PracticeQuestion[] {
  const list = Array.isArray((raw as { questions?: unknown })?.questions) ? (raw as { questions: unknown[] }).questions : [];
  return list
    .map((q, i) => {
      const o = q as Record<string, unknown>;
      const options = Array.isArray(o.options) ? o.options.map((x) => str(x, 120)).filter(Boolean).slice(0, 4) : undefined;
      const answer = str(o.answer, 300);
      return {
        id: `g${i + 1}`,
        prompt: str(o.prompt, 300),
        options: options && options.length >= 2 ? options : undefined,
        answer,
        explain: str(o.explain, 400),
      } satisfies PracticeQuestion;
    })
    .filter((q) => q.prompt && q.answer && (!q.options || q.options.includes(q.answer)))
    .slice(0, 10);
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  try {
    if (body.task === "questions") {
      const topic = str(body.topic, 200);
      const context = str(body.context, 4000);
      const count = Math.min(10, Math.max(3, Number(body.count) || 6));
      if (!topic) return Response.json({ error: "topic required" }, { status: 400 });
      const raw = await askJson(
        `Bạn là giáo viên THPT Việt Nam. Soạn ${count} câu hỏi luyện tập bằng tiếng Việt về chủ đề: "${topic}".
${context ? `Chỉ dựa trên nội dung bài học sau:\n${context}\n` : ""}Trộn khoảng 2/3 câu trắc nghiệm 4 lựa chọn và 1/3 câu trả lời ngắn. Câu hỏi ngắn gọn, dễ đọc to.
Trả về JSON: {"questions":[{"prompt":"...","options":["...","...","...","..."] (bỏ trường này với câu trả lời ngắn),"answer":"đáp án (với trắc nghiệm phải giống hệt một lựa chọn)","explain":"giải thích 1 câu"}]}`,
        4096,
      );
      const questions = cleanQuestions(raw);
      if (!questions.length) throw new Error("no questions");
      return Response.json({ questions });
    }
    if (body.task === "check") {
      const question = str(body.question, 400);
      const answer = str(body.answer, 400);
      const reply = str(body.reply, 600);
      if (!question || !reply) return Response.json({ error: "question and reply required" }, { status: 400 });
      const raw = await askJson<{ correct?: unknown; feedback?: unknown }>(
        `Bạn là bạn mèo học tập thân thiện, đang hỏi bài một học sinh THPT.
Câu hỏi: "${question}"
Đáp án mẫu: "${answer}"
Học sinh trả lời: "${reply}"
Chấm đúng nếu ý chính khớp đáp án (không cần đúng từng chữ). Viết nhận xét 1-2 câu, xưng "mình" gọi "bạn", vui vẻ; nếu sai thì gợi ý ý đúng.
Trả về JSON: {"correct": true/false, "feedback": "..."}`,
        1024,
      );
      return Response.json({ correct: raw.correct === true, feedback: str(raw.feedback, 400) });
    }
    if (body.task === "chat") {
      const message = str(body.message, 600);
      const question = str(body.question, 400);
      const context = str(body.context, 4000);
      if (!message) return Response.json({ error: "message required" }, { status: 400 });
      const raw = await askJson<{ reply?: unknown }>(
        `Bạn là bạn mèo học tập thân thiện, đang ôn bài với một học sinh THPT${question ? ` (câu đang làm: "${question}")` : ""}.
${context ? `Nội dung bài học:\n${context}\n` : ""}Học sinh nói: "${message}"
Trả lời ngắn gọn 1-3 câu, dễ đọc to, xưng "mình" gọi "bạn". Nếu học sinh hỏi đáp án câu đang làm thì chỉ gợi ý, không nói thẳng đáp án.
Trả về JSON: {"reply": "..."}`,
        1024,
      );
      return Response.json({ reply: str(raw.reply, 600) });
    }
    return Response.json({ error: "unknown task" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: String((e as Error)?.message ?? e).slice(0, 200) }, { status: 503 });
  }
}
