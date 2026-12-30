// The two things "Soạn bài" is built around (see the product blueprint):
//   PlanData  what the teacher's lesson plan (kế hoạch bài dạy) says, for the teacher to confirm
//   Activity  one activity of the teaching script (kịch bản dạy học), written from that data
// The script the teacher approves is the only source for the slides and the 3D teacher's class.
// Everything the AI returns goes through the clean* functions here, on the server.
import { looksVietnamese } from "@/lib/gemini-voice/voices";
import { splitSentences } from "@/lib/utils";
import { guessEmoji } from "./images";
import { dropLastPause, readCues, spokenLines } from "./cues";
import type { LessonQuestion, LessonSlide } from "./lesson";

export const SCHEMA = 1;
/** Longest lesson plan read, in characters. */
export const MAX_PLAN = 60_000;

export const ACTIVITY_TYPES = {
  warm_up: "Khởi động",
  knowledge: "Hình thành kiến thức",
  practice: "Luyện tập",
  apply: "Vận dụng",
  wrap_up: "Củng cố",
} as const;
export type ActivityType = keyof typeof ACTIVITY_TYPES;

export interface Objective {
  id: string;
  text: string;
}

export interface PlanActivity {
  id: string;
  name: string;
  type: ActivityType;
  /** null: the plan doesn't say. */
  minutes: number | null;
  /** The minutes are a suggestion, not something the plan says. */
  guessed?: boolean;
  /** What the plan has for this activity, close to its own words. */
  content: string[];
}

export interface PlanData {
  schema: number;
  title: string;
  subject: string;
  grade: string;
  minutes: number | null;
  objectives: Objective[];
  activities: PlanActivity[];
  assessment: string[];
  resources: string[];
  /** What is missing or unclear in the plan. */
  warnings: string[];
}

export interface Activity {
  /** The plan activity it was written from. */
  id: string;
  name: string;
  type: ActivityType;
  minutes: number | null;
  objectiveIds: string[];
  /** What the students do. */
  students: string;
  /** The answers or results to expect from them. */
  expected: string;
  resources: string[];
  /** What is on the board and what the teacher says, slide by slide. */
  parts: LessonSlide[];
}

/** The boxes of the script editor an issue can point at. */
export const FIELDS = ["minutes", "objectives", "students", "expected", "title", "bullets", "teach", "transition", "goal", "look", "delivery", "question", "options", "answer", "hint", "why", "followUp"] as const;
export type Field = (typeof FIELDS)[number];

export interface Issue {
  level: "error" | "warn";
  activityId?: string;
  /** Which slide of the activity, from 0. */
  part?: number;
  field?: Field;
  /** With field "objectives": the one to tick. */
  objectiveId?: string;
  text: string;
}

// ---------------------------------------------------------------- cleaning AI output

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const list = (v: unknown, n: number, max: number) => arr(v).map((x) => str(x, max)).filter(Boolean).slice(0, n);
const mins = (v: unknown) => {
  const n = Math.round(Number(v));
  return v !== null && v !== "" && Number.isFinite(n) && n > 0 && n <= 300 ? n : null;
};
const type = (v: unknown, name: string): ActivityType => (typeof v === "string" && v in ACTIVITY_TYPES ? (v as ActivityType) : guessType(name));

/** Keeps ids that came back from the page, and gives new entries the next free one. */
function withIds<T extends object>(items: T[], given: unknown[], prefix: string): (T & { id: string })[] {
  const used = new Set<string>();
  const kept = given.map((g) => {
    const id = str(obj(g).id, 10);
    if (!new RegExp(`^${prefix}\\d+$`).test(id) || used.has(id)) return "";
    used.add(id);
    return id;
  });
  let n = 0;
  return items.map((item, i) => {
    let id = kept[i];
    while (!id) {
      n += 1;
      if (!used.has(`${prefix}${n}`)) used.add((id = `${prefix}${n}`));
    }
    return { ...item, id };
  });
}

export function guessType(name: string): ActivityType {
  if (/khởi động|mở đầu|đặt vấn đề|warm/i.test(name)) return "warm_up";
  if (/luyện tập|bài tập|thực hành/i.test(name)) return "practice";
  if (/vận dụng|mở rộng/i.test(name)) return "apply";
  if (/củng cố|tổng kết|dặn dò|kết thúc/i.test(name)) return "wrap_up";
  return "knowledge";
}

export function cleanPlanData(raw: unknown): PlanData {
  const o = obj(raw);
  const rows = arr(o.activities).filter((a) => str(obj(a).name, 120)).slice(0, 12);
  const goals = arr(o.objectives).map((x) => (typeof x === "string" ? { text: x } : obj(x))).filter((x) => str(x.text, 300)).slice(0, 12);
  const activities = withIds(
    rows.map((a) => {
      const x = obj(a);
      const name = str(x.name, 120);
      return { name, type: type(x.type, name), minutes: mins(x.minutes), ...(x.guessed === true && mins(x.minutes) ? { guessed: true } : {}), content: list(x.content, 30, 600) };
    }),
    rows,
    "a",
  );
  return {
    schema: SCHEMA,
    title: str(o.title, 120),
    subject: str(o.subject, 60),
    grade: str(o.grade, 30),
    minutes: mins(o.minutes),
    objectives: withIds(goals.map((x) => ({ text: str(x.text, 300) })), goals, "m"),
    activities,
    assessment: list(o.assessment, 10, 300),
    resources: list(o.resources, 15, 200),
    warnings: list(o.warnings, 10, 300),
  };
}

/** The optional short texts that are there. */
const texts = <K extends string>(raw: Raw, keys: readonly K[]): Partial<Record<K, string>> =>
  Object.fromEntries(keys.map((k) => [k, str(raw[k], 300)]).filter(([, v]) => v)) as Partial<Record<K, string>>;

/** `own`: the teacher's own question, kept without its answer when that is missing or unclear. */
function cleanQuestion(raw: unknown, own: boolean): LessonQuestion | undefined {
  const q = obj(raw);
  const prompt = str(q.prompt, 300);
  let answer = str(q.answer, 200);
  const options = list(q.options, 4, 120);
  if (own && options.length && !options.includes(answer)) answer = options["ABCD".indexOf(answer.replace(/[.)\s]/g, "").toUpperCase() || "?")] ?? "";
  if (own && prompt && !answer) return { prompt, options, answer };
  if (!prompt || !answer || (options.length && !options.includes(answer))) return undefined;
  const wait = Math.round(Number(q.wait));
  return { prompt, options, answer, ...texts(q, ["hint", "why", "followUp"]), ...(wait > 0 ? { wait: Math.min(60, Math.max(3, wait)) } : {}) };
}

/** One activity as the AI wrote it, tied to the one it was written from; null if there is nothing to teach. */
export function cleanActivity(raw: unknown, of: Pick<PlanActivity, "id" | "name" | "type" | "minutes">, objectives: Objective[], own = false): Activity | null {
  const o = obj(raw);
  const parts = arr(o.parts)
    .map((p): LessonSlide => {
      const x = obj(p);
      const question = cleanQuestion(x.question, own);
      // What the AI wrote to be said once the question is answered follows it, at its cue.
      const after = list(x.after, 40, 800);
      const before = list(x.teach, 40, 800);
      const cued = !question || !after.length || readCues(before).askAfter !== null;
      const teach = [...before, ...(cued ? [] : ["[question]"]), ...after];
      const v = obj(x.visual);
      const emoji = str(v.emoji, 12);
      const query = str(v.query, 80);
      const image = /^https:\/\/upload\.wikimedia\.org\//.test(str(v.image, 600)) ? str(v.image, 600) : "";
      const visual = emoji || query || image ? { ...(emoji ? { emoji } : {}), ...(query ? { query } : {}), ...(image ? { image, credit: str(v.credit, 200), ...texts(v, ["shows"]) } : {}) } : undefined;
      return { title: str(x.title, 90), bullets: list(x.bullets, 6, 140), teach: own ? teach : dropLastPause(teach), ...(question ? { question } : {}), ...texts(x, ["goal", "look", "delivery", "transition"]), ...(visual ? { visual } : {}) };
    })
    .filter((p) => p.title && (own || spokenLines(p.teach).length))
    .slice(0, 16);
  if (!parts.length) return null;
  const known = new Set(objectives.map((x) => x.id));
  return {
    id: of.id,
    name: str(o.name, 120) || of.name,
    type: of.type,
    minutes: mins(o.minutes) ?? of.minutes,
    objectiveIds: [...new Set(list(o.objectiveIds, 12, 10))].filter((id) => known.has(id)),
    students: str(o.students, 600),
    expected: str(o.expected, 600),
    resources: list(o.resources, 8, 160),
    parts,
  };
}

/**
 * The script in the plan's own order: every confirmed activity is there. One the AI left out gets
 * the built-in draft, and is reported.
 */
export function cleanScript(raw: unknown, data: PlanData, count: number): { activities: Activity[]; drafted: string[] } {
  const given = arr(obj(raw).activities);
  const drafts = draftScript(data, count);
  const drafted: string[] = [];
  const activities = data.activities.map((a, i) => {
    // The AI sometimes gives an activity's slides in two pieces under the same id: both belong.
    const pieces = given.map(obj).filter((g) => g.id === a.id);
    const made = cleanActivity(pieces.length ? { ...pieces[0], parts: pieces.flatMap((g) => arr(g.parts)) } : null, a, data.objectives);
    if (!made) drafted.push(a.name);
    // The plan's own time is kept; the AI only fills in what is missing.
    return made ? { ...made, minutes: a.minutes ?? made.minutes } : drafts[i];
  });
  if (drafted.length === activities.length) throw new Error("no activities");
  return { activities, drafted };
}

export function cleanIssues(raw: unknown, activities: Activity[]): Issue[] {
  return arr(obj(raw).issues)
    .map((x): Issue => {
      const o = obj(x);
      const id = str(o.activityId, 10);
      const issue: Issue = { level: o.level === "error" ? "error" : "warn", text: str(o.text, 300) };
      const activity = activities.find((a) => a.id === id);
      if (!activity) return issue;
      const part = Number(o.slide) - 1;
      const field = FIELDS.find((f) => f === o.field);
      return { ...issue, activityId: id, ...(activity.parts[part] ? { part } : {}), ...(field ? { field } : {}) };
    })
    .filter((i) => i.text)
    .slice(0, 12);
}

// ---------------------------------------------------------------- quality checks without AI

/** Spoken Vietnamese syllables and English words a minute, at a classroom pace. */
export const PACE = { vi: 150, en: 120 };
export const speechMinutes = (a: Activity) => {
  const said = a.parts.flatMap((p) => [...spokenLines(p.teach), p.question?.prompt ?? ""]).join(" ");
  return said.split(/\s+/).filter(Boolean).length / PACE[looksVietnamese(said) ? "vi" : "en"];
};

/** How much of an activity is the teacher talking; the rest is for the students and their answers. */
const TALK: Record<ActivityType, number> = { warm_up: 0.3, knowledge: 0.4, practice: 0.3, apply: 0.3, wrap_up: 0.25 };
/** Longest talk on one slide, in minutes: more needs another slide. */
const SLIDE_TALK = 2;
export const talkMinutes = (a: Pick<PlanActivity, "type" | "minutes">, slides: number) => Math.min((a.minutes ?? slides * 3) * TALK[a.type], slides * SLIDE_TALK);

/** `count` slides shared out by how long each activity talks, and the English words to say in each. */
export function pacing(data: PlanData, count: number): { id: string; slides: number; words: number }[] {
  const slides = data.activities.map(() => 1);
  const load = (i: number) => ((data.activities[i].minutes ?? 5) * TALK[data.activities[i].type]) / slides[i];
  for (let n = slides.length; n < count; n++) slides[slides.reduce((best, _, i) => (load(i) > load(best) ? i : best), 0)] += 1;
  return data.activities.map((a, i) => ({ id: a.id, slides: slides[i], words: Math.round((talkMinutes(a, slides[i]) * PACE.en) / 10) * 10 }));
}

/** Far less to say than the activity's time calls for. */
const tooShort = (a: Activity) => !!a.minutes && speechMinutes(a) < talkMinutes(a, a.parts.length) * 0.6;

export const totalMinutes = (list: { minutes: number | null }[]) => list.reduce((n, a) => n + (a.minutes ?? 0), 0);

/**
 * The activity most likely meant to teach an objective, by shared words: names and slide titles
 * count double. A warm-up counts less, and a spoken line that reads the objective out doesn't count.
 */
export function closestActivity(objective: string, activities: Activity[]): Activity | undefined {
  const flat = (s: string) => (s.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
  const said = flat(objective);
  const wanted = [...new Set(said.split(" "))];
  const words = (lines: string[]) => new Set(lines.map(flat).flatMap((l) => l.split(" ")));
  let best: { a: Activity; n: number } | undefined;
  for (const a of activities) {
    const names = words([a.name, ...a.parts.map((p) => p.title)]);
    const body = words([a.students, a.expected, ...a.parts.flatMap((p) => [...p.bullets, ...p.teach, p.question?.prompt ?? ""])].filter((l) => !flat(l).includes(said)));
    const n = wanted.reduce((sum, w) => sum + (names.has(w) ? 2 : body.has(w) ? 1 : 0), 0) * (a.type === "warm_up" ? 0.6 : 1);
    if (!best || n > best.n) best = { a, n };
  }
  return best?.a;
}

/** Objectives, timing and questions, checked by rule each time the script changes. */
export function checkScript(data: PlanData, activities: Activity[], own = false): Issue[] {
  const issues: Issue[] = [];
  for (const o of data.objectives) if (!activities.some((a) => a.objectiveIds.includes(o.id))) issues.push({ level: "warn", activityId: closestActivity(o.text, activities)?.id, field: "objectives", objectiveId: o.id, text: `Chưa hoạt động nào được gắn với mục tiêu: ${o.text}` });
  const total = totalMinutes(activities);
  if (data.minutes && activities.every((a) => a.minutes) && total !== data.minutes) issues.push({ level: "warn", field: "minutes", text: `Tổng thời lượng các hoạt động là ${total} phút, tiết học là ${data.minutes} phút.` });
  for (const a of activities) {
    const at = { activityId: a.id };
    if (!a.minutes) issues.push({ level: "warn", ...at, field: "minutes", text: `${a.name}: chưa có thời lượng.` });
    else if (speechMinutes(a) > a.minutes) issues.push({ level: "warn", ...at, field: "minutes", text: `${a.name}: riêng lời giảng đã khoảng ${Math.ceil(speechMinutes(a))} phút, dài hơn ${a.minutes} phút dự kiến.` });
    if (data.objectives.length && !a.objectiveIds.length) issues.push({ level: "warn", ...at, field: "objectives", text: `${a.name}: chưa gắn với mục tiêu nào.` });
    if (!a.parts.length) issues.push({ level: "error", ...at, text: `${a.name}: chưa có slide nào.` });
    a.parts.forEach((p, i) => {
      const where = `${a.name}, slide ${i + 1}`;
      if (!spokenLines(p.teach).length) issues.push({ level: "error", ...at, part: i, field: "teach", text: `${where}: chưa có lời giảng.` });
      const q = p.question;
      if (!q?.prompt.trim()) return;
      if (!q.answer.trim()) issues.push({ level: "warn", ...at, part: i, field: "answer", text: `${where}: câu hỏi chưa có đáp án, nên cô không chấm được chắc chắn.` });
      else if (q.options.length && !q.options.includes(q.answer)) issues.push({ level: "error", ...at, part: i, field: "answer", text: `${where}: đáp án không trùng với lựa chọn nào.` });
    });
  }
  // How a teacher who brought their own script talks is up to them.
  if (!own) issues.push(...speechIssues(activities));
  if (activities.length && !activities.some((a) => a.parts.some((p) => p.question?.prompt.trim()))) issues.push({ level: "warn", field: "question", text: "Cả bài chưa có câu hỏi nào cho học sinh." });
  return issues;
}

const bare = (s: string) => (s.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
const STOCK = /that'?s wonderful|(?:excellent|great|good) question|welcome to today'?s|(?:great|good) (?:job|work) today|let'?s dive in|unlock the secrets?|in conclusion|without further ado/i;
const PRETENDS = /^(?:yes[,!.]|exactly|correct\b|that'?s right|you'?re right|(?:great|good|excellent) (?:answer|job|idea)|đúng rồi|chính xác)/i;

/** Things that make the teacher sound like a machine: too little said, slides read out, stock phrases, made-up replies. */
function speechIssues(activities: Activity[]): Issue[] {
  const issues: Issue[] = [];
  const said = new Map<string, number>();
  for (const a of activities) {
    if (tooShort(a) && a.parts.some((p) => p.teach.some((t) => t.trim())))
      issues.push({ level: "warn", activityId: a.id, field: "teach", text: `${a.name}: lời giảng quá ngắn (khoảng ${Math.max(1, Math.round(speechMinutes(a) * 60))} giây trong ${a.minutes} phút); nên khoảng ${Math.max(1, Math.round(talkMinutes(a, a.parts.length)))} phút, thêm giải thích và ví dụ.` });
    a.parts.forEach((p, part) => {
      const at = { level: "warn" as const, activityId: a.id, part, field: "teach" as const };
      const where = `${a.name}, slide ${part + 1}`;
      const talk = spokenLines(p.teach);
      const lines = talk.flatMap((t) => splitSentences(t));
      const spoken = ` ${bare(talk.join(" "))} `;
      const points = p.bullets.map(bare).filter((b) => b.split(" ").length >= 4);
      if (points.length >= 2 && points.filter((b) => spoken.includes(` ${b} `)).length > points.length / 2) issues.push({ ...at, text: `${where}: cô đang đọc lại các ý trên bảng thay vì giải thích.` });
      const pretend = lines.find((l, i) => i > 0 && lines[i - 1].trim().endsWith("?") && PRETENDS.test(l.trim()));
      if (pretend) issues.push({ ...at, text: `${where}: cô nói như thể học sinh đã trả lời (“${pretend.trim()}”). Nên chuyển câu hỏi xuống ô câu hỏi để cô dừng lại chờ.` });
      const { askAfter } = readCues(p.teach);
      const next = askAfter === null || !p.question?.prompt.trim() ? "" : splitSentences(talk[askAfter] ?? "")[0]?.trim();
      if (next && (next.endsWith("?") || PRETENDS.test(next))) issues.push({ ...at, text: `${where}: ngay sau chỗ [question] cô ${next.endsWith("?") ? "lại hỏi thêm" : "nói như thể học sinh đã trả lời đúng"} (“${next}”). Nên giảng tiếp bằng một câu giải thích.` });
      const stock = talk.join(" ").match(STOCK);
      if (stock) issues.push({ ...at, text: `${where}: câu “${stock[0]}” nghe khuôn sáo, nên nói cụ thể hơn.` });
      const picture = p.visual?.image ? null : talk.join(" ").match(/\b(?:in|at|see) (?:the|this|that) (?:picture|photo|image)\b|\b(?:this|that) (?:picture|photo)\b|(?:bức|tấm) (?:ảnh|hình|tranh)/i);
      if (picture) issues.push({ ...at, text: `${where}: cô nói tới hình (“${picture[0]}”) nhưng slide không có hình.` });
      for (const l of [...lines, p.transition ?? ""]) {
        const key = bare(l);
        if (key.split(" ").length < 3) continue;
        said.set(key, (said.get(key) ?? 0) + 1);
        if (said.get(key) === 2) issues.push({ ...at, field: l === p.transition ? "transition" : "teach", text: `${where}: câu “${l.trim()}” đã nói ở chỗ khác trong bài.` });
      }
    });
  }
  const openings = activities.flatMap((a) => a.parts.map((p, part) => ({ activityId: a.id, part, start: bare(spokenLines(p.teach)[0] ?? "").split(" ").slice(0, 4).join(" ") }))).filter((o) => o.start.includes(" "));
  const same = openings.map((o) => ({ ...o, n: openings.filter((x) => x.start === o.start).length })).filter((o) => o.n >= 3)[2];
  if (same) issues.push({ level: "warn", activityId: same.activityId, part: same.part, field: "teach", text: `${same.n} slide mở đầu giống nhau (“${same.start}…”), nên đổi cách vào bài.` });
  return issues;
}

// ---------------------------------------------------------------- drafts without AI

/**
 * Reads a plan or a script by its headings. Handles the usual layouts: "I. MỤC TIÊU / II. TIẾN
 * TRÌNH" with numbered steps, and công văn 5512 with "Hoạt động 1: …" sections.
 */
export function readSections(text: string) {
  const rows = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const named = rows.some((l) => /^(\d+[.)]\s*)?hoạt động\s*\d+/i.test(l)); // then only those start an activity
  const minutesIn = (l: string) => mins(l.match(/(\d+)\s*(?:phút|['’′])/i)?.[1] ?? null);
  const goals: string[] = [];
  const resources: string[] = [];
  const activities: Omit<PlanActivity, "id">[] = [];
  let zone: "head" | "goals" | "resources" | "steps" = "head";
  let minutes: number | null = null;
  const meta = { title: "", subject: "", grade: "" };

  for (const row of rows) {
    const bare = row.replace(/^([IVX]+|\d+|[A-Z])[.)]\s*/, "").replace(/^[•\-*+]+\s*/, "");
    const section = /^[IVX]+[.)]\s/.test(row) || row === row.toUpperCase();
    if (section || zone === "head") {
      const next = /mục tiêu|yêu cầu cần đạt/i.test(bare) ? "goals" : /thiết bị|học liệu|chuẩn bị|đồ dùng/i.test(bare) ? "resources" : /tiến trình|hoạt động dạy|các hoạt động/i.test(bare) ? "steps" : null;
      if (next) {
        zone = next;
        continue;
      }
    }
    const starts = named ? /^(\d+[.)]\s*)?hoạt động\s*\d+/i.test(row) : /^\d+[.)]\s/.test(row) || /^(khởi động|mở đầu|hình thành|luyện tập|vận dụng|củng cố)/i.test(row);
    if (starts && row.length < 140 && (named || zone === "steps" || (zone === "head" && PHASE.test(row)))) {
      zone = "steps";
      const name = bare.replace(/\s*[(–-]?\s*(khoảng\s*)?\d+\s*(phút|['’′])\s*\)?/i, "").replace(/[:.\s]+$/, "");
      activities.push({ name: name.slice(0, 120), type: guessType(name), minutes: minutesIn(row), content: [] });
      continue;
    }
    if (zone === "head") {
      minutes ??= /thời lượng|thời gian|tiết/i.test(row) ? minutesIn(row) : null;
      meta.subject ||= (row.match(/môn(?: học)?\s*[:：]\s*([^–\-;,\d]+)/i)?.[1] ?? "").trim();
      meta.grade ||= row.match(/lớp\s*[:：]?\s*\d+/i)?.[0].replace(/\s*[:：]\s*/, " ") ?? "";
      meta.title ||= (row.match(/bài(?: học| dạy)?\s*\d*\s*[:：]\s*(.+)$/i)?.[1] ?? "").trim();
    } else if (zone === "goals") {
      // "1. Kiến thức" only names a group.
      if (!(/^\d+[.)]/.test(row) && bare.length < 40)) goals.push(bare);
    } else if (zone === "resources") resources.push(bare);
    else activities[activities.length - 1]?.content.push(bare);
  }
  if (!activities.length) activities.push({ name: "Nội dung bài học", type: "knowledge", minutes: null, content: rows });

  const missing = activities.filter((a) => !a.minutes).map((a) => a.name);
  const warnings = [
    !goals.length && "Không tìm thấy phần mục tiêu.",
    !minutes && "Chưa ghi thời lượng tiết học.",
    missing.length > 0 && `Chưa ghi thời lượng cho: ${missing.join(", ")}.`,
  ].filter((w): w is string => !!w);
  return { ...meta, minutes, objectives: goals, activities, resources, warnings };
}
const PHASE = /^(\d+[.)]\s*)?(khởi động|mở đầu|hình thành kiến thức|luyện tập|vận dụng|củng cố)(?!\p{L})/iu;

/** The plan read by its headings, when the AI is off or fails. */
export function draftPlanData(plan: string, given: { title: string; subject: string; grade: string }): PlanData {
  const read = readSections(plan);
  return cleanPlanData({ ...read, title: given.title || read.title, subject: given.subject || read.subject, grade: given.grade || read.grade });
}

/**
 * The plan's own lines as a first script, read out by the teacher: four to a slide, or more when
 * that would pass `count` slides (each activity keeps at least one).
 */
export function draftScript(data: PlanData, count: number): Activity[] {
  let per = 4;
  while (per < 30 && 1 + data.activities.reduce((n, a) => n + Math.max(1, Math.ceil(a.content.length / per)), 0) > count) per += 1;
  return data.activities.map((a, i) => {
    const said = a.content.map((l) => l.replace(/^(giáo viên|gv)\s*(hỏi|nêu câu hỏi)\s*:\s*/i, "Cô hỏi cả lớp: "));
    const parts: LessonSlide[] = [];
    for (let k = 0; k < Math.max(1, said.length); k += per) {
      const body = said.slice(k, k + per);
      const emoji = guessEmoji(`${a.name} ${body.join(" ")}`);
      parts.push({
        title: a.name.slice(0, 90),
        bullets: body.slice(0, 6).map((b) => (b.length > 110 ? `${b.slice(0, 107)}…` : b)),
        teach: [...(k ? [] : [`Bây giờ chúng ta chuyển sang phần: ${a.name}.`]), ...body],
        ...(emoji ? { visual: { emoji } } : {}),
      });
    }
    if (i === 0)
      parts.unshift({
        title: data.title || a.name,
        bullets: [data.subject, data.grade].filter(Boolean),
        teach: [`Chào các em! Hôm nay chúng ta học bài: ${data.title || a.name}.`, ...(data.objectives.length ? [`Sau bài này, các em sẽ: ${data.objectives.map((o) => o.text.replace(/[.;]$/, "")).join("; ")}.`] : [])],
      });
    return { id: a.id, name: a.name, type: a.type, minutes: a.minutes, objectiveIds: [], students: "", expected: "", resources: [], parts };
  });
}
