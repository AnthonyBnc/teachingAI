"use client";
// "Soạn bài với FelixAI", laid out as on felixai.vn: a list of lesson-prep sessions (title, class,
// subject), and inside one the kinds of learning material to make (Loại học liệu), the one being
// made (Kết quả) and everything made so far (Đã tạo). Besides felixai.vn's lesson plan and slides,
// a session here can send its approved script to the 3D teacher in class, and its questions to the
// cat for practice at home.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpenCheck,
  Boxes,
  CalendarDays,
  Cat,
  ChevronDown,
  ChevronRight,
  FileText,
  Gamepad2,
  ListChecks,
  Loader2,
  Network,
  PanelLeftClose,
  Plus,
  Presentation,
  Search,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { FxaTop } from "../fx/FxaShell";
import type { PracticeQuestion } from "@/lib/practice/bank";
import { adoptLessons, GRADES, loadSession, newSession, removeSession, saveSession, SUBJECTS, type PracticeSet, type PrepSession } from "@/lib/prep/sessions";
import { browserStore as store, publishToClass } from "@/lib/prep/store";
import { latest, type PrepLesson } from "@/lib/prep/workflow";
import { LessonBuilder } from "./LessonBuilder";
import { spokenLines } from "@/lib/prep/cues";
import { PptxEditor } from "./PrepApp";

const when = (t: number) => new Date(t).toLocaleDateString("vi-VN");
// The order felixai.vn colours its session cards in.
const CARD_COLORS = ["bg-[#fae4d6]", "bg-[#f7e0ea]", "bg-[#e8e2fc]", "bg-[#fceec1]", "bg-[#e5f1ef]"];
const STATES = { analysis_review: "Chờ xác nhận nội dung", script_review: "Chờ duyệt kịch bản", script_approved: "Đã duyệt kịch bản" };

/** Opens a session in place (the page reads ?session=<id>). */
const go = (id: string | null) => {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("session", id);
  else url.searchParams.delete("session");
  window.history.pushState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
};

// ---------------------------------------------------------------- the list of sessions

export function SessionList() {
  const [sessions, setSessions] = useState<PrepSession[]>([]);
  const [query, setQuery] = useState("");
  const [grade, setGrade] = useState("");
  const [creating, setCreating] = useState(false);
  const [sort, setSort] = useState<"new" | "old" | "name">("new");

  useEffect(() => {
    void store.list().then((lessons) => setSessions(adoptLessons(lessons)));
  }, []);

  const shown = useMemo(() => {
    const list = sessions.filter((s) => (!grade || s.grade === grade) && s.title.toLowerCase().includes(query.trim().toLowerCase()));
    return sort === "name" ? [...list].sort((a, b) => a.title.localeCompare(b.title, "vi")) : sort === "old" ? [...list].reverse() : list;
  }, [sessions, query, grade, sort]);

  const remove = async (s: PrepSession) => {
    if (!window.confirm(`Xóa phiên “${s.title}” cùng kế hoạch, kịch bản và bộ luyện tập của nó?`)) return;
    const lesson = s.lessonId ? (await store.list()).find((l) => l.id === s.lessonId) : undefined;
    if (lesson) await store.remove(lesson);
    removeSession(s);
    setSessions((all) => all.filter((x) => x.id !== s.id));
  };

  return (
    <section>
      <FxaTop>Soạn bài với FelixAI</FxaTop>
      <label className="mb-3 flex items-center gap-2.5 rounded-xl border border-[var(--line)] bg-white px-4">
        <Search className="h-5 w-5 text-[var(--mut)]" />
        <input
          className="h-[46px] w-full bg-transparent outline-none placeholder:text-[var(--mut)]"
          placeholder="Tìm theo tên"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Tìm theo tên"
        />
      </label>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Picker value={grade} onChange={setGrade} label="Lọc theo lớp" options={[["", "Tất cả lớp"], ...GRADES.map((g) => [g, g] as [string, string])]} />
        <Picker
          value={sort}
          onChange={(v) => setSort(v as "new" | "old" | "name")}
          label="Sắp xếp"
          options={[
            ["new", "Mới nhất"],
            ["old", "Cũ nhất"],
            ["name", "Theo tên"],
          ]}
        />
      </div>
      <p className="mb-4 text-[15px] text-[#4b5563]">Tìm thấy {shown.length} phiên</p>
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <li>
          <button
            onClick={() => setCreating(true)}
            className="grid h-full min-h-[174px] w-full place-content-center justify-items-center gap-3 rounded-2xl border-2 border-dashed border-[var(--tl)] bg-[#f7fbfa] p-5 text-lg font-semibold text-[var(--tl)] hover:bg-[#eef6f3]"
          >
            <span className="grid h-10 w-10 place-content-center rounded-full bg-[var(--tl)] text-white">
              <Plus className="h-5 w-5" />
            </span>
            Tạo phiên soạn bài mới
          </button>
        </li>
        {shown.map((s, i) => (
          <li key={s.id} className={`fxa-card group relative ${CARD_COLORS[i % CARD_COLORS.length]}`}>
            <button onClick={() => go(s.id)} className="grid h-full min-h-[174px] w-full content-between gap-3 px-5 py-[18px] text-left">
              <div>
                <p className="text-[19px] font-bold leading-snug text-[var(--ink)]">{s.title}</p>
                <p className="mt-2 text-[16px] text-[#6b7280]">
                  {s.grade} · {s.subject}
                </p>
              </div>
              <p className="flex items-center gap-2 text-[16px] text-[#6b7280]">
                <CalendarDays className="h-4 w-4" /> Cập nhật {when(s.updatedAt)}
              </p>
            </button>
            <button
              onClick={() => void remove(s)}
              aria-label={`Xóa phiên ${s.title}`}
              className="absolute right-2.5 top-2.5 rounded-lg p-1.5 text-[#6b7280] opacity-0 hover:bg-white/70 focus:opacity-100 group-hover:opacity-100"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
      {creating && <NewSessionDialog onClose={() => setCreating(false)} />}
    </section>
  );
}

/** A rounded select with felixai.vn's chevron. */
function Picker({ value, onChange, label, options }: { value: string; onChange(v: string): void; label: string; options: [string, string][] }) {
  return (
    <div className="relative">
      <select className="fx-field h-[46px] w-full appearance-none pl-6 pr-12" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--ink)]" />
    </div>
  );
}

function NewSessionDialog({ onClose }: { onClose(): void }) {
  const [title, setTitle] = useState("");
  const [grade, setGrade] = useState("");
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [error, setError] = useState("");
  const start = () => {
    try {
      const s = saveSession(newSession(title, grade, subject));
      go(s.id);
    } catch {
      setError("Trình duyệt không lưu được (bộ nhớ đầy hoặc bị chặn).");
    }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-label="Tạo phiên soạn bài mới" onClick={onClose}>
      <form
        className="grid w-full max-w-[520px] gap-3 rounded-2xl bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[22px] font-semibold">Tạo phiên soạn bài mới</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-md p-1 hover:bg-[var(--mist)]">
            <X className="h-5 w-5" />
          </button>
        </div>
        <label className="grid gap-1">
          <span className="text-[15px] font-semibold">Tiêu đề</span>
          <input className="fx-field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Ôn tập chương 1" autoFocus />
        </label>
        <label className="grid gap-1">
          <span className="text-[15px] font-semibold">Lớp học *</span>
          <select className="fx-field" value={grade} onChange={(e) => setGrade(e.target.value)} required>
            <option value="">Chọn lớp</option>
            {GRADES.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="text-[15px] font-semibold">Môn học *</span>
          <select className="fx-field" value={subject} onChange={(e) => setSubject(e.target.value)}>
            {SUBJECTS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {error && <p className="text-sm text-[var(--orgd)]">{error}</p>}
        <button className="fx-btn mt-2 h-12 w-full" disabled={!grade}>
          Bắt đầu soạn
        </button>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- one session

type Tab = "types" | "result" | "made";
type Kind = "plan" | "pptx" | "practice";

/** The script's check questions as questions for the cat. */
function questionsOf(lesson: PrepLesson): PracticeQuestion[] {
  const parts = (latest(lesson)?.activities ?? []).flatMap((a) => a.parts);
  return parts
    .filter((p) => p.question?.prompt && p.question.answer)
    .map((p, i) => ({
      id: `s${i + 1}`,
      prompt: p.question!.prompt,
      options: p.question!.options.length >= 2 ? p.question!.options : undefined,
      answer: p.question!.answer,
      explain: p.question!.why ?? p.question!.hint ?? spokenLines(p.teach).at(-1) ?? "",
    }));
}

export function SessionView({ id }: { id: string }) {
  const [session, setSession] = useState<PrepSession | null>(null);
  const [missing, setMissing] = useState(false);
  const [lesson, setLesson] = useState<PrepLesson | null>(null);
  const [tab, setTab] = useState<Tab>("types");
  const [kind, setKind] = useState<Kind | null>(null);
  const [practice, setPractice] = useState<PracticeSet | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const s = loadSession(id);
    if (!s) return setMissing(true);
    setSession({ ...s, practice: s.practice ?? [] });
    // From the class setup screen ("Edit this lesson"): straight to the script.
    if (s.lessonId && new URLSearchParams(window.location.search).get("open") === "script") {
      setKind("plan");
      setTab("result");
    }
    if (s.lessonId) void store.list().then((all) => setLesson(all.find((l) => l.id === s.lessonId) ?? null));
  }, [id]);

  const update = (fn: (s: PrepSession) => PrepSession) =>
    setSession((s) => {
      if (!s) return s;
      try {
        return saveSession(fn(s));
      } catch {
        setStatus("Trình duyệt không lưu được (bộ nhớ đầy hoặc bị chặn).");
        return fn(s);
      }
    });

  if (missing)
    return (
      <p>
        Không tìm thấy phiên này trong trình duyệt.{" "}
        <button className="underline" onClick={() => go(null)}>
          Về danh sách
        </button>
      </p>
    );
  if (!session) return null;

  const approved = lesson?.approved != null;
  const show = (k: Kind) => {
    setKind(k);
    setStatus("");
    setTab("result");
  };

  const teach = () => {
    if (!lesson) return show("plan");
    try {
      const url = publishToClass(lesson);
      if (!url) return setStatus("Hãy duyệt kịch bản trước khi cho cô giáo lên lớp.");
      window.location.href = url;
    } catch {
      setStatus("Trình duyệt không lưu được bài để mở lớp (bộ nhớ đầy). Hãy xóa bớt bài cũ rồi thử lại.");
    }
  };

  const makePractice = async () => {
    if (!lesson) return show("plan");
    setBusy(true);
    setStatus("");
    let questions = questionsOf(lesson);
    const context = lesson.plan.slice(0, 4000);
    if (questions.length < 4) {
      try {
        const r = await fetch("/api/practice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ task: "questions", topic: lesson.data.title, context, count: 6 }),
        });
        const j = (await r.json()) as { questions?: PracticeQuestion[]; error?: string };
        if (r.ok && j.questions?.length) questions = [...questions, ...j.questions].slice(0, 10);
        else if (!questions.length) throw new Error(j.error ?? `HTTP ${r.status}`);
      } catch (e) {
        if (!questions.length) {
          setBusy(false);
          setStatus(
            (e as Error).message === "not configured"
              ? "Kịch bản chưa có câu hỏi kiểm tra, và AI chưa được kết nối (thiếu GEMINI_API_KEY) để soạn thêm. Thầy cô có thể thêm câu hỏi vào kịch bản, hoặc chọn bài có sẵn ở trang Luyện tập → Chọn từ kho bài tập."
              : `Chưa soạn được câu hỏi (${(e as Error).message}).`,
          );
          return;
        }
      }
    }
    const set: PracticeSet = { id: crypto.randomUUID().slice(0, 8), title: lesson.data.title, questions, context, createdAt: Date.now() };
    update((s) => ({ ...s, practice: [set, ...s.practice] }));
    setPractice(set);
    setBusy(false);
    show("practice");
  };

  const TYPES: { id: string; label: string; body: string; Icon: typeof FileText; color: string; onClick?(): void; soon?: boolean; note?: string }[] = [
    {
      id: "plan",
      label: "Kế hoạch bài dạy",
      body: "Tải hoặc dán kế hoạch bài dạy (hay kịch bản có sẵn); AI đọc mục tiêu, hoạt động để thầy cô xác nhận.",
      Icon: FileText,
      color: "text-[#3b82f6]",
      onClick: () => show("plan"),
      note: !lesson ? undefined : lesson.state === "analysis_review" ? "Chờ xác nhận" : "Đã xác nhận",
    },
    {
      id: "script",
      label: "Kịch bản giảng cho cô giáo AI",
      body: "AI viết lời giảng, slide và câu hỏi bằng tiếng Anh theo từng hoạt động; thầy cô sửa rồi duyệt.",
      Icon: ListChecks,
      color: "text-[#16a34a]",
      onClick: () => show("plan"),
      note: !lesson ? "Cần kế hoạch bài dạy trước" : approved ? "Đã duyệt" : lesson.versions.length ? "Chờ duyệt" : "Chưa viết",
    },
    { id: "pptx", label: "Slide bài giảng có sẵn", body: "Mở file PowerPoint và soạn lời cô giảng cho từng slide.", Icon: Presentation, color: "text-[#f59e0b]", onClick: () => show("pptx") },
    {
      id: "class",
      label: "Lên lớp với cô giáo AI",
      body: "Cô giáo 3D giảng theo kịch bản đã duyệt: chỉ bảng, đặt câu hỏi, trả lời học sinh.",
      Icon: BookOpenCheck,
      color: "text-[#1e6149]",
      onClick: teach,
      note: approved ? undefined : lesson ? "Cần duyệt kịch bản trước" : "Cần soạn kế hoạch bài dạy trước",
    },
    {
      id: "practice",
      label: "Luyện tập với mèo",
      body: "Bộ câu hỏi từ bài giảng để học sinh ôn ở nhà với mèo AI (gói cơ bản hoặc nâng cấp).",
      Icon: Cat,
      color: "text-[#a9560c]",
      onClick: () => void makePractice(),
      note: lesson ? undefined : "Cần soạn kế hoạch bài dạy trước",
    },
    { id: "mind", label: "Sơ đồ tư duy", body: "Có trên felixai.vn.", Icon: Network, color: "text-[#0ea5e9]", soon: true },
    { id: "3d", label: "Mô hình 3D & thí nghiệm ảo", body: "Có trên felixai.vn.", Icon: Boxes, color: "text-[#7a5bd6]", soon: true },
    { id: "time", label: "Timeline tương tác", body: "Có trên felixai.vn.", Icon: Timer, color: "text-[#2f6ca3]", soon: true },
    { id: "game", label: "Trò chơi & tình huống", body: "Có trên felixai.vn.", Icon: Gamepad2, color: "text-[#e05a6b]", soon: true },
    { id: "ex", label: "Bài tập", body: "Có trên felixai.vn.", Icon: ListChecks, color: "text-[#6d5bd0]", soon: true },
  ];

  const made: { label: string; meta: string; open(): void }[] = [
    ...(lesson ? [{ label: `Kế hoạch bài dạy & kịch bản: ${lesson.data.title}`, meta: `${STATES[lesson.state]} · cập nhật ${when(lesson.updatedAt)}`, open: () => show("plan") }] : []),
    ...session.practice.map((p) => ({ label: `Luyện tập với mèo: ${p.title}`, meta: `${p.questions.length} câu · ${when(p.createdAt)}`, open: () => (setPractice(p), show("practice")) })),
  ];

  return (
    <section>
      <FxaTop>
        <button className="font-normal hover:underline" onClick={() => go(null)}>
          Soạn bài với FelixAI
        </button>
        <ChevronRight className="h-4 w-4" />
        <span className="text-[var(--tl)]">{session.title}</span>
        <span className="ml-2 font-normal text-[var(--mut)]">
          {session.grade} · {session.subject}
        </span>
      </FxaTop>

      <div className="mb-4 grid grid-cols-3 gap-2.5" role="tablist">
        {(
          [
            ["types", "Loại học liệu"],
            ["result", "Kết quả"],
            ["made", "Đã tạo"],
          ] as const
        ).map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className="fxa-tab">
            {label}
          </button>
        ))}
      </div>
      {status && (
        <p className="mb-4 text-sm text-[var(--orgd)]" role="status">
          {status}
        </p>
      )}

      {tab === "types" && (
        <div className="fxa-panel">
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
            <h2 className="text-[17px] font-semibold text-[var(--tl)]">Loại học liệu</h2>
            <PanelLeftClose className="h-5 w-5 text-[var(--mut)]" aria-hidden />
          </div>
          <ul className="grid gap-1 p-3">
            {TYPES.map((t) => (
              <li key={t.id}>
                <button
                  disabled={t.soon || busy}
                  onClick={t.onClick}
                  title={t.body}
                  className="flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left hover:border-[var(--line)] hover:bg-[#f7f9f9] disabled:cursor-default disabled:opacity-45 disabled:hover:border-transparent disabled:hover:bg-transparent"
                >
                  <t.Icon className={`h-[22px] w-[22px] shrink-0 ${t.color}`} />
                  <span className="min-w-0 flex-1 text-[16px]">
                    {t.label}
                    {t.note && <span className="ml-2 rounded-full bg-[var(--soft)] px-2 py-0.5 text-xs text-[var(--tl)]">{t.note}</span>}
                    {t.soon && <span className="ml-2 text-xs text-[var(--mut)]">có trên felixai.vn</span>}
                  </span>
                  {busy && t.id === "practice" && <Loader2 className="h-5 w-5 animate-spin" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === "result" &&
        (kind === "plan" ? (
          <>
            <Progress lesson={lesson} onTeach={teach} />
            {approved && (
              <div className="fxa-panel mb-5 flex flex-wrap items-center gap-3 border-[var(--tl)] bg-[#f5faf8] px-4 py-3">
                <span className="min-w-0 flex-1 font-semibold">Kịch bản đã duyệt. Bước tiếp theo:</span>
                <button className="fx-btn !min-h-10" onClick={teach}>
                  Cho cô giáo AI lên lớp
                </button>
                <button className="fx-btn ghost !min-h-10" disabled={busy} onClick={() => void makePractice()}>
                  Tạo bài luyện tập với mèo
                </button>
              </div>
            )}
            <LessonBuilder
              embedded
              lessonId={session.lessonId}
              defaults={{ title: session.title, subject: session.subject, grade: session.grade }}
              onLesson={(l) => {
                setLesson(l);
                if (session.lessonId !== l.id) update((s) => ({ ...s, lessonId: l.id }));
              }}
            />
          </>
        ) : kind === "pptx" ? (
          <PptxEditor />
        ) : kind === "practice" && practice ? (
          <PracticeResult set={practice} />
        ) : (
          <div className="fxa-panel px-4 py-3 text-[var(--mut)]">Chọn một loại học liệu ở tab “Loại học liệu” để bắt đầu.</div>
        ))}

      {tab === "made" &&
        (made.length ? (
          <ul className="grid gap-2">
            {made.map((m) => (
              <li key={m.label} className="fxa-panel flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{m.label}</p>
                  <p className="fx-muted text-sm">{m.meta}</p>
                </div>
                <button className="fx-btn ghost !min-h-9" onClick={m.open}>
                  Mở
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="fxa-panel px-4 py-3 text-[var(--mut)]">Phiên này chưa có học liệu nào.</div>
        ))}
    </section>
  );
}

/** Where the session's lesson is up to: plan, confirmed content, approved script, class. */
function Progress({ lesson, onTeach }: { lesson: PrepLesson | null; onTeach(): void }) {
  const done = [!!lesson, !!lesson && lesson.state !== "analysis_review", lesson?.approved != null];
  const at = done.indexOf(false) === -1 ? 3 : done.indexOf(false);
  const STEPS = ["Kế hoạch bài dạy", "Xác nhận nội dung", "Kịch bản giảng", "Lên lớp & luyện tập"];
  return (
    <ol className="mb-5 grid gap-2 sm:grid-cols-4" aria-label="Tiến độ bài soạn">
      {STEPS.map((label, i) => {
        const ok = i < 3 && done[i];
        const now = i === at;
        const inner = (
          <>
            <span
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-semibold ${ok ? "bg-[var(--tl)] text-white" : now ? "border-2 border-[var(--tl)] text-[var(--tl)]" : "bg-[#eef1f0] text-[var(--mut)]"}`}
            >
              {ok ? "✓" : i + 1}
            </span>
            <span className={`text-[15px] ${now ? "font-semibold text-[var(--ink)]" : ok ? "text-[var(--ink)]" : "text-[var(--mut)]"}`}>{label}</span>
          </>
        );
        return (
          <li
            key={label}
            aria-current={now ? "step" : undefined}
            className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 ${now ? "border-[var(--tl)] bg-[#f5faf8]" : "border-[var(--line)] bg-white"}`}
          >
            {i === 3 && at === 3 ? (
              <button className="flex items-center gap-2.5 text-left" onClick={onTeach}>
                {inner}
              </button>
            ) : (
              inner
            )}
          </li>
        );
      })}
    </ol>
  );
}

function PracticeResult({ set }: { set: PracticeSet }) {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-semibold">Luyện tập với mèo: {set.title}</h2>
          <p className="fx-muted text-sm">{set.questions.length} câu · gửi đường dẫn cho học sinh ôn ở nhà</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link className="fx-btn" href={`/practice?plan=standard&set=${set.id}`}>
            Mở gói cơ bản
          </Link>
          <Link className="fx-btn ghost" href={`/practice?plan=plus&set=${set.id}`}>
            Mở gói nâng cấp
          </Link>
        </div>
      </div>
      <ol className="grid gap-2">
        {set.questions.map((q, i) => (
          <li key={q.id} className="fxa-panel px-4 py-3">
            <p className="font-semibold">
              {i + 1}. {q.prompt}
            </p>
            {q.options && <p className="text-sm">{q.options.map((o, k) => `${"ABCD"[k]}. ${o}`).join("   ")}</p>}
            <p className="text-sm text-[var(--wain)]">Đáp án: {q.answer}</p>
          </li>
        ))}
      </ol>
      <p className="fx-muted text-sm">Bộ câu hỏi được lưu trong trình duyệt này, nên đường dẫn chỉ mở được trên máy này cho tới khi có máy chủ lưu bài.</p>
    </div>
  );
}
