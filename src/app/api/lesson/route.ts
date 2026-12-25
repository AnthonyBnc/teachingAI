// Builds a lesson from the teacher's lesson plan (Gemini):
//   POST { plan, title?, subject?, grade?, count, tier } -> { title, subject, grade, objectives, slides }
// Without GEMINI_API_KEY, or if Gemini fails, it answers 503 and the page makes a draft from the
// plan's own headings instead.
import { ThinkingLevel } from "@google/genai";
import { askJson } from "@/lib/ai/json";
import type { LessonSlide } from "@/lib/prep/lesson";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);

function cleanSlides(raw: unknown, pro: boolean): LessonSlide[] {
  const slides = Array.isArray((raw as { slides?: unknown })?.slides) ? (raw as { slides: unknown[] }).slides : [];
  return slides
    .map((s) => {
      const o = s as Record<string, unknown>;
      const q = o.question as Record<string, unknown> | undefined;
      const options = q ? list(q.options, 4, 120) : [];
      const answer = q ? str(q.answer, 200) : "";
      const question =
        q && str(q.prompt, 300) && answer && (!options.length || options.includes(answer))
          ? { prompt: str(q.prompt, 300), options, answer, ...(pro && str(q.hint, 300) ? { hint: str(q.hint, 300) } : {}) }
          : undefined;
      return { title: str(o.title, 90), bullets: list(o.bullets, 6, 140), teach: list(o.teach, 8, 300), ...(question ? { question } : {}) };
    })
    .filter((s) => s.title && s.teach.length)
    .slice(0, 14);
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const plan = str(body.plan, 24_000);
  if (plan.length < 40) return Response.json({ error: "plan required" }, { status: 400 });
  const pro = body.tier === "pro";
  const count = Math.min(pro ? 12 : 8, Math.max(3, Number(body.count) || 6));
  const hint = [str(body.title, 120) && `Tên bài: ${str(body.title, 120)}`, str(body.subject, 60) && `Môn: ${str(body.subject, 60)}`, str(body.grade, 30) && `Lớp: ${str(body.grade, 30)}`].filter(Boolean).join(". ");
  try {
    const raw = await askJson<Record<string, unknown>>(
      `Bạn là giáo viên giỏi ở Việt Nam. Từ KẾ HOẠCH BÀI DẠY dưới đây, soạn bài giảng chi tiết để một cô giáo AI đứng lớp giảng trên slide.
${hint ? `${hint}.\n` : ""}Yêu cầu:
- Đúng ${count} slide theo tiến trình của kế hoạch (slide đầu là slide tiêu đề; slide cuối là củng cố/tóm tắt).
- Mỗi slide: "title" ngắn; "bullets" 2-5 ý ngắn (dưới 15 từ) để chiếu lên bảng; "teach" là lời cô giảng, 3-6 câu ngắn, dễ đọc to, giọng thân thiện, xưng "cô" gọi "các em", giải thích bám đúng kế hoạch, có ví dụ gần gũi.
- ${pro ? "Hầu hết slide nội dung có" : "Khoảng một nửa slide nội dung có"} "question": câu hỏi kiểm tra trắc nghiệm 4 lựa chọn ("options", "answer" giống hệt một lựa chọn)${pro ? ' và "hint" là gợi ý khi học sinh trả lời sai (không nói đáp án)' : ""}.
- Không bịa kiến thức ngoài kế hoạch; giữ đúng thuật ngữ, công thức trong kế hoạch.
Trả về JSON: {"title":"...","subject":"...","grade":"...","objectives":["..."],"slides":[{"title":"...","bullets":["..."],"teach":["..."],"question":{"prompt":"...","options":["...","...","...","..."],"answer":"..."${pro ? ',"hint":"..."' : ""}}}]}

KẾ HOẠCH BÀI DẠY:
${plan}`,
      16_384,
      { timeoutMs: 90_000, tag: "api/lesson", thinking: [ThinkingLevel.LOW, ThinkingLevel.MINIMAL] },
    );
    const slides = cleanSlides(raw, pro);
    if (slides.length < 2) throw new Error("no slides");
    return Response.json({ title: str(raw.title, 120), subject: str(raw.subject, 60), grade: str(raw.grade, 30), objectives: list(raw.objectives, 6, 200), slides });
  } catch (e) {
    return Response.json({ error: String((e as Error)?.message ?? e).slice(0, 200) }, { status: 503 });
  }
}
