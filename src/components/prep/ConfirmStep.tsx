"use client";
// Step 2 of lesson prep: what was read from the lesson plan, for the teacher to correct and
// confirm. The teaching script is written from exactly this.
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { MAX_SLIDES, type LessonTier } from "@/lib/prep/lesson";
import { ACTIVITY_TYPES, totalMinutes, type ActivityType, type PlanActivity, type PlanData } from "@/lib/prep/script";

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
const minutesOf = (v: string) => (Number(v) > 0 ? Math.min(300, Math.round(Number(v))) : null);
const nextId = (prefix: string, items: { id: string }[]) => `${prefix}${Math.max(0, ...items.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;

export function ConfirmStep({ initial, tier, infoOnly, onConfirm, onBack, onKeep }: { initial: PlanData; tier: LessonTier; /** The script stays as it is: only the title, objectives and lesson length. */ infoOnly?: boolean; onConfirm: (data: PlanData, count: number) => void; onBack: () => void; onKeep?: () => void }) {
  const [data, setData] = useState(initial);
  const max = MAX_SLIDES[tier];
  const [count, setCount] = useState<number | null>(null);
  const slides = count ?? Math.min(max, Math.max(3, data.activities.length + 2));

  const set = (patch: Partial<PlanData>) => setData((d) => ({ ...d, ...patch }));
  const setActivity = (id: string, patch: Partial<PlanActivity>) => setData((d) => ({ ...d, activities: d.activities.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
  const move = (i: number, d: -1 | 1) => {
    const list = [...data.activities];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    set({ activities: list });
  };

  const ready = data.title.trim() && data.activities.length > 0 && data.activities.every((a) => a.name.trim());
  const total = totalMinutes(data.activities);
  const off = data.minutes !== null && total !== data.minutes;

  const confirm = () =>
    onConfirm(
      {
        ...data,
        title: data.title.trim(),
        objectives: data.objectives.map((o) => ({ ...o, text: o.text.trim() })).filter((o) => o.text),
        activities: data.activities.map(({ guessed: _, ...a }) => ({ ...a, name: a.name.trim(), content: a.content.map((l) => l.trim()).filter(Boolean) })),
      },
      slides,
    );

  return (
    <div className="grid gap-7">
      {data.warnings.length > 0 && !infoOnly && (
        <div className="rounded-[10px] border-2 border-[var(--org)] bg-white p-4 text-sm">
          <p className="font-bold">Thầy cô xem giúp những chỗ này</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {data.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_9rem]">
        <label className="grid gap-1">
          <span className="fx-label text-sm">Tên bài</span>
          <input className="fx-field" value={data.title} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label className="grid gap-1">
          <span className="fx-label text-sm">Môn</span>
          <input className="fx-field" value={data.subject} onChange={(e) => set({ subject: e.target.value })} />
        </label>
        <label className="grid gap-1">
          <span className="fx-label text-sm">Lớp</span>
          <input className="fx-field" value={data.grade} onChange={(e) => set({ grade: e.target.value })} />
        </label>
        <label className="grid gap-1">
          <span className="fx-label text-sm">Tiết học (phút)</span>
          <input className="fx-field" type="number" min={1} max={300} value={data.minutes ?? ""} onChange={(e) => set({ minutes: minutesOf(e.target.value) })} />
        </label>
      </div>

      <div className="grid gap-2">
        <h3 className="text-xl font-extrabold">Mục tiêu</h3>
        {data.objectives.map((o, i) => (
          <div key={o.id} className="flex gap-2">
            <input className="fx-field min-w-0 flex-1" aria-label={`Mục tiêu ${i + 1}`} value={o.text} onChange={(e) => set({ objectives: data.objectives.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })} />
            <button className="fx-btn ghost !px-2.5" aria-label={`Xóa mục tiêu ${i + 1}`} onClick={() => set({ objectives: data.objectives.filter((x) => x.id !== o.id) })}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        {data.objectives.length < 12 && (
          <button className="fx-btn ghost justify-self-start" onClick={() => set({ objectives: [...data.objectives, { id: nextId("m", data.objectives), text: "" }] })}>
            <Plus className="h-4 w-4" /> Thêm mục tiêu
          </button>
        )}
      </div>

      {!infoOnly && <div className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xl font-extrabold">Các hoạt động</h3>
          <p className={`text-sm ${off ? "font-semibold text-[var(--orgd)]" : "fx-muted"}`}>
            Tổng {total} phút{data.minutes ? ` / tiết ${data.minutes} phút` : ""}
          </p>
        </div>
        <ol className="grid gap-3">
          {data.activities.map((a, i) => (
            <li key={a.id} className="grid gap-3 rounded-[10px] border-2 border-[var(--navy)] bg-white p-4">
              <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_13rem_7rem_auto]">
                <label className="grid gap-1">
                  <span className="fx-label text-sm">Hoạt động {i + 1}</span>
                  <input className="fx-field" value={a.name} onChange={(e) => setActivity(a.id, { name: e.target.value })} />
                </label>
                <label className="grid gap-1">
                  <span className="fx-label text-sm">Loại</span>
                  <select className="fx-field" value={a.type} onChange={(e) => setActivity(a.id, { type: e.target.value as ActivityType })}>
                    {Object.entries(ACTIVITY_TYPES).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1">
                  <span className="fx-label text-sm">Phút</span>
                  <input className="fx-field" type="number" min={1} max={300} value={a.minutes ?? ""} onChange={(e) => setActivity(a.id, { minutes: minutesOf(e.target.value), guessed: undefined })} />
                </label>
                <div className="flex gap-1.5">
                  <button className="fx-btn ghost !px-2.5" aria-label={`Đưa hoạt động ${i + 1} lên`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button className="fx-btn ghost !px-2.5" aria-label={`Đưa hoạt động ${i + 1} xuống`} disabled={i === data.activities.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button className="fx-btn ghost !px-2.5" aria-label={`Xóa hoạt động ${i + 1}`} disabled={data.activities.length === 1} onClick={() => set({ activities: data.activities.filter((x) => x.id !== a.id) })}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              {a.guessed && <p className="text-sm text-[var(--orgd)]">Kế hoạch không ghi thời lượng; {a.minutes} phút là AI đề xuất.</p>}
              <label className="grid gap-1">
                <span className="fx-label text-sm">Nội dung, mỗi dòng một ý</span>
                <textarea rows={Math.min(8, Math.max(2, a.content.length))} className="fx-field w-full resize-y leading-normal" value={a.content.join("\n")} onChange={(e) => setActivity(a.id, { content: e.target.value.split("\n") })} onBlur={() => setActivity(a.id, { content: lines(a.content.join("\n")) })} />
              </label>
            </li>
          ))}
        </ol>
        {data.activities.length < 12 && (
          <button className="fx-btn ghost justify-self-start" onClick={() => set({ activities: [...data.activities, { id: nextId("a", data.activities), name: "", type: "knowledge", minutes: null, content: [] }] })}>
            <Plus className="h-4 w-4" /> Thêm hoạt động
          </button>
        )}
      </div>}

      {(data.resources.length > 0 || data.assessment.length > 0) && (
        <div className="fx-muted grid gap-1 text-sm">
          {data.resources.length > 0 && <p>Thiết bị, học liệu: {data.resources.join("; ")}</p>}
          {data.assessment.length > 0 && <p>Đánh giá: {data.assessment.join("; ")}</p>}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 border-t-2 border-[var(--navy)] pt-5">
        {!infoOnly && <label className="grid gap-1">
          <span className="fx-label text-sm">Số slide</span>
          <select className="fx-field w-32" value={slides} onChange={(e) => setCount(Number(e.target.value))}>
            {Array.from({ length: max - 2 }, (_, i) => i + 3).map((n) => (
              <option key={n} value={n}>
                {n} slide
              </option>
            ))}
          </select>
        </label>}
        <button className="fx-btn" disabled={!ready} onClick={confirm}>
          {infoOnly ? "Lưu thông tin" : "Xác nhận, viết kịch bản"}
        </button>
        {!infoOnly && (
          <button className="fx-btn ghost" onClick={onBack}>
            Về kế hoạch
          </button>
        )}
        {onKeep && (
          <button className="fx-btn ghost" onClick={onKeep}>
            {infoOnly ? "Quay lại kịch bản" : "Giữ kịch bản đang có"}
          </button>
        )}
      </div>
    </div>
  );
}
