// "Phiên soạn bài" as on felixai.vn: a title, a class and a subject, and the learning materials
// made for it: the lesson plan and teaching script (a PrepLesson), and practice sets for the cat.
// Kept in this browser, like the lessons themselves.
import type { PracticeQuestion } from "@/lib/practice/bank";
import type { PrepLesson } from "./workflow";

export interface PracticeSet {
  id: string;
  title: string;
  questions: PracticeQuestion[];
  /** What the cat may draw on when the student asks something. */
  context: string;
  createdAt: number;
}

export interface PrepSession {
  id: string;
  title: string;
  grade: string;
  subject: string;
  /** The lesson plan and teaching script made in this session. */
  lessonId?: string;
  practice: PracticeSet[];
  createdAt: number;
  updatedAt: number;
}

const PREFIX = "prep-session:";
const SET = "practice-set:";

export const GRADES = ["Lớp 1", "Lớp 2", "Lớp 3", "Lớp 4", "Lớp 5", "Lớp 6", "Lớp 7", "Lớp 8", "Lớp 9", "Lớp 10", "Lớp 11", "Lớp 12"];
export const SUBJECTS = ["Trí tuệ nhân tạo", "Tiếng Anh", "Toán", "Toán bằng tiếng Anh", "Ngữ văn", "Khoa học", "Sinh học", "Vật lí", "Hóa học", "Lịch sử", "Địa lí", "Tin học"];

const read = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

export function listSessions(): PrepSession[] {
  const all: PrepSession[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const s = read<PrepSession>(key);
      if (s?.id) all.push({ ...s, practice: s.practice ?? [] });
    }
  } catch {
    /* storage blocked */
  }
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const loadSession = (id: string): PrepSession | null => read<PrepSession>(PREFIX + id);

/** Throws when it can't be stored. */
export function saveSession(s: PrepSession): PrepSession {
  const next = { ...s, updatedAt: Date.now() };
  localStorage.setItem(PREFIX + s.id, JSON.stringify(next));
  for (const p of next.practice) localStorage.setItem(SET + p.id, JSON.stringify(p));
  return next;
}

export function removeSession(s: PrepSession) {
  localStorage.removeItem(PREFIX + s.id);
  for (const p of s.practice) localStorage.removeItem(SET + p.id);
}

export function newSession(title: string, grade: string, subject: string): PrepSession {
  const now = Date.now();
  const day = new Date(now).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  return { id: crypto.randomUUID().slice(0, 8), title: title.trim() || `Soạn bài ${subject} ${grade.toLowerCase()} (${day})`, grade, subject, practice: [], createdAt: now, updatedAt: now };
}

/** Lessons prepared before there were sessions each get one, so nothing goes missing. */
export function adoptLessons(lessons: PrepLesson[]): PrepSession[] {
  const sessions = listSessions();
  const linked = new Set(sessions.map((s) => s.lessonId));
  for (const l of lessons) {
    if (linked.has(l.id)) continue;
    const s = { ...newSession(l.data.title, l.data.grade, l.data.subject), lessonId: l.id, createdAt: l.createdAt };
    try {
      sessions.push(saveSession(s));
    } catch {
      /* storage full */
    }
  }
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const loadPracticeSet = (id: string): PracticeSet | null => read<PracticeSet>(SET + id);
