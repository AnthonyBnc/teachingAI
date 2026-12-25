// A lesson the AI builds from the teacher's lesson plan (kế hoạch bài dạy): the slides (the
// learning material), what the 3D teacher says on each one and a check question. Kept in this
// browser; the class opens it with /?plan=pro&lesson=<name>&screen=class.
import JSZip from "jszip";
import type { Slide, TextbookPage } from "@/lib/types";
import { clearEdits, saveEdit } from "./edits";

export type LessonTier = "standard" | "pro";

export interface LessonQuestion {
  prompt: string;
  /** Multiple choice; empty for a short answer. */
  options: string[];
  answer: string;
  /** What the teacher says when the answer is wrong (Pro). */
  hint?: string;
}

export interface LessonSlide {
  title: string;
  bullets: string[];
  /** What the teacher says, one sentence per item. */
  teach: string[];
  question?: LessonQuestion;
}

export interface GeneratedLesson {
  /** Storage key and the deck's file name in class. */
  name: string;
  title: string;
  subject: string;
  grade: string;
  objectives: string[];
  tier: LessonTier;
  /** The lesson plan as the teacher gave it (used as the source for the students' questions). */
  plan: string;
  slides: LessonSlide[];
  createdAt: number;
  /** Who wrote it: Gemini, or the built-in draft when the AI is off. */
  by: "ai" | "draft";
}

const KEY = (name: string) => `generated-lesson:${name}`;
const LAST = "generated-lesson:last";

export const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "bai-giang";

export function loadLesson(name: string): GeneratedLesson | null {
  try {
    const raw = localStorage.getItem(KEY(name));
    return raw ? (JSON.parse(raw) as GeneratedLesson) : null;
  } catch {
    return null;
  }
}

export function lastLessonName(): string | null {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
}

/** Saves the lesson and writes its script as the deck's "Soạn bài" edits, so the class uses it. */
export function saveLesson(lesson: GeneratedLesson) {
  try {
    localStorage.setItem(KEY(lesson.name), JSON.stringify(lesson));
    localStorage.setItem(LAST, lesson.name);
  } catch {
    /* storage full or blocked */
  }
  lesson.slides.forEach((s, i) => saveEdit(lesson.name, i, { teach: s.teach.join("\n"), question: questionText(s.question), key: s.question?.answer.trim() ? { options: s.question.options, answer: s.question.answer, hint: s.question.hint } : undefined }));
}

export function removeLesson(name: string) {
  localStorage.removeItem(KEY(name));
  clearEdits(name);
}

/** The question as the teacher reads it out, options included. */
export function questionText(q?: LessonQuestion) {
  if (!q?.prompt) return "";
  return q.options.length ? `${q.prompt} ${q.options.map((o, i) => `${"ABCD"[i]}. ${o}`).join("; ")}` : q.prompt;
}

/** The slides the class shows. */
export function toSlides(lesson: GeneratedLesson): Slide[] {
  return lesson.slides.map((s, i) => ({ index: i, title: s.title, bullets: s.bullets, notes: s.teach.join(" "), isTitleSlide: i === 0 }));
}

/** The lesson plan (and the script) as "pages" the class searches when a student asks something. */
export function toPages(lesson: GeneratedLesson): TextbookPage[] {
  const pages: TextbookPage[] = [];
  const parts = lesson.plan.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  let buf = "";
  for (const p of parts) {
    buf = buf ? `${buf}\n${p}` : p;
    if (buf.length > 700) {
      pages.push({ page: pages.length + 1, heading: buf.split("\n")[0].slice(0, 80), text: buf });
      buf = "";
    }
  }
  if (buf) pages.push({ page: pages.length + 1, heading: buf.split("\n")[0].slice(0, 80), text: buf });
  // The class shows the first page's heading as the material's title.
  if (pages[0]) pages[0] = { ...pages[0], heading: lesson.title };
  lesson.slides.forEach((s) => pages.push({ page: pages.length + 1, heading: s.title, text: [s.title, ...s.bullets, ...s.teach].join("\n") }));
  return pages;
}

// ---------------------------------------------------------------- reading the plan file

/** Text of a lesson plan file: .docx, .pdf, .txt or .md. */
export async function readPlanFile(file: File): Promise<string> {
  if (/\.docx$/i.test(file.name)) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const xml = await zip.file("word/document.xml")?.async("string");
    if (!xml) throw new Error("Không đọc được file Word này.");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    return Array.from(doc.getElementsByTagNameNS(W, "p"))
      .map((p) =>
        Array.from(p.getElementsByTagNameNS(W, "t"))
          .map((t) => t.textContent ?? "")
          .join("")
          .trim(),
      )
      .filter(Boolean)
      .join("\n");
  }
  if (/\.pdf$/i.test(file.name)) {
    const { extractPdfPages } = await import("@/lib/materials/pdf");
    const url = URL.createObjectURL(file);
    try {
      return (await extractPdfPages(url)).map((p) => p.text).join("\n\n");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (/\.(txt|md)$/i.test(file.name)) return file.text();
  throw new Error("Hãy chọn file Word (.docx), PDF, hoặc .txt.");
}

// ---------------------------------------------------------------- draft without AI

/**
 * A first draft built from the plan's own headings and lines, used when Gemini is off or fails:
 * one slide per section, the section's lines as bullets and the teacher reading them out.
 */
export function draftLesson(plan: string, opts: { title: string; subject: string; grade: string; tier: LessonTier; count: number }): GeneratedLesson {
  const lines = plan.split("\n").map((l) => l.replace(/^[\s•\-*+]+/, "").trim()).filter(Boolean);
  const isHeading = (l: string) => l.length < 70 && (/^([IVX]+|\d+|[A-Z])[.)]\s/.test(l) || /^(hoạt động|mục tiêu|tiến trình|khởi động|hình thành|luyện tập|vận dụng|củng cố)/i.test(l) || l === l.toUpperCase());
  const sections: { title: string; body: string[] }[] = [];
  for (const l of lines) {
    if (isHeading(l) || !sections.length) sections.push({ title: l.replace(/^([IVX]+|\d+|[A-Z])[.)]\s*/, ""), body: [] });
    else sections[sections.length - 1].body.push(l);
  }
  const meta = /^(kế hoạch bài dạy|giáo án|môn|bài|thời lượng|lớp|giáo viên|trường)\b/i;
  const objectives = sections.filter((s) => /mục tiêu/i.test(s.title)).flatMap((s) => s.body).slice(0, 6);
  const useful = sections.filter((s) => s.body.length && !meta.test(s.title) && !/mục tiêu/i.test(s.title)).slice(0, opts.count - 1);
  const slides: LessonSlide[] = [
    {
      title: opts.title,
      bullets: [opts.subject, opts.grade].filter(Boolean),
      teach: [`Chào các em! Hôm nay chúng ta học bài: ${opts.title}.`, ...(objectives.length ? [`Sau bài này, các em sẽ: ${objectives.map((o) => o.replace(/[.;]$/, "")).join("; ")}.`] : [])],
    },
    ...useful.map((s) => {
      const bullets = s.body.map((b) => (b.length > 110 ? `${b.slice(0, 107)}…` : b)).slice(0, 5);
      return { title: s.title.slice(0, 80), bullets, teach: [`Bây giờ chúng ta tìm hiểu: ${s.title.replace(/\s*\(.*?\)\s*$/, "")}.`, ...s.body.slice(0, 4)] };
    }),
  ];
  return { name: `${slug(opts.title)}.lesson`, title: opts.title, subject: opts.subject, grade: opts.grade, objectives, tier: opts.tier, plan, slides, createdAt: Date.now(), by: "draft" };
}

export const SAMPLE_PLAN = `KẾ HOẠCH BÀI DẠY
Môn: Sinh học 11 – Bài: Quang hợp ở thực vật
Thời lượng: 1 tiết (45 phút)

I. MỤC TIÊU
- Nêu được khái niệm quang hợp và phương trình tổng quát.
- Trình bày được vai trò của quang hợp đối với thực vật và sự sống trên Trái Đất.
- Kể được các yếu tố cần cho quang hợp: ánh sáng, nước, khí CO2, diệp lục.

II. TIẾN TRÌNH DẠY HỌC
1. Khởi động (5 phút)
Giáo viên hỏi: Vì sao lá cây thường có màu xanh? Cây lấy thức ăn từ đâu?
2. Khái niệm quang hợp (10 phút)
Quang hợp là quá trình cây xanh dùng năng lượng ánh sáng để tổng hợp chất hữu cơ từ CO2 và nước, giải phóng khí O2.
Phương trình: 6CO2 + 6H2O → C6H12O6 + 6O2 (cần ánh sáng và diệp lục).
3. Các yếu tố cần cho quang hợp (10 phút)
Ánh sáng mặt trời cung cấp năng lượng. Nước được rễ hút lên. Khí CO2 đi vào lá qua khí khổng. Diệp lục trong lục lạp hấp thụ ánh sáng.
4. Vai trò của quang hợp (10 phút)
Tạo chất hữu cơ nuôi cây và là nguồn thức ăn cho mọi sinh vật. Giải phóng O2 cho hô hấp. Điều hòa không khí, giảm CO2.
5. Luyện tập và củng cố (10 phút)
Câu hỏi trắc nghiệm về sản phẩm của quang hợp và các yếu tố cần thiết. Học sinh tóm tắt bài bằng sơ đồ.`;
