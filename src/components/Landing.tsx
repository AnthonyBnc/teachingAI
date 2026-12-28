"use client";
// The start page, as felixai.vn's "Tổng quan": a greeting, what has been made, the AI tools by
// stage of the lesson, the work to pick up again, and what the two plans include.
import { useEffect, useState } from "react";
import Link from "next/link";
import { FxaShell, FxaTop } from "./fx/FxaShell";
import { ArrowRight, BookOpenCheck, Cat, CheckCircle2, ClipboardList, FileText, Library, Plus, Presentation, Search, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import { listSessions, type PrepSession } from "@/lib/prep/sessions";
import { browserStore } from "@/lib/prep/store";
import type { PrepLesson } from "@/lib/prep/workflow";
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

const DAY = 86_400_000;
/** How many were made on each of the last seven days, for the little line under a count. */
const week = (times: number[]) => Array.from({ length: 7 }, (_, i) => times.filter((t) => Math.floor((Date.now() - t) / DAY) === 6 - i).length);

function Spark({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / 6) * 100},${26 - (v / max) * 22}`).join(" ");
  return (
    <svg viewBox="0 0 100 28" className="h-7 w-[104px]" aria-hidden>
      <polygon points={`0,28 ${pts} 100,28`} fill={color} opacity={0.12} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
}

function Stat({ label, n, recent, href, Icon, color, spark }: { label: string; n: number; recent: number; href: string; Icon: LucideIcon; color: string; spark: number[] }) {
  return (
    <div className="fxa-stat grid gap-3 p-5">
      <div className="flex items-start justify-between">
        <span className="text-[16px] text-[#4b5563]">{label}</span>
        <span className="grid h-10 w-10 place-items-center rounded-full text-white" style={{ background: color }}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
      <div className="flex items-end justify-between">
        <span className="text-[28px] font-bold leading-none">{n}</span>
        <Link href={href} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--tl)] px-3 text-sm font-medium text-[var(--tl)] hover:bg-[var(--soft)]">
          <Plus className="h-4 w-4" /> Tạo mới
        </Link>
      </div>
      <div className="flex items-end justify-between text-sm text-[#4b5563]">
        <span>
          <b className="text-[var(--ink)]">+{recent}</b> trong 7 ngày
        </span>
        <Spark values={spark} color={color} />
      </div>
    </div>
  );
}

const TOOLS: { stage: string; body: string; tone: string; items: { label: string; body: string; href: string; Icon: LucideIcon }[] }[] = [
  {
    stage: "Chuẩn bị bài giảng",
    body: "Soạn kế hoạch, kịch bản và học liệu trước giờ lên lớp.",
    tone: "bg-[#eef1f0] text-[#4b5563]",
    items: [
      { label: "Soạn bài với FelixAI", body: "Tải kế hoạch bài dạy, AI viết kịch bản giảng theo từng hoạt động.", href: "/prep", Icon: FileText },
      { label: "Slide bài giảng có sẵn", body: "Mở PowerPoint, soạn lời cô giảng cho từng slide.", href: "/prep", Icon: Presentation },
    ],
  },
  {
    stage: "Tổ chức lớp học",
    body: "Cô giáo AI đứng lớp theo kịch bản đã duyệt.",
    tone: "bg-[#e7f6ee] text-[#1f8a55]",
    items: [
      { label: "Lên lớp với cô giáo AI", body: "Cô giảng, chỉ bảng, đặt câu hỏi và trả lời học sinh.", href: "/?plan=pro&lang=vi", Icon: BookOpenCheck },
      { label: "Cô giáo 3D", body: "Xem, chỉnh giao diện cô giáo, tạo cô từ ảnh.", href: "/studio", Icon: UserRound },
    ],
  },
  {
    stage: "Học tập và luyện tập",
    body: "Học sinh ôn bài ở nhà cùng mèo AI.",
    tone: "bg-[#fdf1e3] text-[#c2701c]",
    items: [
      { label: "Luyện tập với mèo", body: "Hỏi đáp bằng giọng nói, flashcard; gói cơ bản hoặc nâng cấp.", href: "/practice?plan=standard", Icon: Cat },
      { label: "Kho học liệu", body: "Bài tập FelixAI soạn, học liệu gốc và bài của thầy cô.", href: "/library", Icon: Library },
    ],
  },
];

interface Usage {
  today: { usd: number; input: number; output: number; thinking: number; calls: number; refused: number };
  last7: { usd: number }[];
  limit: { usd: number | null; vnd: number | null; tokens: number | null; usdVnd: number };
  used: number;
  blocked: boolean;
  resetsAt: string;
}

/** "Hạn mức AI hôm nay": what today's Gemini calls cost, against the daily cap. */
function AiQuota() {
  const [u, setU] = useState<Usage | null>(null);
  useEffect(() => {
    void fetch("/api/ai/usage", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Usage>) : null))
      .then(setU)
      .catch(() => setU(null));
  }, []);
  const vnd = (usd: number) => `${Math.round(usd * (u?.limit.usdVnd ?? 26_000)).toLocaleString("vi-VN")}đ`;
  const tokens = u ? u.today.input + u.today.output + u.today.thinking : 0;
  const capUsd = u?.limit.usd ?? null;
  const state = !u ? "…" : u.blocked ? "Đã hết" : u.used >= 0.8 ? "Sắp hết" : capUsd || u.limit.tokens ? "Còn hạn mức" : "Không giới hạn";
  return (
    <div className="fxa-stat grid content-start gap-2 p-5">
      <div className="flex items-start justify-between">
        <span className="text-[16px] text-[#4b5563]">Hạn mức AI hôm nay</span>
        <span className="grid h-10 w-10 place-items-center rounded-full bg-[#8b6cf0] text-white">
          <Sparkles className="h-5 w-5" />
        </span>
      </div>
      <span className={`text-[28px] font-bold leading-none ${u?.blocked ? "text-rose-700" : ""}`}>{state}</span>
      {u && (
        <>
          <span className={`text-sm ${u.used >= 0.8 ? "text-[#a16207]" : "text-[#4b5563]"}`}>
            Đã dùng ${u.today.usd.toFixed(3)} (≈ {vnd(u.today.usd)}){capUsd ? ` / $${capUsd.toFixed(2)} (≈ ${vnd(capUsd)})` : ""} · {tokens.toLocaleString("vi-VN")} token · {u.today.calls} lượt gọi
            {u.today.refused ? ` · ${u.today.refused} lượt bị chặn` : ""}
          </span>
          {(capUsd || u.limit.tokens) && (
            <span className="h-2 overflow-hidden rounded-full bg-[#eceff1]">
              <span className={`block h-full rounded-full ${u.blocked ? "bg-rose-600" : u.used >= 0.8 ? "bg-amber-500" : "bg-[#8b6cf0]"}`} style={{ width: `${Math.min(100, u.used * 100)}%` }} />
            </span>
          )}
          <span className="text-sm text-[var(--mut)]">{capUsd || u.limit.tokens ? `Làm mới ${u.resetsAt}` : "Đặt AI_DAILY_LIMIT_USD hoặc AI_DAILY_LIMIT_VND trong .env.local để giới hạn."}</span>
        </>
      )}
    </div>
  );
}

export function Landing() {
  const [playing, setPlaying] = useState(false);
  const [sessions, setSessions] = useState<PrepSession[]>([]);
  const [lessons, setLessons] = useState<PrepLesson[]>([]);
  const [today, setToday] = useState("");
  const [find, setFind] = useState("");
  useEffect(() => {
    setSessions(listSessions());
    void browserStore.list().then(setLessons);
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

  const sets = sessions.flatMap((s) => s.practice);
  const approved = lessons.filter((l) => l.approved != null);
  const waiting = lessons.filter((l) => l.approved == null);
  const recent = (t: number[]) => t.filter((x) => Date.now() - x < 7 * DAY).length;
  const q = find.trim().toLowerCase();
  const tools = TOOLS.map((g) => ({ ...g, items: g.items.filter((t) => !q || `${t.label} ${t.body}`.toLowerCase().includes(q)) }));

  return (
    <FxaShell>
      <FxaTop>Tổng quan</FxaTop>

      <section className="fxa-hero mb-5 flex flex-wrap items-center justify-between gap-6 px-6 py-7">
        <div className="grid gap-2.5">
          <h1 className="text-[34px] font-bold leading-tight">
            Xin chào, <span className="text-[#5aa69a]">Giáo viên</span> 👋
          </h1>
          <p className="text-[16px] text-[#374151] first-letter:uppercase">{today && `Hôm nay là ${today}`}</p>
          <p className="mt-1 text-[21px] font-semibold">Thầy/Cô muốn chuẩn bị gì cho tiết dạy hôm nay?</p>
          <div className="mt-3 flex flex-wrap gap-2.5">
            <Link href="/prep" className="inline-flex h-[52px] items-center gap-2.5 rounded-xl bg-[var(--tl)] px-6 text-[18px] font-semibold text-white shadow-[0_6px_14px_#456d6555] hover:bg-[var(--tl2)]">
              <Plus className="h-5 w-5" /> Soạn kế hoạch bài dạy
            </Link>
            <button className="inline-flex h-[52px] items-center rounded-xl border border-[var(--line)] bg-white px-5 font-medium text-[var(--tl)] hover:bg-[var(--soft)]" onClick={() => void hello()}>
              {playing ? "Dừng" : "Nghe cô giáo chào"}
            </button>
          </div>
        </div>
        <div className="relative mr-4 grid justify-items-center">
          <span className="mb-2 max-w-[210px] rounded-xl bg-white px-3.5 py-2 text-[14px] font-medium shadow-sm">Cùng nghĩ ý tưởng bài giảng nhé</span>
          <span className="grid h-[172px] w-[172px] place-items-center rounded-full border-[6px] border-white/70 bg-white shadow">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/mascot/talk.webp" alt="Mèo FelixAI" className="h-[150px] w-[150px] object-contain" />
          </span>
        </div>
      </section>

      <div className="mb-6 grid gap-5 md:grid-cols-2">
        <Stat label="Bài dạy đã tạo" n={sessions.length} recent={recent(sessions.map((s) => s.createdAt))} spark={week(sessions.map((s) => s.createdAt))} href="/prep" Icon={FileText} color="#5aa69a" />
        <Stat label="Kịch bản đã duyệt" n={approved.length} recent={recent(approved.map((l) => l.updatedAt))} spark={week(approved.map((l) => l.updatedAt))} href="/prep" Icon={Presentation} color="#4c8fdb" />
        <Stat label="Bài tập đã soạn" n={sets.length} recent={recent(sets.map((s) => s.createdAt))} spark={week(sets.map((s) => s.createdAt))} href="/prep" Icon={ClipboardList} color="#f0883e" />
        <AiQuota />
      </div>

      <section className="fxa-stat mb-6 p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[26px] font-semibold">Việc cần làm hôm nay</h2>
          <p className="text-[var(--mut)]">{waiting.length ? `Còn ${waiting.length} bài chờ xác nhận hoặc duyệt kịch bản.` : "Thầy/Cô không còn việc tồn đọng. Có thể bắt đầu soạn bài mới."}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {[
            { label: "Kịch bản chờ duyệt", none: "Đã duyệt hết", n: waiting.length, href: "/prep", link: "Mở soạn bài" },
            { label: "Bộ luyện tập với mèo", none: "Chưa có bộ nào", n: sets.length, href: "/library", link: "Mở kho học liệu" },
          ].map((x) => (
            <div key={x.label} className="rounded-2xl border border-[var(--line)] p-5">
              <div className="flex items-start justify-between">
                <span className="text-[#4b5563]">{x.label}</span>
                <CheckCircle2 className="h-9 w-9 text-white" fill="#5b6563" />
              </div>
              <div className="mt-3 flex items-end justify-between">
                <span className="text-[18px] font-semibold">{x.n ? x.n : x.none}</span>
                <Link href={x.href} className="text-sm text-[var(--mut)] hover:underline">
                  {x.link}
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="fxa-stat mb-6 p-6">
        <h2 className="text-[26px] font-semibold">Trợ giảng AI</h2>
        <p className="mb-4 text-[var(--mut)]">{TOOLS.reduce((n, g) => n + g.items.length, 0)} công cụ AI hỗ trợ bạn, dùng được ngay.</p>
        <label className="mb-4 flex items-center gap-2.5 rounded-xl border border-[var(--line)] bg-white px-4">
          <Search className="h-5 w-5 text-[var(--mut)]" />
          <input className="h-[46px] w-full bg-transparent outline-none placeholder:text-[var(--mut)]" placeholder="Tìm công cụ, ví dụ: kịch bản, luyện tập" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Tìm công cụ" />
        </label>
        <div className="mb-6 grid gap-3 md:grid-cols-3">
          {TOOLS.map((g, i) => (
            <div key={g.stage} className="flex gap-3 rounded-2xl border border-[var(--line)] p-4">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full font-semibold ${g.tone}`}>{i + 1}</span>
              <span>
                <span className="block font-semibold">{g.stage}</span>
                <span className="text-sm text-[var(--mut)]">{g.body}</span>
              </span>
            </div>
          ))}
        </div>
        {tools.map(
          (g, i) =>
            g.items.length > 0 && (
              <div key={g.stage} className="mb-6">
                <p className="mb-3 flex items-center gap-2.5 text-[18px] font-semibold">
                  <span className={`grid h-8 w-8 place-items-center rounded-full text-sm ${g.tone}`}>{i + 1}</span>
                  {g.stage} <span className="font-normal text-[var(--mut)]">({g.items.length})</span>
                </p>
                <div className="grid gap-4 md:grid-cols-2">
                  {g.items.map((t) => (
                    <Link key={t.label} href={t.href} className="fxa-tool flex items-start gap-4 p-5">
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#f1f4f3] text-[var(--tl)]">
                        <t.Icon className="h-6 w-6" strokeWidth={1.6} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[18px] font-semibold">{t.label}</span>
                        <span className="text-[15px] text-[#4b5563]">{t.body}</span>
                      </span>
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--line)]">
                        <ArrowRight className="h-4 w-4" />
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ),
        )}
      </section>

      {sessions.length > 0 && (
        <section className="fxa-stat mb-6 p-6">
          <h2 className="mb-3 text-[22px] font-semibold">Tiếp tục công việc</h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {sessions.slice(0, 4).map((s) => (
              <li key={s.id} className="flex items-center gap-3 rounded-2xl border border-[var(--line)] px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{s.title}</span>
                  <span className="text-sm text-[var(--mut)]">
                    {s.grade} · {s.subject} · {new Date(s.updatedAt).toLocaleDateString("vi-VN")}
                  </span>
                </span>
                <Link href={`/prep?session=${s.id}`} className="rounded-xl border border-[var(--tl)] px-3 py-1.5 text-sm font-medium text-[var(--tl)] hover:bg-[var(--soft)]">
                  Tiếp tục
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="fxa-stat p-6">
        <h2 className="mb-4 text-[22px] font-semibold">Gói cơ bản và gói nâng cấp</h2>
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
