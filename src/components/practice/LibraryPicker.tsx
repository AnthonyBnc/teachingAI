"use client";
// "Chọn từ kho bài tập": the exercise library as on felixai.vn's Kho học liệu (FelixAI soạn,
// Học liệu gốc, Của thầy/cô; by class), and the exercise the cat should practise.
import { useEffect, useMemo, useState } from "react";
import { ClipboardList, Loader2, X } from "lucide-react";
import { listLibrary, openItem, SOURCES, type FelixStatus, type LibraryItem, type LibrarySource } from "@/lib/practice/library";
import type { Bank } from "./types";

export function LibraryPicker({ onPick, onClose }: { onPick(bank: Bank): void; onClose(): void }) {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [felix, setFelix] = useState<FelixStatus>({ connected: false });
  const [source, setSource] = useState<LibrarySource>("original");
  const [grade, setGrade] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void listLibrary().then(({ items, felix }) => {
      setItems(items);
      setFelix(felix);
      if (felix.connected && items.some((i) => i.source === "felix")) setSource("felix");
      else if (items.some((i) => i.source === "mine")) setSource("mine");
    });
  }, []);

  const counts = useMemo(() => Object.fromEntries(SOURCES.map((s) => [s.id, (items ?? []).filter((i) => i.source === s.id).length])), [items]);
  const grades = useMemo(() => [...new Set((items ?? []).map((i) => i.grade).filter(Boolean))].sort((a, b) => a.localeCompare(b, "vi", { numeric: true })), [items]);
  const shown = (items ?? []).filter((i) => i.source === source && (!grade || i.grade === grade));

  const pick = async (item: LibraryItem) => {
    setOpening(item.id);
    setError("");
    try {
      const questions = await openItem(item);
      onPick({ title: item.title, meta: [`${questions.length} câu`, item.subject, item.grade].filter(Boolean).join(" · "), questions, context: item.context });
    } catch (e) {
      setError(`Không mở được bài này (${(e as Error).message}).`);
      setOpening(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-3" role="dialog" aria-modal="true" aria-label="Kho bài tập" onClick={onClose}>
      <div className="flex max-h-[88dvh] w-full max-w-[860px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-xl font-semibold text-slate-800">Kho bài tập</h2>
            <p className="text-sm text-slate-500">Chọn bài để luyện tập với mèo</p>
          </div>
          <button onClick={onClose} aria-label="Đóng" className="rounded-lg p-1.5 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-5 pt-4">
          {SOURCES.map((s) => (
            <button key={s.id} onClick={() => setSource(s.id)} aria-pressed={source === s.id} className={`h-10 rounded-xl border px-4 text-sm font-semibold ${source === s.id ? "border-[#456d65] bg-[#eef3f1] text-[#456d65]" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
              {s.label} ({counts[s.id] ?? 0})
            </button>
          ))}
          <select className="ml-auto h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm" value={grade} onChange={(e) => setGrade(e.target.value)} aria-label="Lọc theo lớp">
            <option value="">Tất cả lớp</option>
            {grades.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </div>
        {source === "felix" && !felix.connected && items && <p className="mx-5 mt-3 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{felix.reason}</p>}
        {error && <p className="mx-5 mt-3 rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-900">{error}</p>}
        <div className="scroll-thin min-h-[200px] flex-1 overflow-y-auto p-5">
          {!items ? (
            <p className="flex items-center gap-2 text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Đang mở kho…
            </p>
          ) : !shown.length ? (
            <p className="text-slate-500">{source === "mine" ? "Chưa có bài nào. Tạo bộ luyện tập trong Soạn bài (Luyện tập với mèo)." : "Không có bài nào ở đây."}</p>
          ) : (
            <p className="mb-3 text-sm text-slate-500">Tìm thấy {shown.length} mục</p>
          )}
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((i) => (
              <li key={i.id} className="overflow-hidden rounded-xl border border-slate-200">
                <div className="grid h-20 place-content-center bg-[#f5faf8] text-[#456d65]">
                  <ClipboardList className="h-7 w-7" strokeWidth={1.6} />
                </div>
                <div className="grid gap-1.5 p-3">
                  <p className="font-semibold leading-snug text-slate-800">{i.title}</p>
                  <span className="justify-self-start rounded-md bg-sky-100 px-2 py-0.5 text-xs text-sky-800">Bài tập</span>
                  <p className="text-xs text-slate-500">{[i.subject, i.grade, `${i.count} câu`, i.minutes ? `${i.minutes} phút` : "", new Date(i.createdAt).toLocaleDateString("vi-VN")].filter(Boolean).join(" · ")}</p>
                  <button disabled={opening !== null} onClick={() => void pick(i)} className="mt-1 flex h-9 items-center justify-center gap-2 rounded-lg bg-[#456d65] text-sm font-semibold text-white hover:bg-[#3a5d56] disabled:opacity-60">
                    {opening === i.id && <Loader2 className="h-4 w-4 animate-spin" />} Luyện tập
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
