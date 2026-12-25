"use client";
// The 3D teacher's page (FelixAI look): the same teacher as in the Pro classroom. Drag to turn her,
// tap her to wave, try her teaching gestures and hear her greet the class.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { GestureName } from "@/lib/teacher-rig";
import { TeacherViewer } from "@/lib/teacher-viewer";
import { FxHeader } from "../fx/FxHeader";
import { mouthOpen, speak, stopSpeaking } from "../practice/speech";

const GESTURE_BUTTONS: [GestureName, string][] = [
  ["rest", "Đứng nghỉ"],
  ["wave", "Vẫy chào"],
  ["explain", "Giảng bài"],
  ["open", "Mời cả lớp"],
  ["present", "Giới thiệu slide"],
  ["think", "Suy nghĩ"],
  ["listen", "Lắng nghe"],
];

export function StudioApp() {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<TeacherViewer | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [gesture, setGesture] = useState<GestureName>("rest");
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    let gone = false;
    let v: TeacherViewer | null = null;
    const fail = () => !gone && setState("error");
    try {
      v = new TeacherViewer(host.current!);
      v.mouth = mouthOpen;
      viewer.current = v;
      v.load().then(() => !gone && setState("ready"), fail);
    } catch {
      queueMicrotask(fail);
    }
    return () => {
      gone = true;
      clearTimeout(timer.current);
      stopSpeaking();
      v?.dispose();
      viewer.current = null;
    };
  }, []);

  /** Shows a gesture; with `then`, moves on to that one after a moment. */
  const show = (g: GestureName, then?: GestureName) => {
    clearTimeout(timer.current);
    if (viewer.current) viewer.current.gesture = g;
    setGesture(g);
    if (then) timer.current = setTimeout(() => show(then), 2200);
  };

  // Drag sideways to turn her; a tap makes her wave.
  const drag = useRef<{ x: number; yaw: number; moved: boolean } | null>(null);
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, yaw: viewer.current?.yaw ?? 0, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !viewer.current) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 5) d.moved = true;
    if (d.moved) viewer.current.yaw = d.yaw + dx / 140;
  };
  const onUp = () => {
    if (drag.current && !drag.current.moved && !speaking) show("wave", "rest");
    drag.current = null;
  };

  const greet = async () => {
    if (speaking) return stopSpeaking();
    setSpeaking(true);
    show("wave", "explain");
    await speak("Chào cả lớp! Hôm nay cô trò mình cùng học bài mới nhé.", "browser");
    if (!viewer.current) return;
    setSpeaking(false);
    show("rest");
  };

  const ready = state === "ready";
  return (
    <div className="fx min-h-[100dvh]">
      <FxHeader />
      <main className="mx-auto max-w-[1360px] px-[clamp(16px,4vw,56px)] pb-20 pt-9">
        <h1 className="text-[clamp(1.8rem,3.6vw,3rem)] font-extrabold uppercase">Cô giáo 3D</h1>
        <div className="mt-7 grid gap-10 lg:grid-cols-2">
          <div className="relative h-[min(680px,74vh)] overflow-hidden rounded-[10px]" style={{ background: "linear-gradient(var(--wall) 0 82%, var(--wain) 82%)" }} data-testid="studio-teacher" data-state={state} data-gesture={gesture}>
            <div ref={host} className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (drag.current = null)} aria-label="Cô giáo 3D, kéo ngang để xoay" role="img" />
            {!ready && <p className="absolute inset-0 grid place-items-center p-6 text-center font-semibold">{state === "error" ? "Không tải được cô giáo 3D. Hãy tải lại trang." : "Đang tải cô giáo 3D…"}</p>}
            <p className="pointer-events-none absolute right-3.5 top-2.5 text-sm">Kéo ngang để xoay, chạm để cô vẫy tay</p>
          </div>

          <div className="grid content-start gap-6">
            <p className="max-w-[52ch] text-lg">Đây là cô giáo đứng lớp trong bản Pro: cô giảng theo slide, đi lại, chỉ bảng, đặt câu hỏi và trả lời học sinh.</p>
            <div className="grid gap-3">
              <span className="fx-label">Cử chỉ khi giảng</span>
              <div className="flex flex-wrap gap-2.5">
                {GESTURE_BUTTONS.map(([g, label]) => (
                  <button key={g} className={`fx-btn ${gesture === g ? "" : "ghost"}`} aria-pressed={gesture === g} disabled={!ready || speaking} onClick={() => show(g)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button className="fx-btn" disabled={!ready} onClick={() => void greet()}>
                {speaking ? "Dừng" : "Nghe cô chào lớp"}
              </button>
              <Link href="/prep" className="fx-btn ghost">
                Soạn bài cho cô giảng
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
