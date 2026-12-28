"use client";
// "Kho học liệu" as on felixai.vn: what FelixAI wrote, the originals, and the teacher's own, by
// class and type. An exercise opens with the cat (Luyện tập với mèo); a teaching script opens its
// lesson-prep session.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, ClipboardList, FileText, Info, Search } from "lucide-react";
import { listLibrary, SOURCES, type FelixStatus, type LibrarySource } from "@/lib/practice/library";
import { listSessions } from "@/lib/prep/sessions";
import { browserStore } from "@/lib/prep/store";
import { FxaShell, FxaTop } from "../fx/FxaShell";

type Kind = "exercise" | "script";
interface Card {
  id: string;
  source: LibrarySource;
  kind: Kind;
  title: string;
  meta: string;
  grade: string;
  at: number;
  href: string;
  plusHref?: string;
}
const KINDS: Record<Kind, string> = { exercise: "Bài tập", script: "Kịch bản bài giảng" };

function Picker({ value, onChange, label, options }: { value: string; onChange(v: string): void; label: string; options: [string, string][] }) {
  return (
    <div className="relative">
      <select className="fx-field h-[46px] w-full appearance-none pl-5 pr-12" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2" />
    </div>
  );
}

export function LibraryApp() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [felix, setFelix] = useState<FelixStatus>({ connected: false });
  const [source, setSource] = useState<LibrarySource>("felix");
  const [query, setQuery] = useState("");
  const [grade, setGrade] = useState("");
  const [kind, setKind] = useState("");
  const [sort, setSort] = useState("new");

  useEffect(() => {
    void (async () => {
      const [{ items, felix }, lessons] = await Promise.all([listLibrary(), browserStore.list()]);
      const sessions = listSessions();
      const exercises: Card[] = items.map((i) => ({
        id: i.id,
        source: i.source,
        kind: "exercise",
        title: i.title,
        grade: i.grade,
        at: i.createdAt,
        meta: [i.subject, i.grade, `${i.count} câu`, i.minutes ? `${i.minutes} phút` : "", new Date(i.createdAt).toLocaleDateString("vi-VN")].filter(Boolean).join(" · "),
        href: `/practice?plan=standard&item=${encodeURIComponent(i.id)}`,
        plusHref: `/practice?plan=plus&item=${encodeURIComponent(i.id)}`,
      }));
      const scripts: Card[] = lessons.map((l) => {
        const s = sessions.find((x) => x.lessonId === l.id);
        return {
          id: `lesson-${l.id}`,
          source: "mine",
          kind: "script",
          title: l.data.title,
          grade: l.data.grade,
          at: l.updatedAt,
          meta: [l.data.subject, l.data.grade, l.approved != null ? "Đã duyệt" : "Đang soạn", new Date(l.updatedAt).toLocaleDateString("vi-VN")].filter(Boolean).join(" · "),
          href: s ? `/prep?session=${s.id}` : "/prep",
        };
      });
      setCards([...exercises, ...scripts]);
      setFelix(felix);
      if (!items.some((i) => i.source === "felix")) setSource([...exercises, ...scripts].some((c) => c.source === "mine") ? "mine" : "original");
    })();
  }, []);

  const counts = useMemo(() => Object.fromEntries(SOURCES.map((s) => [s.id, (cards ?? []).filter((c) => c.source === s.id).length])), [cards]);
  const grades = useMemo(() => [...new Set((cards ?? []).map((c) => c.grade).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi", { numeric: true })), [cards]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (cards ?? []).filter((c) => c.source === source && (!grade || c.grade === grade) && (!kind || c.kind === kind) && (!q || c.title.toLowerCase().includes(q)));
    return list.sort((a, b) => (sort === "name" ? a.title.localeCompare(b.title, "vi") : sort === "old" ? a.at - b.at : b.at - a.at));
  }, [cards, source, grade, kind, query, sort]);

  return (
    <FxaShell>
      <FxaTop>
        <span className="font-normal">Học liệu của tôi</span>
        <ChevronRight className="h-4 w-4" />
        <span className="text-[var(--ink)]">Kho học liệu</span>
        <Info className="h-4 w-4 text-[var(--mut)]" aria-hidden />
      </FxaTop>
      <div className="mb-4 flex flex-wrap gap-2.5" role="tablist">
        {SOURCES.map((s) => (
          <button key={s.id} role="tab" aria-selected={source === s.id} onClick={() => setSource(s.id)} className={`h-11 rounded-xl border px-4 text-[15px] font-semibold ${source === s.id ? "border-[var(--tl)] bg-[#eef3f1] text-[var(--ink)]" : "border-[var(--line)] bg-white"}`}>
            {s.label} ({counts[s.id] ?? 0})
          </button>
        ))}
      </div>
      <label className="mb-3 flex items-center gap-2.5 rounded-xl border border-[var(--line)] bg-white px-4">
        <Search className="h-5 w-5 text-[var(--mut)]" />
        <input className="h-[46px] w-full bg-transparent outline-none placeholder:text-[var(--mut)]" placeholder="Tìm bài học, học liệu" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Tìm bài học, học liệu" />
      </label>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Picker value={grade} onChange={setGrade} label="Lọc theo lớp" options={[["", "Tất cả lớp"], ...grades.map((g) => [g, g] as [string, string])]} />
        <Picker value={kind} onChange={setKind} label="Loại học liệu" options={[["", "Tất cả loại"], ["exercise", "Bài tập"], ["script", "Kịch bản bài giảng"]]} />
        <Picker value={sort} onChange={setSort} label="Sắp xếp" options={[["new", "Mới nhất"], ["old", "Cũ nhất"], ["name", "Theo tên"]]} />
      </div>
      {source === "felix" && !felix.connected && cards && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{felix.reason}</p>}
      <p className="mb-4 text-[15px] text-[#4b5563]">{cards ? `Tìm thấy ${shown.length} mục` : "Đang mở kho…"}</p>
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {shown.map((c) => (
          <li key={c.id} className="fxa-tool overflow-hidden !p-0">
            <div className="grid h-[150px] place-items-center bg-[#f5faf8] text-[var(--tl)]">{c.kind === "exercise" ? <ClipboardList className="h-9 w-9" strokeWidth={1.5} /> : <FileText className="h-9 w-9" strokeWidth={1.5} />}</div>
            <div className="grid gap-2 p-3.5">
              <p className="line-clamp-2 font-semibold leading-snug">{c.title}</p>
              <span className={`justify-self-start rounded-md px-2 py-0.5 text-xs ${c.kind === "exercise" ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800"}`}>{KINDS[c.kind]}</span>
              <p className="truncate text-xs text-[#6b7280]" title={c.meta}>
                {c.meta}
              </p>
              <div className="flex gap-2">
                <Link href={c.href} className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[var(--tl)] text-sm font-semibold text-white hover:bg-[var(--tl2)]">
                  {c.kind === "exercise" ? "Luyện tập" : "Mở"}
                </Link>
                {c.plusHref && (
                  <Link href={c.plusHref} title="Luyện tập gói nâng cấp" className="grid h-10 place-items-center rounded-xl border border-[var(--line)] px-3 text-sm font-semibold text-[var(--tl)] hover:bg-[var(--soft)]">
                    Plus
                  </Link>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </FxaShell>
  );
}
