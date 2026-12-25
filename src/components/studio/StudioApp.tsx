"use client";
// The 3D teacher's page (FelixAI look): the Pro classroom's teacher, to dress and try out. A photo
// can give her its features and colours; it is processed on this device, and only the chosen
// clothes and hair are saved. Drag to turn her, tap her to wave.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { DEFAULT_LOOK, OUTFIT_COLOR, type TeacherLook } from "@/lib/teacher-look";
import { readPhoto, type PhotoFeatures } from "@/lib/teacher-photo";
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

const LOOK_KEY = "teacher-look";
const HAIR = [
  ["long", "Dài"],
  ["shoulder", "Ngang vai"],
  ["pony", "Buộc đuôi ngựa"],
] as const;
const HAIR_COLORS = [
  ["#1a1412", "Đen"],
  ["#33231c", "Nâu đen"],
  ["#5a3a28", "Nâu"],
  ["#7d5a3a", "Nâu sáng"],
  ["#8a8680", "Bạc"],
];
const OUTFITS = [
  ["jacket", "Áo khoác"],
  ["aodai", "Áo dài"],
  ["tee", "Áo ngắn tay"],
] as const;
const CLOTH_COLORS = [
  ["#0d8683", "Xanh ngọc"],
  ["#2f6ca3", "Xanh dương"],
  ["#f4f1ea", "Trắng"],
  ["#a8324a", "Đỏ đô"],
  ["#2f7a62", "Xanh lá"],
  ["#e08aa0", "Hồng"],
  ["#6a4c93", "Tím"],
];
const JACKET_COLOR = [OUTFIT_COLOR.jacket, "Xanh rêu"];

function savedLook(): TeacherLook {
  try {
    const s = JSON.parse(localStorage.getItem(LOOK_KEY) ?? "{}") as Partial<TeacherLook>;
    const color = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
    return {
      hair: HAIR.some(([v]) => v === s.hair) ? s.hair! : DEFAULT_LOOK.hair,
      hairColor: color(s.hairColor) ? s.hairColor : DEFAULT_LOOK.hairColor,
      outfit: OUTFITS.some(([v]) => v === s.outfit) ? s.outfit! : DEFAULT_LOOK.outfit,
      cloth: color(s.cloth) ? s.cloth : null,
      book: s.book ?? DEFAULT_LOOK.book,
      flower: s.flower ?? DEFAULT_LOOK.flower,
      glasses: s.glasses ?? DEFAULT_LOOK.glasses,
    };
  } catch {
    return { ...DEFAULT_LOOK };
  }
}

export function StudioApp() {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<TeacherViewer | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [gesture, setGesture] = useState<GestureName>("rest");
  const [speaking, setSpeaking] = useState(false);
  const [look, setLook] = useState<TeacherLook>(DEFAULT_LOOK);
  const preview = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [features, setFeatures] = useState<PhotoFeatures | null>(null);
  const [consent, setConsent] = useState(false);
  const [likeness, setLikeness] = useState(85);
  const [note, setNote] = useState("Ảnh được xử lý ngay trên máy này, không gửi đi đâu.");
  const [busy, setBusy] = useState(false);
  const [camOn, setCamOn] = useState(false);

  useEffect(() => {
    let gone = false;
    let v: TeacherViewer | null = null;
    const fail = () => !gone && setState("error");
    try {
      v = new TeacherViewer(host.current!);
      v.mouth = mouthOpen;
      const saved = savedLook();
      v.dress(saved);
      queueMicrotask(() => !gone && setLook(saved));
      viewer.current = v;
      v.load().then(() => !gone && setState("ready"), fail);
    } catch {
      queueMicrotask(fail);
    }
    const cam = video.current;
    return () => {
      gone = true;
      stopStream(cam);
      clearTimeout(timer.current);
      stopSpeaking();
      v?.dispose();
      viewer.current = null;
    };
  }, []);

  const update = (patch: Partial<TeacherLook>) => {
    const next = { ...look, ...patch };
    setLook(next);
    viewer.current?.dress(next);
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify(next));
    } catch {}
  };

  const applyPhoto = async (img: CanvasImageSource, w: number, h: number) => {
    const c = preview.current;
    if (!c) return;
    const scale = Math.min(1, 1024 / Math.max(w, h));
    const full = document.createElement("canvas");
    full.width = Math.round(w * scale);
    full.height = Math.round(h * scale);
    full.getContext("2d", { willReadFrequently: true })!.drawImage(img, 0, 0, full.width, full.height);
    // Preview: a centred square.
    const side = Math.min(full.width, full.height);
    c.getContext("2d")!.drawImage(full, (full.width - side) / 2, (full.height - side) / 2, side, side, 0, 0, c.width, c.height);
    setBusy(true);
    setNote("Đang tìm khuôn mặt trong ảnh…");
    try {
      const f = await readPhoto(full);
      if (!viewer.current) return;
      if (!f) {
        setNote("Không thấy khuôn mặt. Hãy dùng ảnh nhìn thẳng, đủ sáng, thấy rõ trán.");
        return;
      }
      setNote(f.turned ? "Ảnh hơi nghiêng nên có thể chưa giống lắm. Ảnh nhìn thẳng sẽ đẹp hơn." : "Xong! Kéo thanh “Độ giống ảnh” để chỉnh.");
      setFeatures(f);
      viewer.current.photo(f, likeness / 100);
      update({ hairColor: f.hair });
    } catch {
      setNote("Không tải được bộ nhận diện khuôn mặt (cần mạng tới cdn.jsdelivr.net). Thử lại sau nhé.");
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    try {
      const bmp = await createImageBitmap(file);
      await applyPhoto(bmp, bmp.width, bmp.height);
    } catch {
      setNote("Không mở được ảnh này. Hãy chọn ảnh JPG hoặc PNG.");
    }
  };

  const startCam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 1280 } });
      if (!video.current) return stream.getTracks().forEach((t) => t.stop());
      video.current.srcObject = stream;
      setCamOn(true);
      await video.current.play();
    } catch {
      setNote("Không mở được webcam. Hãy cho phép dùng camera.");
    }
  };
  const stopCam = () => {
    stopStream(video.current);
    setCamOn(false);
  };
  const snap = async () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    stopCam();
    await applyPhoto(c, c.width, c.height);
  };

  const removePhoto = () => {
    viewer.current?.photo(null, 0);
    preview.current?.getContext("2d")?.clearRect(0, 0, 220, 220);
    setFeatures(null);
    update({ hairColor: DEFAULT_LOOK.hairColor });
    setNote("Đã xoá ảnh và khuôn mặt.");
  };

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
  const canPick = consent && ready && !busy;
  return (
    <div className="fx min-h-[100dvh]">
      <FxHeader />
      <main className="mx-auto max-w-[1360px] px-[clamp(16px,4vw,56px)] pb-20 pt-9">
        <h1 className="text-[clamp(1.8rem,3.6vw,3rem)] font-extrabold uppercase">Cô giáo 3D</h1>
        <div className="mt-7 grid gap-10 lg:grid-cols-2">
          <div className="relative h-[min(680px,74vh)] overflow-hidden rounded-[10px] lg:sticky lg:top-5" style={{ background: "linear-gradient(var(--wall) 0 82%, var(--wain) 82%)" }} data-testid="studio-teacher" data-state={state} data-gesture={gesture}>
            <div ref={host} className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (drag.current = null)} aria-label="Cô giáo 3D, kéo ngang để xoay" role="img" />
            {!ready && <p className="absolute inset-0 grid place-items-center p-6 text-center font-semibold">{state === "error" ? "Không tải được cô giáo 3D. Hãy tải lại trang." : "Đang tải cô giáo 3D…"}</p>}
            <p className="pointer-events-none absolute right-3.5 top-2.5 text-sm">Kéo ngang để xoay, chạm để cô vẫy tay</p>
          </div>

          <div className="grid content-start gap-6">
            <div className="grid gap-5 sm:grid-cols-[auto_1fr]">
              <canvas ref={preview} width={220} height={220} className="h-[190px] w-[190px] rounded-[10px] bg-[#e4edf3]" aria-label="Ảnh đã chọn" />
              <div className="grid content-start gap-3">
                <p>Chọn một tấm ảnh để cô mang nét mặt, màu da và màu tóc trong ảnh. Dùng ảnh nhìn thẳng, đủ sáng, thấy rõ trán, không đeo kính.</p>
                <label className="flex items-start gap-2.5 leading-snug">
                  <input type="checkbox" className="mt-0.5 h-[22px] w-[22px] flex-none accent-[var(--navy)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                  <span>Đây là ảnh của tôi, hoặc người trong ảnh đã đồng ý cho dựng thành nhân vật giảng bài.</span>
                </label>
                <div className="flex flex-wrap gap-2.5">
                  <label className={`fx-btn ${canPick ? "" : "pointer-events-none opacity-45"}`}>
                    {busy ? "Đang xử lý…" : "Chọn ảnh"}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      disabled={!canPick}
                      onChange={(e) => {
                        void onFile(e.target.files?.[0]);
                        e.target.value = ""; // the same photo can be chosen again
                      }}
                    />
                  </label>
                  <button className="fx-btn ghost" disabled={!camOn && !canPick} onClick={() => (camOn ? stopCam() : void startCam())}>
                    {camOn ? "Tắt webcam" : "Chụp bằng webcam"}
                  </button>
                </div>
              </div>
            </div>
            <video ref={video} playsInline muted hidden={!camOn} className="w-[min(100%,420px)] -scale-x-100 rounded-[10px]" />
            {camOn && (
              <button className="fx-btn justify-self-start" onClick={() => void snap()}>
                Chụp
              </button>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <p className="fx-muted text-sm" role="status">
                {note}
              </p>
              {features && (
                <button className="fx-btn ghost" onClick={removePhoto}>
                  Xoá ảnh và khuôn mặt
                </button>
              )}
            </div>

            <Field label="Độ giống ảnh">
              <input
                type="range"
                min={0}
                max={100}
                value={likeness}
                disabled={!features}
                aria-label="Độ giống ảnh"
                className="w-full accent-[var(--navy)] disabled:opacity-45"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setLikeness(v);
                  viewer.current?.photo(features, v / 100);
                }}
              />
            </Field>
            <Field label="Kiểu tóc">
              <Choice options={HAIR} value={look.hair} onPick={(hair) => update({ hair })} />
            </Field>
            <Field label="Màu tóc">
              <Swatches colors={HAIR_COLORS} value={look.hairColor} onPick={(hairColor) => update({ hairColor })} />
            </Field>
            <Field label="Trang phục">
              <Choice options={OUTFITS} value={look.outfit} onPick={(outfit) => update({ outfit, cloth: null })} />
            </Field>
            <Field label="Màu áo">
              <Swatches colors={look.outfit === "jacket" ? [JACKET_COLOR, ...CLOTH_COLORS] : CLOTH_COLORS} value={look.cloth ?? OUTFIT_COLOR[look.outfit]} onPick={(c) => update({ cloth: c === OUTFIT_COLOR[look.outfit] ? null : c })} />
            </Field>
            <Field label="Thêm">
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {(
                  [
                    ["book", "Cầm sách"],
                    ["flower", "Hoa thêu trên tà áo"],
                    ["glasses", "Đeo kính"],
                  ] as const
                ).map(([k, label]) => {
                  const off = k === "flower" && look.outfit !== "aodai";
                  return (
                    <label key={k} className={`flex items-center gap-2 ${off ? "opacity-45" : ""}`} title={off ? "Chỉ có trên áo dài" : undefined}>
                      <input type="checkbox" className="h-[22px] w-[22px] accent-[var(--navy)]" checked={look[k] && !off} disabled={off} onChange={(e) => update({ [k]: e.target.checked })} /> {label}
                    </label>
                  );
                })}
              </div>
            </Field>
            <Field label="Cử chỉ">
              <div className="flex flex-wrap gap-2.5">
                {GESTURE_BUTTONS.map(([g, label]) => (
                  <button key={g} className={`fx-btn ${gesture === g ? "" : "ghost"}`} aria-pressed={gesture === g} disabled={!ready || speaking} onClick={() => show(g)}>
                    {label}
                  </button>
                ))}
              </div>
            </Field>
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

function stopStream(v: HTMLVideoElement | null) {
  (v?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
  if (v) v.srcObject = null;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid items-center gap-3 sm:grid-cols-[130px_1fr]">
      <span className="fx-label">{label}</span>
      {children}
    </div>
  );
}

function Choice<T extends string>({ options, value, onPick }: { options: readonly (readonly [T, string])[]; value: T; onPick(v: T): void }) {
  return (
    <div className="fx-seg">
      {options.map(([v, label]) => (
        <button key={v} aria-pressed={value === v} onClick={() => onPick(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Swatches({ colors, value, onPick }: { colors: string[][]; value: string; onPick(c: string): void }) {
  return (
    <div className="fx-sw">
      {colors.map(([c, name]) => (
        <button key={c} aria-label={name} title={name} aria-pressed={value === c} style={{ background: c }} onClick={() => onPick(c)} />
      ))}
    </div>
  );
}
