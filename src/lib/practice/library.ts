// The exercise library ("Kho bài tập") the cat practises from, shaped like felixai.vn's Kho học
// liệu: exercises FelixAI wrote (synced from felixai.vn through /api/felix when connected), the
// built-in originals, and the teacher's own (practice sets made in "Soạn bài").
import { DEMO_CONTEXT, DEMO_QUESTIONS, type PracticeQuestion } from "./bank";
import { listSessions } from "@/lib/prep/sessions";
import { SMART_MATH_1_U1L1, SMART_MATH_1_U1L1_CONTEXT } from "./smart-math";

export type LibrarySource = "felix" | "original" | "mine";

export interface LibraryItem {
  id: string;
  source: LibrarySource;
  title: string;
  subject: string;
  grade: string;
  /** Number of questions (known before the questions are loaded, for FelixAI's). */
  count: number;
  minutes: number | null;
  createdAt: number;
  /** Missing for a FelixAI exercise until it is opened. */
  questions?: PracticeQuestion[];
  context: string;
}

export const SOURCES: { id: LibrarySource; label: string }[] = [
  { id: "felix", label: "FelixAI soạn" },
  { id: "original", label: "Học liệu gốc" },
  { id: "mine", label: "Của thầy/cô" },
];

const ORIGINALS: LibraryItem[] = [
  {
    id: "smart-math-1-u1-l1",
    source: "original",
    title: "Smart Math 1 · Unit 1 · Lesson 1: Numbers from 0 to 5",
    subject: "Toán bằng tiếng Anh",
    grade: "Lớp 1",
    count: SMART_MATH_1_U1L1.length,
    minutes: 15,
    createdAt: Date.UTC(2026, 11, 28),
    questions: SMART_MATH_1_U1L1,
    context: SMART_MATH_1_U1L1_CONTEXT,
  },
  { id: "demo-quang-hop", source: "original", title: "Quang hợp", subject: "Sinh học", grade: "Lớp 11", count: DEMO_QUESTIONS.length, minutes: 15, createdAt: Date.UTC(2026, 11, 1), questions: DEMO_QUESTIONS, context: DEMO_CONTEXT },
];

/** The teacher's practice sets from "Soạn bài". */
function mine(): LibraryItem[] {
  return listSessions().flatMap((s) =>
    s.practice.map((p) => ({ id: `set-${p.id}`, source: "mine" as const, title: p.title, subject: s.subject, grade: s.grade, count: p.questions.length, minutes: null, createdAt: p.createdAt, questions: p.questions, context: p.context })),
  );
}

export interface FelixStatus {
  connected: boolean;
  /** Why it isn't, in Vietnamese, when it isn't. */
  reason?: string;
}

/** FelixAI's exercises, through this app's server (it holds the felixai.vn API key). */
async function felix(): Promise<{ items: LibraryItem[]; status: FelixStatus }> {
  try {
    const r = await fetch("/api/felix/quizzes", { cache: "no-store" });
    const j = (await r.json()) as { items?: LibraryItem[]; error?: string };
    if (!r.ok) return { items: [], status: { connected: false, reason: j.error === "not configured" ? "Chưa kết nối kho felixai.vn (cần FELIX_API_URL và FELIX_API_TOKEN trong .env.local)." : `Không đọc được kho felixai.vn (${j.error ?? r.status}).` } };
    return { items: (j.items ?? []).map((x) => ({ ...x, source: "felix" as const })), status: { connected: true } };
  } catch (e) {
    return { items: [], status: { connected: false, reason: `Không đọc được kho felixai.vn (${(e as Error).message}).` } };
  }
}

export async function listLibrary(): Promise<{ items: LibraryItem[]; felix: FelixStatus }> {
  const f = await felix();
  return { items: [...f.items, ...ORIGINALS, ...mine()].sort((a, b) => b.createdAt - a.createdAt), felix: f.status };
}

/** The questions of an exercise, loading a FelixAI one from felixai.vn. */
export async function openItem(item: LibraryItem): Promise<PracticeQuestion[]> {
  if (item.questions) return item.questions;
  const r = await fetch(`/api/felix/quizzes?id=${encodeURIComponent(item.id)}`, { cache: "no-store" });
  const j = (await r.json()) as { questions?: PracticeQuestion[]; error?: string };
  if (!r.ok || !j.questions?.length) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j.questions;
}
