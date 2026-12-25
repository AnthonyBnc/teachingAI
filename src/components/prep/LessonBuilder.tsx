"use client";
// Lesson prep from a lesson plan: the teacher uploads (or pastes) the kế hoạch bài dạy, the AI writes
// the detailed lesson (slides, what the teacher says, check questions), the teacher checks and
// edits it, then the 3D teacher teaches it in class.
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from "lucide-react";
import { draftLesson, lastLessonName, loadLesson, questionText, readPlanFile, SAMPLE_PLAN, saveLesson, slug, type GeneratedLesson, type LessonSlide, type LessonTier } from "@/lib/prep/lesson";
import { speak, stopSpeaking } from "../practice/speech";

type Step = "plan" | "building" | "review";

/** Tidied when a box loses focus, not while typing: trimming then would eat each new space or line. */
const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

export function LessonBuilder() {
  const [step, setStep] = useState<Step>("plan");
  const [tier, setTier] = useState<LessonTier>("standard");
  const [plan, setPlan] = useState("");
  const [meta, setMeta] = useState({ title: "", subject: "", grade: "" });
  const [count, setCount] = useState(6);
  const [status, setStatus] = useState("");
  const [over, setOver] = useState(false);
  const [lesson, setLesson] = useState<GeneratedLesson | null>(null);
  const [current, setCurrent] = useState(0);
  const [saved, setSaved] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [resume, setResume] = useState<GeneratedLesson | null>(null);
  const pro = tier === "pro";
  const max = pro ? 12 : 8;

  useEffect(() => {
    const name = lastLessonName();
    setResume(name ? loadLesson(name) : null);
    return () => stopSpeaking();
  }, []);

  const onFile = async (file?: File) => {
    if (!file) return;
    setStatus(`Đang đọc ${file.name}…`);
    try {
      const text = await readPlanFile(file);
      if (text.trim().length < 40) throw new Error("File gần như không có chữ (có thể là ảnh scan).");
      setPlan(text);
      if (!meta.title) setMeta((m) => ({ ...m, title: file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ") }));
      setStatus(`Đã đọc ${file.name}.`);
    } catch (e) {
      setStatus((e as Error).message);
    }
  };

  const build = async () => {
    const title = meta.title.trim() || plan.split("\n").find((l) => l.trim())?.trim().slice(0, 80) || "Bài giảng";
    setStep("building");
    setStatus("");
    let made: GeneratedLesson;
    try {
      const r = await fetch("/api/lesson", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan, ...meta, count, tier }) });
      const j = (await r.json()) as { error?: string; title?: string; subject?: string; grade?: string; objectives?: string[]; slides?: LessonSlide[] };
      if (!r.ok || !j.slides?.length) throw new Error(j.error ?? `HTTP ${r.status}`);
      const t = meta.title.trim() || j.title || title;
      made = { name: `${slug(t)}.lesson`, title: t, subject: meta.subject || j.subject || "", grade: meta.grade || j.grade || "", objectives: j.objectives ?? [], tier, plan, slides: j.slides, createdAt: Date.now(), by: "ai" };
    } catch (e) {
      const why = (e as Error).message;
      made = draftLesson(plan, { title, subject: meta.subject, grade: meta.grade, tier, count });
      setStatus(why === "not configured" ? "AI chưa được kết nối (thiếu GEMINI_API_KEY), nên đây là bản nháp dựng từ các mục trong kế hoạch. Thầy cô sửa lại trước khi lên lớp." : `AI chưa soạn được (${why}), nên đây là bản nháp dựng từ các mục trong kế hoạch.`);
    }
    saveLesson(made);
    setLesson(made);
    setCurrent(0);
    setSaved(true);
    setStep("review");
  };

  const update = (fn: (l: GeneratedLesson) => GeneratedLesson) => {
    setLesson((l) => (l ? fn(l) : l));
    setSaved(false);
  };
  const editSlide = (patch: Partial<LessonSlide>) => update((l) => ({ ...l, slides: l.slides.map((s, i) => (i === current ? { ...s, ...patch } : s)) }));
  const move = (d: -1 | 1) =>
    update((l) => {
      const j = current + d;
      if (j < 0 || j >= l.slides.length) return l;
      const slides = [...l.slides];
      [slides[current], slides[j]] = [slides[j], slides[current]];
      setCurrent(j);
      return { ...l, slides };
    });
  const addSlide = () =>
    update((l) => {
      const slides = [...l.slides];
      slides.splice(current + 1, 0, { title: "Slide mới", bullets: [], teach: [] });
      setCurrent(current + 1);
      return { ...l, slides };
    });
  const removeSlide = () =>
    update((l) => {
      if (l.slides.length <= 1) return l;
      setCurrent(Math.max(0, current - 1));
      return { ...l, slides: l.slides.filter((_, i) => i !== current) };
    });

  const save = () => {
    if (!lesson) return;
    // Slides without lines would be taught by the AI from the plan instead; keep them anyway.
    saveLesson(lesson);
    setSaved(true);
  };

  const tryIt = async () => {
    if (playing) {
      stopSpeaking();
      return setPlaying(false);
    }
    const s = lesson?.slides[current];
    if (!s) return;
    setPlaying(true);
    await speak([...s.teach, questionText(s.question)].filter(Boolean).join(" "), "browser");
    setPlaying(false);
  };

  const download = () => {
    if (!lesson) return;
    const md = [
      `# ${lesson.title}`,
      [lesson.subject, lesson.grade].filter(Boolean).join(" · "),
      lesson.objectives.length ? `## Mục tiêu\n${lesson.objectives.map((o) => `- ${o}`).join("\n")}` : "",
      ...lesson.slides.map((s, i) =>
        [
          `## Slide ${i + 1}: ${s.title}`,
          s.bullets.map((b) => `- ${b}`).join("\n"),
          s.teach.length ? `**Lời giảng:**\n${s.teach.join(" ")}` : "",
          s.question ? `**Câu hỏi:** ${s.question.prompt}\n${s.question.options.map((o, k) => `${"ABCD"[k]}. ${o}`).join("\n")}\n**Đáp án:** ${s.question.answer}${s.question.hint ? `\n**Gợi ý khi sai:** ${s.question.hint}` : ""}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      ),
    ]
      .filter(Boolean)
      .join("\n\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    a.download = `${slug(lesson.title)}-hoc-lieu.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const teachInClass = () => {
    if (!lesson) return;
    saveLesson(lesson);
    window.location.href = `/?plan=pro&lang=vi&lesson=${encodeURIComponent(lesson.name)}&screen=class`;
  };

  const Steps = () => (
    <ol className="mb-7 flex flex-wrap gap-2 text-sm font-semibold">
      {[
        ["plan", "1. Kế hoạch bài dạy"],
        ["building", "2. AI soạn bài giảng"],
        ["review", "3. Xem, sửa học liệu"],
        ["class", "4. Cô giáo đứng lớp"],
      ].map(([id, label]) => (
        <li key={id} className={`rounded-full border-2 border-[var(--navy)] px-3.5 py-1.5 ${step === id ? "bg-[var(--navy)] text-white" : "bg-white"}`}>
          {label}
        </li>
      ))}
    </ol>
  );

  // ---------------------------------------------------------------- 1. the lesson plan
  if (step === "plan")
    return (
      <section>
        <Steps />
        <div className="fx-seg mb-5" role="group" aria-label="Gói">
          <button aria-pressed={!pro} onClick={() => setTier("standard")}>
            Gói cơ bản
          </button>
          <button aria-pressed={pro} onClick={() => setTier("pro")}>
            Gói nâng cấp
          </button>
        </div>
        <p className="fx-muted mb-6 max-w-[70ch] text-sm">
          {pro
            ? "Gói nâng cấp: tới 12 slide; sửa chuyên sâu (tiêu đề, ý trên bảng, thêm, xóa, đổi thứ tự slide, đáp án); gợi ý khi học sinh trả lời sai; học sinh hỏi cô ngay khi cô đang giảng; nhiều giọng giảng; dùng được cô giáo tạo từ ảnh thật."
            : "Gói cơ bản: tới 8 slide; sửa các chi tiết nhỏ (lời cô giảng, câu hỏi); cô đặt câu hỏi, học sinh chọn đáp án hoặc trả lời bằng giọng nói; giọng giảng mặc định; học sinh hỏi sau khi cô giảng xong."}
        </p>

        <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="grid content-start gap-4">
            <label
              className={`grid cursor-pointer content-center justify-items-start gap-2.5 rounded-[10px] border-2 border-dashed border-[var(--blue)] p-6 ${over ? "bg-[var(--mist)]" : "bg-white"}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                void onFile(e.dataTransfer.files[0]);
              }}
            >
              <p className="font-bold">Thả kế hoạch bài dạy vào đây</p>
              <p className="fx-muted text-sm">File Word (.docx), PDF hoặc .txt. Hoặc dán nội dung vào ô bên phải.</p>
              <span className="fx-btn">Chọn file</span>
              <input type="file" accept=".docx,.pdf,.txt,.md" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
            <button className="fx-btn ghost justify-self-start" onClick={() => (setPlan(SAMPLE_PLAN), setMeta({ title: "Quang hợp ở thực vật", subject: "Sinh học", grade: "Lớp 11" }), setStatus(""))}>
              Dùng kế hoạch mẫu: Quang hợp
            </button>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="grid gap-1">
                <span className="fx-label text-sm">Tên bài</span>
                <input className="fx-field" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} placeholder="VD: Quang hợp" />
              </label>
              <label className="grid gap-1">
                <span className="fx-label text-sm">Môn</span>
                <input className="fx-field" value={meta.subject} onChange={(e) => setMeta({ ...meta, subject: e.target.value })} placeholder="Sinh học" />
              </label>
              <label className="grid gap-1">
                <span className="fx-label text-sm">Lớp</span>
                <input className="fx-field" value={meta.grade} onChange={(e) => setMeta({ ...meta, grade: e.target.value })} placeholder="Lớp 11" />
              </label>
            </div>
            <label className="grid gap-1">
              <span className="fx-label text-sm">Số slide</span>
              <select className="fx-field w-40" value={Math.min(count, max)} onChange={(e) => setCount(Number(e.target.value))}>
                {Array.from({ length: max - 2 }, (_, i) => i + 3).map((n) => (
                  <option key={n} value={n}>
                    {n} slide
                  </option>
                ))}
              </select>
            </label>
            {resume && (
              <button className="fx-btn ghost justify-self-start" onClick={() => (setLesson(resume), setTier(resume.tier), setCurrent(0), setStep("review"))}>
                Mở lại bài đang soạn: {resume.title}
              </button>
            )}
          </div>
          <div className="grid content-start gap-2">
            <label htmlFor="plan" className="fx-label">
              Nội dung kế hoạch bài dạy
            </label>
            <textarea id="plan" rows={16} className="fx-field w-full resize-y leading-normal" value={plan} onChange={(e) => setPlan(e.target.value)} placeholder="Mục tiêu, tiến trình dạy học, các hoạt động, câu hỏi…" />
            {status && (
              <p className="text-sm text-[var(--orgd)]" role="status">
                {status}
              </p>
            )}
            <button className="fx-btn justify-self-start" disabled={plan.trim().length < 40} onClick={() => void build()}>
              AI soạn bài giảng chi tiết
            </button>
          </div>
        </div>
      </section>
    );

  // ---------------------------------------------------------------- 2. building
  if (step === "building" || !lesson)
    return (
      <section>
        <Steps />
        <div className="flex items-center gap-3 rounded-[10px] border-2 border-[var(--navy)] bg-white p-8 text-lg">
          <Loader2 className="h-6 w-6 animate-spin" /> AI đang đọc kế hoạch bài dạy và soạn slide, lời giảng, câu hỏi… (khoảng 20–60 giây)
        </div>
      </section>
    );

  // ---------------------------------------------------------------- 3. review and edit
  const slide = lesson.slides[current];
  return (
    <section>
      <Steps />
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold">{lesson.title}</h2>
          <p className="fx-muted text-sm">
            {[lesson.subject, lesson.grade, `${lesson.slides.length} slide`, pro ? "Gói nâng cấp" : "Gói cơ bản", lesson.by === "ai" ? "AI soạn" : "Bản nháp"].filter(Boolean).join(" · ")}
          </p>
          {lesson.objectives.length > 0 && <p className="mt-1 max-w-[80ch] text-sm">Mục tiêu: {lesson.objectives.join("; ")}</p>}
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button className="fx-btn ghost" onClick={() => setStep("plan")}>
            Sửa kế hoạch, soạn lại
          </button>
          <button className="fx-btn ghost" onClick={download}>
            Tải học liệu (.md)
          </button>
          <button className="fx-btn" onClick={teachInClass}>
            Lên lớp với cô giáo
          </button>
        </div>
      </div>
      {status && (
        <p className="mb-4 text-sm text-[var(--orgd)]" role="status">
          {status}
        </p>
      )}

      <div className="grid gap-7 border-t-2 border-[var(--navy)] pt-7 lg:grid-cols-[210px_minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-2">
          <ol className="grid max-h-[600px] content-start gap-0.5 overflow-auto">
            {lesson.slides.map((s, i) => (
              <li key={i}>
                <button onClick={() => setCurrent(i)} aria-current={i === current ? "true" : undefined} className={`w-full rounded-md px-3 py-2 text-left leading-snug ${i === current ? "bg-[var(--navy)] text-white" : "hover:bg-[var(--mist)]"}`}>
                  <span className="opacity-70">{i + 1}.</span> {s.title || `Slide ${i + 1}`}
                  {s.question && <span className="ml-1 text-[var(--org)]">?</span>}
                </button>
              </li>
            ))}
          </ol>
          {pro && (
            <div className="flex flex-wrap gap-1.5">
              <button className="fx-btn ghost !min-h-9 !px-2.5" title="Thêm slide sau slide này" onClick={addSlide}>
                <Plus className="h-4 w-4" />
              </button>
              <button className="fx-btn ghost !min-h-9 !px-2.5" title="Lên" onClick={() => move(-1)}>
                <ArrowUp className="h-4 w-4" />
              </button>
              <button className="fx-btn ghost !min-h-9 !px-2.5" title="Xuống" onClick={() => move(1)}>
                <ArrowDown className="h-4 w-4" />
              </button>
              <button className="fx-btn ghost !min-h-9 !px-2.5" title="Xóa slide" onClick={removeSlide}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        <div className="grid content-start gap-3.5">
          <div className="aspect-[16/10] overflow-hidden rounded border-8 border-[#9a6a3c] bg-[var(--boardc)] p-[5%] text-white">
            <div className="fx-display text-[clamp(1.2rem,2.2vw,2rem)] font-bold">{slide.title}</div>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-[clamp(.8rem,1.2vw,1.05rem)] text-white/90">
              {slide.bullets.filter((b) => b.trim()).map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </div>
          <button className="fx-btn justify-self-start" onClick={() => void tryIt()}>
            {playing ? "Dừng" : "Nghe cô giảng thử slide này"}
          </button>
          {slide.question && (
            <div className="rounded-[10px] border-2 border-[var(--navy)] bg-white p-4 text-sm">
              <p className="font-bold">Câu hỏi: {slide.question.prompt}</p>
              <ul className="mt-1">
                {slide.question.options.map((o, k) => (
                  <li key={k} className={o === slide.question!.answer ? "font-semibold text-[var(--wain)]" : ""}>
                    {"ABCD"[k]}. {o}
                  </li>
                ))}
              </ul>
              {slide.question.hint && <p className="fx-muted mt-1">Gợi ý khi sai: {slide.question.hint}</p>}
            </div>
          )}
        </div>

        <form
          className="grid content-start gap-2"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {pro && (
            <>
              <label className="fx-label">Tiêu đề slide</label>
              <input className="fx-field w-full" value={slide.title} onChange={(e) => editSlide({ title: e.target.value })} />
              <label className="fx-label mt-2">Ý trên bảng, mỗi dòng một ý</label>
              <textarea rows={4} className="fx-field w-full resize-y leading-normal" value={slide.bullets.join("\n")} onChange={(e) => editSlide({ bullets: e.target.value.split("\n") })} onBlur={() => editSlide({ bullets: lines(slide.bullets.join("\n")) })} />
            </>
          )}
          <label className="fx-label mt-2">Lời cô giảng, mỗi dòng một câu</label>
          <textarea rows={pro ? 7 : 9} className="fx-field w-full resize-y leading-normal" value={slide.teach.join("\n")} onChange={(e) => editSlide({ teach: e.target.value.split("\n") })} onBlur={() => editSlide({ teach: lines(slide.teach.join("\n")) })} />
          <label className="fx-label mt-2">Câu hỏi kiểm tra</label>
          <input
            className="fx-field w-full"
            value={slide.question?.prompt ?? ""}
            placeholder="Để trống nếu slide này không hỏi"
            onChange={(e) => editSlide({ question: e.target.value ? { options: [], answer: "", ...slide.question, prompt: e.target.value } : undefined })}
          />
          {pro && slide.question && (
            <>
              <label className="fx-label mt-2">Các lựa chọn, mỗi dòng một lựa chọn (để trống: câu trả lời ngắn)</label>
              <textarea rows={4} className="fx-field w-full resize-y" value={slide.question.options.join("\n")} onChange={(e) => editSlide({ question: { ...slide.question!, options: e.target.value.split("\n") } })} onBlur={() => editSlide({ question: { ...slide.question!, options: lines(slide.question!.options.join("\n")).slice(0, 4) } })} />
              <label className="fx-label mt-2">Đáp án</label>
              <input className="fx-field w-full" value={slide.question.answer} onChange={(e) => editSlide({ question: { ...slide.question!, answer: e.target.value } })} />
              <label className="fx-label mt-2">Gợi ý khi học sinh trả lời sai</label>
              <input className="fx-field w-full" value={slide.question.hint ?? ""} onChange={(e) => editSlide({ question: { ...slide.question!, hint: e.target.value } })} />
            </>
          )}
          <div className="mt-2 flex items-center gap-3">
            <button className="fx-btn" disabled={saved}>
              Lưu bài giảng
            </button>
            {saved && <span className="text-sm text-[var(--wain)]">Đã lưu ✓</span>}
          </div>
        </form>
      </div>
    </section>
  );
}
