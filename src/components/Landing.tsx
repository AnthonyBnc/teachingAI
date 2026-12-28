"use client";
// The start page, as felixai.vn's "Tổng quan": a greeting, what has been made, the AI tools by
// stage of the lesson, the work to pick up again, and what the two plans include.
import { useEffect, useState } from "react";
import Link from "next/link";
import { FxaShell, FxaTop } from "./fx/FxaShell";
import { BookOpenCheck, Cat, FileText, Presentation, UserRound } from "lucide-react";
import { listSessions, type PrepSession } from "@/lib/prep/sessions";
import { speak, stopSpeaking } from "./practice/speech";

const PLANS: { area: string; rows: [string, string, string][] }[] = [
  {
    area: "Giảng trên lớp",
    rows: [
      ["Kịch bản AI từ kế hoạch bài dạy", "✓", "✓"],
      ["Học sinh chọn đáp án, trả lời bằng giọng nói", "✓", "✓"],
      ["Chỉnh sửa kịch bản", "Chi tiết nhỏ", "Chuyên sâu"],
      ["Gợi ý khi học sinh trả lời sai", "—", "✓"],
      ["Học sinh hỏi cô khi đang giảng", "—", "✓"],
      ["Giọng giảng", "Mặc định", "Nhiều giọng"],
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
  const [sessions, setSessions] = useState<PrepSession[]>([]);
  const [today, setToday] = useState("");
  useEffect(() => {
    setSessions(listSessions());
    setToday(new Date().toLocaleDateString("vi-VN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
  }, []);
  const hello = async () => {
    if (playing) {
      stopSpeaking();
      return setPlaying(false);
    }
    setPlaying(true);
    await speak("Chào cả lớp. Hôm nay cô trò mình cùng tìm hiểu bài mới nhé.", "browser");
    setPlaying(false);
  };

  const sets = sessions.reduce((n, s) => n + s.practice.length, 0);
  const stats = [
    { label: "Phiên soạn bài", n: sessions.length, href: "/prep" },
    { label: "Bài có kịch bản", n: sessions.filter((s) => s.lessonId).length, href: "/prep" },
    { label: "Bộ luyện tập với mèo", n: sets, href: "/prep" },
  ];
  const TOOLS: { stage: string; body: string; items: { label: string; body: string; href: string; Icon: typeof FileText; color: string }[] }[] = [
    {
      stage: "Chuẩn bị bài giảng",
      body: "Soạn kế hoạch, kịch bản và học liệu trước giờ lên lớp.",
      items: [
        { label: "Soạn bài từ kế hoạch", body: "AI đọc kế hoạch bài dạy, viết kịch bản giảng theo từng hoạt động.", href: "/prep", Icon: FileText, color: "text-[#3b82f6]" },
        { label: "Slide bài giảng có sẵn", body: "Mở PowerPoint, soạn lời cô giảng cho từng slide.", href: "/prep", Icon: Presentation, color: "text-[#f59e0b]" },
      ],
    },
    {
      stage: "Tổ chức lớp học",
      body: "Cô giáo AI đứng lớp theo kịch bản đã duyệt.",
      items: [
        { label: "Lên lớp với cô giáo AI", body: "Xem bài mẫu: cô giảng, chỉ bảng, hỏi và trả lời học sinh.", href: "/?plan=pro&lang=vi", Icon: BookOpenCheck, color: "text-[#1e6149]" },
        { label: "Cô giáo 3D", body: "Xem, chỉnh giao diện cô giáo, tạo cô từ ảnh.", href: "/studio", Icon: UserRound, color: "text-[#7a5bd6]" },
      ],
    },
    {
      stage: "Học tập và luyện tập",
      body: "Học sinh ôn bài ở nhà cùng mèo AI.",
      items: [{ label: "Luyện tập với mèo", body: "Hỏi đáp bằng giọng nói, flashcard, gói cơ bản hoặc nâng cấp.", href: "/practice?plan=standard", Icon: Cat, color: "text-[#a9560c]" }],
    },
  ];

  return (
    <FxaShell>
      <FxaTop>Tổng quan</FxaTop>
      <section className="fxa-panel mb-5 grid overflow-hidden md:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <div className="grid content-center gap-3 p-6">
          <h1 className="text-[26px] font-bold">Xin chào, Thầy/Cô 👋</h1>
          <p className="text-[var(--mut)] first-letter:uppercase">{today && `Hôm nay là ${today}`}</p>
          <p className="mt-2 text-lg font-semibold">Thầy/Cô muốn chuẩn bị gì cho tiết dạy hôm nay?</p>
          <div className="flex flex-wrap gap-2.5">
            <Link href="/prep" className="fx-btn">
              Soạn kế hoạch bài dạy
            </Link>
            <button className="fx-btn ghost" onClick={() => void hello()}>
              {playing ? "Dừng" : "Nghe cô giáo chào"}
            </button>
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/teacher/teacher-cat.webp" width={1500} height={888} alt="Cô giáo và mèo AI đập tay nhau bên bàn học" className="block h-full max-h-[300px] w-full object-cover object-center" />
      </section>

      <ul className="mb-6 grid gap-4 sm:grid-cols-3">
        {stats.map((x, i) => (
          <li key={x.label}>
            <Link href={x.href} className={`fxa-card grid gap-1 p-5 ${["bg-[#fae4d6]", "bg-[#e5f1ef]", "bg-[#e8e2fc]"][i]}`}>
              <span className="text-[15px] text-[#4b5563]">{x.label}</span>
              <span className="text-[34px] font-bold leading-none">{x.n}</span>
              <span className="text-sm font-semibold text-[var(--tl)]">Tạo mới</span>
            </Link>
          </li>
        ))}
      </ul>

      <section className="fxa-panel mb-6 p-5">
        <h2 className="text-[20px] font-semibold">Trợ giảng AI</h2>
        <p className="mb-4 text-[var(--mut)]">Các công cụ AI hỗ trợ thầy cô, dùng được ngay.</p>
        <div className="grid gap-5 lg:grid-cols-3">
          {TOOLS.map((g, i) => (
            <div key={g.stage} className="grid content-start gap-2">
              <p className="flex items-center gap-2 font-semibold">
                <span className="grid h-6 w-6 place-content-center rounded-full bg-[var(--tl)] text-xs text-white">{i + 1}</span>
                {g.stage} <span className="font-normal text-[var(--mut)]">({g.items.length})</span>
              </p>
              <p className="text-sm text-[var(--mut)]">{g.body}</p>
              {g.items.map((t) => (
                <Link key={t.label} href={t.href} className="flex items-start gap-3 rounded-xl border border-[var(--line)] bg-white px-3.5 py-3 hover:bg-[#f7f9f9]">
                  <t.Icon className={`mt-0.5 h-5 w-5 shrink-0 ${t.color}`} />
                  <span>
                    <span className="block font-semibold">{t.label}</span>
                    <span className="block text-sm text-[var(--mut)]">{t.body}</span>
                  </span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      </section>

      {sessions.length > 0 && (
        <section className="fxa-panel mb-6 p-5">
          <h2 className="mb-3 text-[20px] font-semibold">Tiếp tục công việc</h2>
          <ul className="grid gap-2">
            {sessions.slice(0, 4).map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{s.title}</span>
                  <span className="text-sm text-[var(--mut)]">
                    {s.grade} · {s.subject} · cập nhật {new Date(s.updatedAt).toLocaleDateString("vi-VN")}
                  </span>
                </span>
                <Link href={`/prep?session=${s.id}`} className="fx-btn ghost !min-h-9">
                  Tiếp tục
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="fxa-panel p-5">
        <h2 className="mb-4 text-[20px] font-semibold">Gói cơ bản và gói nâng cấp</h2>
        <div className="grid gap-5 lg:grid-cols-2">
          {PLANS.map((p) => (
            <div key={p.area} className="overflow-hidden rounded-xl border border-[var(--line)]">
              <table className="w-full text-left text-[15px]">
                <thead className="bg-[var(--tl)] text-white">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">{p.area}</th>
                    <th className="px-4 py-2.5 font-semibold">Cơ bản</th>
                    <th className="px-4 py-2.5 font-semibold">Nâng cấp</th>
                  </tr>
                </thead>
                <tbody>
                  {p.rows.map(([f, a, b]) => (
                    <tr key={f} className="border-t border-[var(--line)] align-top">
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
    </FxaShell>
  );
}
