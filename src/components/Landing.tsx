"use client";
// The start page (FelixAI look). The menu at the top already leads to each part of the app, so
// this page doesn't repeat it: it says what FelixAI does, how a lesson goes from the teacher's
// plan to the 3D teacher in class, and what the basic and upgraded plans include.
import { useState } from "react";
import Link from "next/link";
import { FxHeader } from "./fx/FxHeader";
import { speak, stopSpeaking } from "./practice/speech";

const STEPS = [
  { n: "1", title: "Tải kế hoạch bài dạy", body: "File Word, PDF hoặc dán nội dung giáo án." },
  { n: "2", title: "AI soạn bài giảng", body: "Slide, lời cô giảng và câu hỏi kiểm tra, bám đúng kế hoạch." },
  { n: "3", title: "Thầy cô xem, sửa", body: "Nghe thử từng slide, sửa lời giảng, câu hỏi, đáp án." },
  { n: "4", title: "Cô giáo 3D đứng lớp", body: "Giảng, chỉ bảng, đặt câu hỏi và trả lời học sinh." },
];

const PLANS: { area: string; rows: [string, string, string][] }[] = [
  {
    area: "Giảng trên lớp",
    rows: [
      ["Kịch bản AI từ kế hoạch bài dạy", "✓", "✓"],
      ["Học sinh chọn đáp án, trả lời bằng giọng nói", "✓", "✓"],
      ["Chỉnh sửa kịch bản", "Chi tiết nhỏ", "Chuyên sâu"],
      ["Gợi ý khi học sinh trả lời sai", "—", "✓"],
      ["Học sinh hỏi cô khi đang giảng", "—", "✓"],
      ["Giọng giảng, cô giáo từ ảnh thật", "Mặc định", "Nhiều giọng, tùy chỉnh"],
    ],
  },
  {
    area: "Luyện tập ở nhà",
    rows: [
      ["Mèo 3D, hỏi đáp, flashcard", "✓", "✓"],
      ["Bài ôn", "Bài mẫu", "Chủ đề bất kỳ (AI soạn)"],
      ["AI chấm, gợi ý, ôn câu sai, hỏi mèo", "—", "✓"],
      ["Giọng đọc", "2 giọng", "20+ giọng, chỉnh tốc độ"],
    ],
  },
];

export function Landing() {
  const [playing, setPlaying] = useState(false);
  const hello = async () => {
    if (playing) {
      stopSpeaking();
      return setPlaying(false);
    }
    setPlaying(true);
    await speak("Chào cả lớp. Hôm nay cô trò mình cùng tìm hiểu bài mới nhé.", "browser");
    setPlaying(false);
  };

  return (
    <div className="fx min-h-[100dvh]">
      <FxHeader />
      <main>
        {/* hero */}
        <section className="fx-wall-bg grid overflow-hidden md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="grid content-center gap-5 px-[clamp(16px,4vw,56px)] py-12">
            <h1 className="text-[clamp(2.2rem,4.6vw,4.2rem)] font-black uppercase">Cô giáo AI đứng lớp, mèo AI ôn bài ở nhà</h1>
            <p className="max-w-[52ch] text-lg">Thầy cô đưa kế hoạch bài dạy, FelixAI soạn bài giảng và học liệu, rồi cô giáo 3D giảng trên lớp. Về nhà, học sinh ôn lại cùng mèo AI bằng giọng nói.</p>
            <div className="flex flex-wrap gap-2.5">
              <Link href="/prep" className="fx-btn">
                Bắt đầu soạn bài
              </Link>
              <button className="fx-btn ghost bg-white/40" onClick={() => void hello()}>
                {playing ? "Dừng" : "Nghe cô giáo chào"}
              </button>
            </div>
          </div>
          <div className="relative min-h-[360px] md:min-h-[460px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/teacher/teacher-vrm.webp" alt="Cô giáo 3D" className="absolute bottom-[4%] left-[34%] h-[91%] w-auto max-w-none -translate-x-1/2 object-contain object-bottom drop-shadow-[0_12px_18px_rgba(27,49,84,0.25)]" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/mascot/talk.webp" alt="Mèo AI" className="absolute bottom-[4%] right-[4%] w-[38%] max-w-[260px] object-contain drop-shadow-[0_12px_18px_rgba(27,49,84,0.25)]" />
          </div>
        </section>

        {/* how a lesson goes */}
        <section className="px-[clamp(16px,4vw,56px)] py-12">
          <h2 className="text-[clamp(1.6rem,3vw,2.4rem)] font-extrabold uppercase">Từ giáo án đến tiết học</h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <li key={s.n} className="rounded-[10px] border-2 border-[var(--navy)] bg-white p-5">
                <span className="fx-display text-3xl font-black text-[var(--org)]">{s.n}</span>
                <p className="mt-1 text-lg font-bold">{s.title}</p>
                <p className="fx-muted mt-1">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* plans */}
        <section className="fx-grid-bg px-[clamp(16px,4vw,56px)] py-12">
          <h2 className="text-[clamp(1.6rem,3vw,2.4rem)] font-extrabold uppercase">Gói cơ bản và gói nâng cấp</h2>
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {PLANS.map((p) => (
              <div key={p.area} className="overflow-hidden rounded-[10px] border-2 border-[var(--navy)] bg-white">
                <table className="w-full text-left text-[15px]">
                  <thead className="bg-[var(--navy)] text-white">
                    <tr>
                      <th className="px-4 py-2.5">{p.area}</th>
                      <th className="px-4 py-2.5">Cơ bản</th>
                      <th className="px-4 py-2.5">Nâng cấp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.rows.map(([f, a, b]) => (
                      <tr key={f} className="border-t border-[var(--rule)] align-top">
                        <td className="px-4 py-2.5">{f}</td>
                        <td className="px-4 py-2.5">{a}</td>
                        <td className="px-4 py-2.5 font-semibold">{b}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
