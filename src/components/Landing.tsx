"use client";
// The start page (FelixAI look): pick the lesson, then how to teach it — the cat (Standard) or
// the 3D teacher (Pro) in class — or practise at home with the cat.
import { useState } from "react";
import Link from "next/link";
import { FxHeader } from "./fx/FxHeader";
import { speak, stopSpeaking } from "./practice/speech";

const LESSONS = [
  { id: "vi", label: "Sinh học 11: Quang hợp (tiếng Việt)" },
  { id: "en", label: "Biology 11: Photosynthesis (English)" },
];

export function Landing() {
  const [lang, setLang] = useState("vi");
  const [playing, setPlaying] = useState<string | null>(null);

  const tryVoice = async (who: string, text: string) => {
    if (playing === who) {
      stopSpeaking();
      setPlaying(null);
      return;
    }
    setPlaying(who);
    await speak(text, "browser");
    setPlaying((p) => (p === who ? null : p));
  };

  return (
    <div className="fx min-h-[100dvh]">
      <FxHeader />
      <main>
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4 px-[clamp(16px,4vw,56px)] py-[clamp(20px,3.4vh,36px)]">
          <h1 className="text-[clamp(1.8rem,3.6vw,3rem)] font-extrabold uppercase">Hôm nay ai đứng lớp cùng thầy cô?</h1>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="lesson" className="fx-label">
              Bài dạy
            </label>
            <select id="lesson" className="fx-field" value={lang} onChange={(e) => setLang(e.target.value)}>
              {LESSONS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
            <Link href="/prep" className="fx-btn ghost">
              Soạn bài từ kế hoạch bài dạy
            </Link>
          </div>
        </div>

        <div className="grid min-h-[min(640px,72vh)] md:grid-cols-2">
          <article className="fx-grid-bg relative grid items-end overflow-hidden sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <div className="flex min-h-[300px] items-center justify-center self-stretch p-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/mascot/talk.webp" alt="Mèo AI" className="max-h-[420px] w-full object-contain" />
            </div>
            <div className="grid gap-3 self-center px-5 pb-8 sm:py-8 sm:pr-[clamp(16px,2.6vw,40px)]">
              <h2 className="text-[clamp(2.2rem,4.4vw,4rem)] font-black uppercase">AI đọc</h2>
              <p className="-mt-2 font-semibold">Bản Standard</p>
              <p className="max-w-[34ch]">Mèo đọc câu hỏi, học sinh trả lời bằng giọng nói, gõ hoặc bấm. Standard: hỏi đáp và flashcard với bài mẫu. Plus: thêm chủ đề bất kỳ do AI soạn và chấm, gợi ý, ôn lại câu sai, hỏi mèo, đủ giọng đọc và chỉnh tốc độ.</p>
              <div className="mt-2 flex flex-wrap gap-2.5">
                <Link href="/practice?plan=standard" className="fx-btn">
                  Vào lớp với mèo
                </Link>
                <Link href="/practice?plan=plus" className="fx-btn ghost">
                  Bản Plus
                </Link>
                <button className="fx-btn ghost" onClick={() => void tryVoice("cat", "Xin chào cả lớp! Mình là mèo AI, hôm nay mình học cùng các bạn nhé.")}>
                  {playing === "cat" ? "Dừng" : "Nghe thử"}
                </button>
              </div>
            </div>
          </article>

          <article className="fx-wall-bg relative grid items-end overflow-hidden sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <div className="relative min-h-[380px] self-stretch">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/teacher/pose-rest.webp" alt="Cô giáo 3D" className="absolute bottom-0 left-1/2 h-[135%] w-auto max-w-none -translate-x-1/2 object-contain object-bottom" />
            </div>
            <div className="relative grid gap-3 self-center px-5 pb-8 sm:py-8 sm:pr-[clamp(16px,2.6vw,40px)]">
              <h2 className="text-[clamp(2.2rem,4.4vw,4rem)] font-black uppercase">AI giảng</h2>
              <p className="-mt-2 font-semibold">Bản Pro</p>
              <p className="max-w-[34ch]">Tải kế hoạch bài dạy, AI soạn bài giảng và slide, rồi cô giáo 3D đứng lớp: giảng, chỉ bảng, đặt câu hỏi và trả lời học sinh.</p>
              <div className="mt-2 flex flex-wrap gap-2.5">
                <Link href="/prep" className="fx-btn">
                  Soạn bài và lên lớp
                </Link>
                <Link href={`/?plan=pro&lang=${lang}`} className="fx-btn ghost bg-white/40">
                  Xem bài mẫu
                </Link>
                <button className="fx-btn ghost bg-white/40" onClick={() => void tryVoice("teacher", "Chào cả lớp. Hôm nay cô trò mình cùng tìm hiểu bài mới nhé.")}>
                  {playing === "teacher" ? "Dừng" : "Nghe thử"}
                </button>
                <Link href="/studio" className="fx-btn ghost bg-white/40">
                  Tạo cô từ ảnh
                </Link>
              </div>
            </div>
          </article>
        </div>

      </main>
    </div>
  );
}
