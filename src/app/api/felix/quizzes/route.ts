// The felixai.vn exercise library ("Kho học liệu", type Bài tập), read through this server so the
// API key stays here:
//   GET                -> { items: LibraryItem[] }      (felixai.vn /api/v1/quiz/list)
//   GET ?id=<quiz id>  -> { questions: PracticeQuestion[] } (felixai.vn /api/v1/quiz/<id>)
// Needs FELIX_API_URL (e.g. https://felixai.vn) and FELIX_API_TOKEN, an API key FelixAI issues
// for this app; without them it answers 503 "not configured". felixai.vn's API isn't documented to
// this app, so the reader below accepts the field names such an API commonly uses; check them
// against a real reply when the key arrives.
import type { PracticeQuestion } from "@/lib/practice/bank";
import type { LibraryItem } from "@/lib/practice/library";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const env = (name: string) => process.env[name]?.trim() || "";
type Obj = Record<string, unknown>;
const pick = (o: Obj, ...keys: string[]) => keys.map((k) => o[k]).find((v) => v !== undefined && v !== null && v !== "");
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => (typeof v === "number" ? v : Number.isFinite(Number(v)) ? Number(v) : null);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : v && typeof v === "object" ? list(pick(v as Obj, "items", "data", "results", "quizzes", "rows")) : []);

async function felix(path: string): Promise<unknown> {
  const base = env("FELIX_API_URL").replace(/\/+$/, "");
  const token = env("FELIX_API_TOKEN");
  if (!base || !token) throw new Error("not configured");
  const r = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
  if (!r.ok) throw new Error(`felixai.vn HTTP ${r.status}`);
  return r.json();
}

function toItem(q: Obj): LibraryItem | null {
  const id = str(pick(q, "id", "_id", "uuid"));
  if (!id) return null;
  const subject = pick(q, "subject", "mon_hoc", "monHoc", "subjectName");
  const grade = pick(q, "grade", "lop", "className", "gradeName");
  const questions = pick(q, "questions", "cau_hoi");
  const created = pick(q, "createdAt", "created_at", "thoi_gian_tao");
  return {
    id,
    source: "felix",
    title: str(pick(q, "title", "name", "ten")) || "Bài tập",
    subject: str(subject && typeof subject === "object" ? pick(subject as Obj, "name", "ten") : subject),
    grade: (() => {
      const g = str(grade && typeof grade === "object" ? pick(grade as Obj, "name", "ten") : grade);
      return /^\d+$/.test(g) ? `Lớp ${g}` : g;
    })(),
    count: num(pick(q, "questionCount", "question_count", "so_cau", "totalQuestions")) ?? (Array.isArray(questions) ? questions.length : 0),
    minutes: num(pick(q, "duration", "minutes", "thoi_gian", "timeLimit")),
    createdAt: created ? new Date(str(created)).getTime() || Date.now() : Date.now(),
    context: "",
  };
}

const LETTERS = "ABCDEFGH";
function toQuestion(q: Obj, i: number): PracticeQuestion | null {
  const prompt = str(pick(q, "content", "question", "prompt", "text", "noi_dung"));
  if (!prompt) return null;
  const raw = list(pick(q, "options", "answers", "choices", "lua_chon")).length ? list(pick(q, "options", "answers", "choices", "lua_chon")) : ((pick(q, "options", "choices") as unknown[]) ?? []);
  const options = (Array.isArray(raw) ? raw : []).map((o) => (typeof o === "string" ? o : str(pick(o as Obj, "content", "text", "label", "value")))).filter(Boolean);
  const type = str(pick(q, "type", "kind", "dang"));
  const trueFalse = /true|dung_sai|đúng/i.test(type) && options.length < 2;
  const opts = trueFalse ? ["Đúng", "Sai"] : options;
  // The right answer, as given: the option's text, its letter, its index, or a flag on the option.
  let answer = str(pick(q, "answer", "correctAnswer", "correct_answer", "dap_an"));
  const flagged = (Array.isArray(raw) ? raw : []).findIndex((o) => o && typeof o === "object" && (pick(o as Obj, "isCorrect", "is_correct", "correct") === true));
  if (flagged >= 0) answer = opts[flagged];
  else if (/^[A-H]$/i.test(answer) && opts.length) answer = opts[LETTERS.indexOf(answer.toUpperCase())] ?? answer;
  else if (/^\d+$/.test(answer) && opts.length) answer = opts[Number(answer)] ?? answer;
  else if (trueFalse) answer = /^(true|đúng|d|1)$/i.test(answer) ? "Đúng" : "Sai";
  if (!answer) return null;
  return { id: `f${i + 1}`, prompt, options: opts.length >= 2 ? opts : undefined, answer, explain: str(pick(q, "explanation", "explain", "giai_thich")) };
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  try {
    if (id) {
      if (!/^[\w-]{1,80}$/.test(id)) return Response.json({ error: "bad id" }, { status: 400 });
      const raw = (await felix(`/api/v1/quiz/${id}`)) as Obj;
      const body = (pick(raw, "data", "quiz") as Obj) ?? raw;
      const questions = list(pick(body, "questions", "cau_hoi")).map(toQuestion).filter((q): q is PracticeQuestion => !!q);
      if (!questions.length) throw new Error("no questions the cat can ask");
      return Response.json({ questions });
    }
    const items = list(await felix("/api/v1/quiz/list?limit=50&sort=newest")).map(toItem).filter((x): x is LibraryItem => !!x);
    return Response.json({ items });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    return Response.json({ error: msg.slice(0, 200) }, { status: msg === "not configured" ? 503 : 502 });
  }
}
