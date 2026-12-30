"use client";
// Lesson prep from a lesson plan (kế hoạch bài dạy), in four steps: the plan, what was read from it
// (ConfirmStep), the teaching script by activity (slides, what the teacher says, questions), and
// the class. The teacher confirms after the second step and approves the third: the 3D teacher
// only teaches an approved script. A teacher who already has a script starts from it instead: it is
// divided into activities and slides in their own words, and goes straight to the third step. Every save, AI change or restore is a new version.
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from "lucide-react";
import { compareWithSource, draftImport, SAMPLE_SCRIPT, type ImportedScript } from "@/lib/prep/import";
import { narration } from "@/lib/prep/voiceover";
import { readPlanFile, SAMPLE_PLAN, slug, type LessonSlide, type LessonTier } from "@/lib/prep/lesson";
import { ACTIVITY_TYPES, checkScript, draftPlanData, draftScript, MAX_PLAN, totalMinutes, type Activity, type Issue, type PlanData } from "@/lib/prep/script";
import { browserStore as store, publishToClass } from "@/lib/prep/store";
import { addVersion, approve, confirmData, fromDocument, latest, newLesson, reanalyzed, setReview, toClassLesson, type PrepLesson } from "@/lib/prep/workflow";
import { illustrate, setPicture, type PictureAnswer, type PictureAsk } from "@/lib/prep/images";
import { SMART_MATH_META, SMART_MATH_PLAN, SMART_MATH_SCRIPT } from "@/lib/prep/samples";
import { speak, stopSpeaking } from "../practice/speech";
import { ConfirmStep } from "./ConfirmStep";
import { VoiceOver } from "./VoiceOver";

type Step = "plan" | "importing" | "analyzing" | "confirm" | "writing" | "script";

/** Tidied when a box loses focus, not while typing: trimming then would eat each new space or line. */
const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
const why = (e: unknown) => ((e as Error).message === "not configured" ? "AI chưa được kết nối (thiếu GEMINI_API_KEY)" : `AI chưa làm được (${(e as Error).message})`);
const NOTES = [["goal", "Học sinh cần hiểu"], ["look", "Chỉ học sinh nhìn vào"], ["delivery", "Cách nói: chỗ dừng, nhấn, nhanh chậm"]] as const;
const STATES = { analysis_review: "Chờ xác nhận nội dung", script_review: "Chờ duyệt kịch bản", script_approved: "Đã duyệt" };
const BY = { ai: "AI", draft: "Bản nháp", teacher: "Thầy cô" };
const when = (t: number) => new Date(t).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function askAi<T>(body: object, signal?: AbortSignal): Promise<T> {
  const r = await fetch("/api/lesson", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

/** Gemini looks at the pictures found for the slides. */
const look = (about: string, own: boolean, signal?: AbortSignal) => async (slides: PictureAsk[]) => (await askAi<{ slides: PictureAnswer[] }>({ task: "pictures", tier: "pro", about, own, slides }, signal)).slides;

interface Props {
  /** Inside a "phiên soạn bài": the lesson it holds, opened at once. */
  lessonId?: string;
  /** The session's title, subject and class, for a new lesson. */
  defaults?: { title: string; subject: string; grade: string };
  /** Each time the lesson is stored (so the session can link it). */
  onLesson?(lesson: PrepLesson): void;
  /** Inside a session: no list of other lessons, no "new lesson" button. */
  embedded?: boolean;
}

export function LessonBuilder({ lessonId, defaults, onLesson, embedded = false }: Props = {}) {
  const [step, setStep] = useState<Step>("plan");
  const [tier, setTier] = useState<LessonTier>("standard");
  /** What the teacher starts from. */
  const [source, setSource] = useState<"plan" | "script">("plan");
  const own = source === "script";
  const [plan, setPlan] = useState("");
  const [meta, setMeta] = useState(defaults ?? { title: "", subject: "", grade: "" });
  const [status, setStatus] = useState("");
  const [over, setOver] = useState(false);
  const [lessons, setLessons] = useState<PrepLesson[]>([]);
  const [lesson, setLesson] = useState<PrepLesson | null>(null);
  /** The script as it is being edited; saving makes it a version. */
  const [acts, setActs] = useState<Activity[]>([]);
  const [saved, setSaved] = useState(true);
  const [cur, setCur] = useState({ a: 0, p: 0 });
  const [ask, setAsk] = useState("");
  const [revising, setRevising] = useState(false);
  const [checking, setChecking] = useState(false);
  const [playing, setPlaying] = useState(false);
  /** The box an issue points at, to scroll to and blink; a new object each time, so it can be asked for again. */
  const [goal, setGoal] = useState<Issue | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  /** The open lesson, for replies that arrive later. */
  const open = useRef<PrepLesson | null>(null);
  const running = useRef<AbortController | null>(null);
  const pro = tier === "pro";

  useEffect(() => {
    void store.list().then((all) => {
      setLessons(all);
      const mine = lessonId ? all.find((l) => l.id === lessonId) : undefined;
      if (mine) openLesson(mine);
    });
    return () => {
      running.current?.abort();
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (!goal) return;
    const find = (name?: string) => (name ? editor.current?.querySelector<HTMLElement>(`[data-field="${name}"]`) : null);
    // The basic plan has fewer boxes: the question stands in for its answer, then the slide's words or the whole activity.
    const el = find(goal.objectiveId && `objective-${goal.objectiveId}`) ?? find(goal.field) ?? (["options", "answer", "hint", "why", "followUp"].includes(goal.field ?? "") ? find("question") : null) ?? find(goal.part === undefined ? "activity" : "teach");
    if (!el) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    (el.matches("input, textarea") ? el : goal.objectiveId ? el.querySelector("input") : null)?.focus({ preventScroll: true });
    const lit = { backgroundColor: "#ffe08a", boxShadow: "0 0 0 4px #d9801f" };
    // Three blinks once the scroll has mostly settled; a steady light for people who asked for less motion.
    const blink = calm ? el.animate([lit, lit], 1800) : el.animate([{}, lit, {}], { duration: 600, iterations: 3, delay: 350 });
    return () => blink.cancel();
  }, [goal]);

  const keep = (l: PrepLesson) => {
    open.current = l;
    setLesson(l);
    onLesson?.(l);
    store.save(l).catch(() => setStatus("Trình duyệt không lưu được bài này (bộ nhớ đầy hoặc bị chặn). Hãy tải học liệu về máy trước khi đóng trang."));
  };
  const showScript = (l: PrepLesson) => {
    setActs(structuredClone(latest(l)?.activities ?? []));
    setSaved(true);
    setCur({ a: 0, p: 0 });
    setAsk("");
    setStep("script");
  };
  const openLesson = (l: PrepLesson) => {
    open.current = l;
    setLesson(l);
    setTier(l.tier);
    setSource(l.source ?? "plan");
    setPlan(l.plan);
    setMeta({ title: l.data.title, subject: l.data.subject, grade: l.data.grade });
    setStatus("");
    if (l.versions.length && l.state !== "analysis_review") showScript(l);
    else setStep("confirm");
  };
  const toPlan = () => {
    setStatus("");
    setStep("plan");
    void store.list().then(setLessons);
  };
  const startNew = () => {
    open.current = null;
    setLesson(null);
    setPlan("");
    setMeta({ title: "", subject: "", grade: "" });
    setStatus("");
  };
  const removeLesson = async (l: PrepLesson) => {
    if (!window.confirm(`Xóa bài “${l.data.title}” cùng mọi phiên bản kịch bản?`)) return;
    await store.remove(l);
    if (lesson?.id === l.id) startNew();
    setLessons(await store.list());
  };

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

  const analyze = async () => {
    const before = open.current;
    const ctrl = (running.current = new AbortController());
    setStep("analyzing");
    setStatus("");
    let data: PlanData;
    let by: "ai" | "draft" = "ai";
    let note = "";
    try {
      data = (await askAi<{ data: PlanData }>({ task: "analyze", plan, ...meta }, ctrl.signal)).data;
    } catch (e) {
      if (ctrl.signal.aborted) return;
      data = draftPlanData(plan, meta);
      by = "draft";
      note = `${why(e)}, nên nội dung dưới đây được đọc theo các mục trong kế hoạch. Thầy cô kiểm tra kỹ giúp.`;
    }
    if (ctrl.signal.aborted) return;
    if (!data.title) data.title = plan.split("\n").find((l) => l.trim())?.trim().slice(0, 80) || "Bài giảng";
    keep(fromDocument(before ? reanalyzed(before, plan, tier, data, by) : newLesson(plan, tier, data, by), "plan"));
    if (note) setStatus(note);
    setStep("confirm");
  };

  /** The teacher's own script: divided up, compared with the original, then straight to the review. */
  const importScript = async () => {
    const before = open.current;
    const ctrl = (running.current = new AbortController());
    setStep("importing");
    setStatus("");
    let made: ImportedScript;
    let by: "ai" | "draft" = "ai";
    let note = "";
    try {
      made = await askAi<ImportedScript>({ task: "import", tier, plan, ...meta }, ctrl.signal);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      made = draftImport(plan, meta, tier);
      by = "draft";
      note = `${why(e)}, nên kịch bản được chia theo các đề mục và nhãn GV/HS. Thầy cô kiểm tra lại cách chia slide giúp.`;
    }
    if (ctrl.signal.aborted) return;
    const { data } = made;
    const activities = tier === "pro" ? (await illustrate(made.activities, look(data.title, true, ctrl.signal), ctrl.signal)).activities : made.activities;
    if (ctrl.signal.aborted) return;
    if (!data.title) data.title = plan.split("\n").find((l) => l.trim())?.trim().slice(0, 80) || "Bài giảng";
    const notes: Issue[] = [...data.warnings.map((text): Issue => ({ level: "warn", text })), ...compareWithSource(plan, made)];
    const base = fromDocument(before ? reanalyzed(before, plan, tier, data, by) : newLesson(plan, tier, data, by), "script", notes);
    const next = addVersion(base, activities, by, "Kịch bản của thầy cô");
    keep(next);
    showScript(next);
    if (note) setStatus(note);
    else void review(next);
  };

  /** The AI's own review of a saved version; the rule-based checks run without it. */
  const review = async (l: PrepLesson) => {
    const v = latest(l);
    if (!v) return;
    setChecking(true);
    try {
      const { issues } = await askAi<{ issues: Issue[] }>({ task: "check", data: l.data, activities: v.activities, own: l.source === "script" });
      // The teacher may have moved on: only that version of that lesson gets the result.
      const now = open.current?.id === l.id ? open.current : null;
      if (now) keep(setReview(now, v.n, issues));
    } catch {
      /* the panel says the version hasn't been reviewed */
    } finally {
      setChecking(false);
    }
  };

  const write = async (data: PlanData, count: number) => {
    const l = confirmData(open.current!, data);
    keep(l);
    const ctrl = (running.current = new AbortController());
    setStep("writing");
    setStatus("");
    try {
      const written = await askAi<{ activities: Activity[]; drafted: string[] }>({ task: "script", tier: l.tier, plan: l.plan, data, count }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      const { drafted } = written;
      // Upgraded plan: a picture on each slide, found from the AI's keywords.
      const drawn = l.tier === "pro" ? await illustrate(written.activities, look(data.title, false, ctrl.signal), ctrl.signal) : null;
      const activities = drawn?.activities ?? written.activities;
      if (ctrl.signal.aborted) return;
      const next = addVersion(l, activities, "ai", "AI viết kịch bản");
      keep(next);
      if (drafted.length) setStatus(`AI bỏ sót ${drafted.join(", ")}; phần này đang là bản nháp từ kế hoạch, thầy cô sửa giúp.`);
      else if (drawn?.found && !drawn.looked) setStatus("AI chưa xem được hình, nên đây là hình đầu tiên tìm thấy và cô chưa nói về hình. Thầy cô xem lại hình giúp, hoặc bấm “Đổi hình” để thử lại.");
      showScript(next);
      void review(next);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      // A failed rewrite must not push aside a script that is already there.
      if (l.versions.length && (e as Error).message !== "not configured") {
        setStatus(`${why(e)}. Kịch bản đang có vẫn được giữ; thầy cô thử lại sau ít phút.`);
        return setStep("confirm");
      }
      const next = addVersion(l, draftScript(data, count), "draft", "Bản nháp từ kế hoạch");
      keep(next);
      setStatus(`${why(e)}, nên đây là bản nháp dựng từ các hoạt động trong kế hoạch. Thầy cô sửa lại trước khi lên lớp.`);
      showScript(next);
    }
  };

  /** Title, objectives and length of a lesson that keeps the teacher's own script. */
  const saveInfo = (data: PlanData) => {
    const l = confirmData(open.current!, data);
    keep(l);
    showScript(l);
  };

  const cancel = () => {
    running.current?.abort();
    setStep(step === "writing" ? "confirm" : "plan");
  };

  // ---------------------------------------------------------------- editing the script
  const activity = acts[cur.a];
  const slide = activity?.parts[cur.p];
  const update = (list: Activity[]) => {
    setActs(list);
    setSaved(false);
  };
  const editActivity = (patch: Partial<Activity>) => update(acts.map((a, i) => (i === cur.a ? { ...a, ...patch } : a)));
  const editSlide = (patch: Partial<LessonSlide>) => editActivity({ parts: activity.parts.map((p, i) => (i === cur.p ? { ...p, ...patch } : p)) });
  const [finding, setFinding] = useState(false);
  /** Pictures already shown for each set of keywords, so "Đổi hình" brings another. */
  const triedPictures = useRef<Record<string, string[]>>({});
  /** Upgraded plan: looks for a picture for this slide from its keywords (or its title). */
  const findPicture = async () => {
    if (!slide) return;
    setFinding(true);
    try {
      const tried = (triedPictures.current[slide.visual?.query || slide.title] ??= []);
      if (slide.visual?.image) tried.push(slide.visual.image);
      const { activities, looked } = await illustrate([{ ...activity, parts: [setPicture(slide, null)] }], look(lesson?.data.title ?? "", lesson?.source === "script"), undefined, tried);
      const made = activities[0].parts[0];
      if (made.visual?.image) {
        editSlide(made);
        setStatus(looked ? "" : "AI chưa xem được hình, nên cô chưa nói về hình này.");
      } else setStatus(tried.length ? "Không còn hình nào hợp với từ khóa này; thử đổi từ khóa tiếng Anh." : "Chưa tìm được hình phù hợp; thử đổi từ khóa tiếng Anh.");
    } catch {
      setStatus("Không tìm được hình lúc này (kiểm tra kết nối mạng).");
    }
    setFinding(false);
  };
  /** Puts a cue on its own line, under the line the caret is on. There is only one place for the question. */
  const addCue = (cue: "[pause]" | "[question]") => {
    const box = editor.current?.querySelector<HTMLTextAreaElement>('[data-field="teach"]');
    if (!box || !slide) return;
    const at = document.activeElement === box ? box.value.slice(0, box.selectionStart).split("\n").length : slide.teach.length;
    const teach = [...slide.teach.slice(0, at), cue, ...slide.teach.slice(at)];
    editSlide({ teach: cue === "[question]" ? teach.filter((l, i) => i === at || l.trim() !== cue) : teach });
  };
  const addSlide = () => {
    const parts = [...activity.parts];
    parts.splice(cur.p + 1, 0, { title: "Slide mới", bullets: [], teach: [] });
    editActivity({ parts });
    setCur({ ...cur, p: cur.p + 1 });
  };
  const removeSlide = () => {
    editActivity({ parts: activity.parts.filter((_, i) => i !== cur.p) });
    setCur({ ...cur, p: Math.max(0, cur.p - 1) });
  };
  /** Within its activity, or over the edge into the next one (which keeps at least one slide). */
  const target = (d: -1 | 1) => {
    const p = cur.p + d;
    if (p >= 0 && p < activity.parts.length) return { a: cur.a, p };
    const other = acts[cur.a + d];
    return other && activity.parts.length > 1 ? { a: cur.a + d, p: d > 0 ? 0 : other.parts.length } : null;
  };
  const move = (d: -1 | 1) => {
    const to = target(d);
    if (!to) return;
    const list = acts.map((a) => ({ ...a, parts: [...a.parts] }));
    const [s] = list[cur.a].parts.splice(cur.p, 1);
    list[to.a].parts.splice(to.p, 0, s);
    update(list);
    setCur(to);
  };

  const save = (): PrepLesson => {
    const l = open.current!;
    if (saved) return l;
    const next = addVersion(l, acts, "teacher", "Thầy cô sửa");
    keep(next);
    setSaved(true);
    return next;
  };

  const revise = async () => {
    const l = save();
    const instruction = ask.trim();
    setRevising(true);
    setStatus("");
    try {
      const r = await askAi<{ activity: Activity; summary: string }>({ task: "revise", tier: l.tier, data: l.data, activity, instruction });
      if (open.current?.id !== l.id) return;
      const list = acts.map((a) => (a.id === activity.id ? r.activity : a));
      const next = addVersion(open.current, list, "ai", `${activity.name}: ${r.summary || instruction}`.slice(0, 200));
      keep(next);
      setActs(list);
      setCur((c) => ({ a: c.a, p: Math.min(c.p, list[c.a].parts.length - 1) }));
      setAsk("");
      setStatus(`Đã sửa: ${r.summary || instruction}`);
      void review(next);
    } catch (e) {
      if (open.current?.id === l.id) setStatus(`${why(e)}. Kịch bản chưa thay đổi.`);
    } finally {
      setRevising(false);
    }
  };

  const restore = (n: number) => {
    const l = save();
    const v = l.versions.find((x) => x.n === n);
    if (!v) return;
    const next = addVersion(l, v.activities, "teacher", `Khôi phục phiên bản ${n}`, v.dataVersion);
    keep(next);
    showScript(next);
    setStatus(`Đã khôi phục phiên bản ${n}.`);
  };

  const issues = useMemo(() => (lesson ? checkScript(lesson.data, acts, lesson.source === "script") : []), [lesson, acts]);
  const blocked = issues.some((i) => i.level === "error");
  const version = lesson ? latest(lesson) : undefined;
  const approved = !!lesson && saved && lesson.approved === version?.n;

  const approveScript = () => {
    const done = approve(save());
    keep(done);
    setStatus("");
    // A class page left open on this lesson (setup → edit → Back) finds the new script.
    try {
      publishToClass(done);
    } catch {
      /* storage full: said when the class is opened */
    }
  };
  const teachInClass = () => {
    try {
      const url = publishToClass(open.current!);
      if (url) window.location.href = url;
    } catch {
      setStatus("Trình duyệt không lưu được bài để mở lớp (bộ nhớ đầy). Hãy xóa bớt bài cũ rồi thử lại.");
    }
  };

  const tryIt = async () => {
    if (playing) {
      stopSpeaking();
      return setPlaying(false);
    }
    if (!slide) return;
    setPlaying(true);
    await speak(narration(slide), "browser");
    setPlaying(false);
  };

  const download = () => {
    if (!lesson) return;
    const { data } = lesson;
    const goal = (id: string) => data.objectives.find((o) => o.id === id)?.text;
    const md = [
      `# ${data.title}`,
      [data.subject, data.grade, data.minutes && `${data.minutes} phút`].filter(Boolean).join(" · "),
      data.objectives.length ? `## Mục tiêu\n${data.objectives.map((o) => `- ${o.text}`).join("\n")}` : "",
      ...acts.flatMap((a, k) => [
        `## Hoạt động ${k + 1}: ${a.name}${a.minutes ? ` (${a.minutes} phút)` : ""}`,
        a.objectiveIds.length ? `**Mục tiêu:** ${a.objectiveIds.map(goal).filter(Boolean).join("; ")}` : "",
        a.students && `**Học sinh:** ${a.students}`,
        a.expected && `**Kết quả mong đợi:** ${a.expected}`,
        a.resources.length ? `**Học liệu:** ${a.resources.join("; ")}` : "",
        ...a.parts.flatMap((s, i) => [
          `### Slide ${k + 1}.${i + 1}: ${s.title}`,
          s.bullets.map((b) => `- ${b}`).join("\n"),
          s.goal ? `**Mục tiêu của slide:** ${s.goal}` : "",
          s.look ? `**Chỉ trên bảng:** ${s.look}` : "",
          s.teach.length ? `**Lời giảng:**\n${s.teach.join(" ")}` : "",
          s.delivery ? `**Cách nói:** ${s.delivery}` : "",
          s.question ? `**Câu hỏi:** ${s.question.prompt}\n${s.question.options.map((o, j) => `${"ABCD"[j]}. ${o}`).join("\n")}\n**Đáp án:** ${s.question.answer}${s.question.hint ? `\n**Gợi ý khi sai:** ${s.question.hint}` : ""}${s.question.why ? `\n**Vì sao đúng:** ${s.question.why}` : ""}${s.question.followUp ? `\n**Hỏi thêm khi đúng:** ${s.question.followUp}` : ""}` : "",
          s.transition ? `**Chuyển ý:** ${s.transition}` : "",
        ]),
      ]),
    ]
      .filter(Boolean)
      .join("\n\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    a.download = `${slug(data.title)}-kich-ban.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const at = own ? (step === "plan" ? 0 : 1) : { plan: 0, importing: 1, analyzing: 1, confirm: 1, writing: 2, script: 2 }[step];
  // Inside a session, the session shows where the lesson is up to.
  const steps = embedded ? null : (
    <ol className="mb-7 flex flex-wrap gap-2 text-sm font-semibold">
      {(own ? ["1. Kịch bản có sẵn", "2. Kiểm tra, duyệt", "3. Cô giáo đứng lớp"] : ["1. Kế hoạch bài dạy", "2. Xác nhận nội dung", "3. Kịch bản dạy học", "4. Cô giáo đứng lớp"]).map((label, i) => (
        <li key={label} aria-current={i === at ? "step" : undefined} className={`rounded-full border-2 border-[var(--navy)] px-3.5 py-1.5 ${i === at ? "bg-[var(--navy)] text-white" : "bg-white"}`}>
          {label}
        </li>
      ))}
    </ol>
  );
  const note = status && (
    <p className="mb-4 max-w-[90ch] text-sm text-[var(--orgd)]" role="status">
      {status}
    </p>
  );

  // ---------------------------------------------------------------- 1. the lesson plan (in a session)
  if (step === "plan" && embedded) {
    const samples = own
      ? [
          { label: "Vòng tuần hoàn của nước", text: SAMPLE_SCRIPT, meta: { title: "Vòng tuần hoàn của nước", subject: "Khoa học", grade: "Lớp 5" } },
          { label: "Smart Math 1 – Numbers 0 to 5", text: SMART_MATH_SCRIPT, meta: SMART_MATH_META },
        ]
      : [
          { label: "Quang hợp", text: SAMPLE_PLAN, meta: { title: "Quang hợp ở thực vật", subject: "Sinh học", grade: "Lớp 11" } },
          { label: "Smart Math 1 – Numbers 0 to 5", text: SMART_MATH_PLAN, meta: SMART_MATH_META },
        ];
    const choice = (on: boolean) => `grid gap-1 rounded-2xl border-2 p-4 text-left ${on ? "border-[var(--tl)] bg-[#f5faf8]" : "border-[var(--line)] bg-white hover:border-[#cfe0da]"}`;
    return (
      <section className="fxa-panel grid gap-5 p-6">
        <div>
          <h2 className="text-[22px] font-semibold">{own ? "Kịch bản dạy học có sẵn" : "Kế hoạch bài dạy"}</h2>
          <p className="text-[var(--mut)]">{meta.title ? `${meta.title} · ${[meta.subject, meta.grade].filter(Boolean).join(" · ")}` : "Thầy cô đưa nội dung bài dạy vào, AI làm phần còn lại."}</p>
        </div>

        <div>
          <p className="mb-2 font-semibold">Thầy cô đang có gì?</p>
          <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Bắt đầu từ">
            <button aria-pressed={!own} onClick={() => setSource("plan")} className={choice(!own)}>
              <span className="font-semibold">Kế hoạch bài dạy</span>
              <span className="text-sm text-[var(--mut)]">AI đọc mục tiêu, hoạt động để thầy cô xác nhận, rồi viết kịch bản giảng.</span>
            </button>
            <button aria-pressed={own} onClick={() => setSource("script")} className={choice(own)}>
              <span className="font-semibold">Kịch bản dạy học</span>
              <span className="text-sm text-[var(--mut)]">Giữ nguyên lời của thầy cô, AI chỉ chia thành hoạt động và slide.</span>
            </button>
          </div>
        </div>

        <div className="grid gap-3">
          <label
            className={`flex cursor-pointer flex-wrap items-center gap-4 rounded-2xl border-2 border-dashed px-5 py-4 ${over ? "border-[var(--tl)] bg-[#f5faf8]" : "border-[#c9d8d3] bg-white"}`}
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
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Thả file {own ? "kịch bản" : "kế hoạch bài dạy"} vào đây</span>
              <span className="text-sm text-[var(--mut)]">Word (.docx), PDF hoặc .txt — hoặc dán nội dung vào ô dưới.</span>
            </span>
            <span className="fx-btn ghost !min-h-10">Chọn file</span>
            <input type="file" accept=".docx,.pdf,.txt,.md" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
          <textarea
            id="plan"
            aria-label={own ? "Nội dung kịch bản dạy học" : "Nội dung kế hoạch bài dạy"}
            rows={10}
            className="fx-field w-full resize-y leading-normal"
            value={plan}
            onChange={(e) => setPlan(e.target.value)}
            placeholder={own ? "Các hoạt động, lời giáo viên (GV: …), việc của học sinh (HS: …), câu hỏi và đáp án…" : "Mục tiêu, tiến trình dạy học, các hoạt động, câu hỏi…"}
          />
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-[var(--mut)]">Chưa có sẵn? Dùng mẫu:</span>
            {samples.map((x) => (
              <button
                key={x.label}
                className="rounded-full border border-[var(--line)] bg-white px-3 py-1 font-medium text-[var(--tl)] hover:bg-[var(--soft)]"
                onClick={() => (setPlan(x.text), setMeta(x.meta), setStatus(""))}
              >
                {own ? `Dùng kịch bản mẫu: ${x.label}` : `Dùng kế hoạch mẫu: ${x.label}`}
              </button>
            ))}
          </p>
          {plan.length > MAX_PLAN && (
            <p className="text-sm text-[var(--orgd)]">
              Nội dung quá dài: AI chỉ đọc {MAX_PLAN.toLocaleString("vi-VN")} ký tự đầu (đang có {plan.length.toLocaleString("vi-VN")}).
            </p>
          )}
        </div>

        <details className="rounded-2xl border border-[var(--line)] bg-white px-4 py-3" open={pro}>
          <summary className="cursor-pointer font-semibold">
            Tùy chỉnh nâng cao <span className="font-normal text-[var(--mut)]">— gói, tên bài, môn, lớp</span>
          </summary>
          <div className="mt-3 grid gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Gói">
              <button
                aria-pressed={!pro}
                onClick={() => setTier("standard")}
                className={`rounded-xl border px-3.5 py-2 text-sm font-semibold ${!pro ? "border-[var(--tl)] bg-[var(--tl)] text-white" : "border-[var(--line)]"}`}
              >
                Gói cơ bản
              </button>
              <button
                aria-pressed={pro}
                onClick={() => setTier("pro")}
                className={`rounded-xl border px-3.5 py-2 text-sm font-semibold ${pro ? "border-[var(--tl)] bg-[var(--tl)] text-white" : "border-[var(--line)]"}`}
              >
                Gói nâng cấp
              </button>
              <span className="self-center text-sm text-[var(--mut)]">
                {pro ? "Tới 12 slide, sửa chuyên sâu, AI sửa theo yêu cầu, gợi ý khi học sinh sai, nhiều giọng." : "Tới 8 slide, sửa lời giảng và câu hỏi, giọng mặc định."}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="grid gap-1">
                <span className="text-sm font-semibold">Tên bài</span>
                <input className="fx-field w-full" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} placeholder="VD: Quang hợp" />
              </label>
              <label className="grid gap-1">
                <span className="text-sm font-semibold">Môn</span>
                <input className="fx-field w-full" value={meta.subject} onChange={(e) => setMeta({ ...meta, subject: e.target.value })} />
              </label>
              <label className="grid gap-1">
                <span className="text-sm font-semibold">Lớp</span>
                <input className="fx-field w-full" value={meta.grade} onChange={(e) => setMeta({ ...meta, grade: e.target.value })} />
              </label>
            </div>
          </div>
        </details>

        {status && (
          <p className="text-sm text-[var(--orgd)]" role="status">
            {status}
          </p>
        )}
        <button className="fx-btn h-12 w-full text-[17px]" disabled={plan.trim().length < 40} onClick={() => void (own ? importScript() : analyze())}>
          {own ? "Dựng bài từ kịch bản" : "Soạn bài dạy với AI"}
        </button>
      </section>
    );
  }

  // ---------------------------------------------------------------- 1. the lesson plan
  if (step === "plan")
    return (
      <section>
        {steps}
        {lesson && !embedded && (
          <div className="mb-5 flex flex-wrap items-center gap-3 text-sm">
            <span>
              Đang sửa {own ? "kịch bản gốc" : "kế hoạch"} của bài <b>{lesson.data.title}</b>.
            </span>
            <button className="fx-btn ghost !min-h-9" onClick={startNew}>
              Soạn bài mới
            </button>
          </div>
        )}
        <p className="fx-label mb-2">Thầy cô đang có gì?</p>
        <div className="fx-seg mb-2" role="group" aria-label="Bắt đầu từ">
          <button aria-pressed={!own} onClick={() => setSource("plan")}>
            Kế hoạch bài dạy
          </button>
          <button aria-pressed={own} onClick={() => setSource("script")}>
            Kịch bản dạy học
          </button>
        </div>
        <p className="fx-muted mb-6 max-w-[70ch] text-sm">{own ? "AI chỉ chia kịch bản thành hoạt động và slide, giữ nguyên lời của thầy cô, và báo lại nếu có câu nào khác bản gốc." : "AI đọc kế hoạch để thầy cô xác nhận, rồi viết kịch bản dạy học."}</p>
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
            ? "Gói nâng cấp: tới 12 slide; sửa chuyên sâu (từng hoạt động, ý trên bảng, thêm, xóa, đổi thứ tự slide, đáp án); AI sửa hoạt động theo yêu cầu; gợi ý khi học sinh trả lời sai; học sinh hỏi cô ngay khi cô đang giảng; nhiều giọng giảng."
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
              <p className="font-bold">Thả {own ? "kịch bản dạy học" : "kế hoạch bài dạy"} vào đây</p>
              <p className="fx-muted text-sm">File Word (.docx), PDF hoặc .txt. Hoặc dán nội dung vào ô bên phải.</p>
              <span className="fx-btn">Chọn file</span>
              <input type="file" accept=".docx,.pdf,.txt,.md" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
            <button className="fx-btn ghost justify-self-start" onClick={() => (setPlan(own ? SAMPLE_SCRIPT : SAMPLE_PLAN), setMeta(own ? { title: "Vòng tuần hoàn của nước", subject: "Khoa học", grade: "Lớp 5" } : { title: "Quang hợp ở thực vật", subject: "Sinh học", grade: "Lớp 11" }), setStatus(""))}>
              {own ? "Dùng kịch bản mẫu: Vòng tuần hoàn của nước" : "Dùng kế hoạch mẫu: Quang hợp"}
            </button>
            <button className="fx-btn ghost justify-self-start" onClick={() => (setPlan(own ? SMART_MATH_SCRIPT : SMART_MATH_PLAN), setMeta(SMART_MATH_META), setStatus(""))}>
              {own ? "Dùng kịch bản mẫu: Smart Math 1 – Numbers 0 to 5" : "Dùng kế hoạch mẫu: Smart Math 1 – Numbers 0 to 5"}
            </button>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="grid gap-1">
                <span className="fx-label text-sm">Tên bài</span>
                <input className="fx-field w-full" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} placeholder="VD: Quang hợp" />
              </label>
              <label className="grid gap-1">
                <span className="fx-label text-sm">Môn</span>
                <input className="fx-field w-full" value={meta.subject} onChange={(e) => setMeta({ ...meta, subject: e.target.value })} placeholder="Sinh học" />
              </label>
              <label className="grid gap-1">
                <span className="fx-label text-sm">Lớp</span>
                <input className="fx-field w-full" value={meta.grade} onChange={(e) => setMeta({ ...meta, grade: e.target.value })} placeholder="Lớp 11" />
              </label>
            </div>
          </div>
          <div className="grid content-start gap-2">
            <label htmlFor="plan" className="fx-label">
              {own ? "Nội dung kịch bản dạy học" : "Nội dung kế hoạch bài dạy"}
            </label>
            <textarea id="plan" rows={16} className="fx-field w-full resize-y leading-normal" value={plan} onChange={(e) => setPlan(e.target.value)} placeholder={own ? "Các hoạt động, lời giáo viên (GV: …), việc của học sinh (HS: …), câu hỏi và đáp án…" : "Mục tiêu, tiến trình dạy học, các hoạt động, câu hỏi…"} />
            {plan.length > MAX_PLAN && <p className="text-sm text-[var(--orgd)]">{own ? "Kịch bản" : "Kế hoạch"} quá dài: AI chỉ đọc {MAX_PLAN.toLocaleString("vi-VN")} ký tự đầu (đang có {plan.length.toLocaleString("vi-VN")}). Hãy bỏ bớt phần không cần.</p>}
            {status && (
              <p className="text-sm text-[var(--orgd)]" role="status">
                {status}
              </p>
            )}
            <button className="fx-btn justify-self-start" disabled={plan.trim().length < 40} onClick={() => void (own ? importScript() : analyze())}>
              {own ? "Dựng bài từ kịch bản" : "AI phân tích kế hoạch"}
            </button>
          </div>
        </div>
        {lessons.length > 0 && !embedded && (
          <div className="mt-9 border-t-2 border-[var(--navy)] pt-6">
            <h2 className="mb-3 text-2xl font-extrabold">Bài đã soạn</h2>
            <ul className="grid gap-2">
              {lessons.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] border-2 border-[var(--rule)] bg-white px-4 py-2.5">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-semibold">{l.data.title}</p>
                    <p className="fx-muted text-sm">{[l.data.subject, l.data.grade, STATES[l.state], `sửa lúc ${when(l.updatedAt)}`].filter(Boolean).join(" · ")}</p>
                  </div>
                  <button className="fx-btn ghost !min-h-9" aria-label={`Mở bài ${l.data.title}`} onClick={() => openLesson(l)}>
                    Mở
                  </button>
                  <button className="fx-btn ghost !min-h-9 !px-2.5" aria-label={`Xóa bài ${l.data.title}`} onClick={() => void removeLesson(l)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );

  if (step === "analyzing" || step === "importing" || step === "writing")
    return (
      <section>
        {steps}
        <div className="flex flex-wrap items-center gap-3 rounded-[10px] border-2 border-[var(--navy)] bg-white p-8 text-lg">
          <Loader2 className="h-6 w-6 animate-spin" />
          <span className="flex-1">{step === "importing" ? "AI đang chia kịch bản của thầy cô thành hoạt động và slide… Kịch bản dài có thể mất vài phút." : step === "analyzing" ? "AI đang đọc mục tiêu, hoạt động và thời lượng trong kế hoạch…" : "AI đang viết kịch bản cho từng hoạt động: slide, lời giảng, câu hỏi… Có thể mất 1–3 phút."}</span>
          <button className="fx-btn ghost" onClick={cancel}>
            Hủy
          </button>
        </div>
      </section>
    );

  // ---------------------------------------------------------------- 2. what the plan says
  if (step === "confirm" && lesson)
    return (
      <section>
        {steps}
        <h2 className="mb-1 text-2xl font-extrabold">{lesson.source ? "Thông tin và mục tiêu bài học" : "Kiểm tra nội dung đọc được"}</h2>
        <p className="fx-muted mb-5 max-w-[80ch] text-sm">{lesson.source ? "Sửa ở đây không làm thay đổi kịch bản của thầy cô." : "Kịch bản sẽ được viết theo đúng những gì thầy cô xác nhận ở đây."}</p>
        {note}
        <ConfirmStep key={`${lesson.id}-${lesson.dataVersion}`} initial={lesson.data} tier={lesson.tier} infoOnly={!!lesson.source} onConfirm={(d, n) => (lesson.source ? saveInfo(d) : void write(d, n))} onBack={toPlan} onKeep={lesson.versions.length ? () => (setStatus(""), showScript(lesson)) : undefined} />
      </section>
    );

  // ---------------------------------------------------------------- 3. the teaching script
  if (!lesson || !slide) return null;
  const jump = (i: Issue) => {
    const a = acts.findIndex((x) => x.id === i.activityId);
    if (a >= 0) setCur({ a, p: Math.min(i.part ?? (a === cur.a ? cur.p : 0), acts[a].parts.length - 1) });
    setGoal({ ...i });
  };
  const goTo = (i: Issue) =>
    (i.field || acts.some((a) => a.id === i.activityId)) && (
      <button type="button" className="ml-2 whitespace-nowrap font-semibold text-[var(--blue)] underline underline-offset-2" aria-label={`Đến chỗ cần sửa: ${i.text}`} onClick={() => jump(i)}>
        Đến chỗ cần sửa →
      </button>
    );
  const all: (Issue & { ai?: boolean })[] = [...issues, ...(version?.review ?? []).map((i) => ({ ...i, ai: true }))];
  return (
    <section>
      {steps}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold">{lesson.data.title}</h2>
          <p className="fx-muted text-sm">
            {[lesson.data.subject, lesson.data.grade, `${acts.reduce((n, a) => n + a.parts.length, 0)} slide`, `${totalMinutes(acts)} phút`, pro ? "Gói nâng cấp" : "Gói cơ bản", saved ? `Phiên bản ${version?.n}` : "Có thay đổi chưa lưu"].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button className="fx-btn ghost" disabled={revising} onClick={() => (save(), toPlan())}>
            {lesson.source ? "Kịch bản gốc và các bài" : "Kế hoạch và các bài"}
          </button>
          <button className="fx-btn ghost" disabled={revising} onClick={() => (save(), setStatus(""), setStep("confirm"))}>
            {lesson.source ? "Sửa thông tin, mục tiêu" : "Sửa nội dung, viết lại"}
          </button>
          <button className="fx-btn ghost" onClick={download}>
            Tải kịch bản (.md)
          </button>
          {approved ? (
            <button className="fx-btn" onClick={teachInClass}>
              Lên lớp với cô giáo
            </button>
          ) : (
            <button className="fx-btn" disabled={blocked || revising} onClick={approveScript}>
              Duyệt kịch bản
            </button>
          )}
        </div>
      </div>
      {note}

      {lesson.notes && (
        <div className="mb-4 rounded-[10px] border-2 border-[var(--org)] bg-white p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-bold">{lesson.notes.length} điểm cần xem từ kịch bản gốc</p>
            <button className="fx-btn ghost !min-h-9" onClick={() => keep({ ...open.current!, notes: undefined })}>
              Đã xem
            </button>
          </div>
          <ul className="mt-2 grid max-h-52 gap-1 overflow-auto">
            {lesson.notes.map((i, k) => (
              <li key={k}>
                {i.text}
                {goTo(i)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-6 rounded-[10px] border-2 border-[var(--rule)] bg-white p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-bold">
            {approved ? `Đã duyệt phiên bản ${version?.n} ✓` : blocked ? "Cần sửa các lỗi dưới đây trước khi duyệt" : all.length ? `Kiểm tra: ${all.length} điểm cần xem` : "Kiểm tra: không thấy vấn đề"}
          </p>
          <button className="fx-btn ghost !min-h-9" disabled={checking || revising} onClick={() => void review(save())}>
            {checking && <Loader2 className="h-4 w-4 animate-spin" />}
            {checking ? "AI đang kiểm tra…" : "AI kiểm tra nội dung"}
          </button>
        </div>
        {all.length > 0 && (
          <ul className="mt-2 grid max-h-44 gap-1 overflow-auto">
            {all.map((i, k) => (
              <li key={k}>
                <b className={i.level === "error" ? "text-[#a3271f]" : "text-[var(--orgd)]"}>{i.level === "error" ? "Lỗi" : "Lưu ý"}</b>
                {i.ai && " (AI)"}: {i.text}
                {goTo(i)}
              </li>
            ))}
          </ul>
        )}
        <p className="fx-muted mt-2">{version?.review ? "AI đã kiểm tra kiến thức, đáp án và cách giảng của phiên bản này; thầy cô vẫn là người quyết định cuối cùng." : "Kiến thức và đáp án của phiên bản này chưa được AI kiểm tra."}</p>
      </div>

      {approved && <VoiceOver key={lesson.id} lessonId={lesson.id} title={lesson.data.title} slides={toClassLesson(lesson)!.slides} />}

      <div ref={editor} className="grid gap-7 border-t-2 border-[var(--navy)] pt-7 lg:grid-cols-[230px_minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-2">
          <ol className="grid max-h-[600px] content-start gap-3 overflow-auto">
            {acts.map((a, k) => (
              <li key={a.id}>
                <p className="px-1 text-sm font-bold leading-snug">
                  {a.name}
                  <span className="fx-muted block font-normal">{[ACTIVITY_TYPES[a.type], a.minutes && `${a.minutes} phút`].filter(Boolean).join(" · ")}</span>
                </p>
                <ol className="mt-1 grid gap-0.5">
                  {a.parts.map((s, i) => {
                    const on = k === cur.a && i === cur.p;
                    return (
                      <li key={i}>
                        <button onClick={() => setCur({ a: k, p: i })} aria-current={on ? "true" : undefined} className={`w-full rounded-md px-3 py-2 text-left leading-snug ${on ? "bg-[var(--navy)] text-white" : "hover:bg-[var(--mist)]"}`}>
                          {s.title || `Slide ${i + 1}`}
                          {s.question && <span className="ml-1 text-[var(--org)]">?</span>}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </li>
            ))}
          </ol>
          {pro && (
            <div className="flex flex-wrap gap-1.5">
              <button className="fx-btn ghost !min-h-9 !px-2.5" title="Thêm slide sau slide này" disabled={revising} onClick={addSlide}>
                <Plus className="h-4 w-4" />
              </button>
              <button className="fx-btn ghost !min-h-9 !px-2.5" title="Lên" disabled={revising || !target(-1)} onClick={() => move(-1)}>
                <ArrowUp className="h-4 w-4" />
              </button>
              <button className="fx-btn ghost !min-h-9 !px-2.5" title="Xuống" disabled={revising || !target(1)} onClick={() => move(1)}>
                <ArrowDown className="h-4 w-4" />
              </button>
              <button className="fx-btn ghost !min-h-9 !px-2.5" title="Xóa slide" disabled={revising || activity.parts.length === 1} onClick={removeSlide}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          )}
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer font-semibold">Các phiên bản ({lesson.versions.length})</summary>
            <ol className="mt-2 grid gap-2">
              {[...lesson.versions].reverse().map((v) => (
                <li key={v.n} className="border-l-2 border-[var(--rule)] pl-2.5">
                  <p>
                    <b>{v.n}.</b> {v.note}
                  </p>
                  <p className="fx-muted">{[BY[v.by], when(v.at), v.n === lesson.approved && "đã duyệt"].filter(Boolean).join(" · ")}</p>
                  {v.n !== version?.n && (
                    <button className="font-semibold underline" disabled={revising} onClick={() => restore(v.n)}>
                      Khôi phục
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </details>
        </div>

        <div className="grid content-start gap-3.5">
          <SlidePreview slide={slide} first={cur.a === 0 && cur.p === 0} />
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
              {slide.question.why && <p className="fx-muted mt-1">Vì sao đúng: {slide.question.why}</p>}
              {slide.question.followUp && <p className="fx-muted mt-1">Hỏi thêm khi đúng: {slide.question.followUp}</p>}
            </div>
          )}
          {(pro || NOTES.some(([k]) => slide[k])) && (
            <fieldset disabled={revising} className="grid gap-2.5 rounded-[10px] border-2 border-[var(--rule)] bg-white p-4 text-sm">
              <p className="font-bold">
                Ghi chú cho slide này <span className="fx-muted font-normal">— cô không đọc lên</span>
              </p>
              {NOTES.map(([k, label]) =>
                pro ? (
                  <label key={k} className="grid gap-1">
                    <span className="fx-label">{label}</span>
                    <textarea rows={2} maxLength={300} data-field={k} className="fx-field w-full resize-y leading-normal" value={slide[k] ?? ""} onChange={(e) => editSlide({ [k]: e.target.value })} />
                  </label>
                ) : (
                  slide[k] && (
                    <p key={k} data-field={k}>
                      {label}: {slide[k]}
                    </p>
                  )
                ),
              )}
            </fieldset>
          )}
          <fieldset data-field="activity" disabled={revising} className="grid gap-2.5 rounded-[10px] border-2 border-[var(--rule)] bg-white p-4 text-sm">
            <p className="font-bold">Hoạt động: {activity.name}</p>
            <label className="flex items-center gap-2">
              <span className="fx-label">Thời lượng (phút)</span>
              <input data-field="minutes" className="fx-field !min-h-9 w-24" type="number" min={1} max={300} value={activity.minutes ?? ""} onChange={(e) => editActivity({ minutes: Number(e.target.value) > 0 ? Math.min(300, Math.round(Number(e.target.value))) : null })} />
            </label>
            {lesson.data.objectives.length > 0 && (
              <div data-field="objectives" className="grid gap-1 rounded">
                <span className="fx-label">Dạy các mục tiêu</span>
                {lesson.data.objectives.map((o) => (
                  <label key={o.id} data-field={`objective-${o.id}`} className="flex items-start gap-2 rounded">
                    <input type="checkbox" className="mt-1" checked={activity.objectiveIds.includes(o.id)} onChange={(e) => editActivity({ objectiveIds: e.target.checked ? [...activity.objectiveIds, o.id] : activity.objectiveIds.filter((x) => x !== o.id) })} />
                    {o.text}
                  </label>
                ))}
              </div>
            )}
            {pro ? (
              <>
                <label className="grid gap-1">
                  <span className="fx-label">Học sinh làm gì</span>
                  <textarea rows={2} data-field="students" className="fx-field w-full resize-y leading-normal" value={activity.students} onChange={(e) => editActivity({ students: e.target.value })} />
                </label>
                <label className="grid gap-1">
                  <span className="fx-label">Kết quả mong đợi</span>
                  <textarea rows={2} data-field="expected" className="fx-field w-full resize-y leading-normal" value={activity.expected} onChange={(e) => editActivity({ expected: e.target.value })} />
                </label>
                <label className="grid gap-1">
                  <span className="fx-label">Nhờ AI sửa hoạt động này</span>
                  <textarea rows={2} maxLength={600} className="fx-field w-full resize-y leading-normal" value={ask} placeholder="VD: thêm ví dụ gần gũi, giảng ngắn lại, đổi câu hỏi dễ hơn" onChange={(e) => setAsk(e.target.value)} />
                </label>
                <button type="button" className="fx-btn ghost justify-self-start" disabled={!ask.trim()} onClick={() => void revise()}>
                  {revising && <Loader2 className="h-4 w-4 animate-spin" />}
                  {revising ? "AI đang sửa…" : "AI sửa"}
                </button>
              </>
            ) : (
              <>
                {activity.students && <p>Học sinh: {activity.students}</p>}
                {activity.expected && <p>Kết quả mong đợi: {activity.expected}</p>}
              </>
            )}
          </fieldset>
        </div>

        <form
          className="grid content-start gap-2"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <fieldset disabled={revising} className="grid content-start gap-2">
          {pro && (
            <>
              <label className="fx-label">Tiêu đề slide</label>
              <input data-field="title" className="fx-field w-full" value={slide.title} onChange={(e) => editSlide({ title: e.target.value })} />
              <label className="fx-label mt-2">Ý trên bảng, mỗi dòng một ý</label>
              <textarea rows={4} data-field="bullets" className="fx-field w-full resize-y leading-normal" value={slide.bullets.join("\n")} onChange={(e) => editSlide({ bullets: e.target.value.split("\n") })} onBlur={() => editSlide({ bullets: lines(slide.bullets.join("\n")) })} />
            </>
          )}
          <div className="mt-1 grid gap-2 rounded-xl border border-[var(--line)] bg-[#fafcfb] p-3">
            <span className="fx-label text-sm">Hình minh họa</span>
            <div className="flex flex-wrap items-center gap-2">
              <input aria-label="Emoji" className="fx-field w-28 text-center text-xl" value={slide.visual?.emoji ?? ""} placeholder="🦆" onChange={(e) => editSlide({ visual: { ...(slide.visual ?? {}), emoji: e.target.value.slice(0, 12) } })} />
              {pro ? (
                <>
                  <input aria-label="Từ khóa tìm hình (tiếng Anh)" className="fx-field min-w-[12rem] flex-1" value={slide.visual?.query ?? ""} placeholder="Từ khóa tiếng Anh, vd. ducks on a pond" onChange={(e) => editSlide({ visual: { ...(slide.visual ?? {}), query: e.target.value.slice(0, 80) } })} />
                  <button type="button" className="fx-btn ghost !min-h-10" disabled={finding} onClick={() => void findPicture()}>
                    {finding ? "Đang xem hình…" : slide.visual?.image ? "Đổi hình" : "Tìm hình"}
                  </button>
                  {slide.visual?.image && (
                    <button type="button" className="fx-btn ghost !min-h-10" onClick={() => editSlide(setPicture(slide, null))}>
                      Bỏ hình
                    </button>
                  )}
                </>
              ) : (
                <span className="text-sm text-[var(--mut)]">Gói nâng cấp thêm ảnh minh họa thật cho từng slide.</span>
              )}
            </div>
            {slide.visual?.image && slide.visual.shows && (
              <p className="fx-muted text-sm">
                <b>AI thấy trong hình:</b> {slide.visual.shows} {slide.visual.talk?.length ? "Lời cô nói về hình đã có trong lời giảng bên dưới; đổi hoặc bỏ hình thì câu đó cũng đổi theo." : ""}
              </p>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <label className="fx-label mr-auto">Lời cô giảng, mỗi dòng một câu</label>
            {/* The caret stays in the box: the cue goes under the line it is on. */}
            <button type="button" className="text-sm font-semibold text-[var(--tl)] underline underline-offset-2" onMouseDown={(e) => e.preventDefault()} onClick={() => addCue("[pause]")}>
              + Chỗ dừng
            </button>
            {slide.question && (
              <button type="button" className="text-sm font-semibold text-[var(--tl)] underline underline-offset-2" onMouseDown={(e) => e.preventDefault()} onClick={() => addCue("[question]")}>
                + Hỏi ở đây
              </button>
            )}
          </div>
          <textarea rows={pro ? 7 : 9} data-field="teach" className="fx-field w-full resize-y leading-normal" value={slide.teach.join("\n")} onChange={(e) => editSlide({ teach: e.target.value.split("\n") })} onBlur={() => editSlide({ teach: lines(slide.teach.join("\n")) })} />
          <p className="fx-muted text-sm">[pause] hoặc [pause 3]: cô dừng lại (số giây). [question]: cô hỏi câu hỏi ở chỗ này rồi giảng tiếp; không có thì cô hỏi cuối slide.</p>
          {!(cur.a === acts.length - 1 && cur.p === activity.parts.length - 1) && (
            <>
              <label className="fx-label mt-2" htmlFor="transition">
                Câu chuyển ý, cô nói khi slide sau hiện ra
              </label>
              <input id="transition" data-field="transition" maxLength={300} className="fx-field w-full" value={slide.transition ?? ""} onChange={(e) => editSlide({ transition: e.target.value })} />
            </>
          )}
          <label className="fx-label mt-2">Câu hỏi kiểm tra</label>
          <input
            data-field="question"
            className="fx-field w-full"
            value={slide.question?.prompt ?? ""}
            placeholder="Để trống nếu slide này không hỏi"
            onChange={(e) => editSlide({ question: e.target.value ? { options: [], answer: "", ...slide.question, prompt: e.target.value } : undefined })}
          />
          {slide.question && (
            <label className="mt-1 flex items-center gap-2 text-sm">
              <span className="fx-label">Thời gian suy nghĩ (giây)</span>
              <input data-field="wait" type="number" min={3} max={60} className="fx-field !min-h-9 w-24" value={slide.question.wait ?? ""} placeholder="tự động" onChange={(e) => editSlide({ question: { ...slide.question!, wait: Number(e.target.value) > 0 ? Math.min(60, Math.round(Number(e.target.value))) : undefined } })} />
            </label>
          )}
          {pro && slide.question && (
            <>
              <label className="fx-label mt-2">Các lựa chọn, mỗi dòng một lựa chọn (để trống: câu trả lời ngắn)</label>
              <textarea rows={4} data-field="options" className="fx-field w-full resize-y" value={slide.question.options.join("\n")} onChange={(e) => editSlide({ question: { ...slide.question!, options: e.target.value.split("\n") } })} onBlur={() => editSlide({ question: { ...slide.question!, options: lines(slide.question!.options.join("\n")).slice(0, 4) } })} />
              <label className="fx-label mt-2">Đáp án</label>
              <input data-field="answer" className="fx-field w-full" value={slide.question.answer} onChange={(e) => editSlide({ question: { ...slide.question!, answer: e.target.value } })} />
              <label className="fx-label mt-2">Gợi ý khi học sinh trả lời sai</label>
              <input data-field="hint" className="fx-field w-full" value={slide.question.hint ?? ""} onChange={(e) => editSlide({ question: { ...slide.question!, hint: e.target.value } })} />
              <label className="fx-label mt-2">Vì sao đáp án đúng, cô nói khi chữa câu hỏi</label>
              <input data-field="why" maxLength={300} className="fx-field w-full" value={slide.question.why ?? ""} onChange={(e) => editSlide({ question: { ...slide.question!, why: e.target.value } })} />
              <label className="fx-label mt-2">Hỏi thêm khi học sinh trả lời đúng</label>
              <input data-field="followUp" maxLength={300} className="fx-field w-full" value={slide.question.followUp ?? ""} onChange={(e) => editSlide({ question: { ...slide.question!, followUp: e.target.value } })} />
            </>
          )}
          <div className="mt-2 flex items-center gap-3">
            <button className="fx-btn" disabled={saved}>
              Lưu kịch bản
            </button>
            {saved && <span className="text-sm text-[var(--wain)]">Đã lưu ✓</span>}
          </div>
          </fieldset>
        </form>
      </div>
    </section>
  );
}

/** The slide as the class will see it: title, points, and its emoji or picture. */
function SlidePreview({ slide, first }: { slide: LessonSlide; first: boolean }) {
  const v = slide.visual;
  const bullets = slide.bullets.filter((b) => b.trim());
  if (first)
    return (
      <div className="relative grid aspect-[16/9] grid-cols-[1.3fr_1fr] items-center gap-4 overflow-hidden rounded-2xl bg-gradient-to-br from-[#1f4e3d] to-[#2f7a5b] p-[5%] text-white shadow">
        <div>
          <div className="text-[clamp(1.3rem,2.6vw,2.3rem)] font-bold leading-tight">{slide.title}</div>
          <div className="mt-2 text-[clamp(.8rem,1.2vw,1rem)] text-white/80">{bullets.slice(0, 3).join(" · ")}</div>
        </div>
        <Picture v={v} big />
      </div>
    );
  return (
    <div className="relative aspect-[16/9] overflow-hidden rounded-2xl bg-[#fbfbf8] shadow ring-1 ring-[#e5e7eb]">
      <div className="flex h-[19%] items-center justify-between bg-[#1f4e3d] px-[4%] text-white">
        <span className="truncate text-[clamp(.9rem,1.7vw,1.5rem)] font-bold">{slide.title}</span>
        {v?.emoji && !v.image && <span className="text-[clamp(1rem,2vw,1.8rem)]">{v.emoji}</span>}
      </div>
      <div className={`grid h-[81%] gap-[3%] p-[4%] ${v?.image ? "grid-cols-[1.25fr_1fr]" : "grid-cols-1"}`}>
        <ul className="space-y-[0.4em] text-[clamp(.75rem,1.25vw,1.1rem)] text-[#1e293b]">
          {bullets.map((b, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-[0.45em] h-2 w-2 shrink-0 rounded-full bg-[#2f7a5b]" />
              {b}
            </li>
          ))}
        </ul>
        {v?.image && <Picture v={v} />}
      </div>
    </div>
  );
}

function Picture({ v, big = false }: { v?: LessonSlide["visual"]; big?: boolean }) {
  if (v?.image)
    return (
      <figure className="flex h-full min-h-0 flex-col items-center justify-center gap-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={v.image} alt={v.query ?? ""} className="min-h-0 max-w-full rounded-xl object-contain" />
        {v.credit && <figcaption className="max-w-full truncate text-[10px] opacity-70">{v.credit}</figcaption>}
      </figure>
    );
  if (v?.emoji && big) return <div className="text-center text-[clamp(3rem,8vw,6.5rem)] leading-none">{v.emoji}</div>;
  return null;
}
