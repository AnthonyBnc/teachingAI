// A teaching script the teacher already has, turned into activities and slides. The words are the
// teacher's: the AI only divides them up, and compareWithSource reports anything it changed or
// left out.
import { guessEmoji } from "./images";
import { splitSentences } from "@/lib/utils";
import { MAX_SLIDES, type LessonSlide, type LessonTier } from "./lesson";
import { cleanActivity, cleanPlanData, readSections, type Activity, type Issue, type PlanData } from "./script";

export interface ImportedScript {
  data: PlanData;
  activities: Activity[];
}

/** The AI's division of the script. Unlike an AI-written script, incomplete parts are kept for the teacher to see. */
export function cleanImport(raw: unknown): ImportedScript {
  const data = cleanPlanData(raw);
  const given = ((raw as { activities?: unknown[] } | null)?.activities ?? []) as Record<string, unknown>[];
  const named = given.filter((a) => typeof a?.name === "string" && a.name.trim());
  const activities = data.activities.map((a, i) => ({ ...(cleanActivity(named[i], a, data.objectives, true) ?? empty(a)), id: a.id }));
  if (!activities.some((a) => a.parts.some((p) => p.teach.length))) throw new Error("no script");
  return { data, activities };
}

/** Everything an imported script has the teacher or students say, to compare with the original. */
export const importedText = (activities: Activity[]) =>
  activities.flatMap((a) => [a.name, a.students, a.expected, ...a.parts.flatMap((p) => [p.title, ...p.bullets, ...p.teach, p.question?.prompt ?? "", ...(p.question?.options ?? []), p.question?.answer ?? ""])]).filter(Boolean).join("\n");

const empty = (a: PlanData["activities"][number]): Activity => ({ id: a.id, name: a.name, type: a.type, minutes: a.minutes, objectiveIds: [], students: "", expected: "", resources: [], parts: [{ title: a.name.slice(0, 90), bullets: [], teach: [] }] });

const TEACHER = /^(giáo viên|gv|cô giáo|cô|thầy)\s*(?:\([^)]*\)\s*)?[:：]\s*/i;
const STUDENTS = /^(học sinh|hs|cả lớp)\s*(?:\([^)]*\)\s*)?[:：]\s*/i;

/** Without AI: activities by heading; "GV:" lines are said by the teacher, "HS:" lines are the students'. */
export function draftImport(text: string, given: { title: string; subject: string; grade: string }, tier: LessonTier): ImportedScript {
  const read = readSections(text);
  const data = cleanPlanData({ ...read, title: given.title || read.title, subject: given.subject || read.subject, grade: given.grade || read.grade, activities: read.activities.map((a) => ({ ...a, content: [] })) });
  const sorted = data.activities.map((_, i) => {
    // Activities past the most a lesson holds are kept with the last one.
    const rows = (i === data.activities.length - 1 ? read.activities.slice(i) : [read.activities[i]]).flatMap((a, k) => (k ? [a.name, ...a.content] : a.content)).flatMap((l) => (l.length > 300 ? splitSentences(l) : [l]));
    const labelled = rows.some((l) => TEACHER.test(l));
    const teach: string[] = [];
    const students: string[] = [];
    const notes: string[] = [];
    let to = labelled ? notes : teach;
    for (const l of rows) {
      if (TEACHER.test(l)) to = teach;
      else if (STUDENTS.test(l)) to = students;
      const said = l.replace(TEACHER, "").replace(STUDENTS, "");
      if (said) to.push(said);
    }
    return { teach, students, notes };
  });
  let per = 5;
  const slides = () => sorted.reduce((n, s) => n + Math.max(1, Math.ceil(s.teach.length / per)), 0);
  while (slides() > Math.max(MAX_SLIDES[tier], sorted.length)) per += 1;
  const short = (b: string) => (b.length > 110 ? `${b.slice(0, 107)}…` : b);
  const activities = data.activities.map((a, i): Activity => {
    const { teach, students, notes } = sorted[i];
    const parts: LessonSlide[] = [];
    for (let k = 0; k < Math.max(1, teach.length); k += per) {
      const emoji = guessEmoji(`${a.name} ${teach.slice(k, k + per).join(" ")}`);
      parts.push({ title: a.name.slice(0, 90), bullets: (k === 0 && notes.length ? notes : teach.slice(k, k + per)).slice(0, 6).map(short), teach: teach.slice(k, k + per), ...(emoji ? { visual: { emoji } } : {}) });
    }
    return { ...empty(a), students: students.join("\n"), parts };
  });
  return { data, activities };
}

/** "Môn: … – Bài: …": read as the lesson's details, not something to teach. */
const DETAILS = /^(môn( học)?|lớp|bài( học| dạy)?( \d+)?|thời lượng|trường|tổ|ngày (soạn|dạy))\s*[:：]/i;

const plain = (s: string) => ` ${s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
const sentences = (lines: string[]) => lines.flatMap((l) => l.split(/\n+/)).flatMap(splitSentences);
const words = (s: string) => plain(s).trim().split(" ");
/** Listed one by one up to here, then only counted. */
const SHOWN = 15;

/** What the teacher now says that isn't in the original script, and what the original has that is nowhere in the result. */
export function compareWithSource(source: string, { data, activities }: ImportedScript): Issue[] {
  const from = plain(source);
  const changed: Issue[] = activities.flatMap((a) =>
    a.parts.flatMap((p, part) =>
      sentences(p.teach)
        .filter((s) => words(s).length >= 3 && !from.includes(plain(s)))
        .map((s) => ({ level: "warn" as const, activityId: a.id, part, field: "teach" as const, text: `${a.name}: câu này khác bản gốc: “${s}”` })),
    ),
  );

  const kept = [data.title, data.subject, data.grade, ...data.objectives.map((o) => o.text), ...data.resources, ...data.assessment, ...activities.flatMap((a) => [a.name, a.students, a.expected, ...a.resources, ...a.parts.flatMap((p) => [p.title, ...p.bullets, ...p.teach, p.question?.prompt ?? "", ...(p.question?.options ?? []), p.question?.answer ?? "", p.question?.hint ?? ""])])].map(plain).join("|");
  const missing = sentences([source])
    .filter((s) => !DETAILS.test(s))
    .map((s) => s.replace(TEACHER, "").replace(STUDENTS, "").trim())
    .filter((s) => {
      const w = words(s);
      if (w.length < 6 || kept.includes(plain(s))) return false;
      // Mostly there, but divided between places: not missing.
      let found = 0;
      for (let i = 0; i + 3 <= w.length; i++) if (kept.includes(` ${w.slice(i, i + 3).join(" ")} `)) found += 1;
      return found / (w.length - 2) < 0.6;
    })
    .map((s) => ({ level: "warn" as const, text: `Có trong bản gốc nhưng chưa được đưa vào: “${s}”` }));

  const cut = (list: Issue[], what: string): Issue[] => (list.length > SHOWN ? [...list.slice(0, SHOWN), { level: "warn", text: `Còn ${list.length - SHOWN} câu khác ${what}.` }] : list);
  return [...cut(missing, "trong bản gốc chưa được đưa vào"), ...cut(changed, "khác bản gốc")];
}

export const SAMPLE_SCRIPT = `KỊCH BẢN DẠY HỌC
Môn: Khoa học 5 – Bài: Vòng tuần hoàn của nước
Thời lượng: 35 phút

I. MỤC TIÊU
- Mô tả được vòng tuần hoàn của nước trong tự nhiên.
- Giải thích được vì sao có mưa.

II. TIẾN TRÌNH DẠY HỌC
1. Khởi động (5 phút)
GV: Chào các em! Sáng nay trên lá cây có những giọt sương, các em có thấy không?
GV: Theo các em, nước đó từ đâu mà có?
HS: Trả lời theo suy nghĩ của mình.
2. Tìm hiểu vòng tuần hoàn của nước (15 phút)
GV: Mặt trời làm nóng nước ở sông, hồ và biển. Nước bốc hơi bay lên cao.
GV: Lên cao gặp lạnh, hơi nước ngưng tụ thành những hạt nước rất nhỏ, tạo thành mây.
GV: Khi các hạt nước đủ nặng, chúng rơi xuống thành mưa rồi chảy về sông, hồ và biển.
HS: Quan sát tranh và chỉ đường đi của nước.
3. Luyện tập (10 phút)
GV: Bây giờ các em vẽ sơ đồ vòng tuần hoàn của nước vào vở nhé.
HS: Vẽ sơ đồ theo cặp, một bạn trình bày trước lớp.
4. Củng cố (5 phút)
GV: Nước luôn đi một vòng: bốc hơi, ngưng tụ, rồi thành mưa. Các em nhớ giữ nguồn nước sạch nhé!`;
