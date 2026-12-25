"use client";
// Lesson prep (FelixAI look). Main path: build the lesson from the lesson plan (LessonBuilder).
// Second path: open a PowerPoint (or a demo deck), pick a slide, and write what
// the 3D teacher will say and ask on it. Saved in this browser per deck file name; the class
// (Pro) uses it instead of the AI-written explanation.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { parsePptx } from "@/lib/materials/pptx";
import { loadEdits, saveEdit, splitLines, type SlideEdit } from "@/lib/prep/edits";
import type { Slide } from "@/lib/types";
import { FxHeader } from "../fx/FxHeader";
import { speak, stopSpeaking } from "../practice/speech";
import { LessonBuilder } from "./LessonBuilder";

const DEMOS = [
  { name: "quang-hop-bai-giang-demo.pptx", label: "Bài mẫu: Quang hợp", lang: "vi" },
  { name: "photosynthesis-lesson-demo.pptx", label: "Demo: Photosynthesis", lang: "en" },
];

export function PptxEditor() {
  const [deck, setDeck] = useState<{ name: string; slides: Slide[]; lang: string } | null>(null);
  const [status, setStatus] = useState("");
  const [current, setCurrent] = useState(0);
  const [edits, setEdits] = useState<Record<number, SlideEdit>>({});
  const [draft, setDraft] = useState<SlideEdit>({ teach: "", question: "" });
  const [saved, setSaved] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [over, setOver] = useState(false);

  const open = async (name: string, data: () => Promise<ArrayBuffer>, lang = "vi") => {
    setStatus(`Đang đọc ${name}…`);
    try {
      const slides = await parsePptx(await data());
      setDeck({ name, slides, lang });
      setEdits(loadEdits(name));
      setCurrent(0);
      setStatus("");
    } catch {
      setStatus(`Không đọc được ${name}. Hãy chọn một file .pptx khác.`);
    }
  };

  useEffect(() => {
    void open(DEMOS[0].name, () => fetch(`/samples/${DEMOS[0].name}`).then((r) => r.arrayBuffer()), "vi");
  }, []);

  // Load the slide's saved text into the form when the slide or the deck changes.
  useEffect(() => {
    setDraft((deck && loadEdits(deck.name)[current]) || { teach: "", question: "" });
    setSaved(false);
    stopSpeaking();
    setPlaying(false);
  }, [current, deck]);

  const slide = deck?.slides[current];
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(edits[current] ?? { teach: "", question: "" }), [draft, edits, current]);

  const onFile = (file?: File) => {
    if (!file) return;
    if (!/\.pptx$/i.test(file.name)) return setStatus("Hiện mới đọc được file PowerPoint (.pptx).");
    void open(file.name, () => file.arrayBuffer());
  };

  const save = () => {
    if (!deck) return;
    saveEdit(deck.name, current, draft);
    setEdits(loadEdits(deck.name));
    setSaved(true);
  };

  const tryIt = async () => {
    if (playing) {
      stopSpeaking();
      return setPlaying(false);
    }
    const lines = splitLines(draft.teach);
    const text = lines.length ? lines.join(" ") : [slide?.title, ...(slide?.bullets ?? [])].filter(Boolean).join(". ");
    setPlaying(true);
    await speak(text, "browser");
    setPlaying(false);
  };

  return (
    <section>
        <p className="max-w-[66ch] text-lg">Đã có PowerPoint? Chọn slide bên trái, sửa lời bên phải. Những gì thầy cô ghi ở đây là đúng những gì cô giáo 3D sẽ nói trên lớp (bản Pro).</p>

        <div className="my-8 grid gap-7 md:grid-cols-2">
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
              onFile(e.dataTransfer.files[0]);
            }}
          >
            <p className="font-bold">Thả file PowerPoint (.pptx) vào đây</p>
            <p className="fx-muted text-sm">Lấy tiêu đề, gạch đầu dòng và ghi chú diễn giả của từng slide.</p>
            <span className="fx-btn">Chọn file</span>
            <input type="file" accept=".pptx" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          <div className="grid content-start gap-3">
            <span className="fx-label">Hoặc dùng bài mẫu</span>
            <div className="flex flex-wrap gap-2.5">
              {DEMOS.map((d) => (
                <button key={d.name} className="fx-btn ghost" aria-pressed={deck?.name === d.name} onClick={() => void open(d.name, () => fetch(`/samples/${d.name}`).then((r) => r.arrayBuffer()), d.lang)}>
                  {d.label}
                </button>
              ))}
            </div>
            {deck && (
              <p className="fx-muted text-sm">
                Đang soạn: <b className="text-[var(--navy)]">{deck.name}</b> · {deck.slides.length} slide · {Object.keys(edits).length} slide đã soạn. Mở đúng file này trong lớp (bản Pro) để dùng lời đã soạn.
              </p>
            )}
            {status && <p className="text-sm text-[var(--orgd)]" role="status">{status}</p>}
            <Link href={`/?plan=pro&lang=${deck?.lang ?? "vi"}`} className="fx-btn justify-self-start">
              Vào lớp với cô 3D
            </Link>
          </div>
        </div>

        {deck && slide && (
          <div className="grid gap-7 border-t-2 border-[var(--navy)] pt-7 lg:grid-cols-[210px_minmax(0,1.15fr)_minmax(0,1fr)]">
            <ol className="grid max-h-[640px] content-start gap-0.5 overflow-auto">
              {deck.slides.map((s, i) => (
                <li key={i}>
                  <button
                    onClick={() => setCurrent(i)}
                    aria-current={i === current ? "true" : undefined}
                    className={`w-full rounded-md px-3 py-2 text-left leading-snug ${i === current ? "bg-[var(--navy)] text-white" : "hover:bg-[var(--mist)]"}`}
                  >
                    <span className="opacity-70">{i + 1}.</span> {s.title || `Slide ${i + 1}`}
                    {edits[i] && <span className="ml-1 text-[var(--org)]">●</span>}
                  </button>
                </li>
              ))}
            </ol>

            <div className="grid content-start gap-3.5">
              <div className="aspect-[16/10] overflow-hidden rounded border-8 border-[#9a6a3c] bg-[var(--boardc)] p-[5%] text-white">
                <div className="fx-display text-[clamp(1.2rem,2.2vw,2rem)] font-bold">{slide.title}</div>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-[clamp(.8rem,1.2vw,1.05rem)] text-white/90">
                  {slide.bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button className="fx-btn" onClick={() => void tryIt()}>
                  {playing ? "Dừng" : "Nghe cô giảng thử slide này"}
                </button>
                {slide.notes && (
                  <button className="fx-btn ghost" onClick={() => setDraft((d) => ({ ...d, teach: slide.notes }))}>
                    Lấy từ ghi chú diễn giả
                  </button>
                )}
              </div>
              {slide.notes && (
                <p className="fx-muted text-sm">
                  <b>Ghi chú diễn giả:</b> {slide.notes}
                </p>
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
              <label htmlFor="teach" className="fx-label">
                Lời cô giảng (Pro), mỗi dòng một câu
              </label>
              <textarea id="teach" rows={9} className="fx-field w-full resize-y leading-normal" value={draft.teach} placeholder="Để trống thì AI tự soạn lời giảng cho slide này." onChange={(e) => setDraft({ ...draft, teach: e.target.value })} />
              <label htmlFor="question" className="fx-label mt-2">
                Câu hỏi kiểm tra cho cả lớp
              </label>
              <input id="question" className="fx-field w-full" value={draft.question} placeholder="Để trống nếu slide này không hỏi" onChange={(e) => setDraft({ ...draft, question: e.target.value })} />
              <div className="mt-2 flex items-center gap-3">
                <button className="fx-btn" disabled={!dirty}>
                  Lưu slide này
                </button>
                {saved && !dirty && <span className="text-sm text-[var(--wain)]">Đã lưu ✓</span>}
              </div>
            </form>
          </div>
        )}
    </section>
  );
}

/** "Soạn bài": from a lesson plan or a finished script (default), or edit the script of an existing PowerPoint. */
export function PrepApp() {
  const [mode, setMode] = useState<"plan" | "pptx">("plan");
  return (
    <div className="fx min-h-[100dvh]">
      <FxHeader />
      <main className="mx-auto max-w-[1360px] px-[clamp(16px,4vw,56px)] pb-20 pt-9">
        <h1 className="text-[clamp(1.8rem,3.6vw,3rem)] font-extrabold uppercase">Soạn bài</h1>
        <p className="mt-3 max-w-[70ch] text-lg">Tải lên kế hoạch bài dạy, hoặc kịch bản dạy học thầy cô đã có. Với kế hoạch, AI đọc mục tiêu, hoạt động để thầy cô xác nhận, rồi viết kịch bản dạy học (slide, lời giảng, câu hỏi). Thầy cô sửa, duyệt, rồi cô giáo 3D đứng lớp theo đúng kịch bản đó.</p>
        <div className="fx-seg my-6" role="tablist" aria-label="Cách soạn">
          <button role="tab" aria-pressed={mode === "plan"} aria-selected={mode === "plan"} onClick={() => setMode("plan")}>
            Từ kế hoạch hoặc kịch bản
          </button>
          <button role="tab" aria-pressed={mode === "pptx"} aria-selected={mode === "pptx"} onClick={() => setMode("pptx")}>
            Từ PowerPoint có sẵn
          </button>
        </div>
        {mode === "plan" ? <LessonBuilder /> : <PptxEditor />}
      </main>
    </div>
  );
}
