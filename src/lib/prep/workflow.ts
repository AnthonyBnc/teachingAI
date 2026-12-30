// A lesson being prepared: the plan, what was read from it, and every version of its teaching
// script. Versions are never changed: an edit, an AI change or a restore adds a new one, and the
// class teaches the approved one. The functions return a new lesson and don't store it.
import type { GeneratedLesson, LessonQuestion, LessonTier } from "./lesson";
import { slug } from "./lesson";
import { SCHEMA, type Activity, type Issue, type PlanData } from "./script";

export type PrepState = "analysis_review" | "script_review" | "script_approved";

export interface ScriptVersion {
  n: number;
  at: number;
  by: "ai" | "draft" | "teacher";
  /** What changed. */
  note: string;
  /** The version of the plan data it was written from. */
  dataVersion: number;
  activities: Activity[];
  /** The AI's review of this version, once asked for. */
  review?: Issue[];
}

export interface PrepLesson {
  schema: number;
  id: string;
  tier: LessonTier;
  /** The document the teacher brought: a lesson plan, or a finished teaching script. */
  plan: string;
  /** Missing: a lesson plan. */
  source?: "script";
  /** What the import of the teacher's own script changed or left out, until they have seen it. */
  notes?: Issue[];
  data: PlanData;
  /** Goes up when the teacher confirms changed plan data. */
  dataVersion: number;
  dataBy: "ai" | "draft";
  state: PrepState;
  versions: ScriptVersion[];
  approved: number | null;
  createdAt: number;
  updatedAt: number;
}

/** Old versions kept; the approved one always is. */
const KEEP = 20;

const touch = (l: PrepLesson): PrepLesson => ({ ...l, updatedAt: Date.now() });

export function newLesson(plan: string, tier: LessonTier, data: PlanData, by: "ai" | "draft"): PrepLesson {
  const now = Date.now();
  return { schema: SCHEMA, id: crypto.randomUUID().slice(0, 8), tier, plan, data, dataVersion: 1, dataBy: by, state: "analysis_review", versions: [], approved: null, createdAt: now, updatedAt: now };
}

export const latest = (l: PrepLesson): ScriptVersion | undefined => l.versions[l.versions.length - 1];

/** The plan was read again: the scripts written so far stay in the history. */
export function reanalyzed(l: PrepLesson, plan: string, tier: LessonTier, data: PlanData, by: "ai" | "draft"): PrepLesson {
  return touch({ ...l, plan, tier, data, dataBy: by, dataVersion: l.dataVersion + 1, state: "analysis_review" });
}

/** Sets the document the lesson comes from, and what its import reported. */
export function fromDocument(l: PrepLesson, source: "plan" | "script", notes: Issue[] = []): PrepLesson {
  return { ...l, source: source === "script" ? "script" : undefined, notes: notes.length ? notes : undefined };
}

export function confirmData(l: PrepLesson, data: PlanData): PrepLesson {
  const changed = JSON.stringify(data) !== JSON.stringify(l.data);
  return touch({ ...l, data, dataVersion: l.dataVersion + (changed ? 1 : 0) });
}

export function addVersion(l: PrepLesson, activities: Activity[], by: ScriptVersion["by"], note: string, dataVersion = l.dataVersion): PrepLesson {
  const n = (latest(l)?.n ?? 0) + 1;
  const all = [...l.versions, { n, at: Date.now(), by, note, dataVersion, activities: structuredClone(activities) }];
  const versions = all.filter((v, i) => i >= all.length - KEEP || v.n === l.approved);
  return touch({ ...l, versions, state: "script_review" });
}

export function setReview(l: PrepLesson, n: number, review: Issue[]): PrepLesson {
  return touch({ ...l, versions: l.versions.map((v) => (v.n === n ? { ...v, review } : v)) });
}

/** Approves the newest version. */
export function approve(l: PrepLesson): PrepLesson {
  const v = latest(l);
  return v ? touch({ ...l, approved: v.n, state: "script_approved" }) : l;
}

export const className = (l: PrepLesson) => `${slug(l.data.title)}-${l.id}.lesson`;

/** The approved script as the lesson the class opens; null until one is approved. */
export function toClassLesson(l: PrepLesson): GeneratedLesson | null {
  const v = l.versions.find((x) => x.n === l.approved);
  if (!v) return null;
  const pro = l.tier === "pro";
  return {
    name: className(l),
    title: l.data.title,
    subject: l.data.subject,
    grade: l.data.grade,
    objectives: l.data.objectives.map((o) => o.text),
    tier: l.tier,
    plan: l.plan,
    // The line that leads to a slide is said as it appears, after the class has answered the last question.
    // Hints after a wrong answer and follow-up questions are part of the Pro plan.
    slides: v.activities
      .flatMap((a) => a.parts)
      .map((p, i, all) => {
        const lead = all[i - 1]?.transition?.trim();
        const { hint, followUp, ...question } = p.question ?? {};
        return { ...p, teach: lead ? [lead, ...p.teach] : p.teach, ...(p.question && !pro ? { question: question as LessonQuestion } : {}) };
      }),
    createdAt: v.at,
    prepId: l.id,
    by: v.by === "draft" ? "draft" : "ai",
  };
}

/** A lesson saved before there were scripts, as one activity holding all its slides. */
export function fromOldLesson(o: GeneratedLesson): PrepLesson {
  const id = "a1";
  const data: PlanData = {
    schema: SCHEMA,
    title: o.title,
    subject: o.subject,
    grade: o.grade,
    minutes: null,
    objectives: o.objectives.map((text, i) => ({ id: `m${i + 1}`, text })),
    activities: [{ id, name: "Bài giảng", type: "knowledge", minutes: null, content: [] }],
    assessment: [],
    resources: [],
    warnings: ["Bài này được soạn trước khi có bước phân tích kế hoạch. Phân tích lại để có đủ hoạt động và thời lượng."],
  };
  const l = newLesson(o.plan, o.tier, data, o.by);
  return addVersion(l, [{ id, name: "Bài giảng", type: "knowledge", minutes: null, objectiveIds: data.objectives.map((x) => x.id), students: "", expected: "", resources: [], parts: o.slides }], o.by, "Bài soạn trước đây");
}
