"use client";
// The 3D teacher studio (FelixAI look): build the teacher from a photo and choose hair, áo dài or
// T-shirt, colours and extras. The photo is processed on this device; only the style is saved.
import { useEffect, useRef, useState } from "react";
import { DEFAULT_STYLE, Teacher3D, type TeacherStyle } from "@/lib/teacher3d/Teacher3D";
import { findFace, fitFace, type FaceFit, type FaceMeshData } from "@/lib/teacher3d/face";
import { FxHeader } from "../fx/FxHeader";
import { mouthOpen, speak, stopSpeaking } from "../practice/speech";

const STYLE_KEY = "teacher-style";
const HAIR = [
  { v: "long01", label: "Dài" },
  { v: "bob02", label: "Ngang vai" },
  { v: "pony", label: "Buộc đuôi ngựa" },
] as const;
const HAIR_COLORS = [
  ["#1a1412", "Đen"],
  ["#33231c", "Nâu đen"],
  ["#5a3a28", "Nâu"],
  ["#7d5a3a", "Nâu sáng"],
  ["#8a8680", "Bạc"],
];
const OUTFITS = [
  { v: "aodai", label: "Áo dài" },
  { v: "tee", label: "Áo ngắn tay" },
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

export function loadTeacherStyle(): TeacherStyle {
  try {
    return { ...DEFAULT_STYLE, ...(JSON.parse(localStorage.getItem(STYLE_KEY) ?? "{}") as Partial<TeacherStyle>) };
  } catch {
    return { ...DEFAULT_STYLE };
  }
}

export function StudioApp() {
  const host = useRef<HTMLDivElement>(null);
  const teacher = useRef<Teacher3D | null>(null);
  const photoCanvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const fit = useRef<FaceFit | null>(null);
  const faceData = useRef<FaceMeshData | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [style, setStyle] = useState<TeacherStyle>(DEFAULT_STYLE);
  const [consent, setConsent] = useState(false);
  const [hasFace, setHasFace] = useState(false);
  const [likeness, setLikeness] = useState(85);
  const [note, setNote] = useState("Ảnh được xử lý ngay trên máy này, không gửi đi đâu.");
  const [busy, setBusy] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  // Build the teacher once.
  useEffect(() => {
    const t = new Teacher3D();
    teacher.current = t;
    const s = loadTeacherStyle();
    setStyle(s);
    t.opt = { ...s };
    t.mouth = mouthOpen;
    t.load()
      .then(() => {
        if (host.current) t.mount(host.current);
        setReady(true);
      })
      .catch((e) => setLoadError(`Không tải được cô giáo 3D (${(e as Error).message}).`));
    return () => {
      stopSpeaking();
      t.dispose();
    };
  }, []);

  const update = (patch: Partial<TeacherStyle>) => {
    const next = { ...style, ...patch };
    setStyle(next);
    teacher.current?.style(patch);
    try {
      localStorage.setItem(STYLE_KEY, JSON.stringify(next));
    } catch {}
  };

  // Drag sideways to turn her.
  const drag = useRef<{ x: number; yaw: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, yaw: teacher.current?.yaw ?? 0 };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !teacher.current) return;
    teacher.current.yaw = Math.max(-1.2, Math.min(1.2, drag.current.yaw + (e.clientX - drag.current.x) / 180));
  };

  const usePhoto = async (img: CanvasImageSource, w: number, h: number) => {
    const t = teacher.current;
    const c = photoCanvas.current;
    if (!t || !c) return;
    const scale = Math.min(1, 1024 / Math.max(w, h));
    const full = document.createElement("canvas");
    full.width = Math.round(w * scale);
    full.height = Math.round(h * scale);
    full.getContext("2d")!.drawImage(img, 0, 0, full.width, full.height);
    // Preview: a centred square.
    const g = c.getContext("2d")!;
    const side = Math.min(full.width, full.height);
    g.drawImage(full, (full.width - side) / 2, (full.height - side) / 2, side, side, 0, 0, c.width, c.height);
    setBusy(true);
    setNote("Đang tìm khuôn mặt trong ảnh…");
    try {
      faceData.current ??= (await fetch("/teacher/face-mesh.json").then((r) => r.json())) as FaceMeshData;
      const lm = await findFace(full);
      if (!lm) {
        setNote("Không thấy khuôn mặt. Hãy dùng ảnh nhìn thẳng, đủ sáng, thấy rõ trán.");
        return;
      }
      const f = fitFace(full, lm, t.headImage!, faceData.current);
      if (Math.abs(f.yaw) > 25 || Math.abs(f.pitch) > 25) setNote("Ảnh hơi nghiêng, khuôn mặt có thể chưa giống lắm. Ảnh nhìn thẳng sẽ đẹp hơn.");
      else setNote("Xong! Kéo thanh “Độ giống ảnh” để chỉnh.");
      fit.current = f;
      t.applyFace(f, likeness / 100, new Float32Array(faceData.current.p));
      update({ hairColor: f.hair });
      setHasFace(true);
    } catch {
      setNote("Không tải được bộ nhận diện khuôn mặt (cần mạng tới cdn.jsdelivr.net). Thử lại sau nhé.");
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    const bmp = await createImageBitmap(file);
    await usePhoto(bmp, bmp.width, bmp.height);
  };

  const startCam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 1280 } });
      if (video.current) {
        video.current.srcObject = stream;
        await video.current.play();
      }
      setCamOn(true);
    } catch {
      setNote("Không mở được webcam. Hãy cho phép dùng camera.");
    }
  };
  const stopCam = () => {
    (video.current?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    setCamOn(false);
  };
  const snap = async () => {
    const v = video.current;
    if (!v) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const g = c.getContext("2d")!;
    g.translate(c.width, 0);
    g.scale(-1, 1);
    g.drawImage(v, 0, 0);
    stopCam();
    await usePhoto(c, c.width, c.height);
  };

  const removeFace = () => {
    fit.current = null;
    teacher.current?.applyFace(null);
    photoCanvas.current?.getContext("2d")?.clearRect(0, 0, 220, 220);
    setHasFace(false);
    setNote("Đã xoá ảnh và khuôn mặt.");
  };

  const greet = async () => {
    const t = teacher.current;
    if (!t) return;
    if (speaking) return stopSpeaking();
    setSpeaking(true);
    t.talking = true;
    t.pose = "wave";
    setTimeout(() => {
      if (t.talking) t.pose = "talk";
    }, 1400);
    await speak("Chào cả lớp! Hôm nay cô trò mình cùng học bài mới nhé.", "browser");
    t.talking = false;
    t.pose = "rest";
    setSpeaking(false);
  };

  return (
    <div className="fx min-h-[100dvh]">
      <FxHeader />
      <main className="mx-auto max-w-[1360px] px-[clamp(16px,4vw,56px)] pb-20 pt-9">
        <h1 className="text-[clamp(1.8rem,3.6vw,3rem)] font-extrabold uppercase">Tạo cô giáo 3D từ ảnh thật</h1>
        <div className="mt-7 grid gap-10 lg:grid-cols-2">
          <div className="relative top-5 h-[min(680px,74vh)] overflow-hidden rounded-[10px] lg:sticky" style={{ background: "linear-gradient(var(--wall) 0 82%, var(--wain) 82%)" }}>
            <div ref={host} className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} aria-label="Cô giáo 3D, kéo ngang để xoay" role="img" />
            {!ready && <p className="absolute inset-0 grid place-items-center font-semibold">{loadError ?? "Đang tải cô giáo 3D…"}</p>}
            <p className="pointer-events-none absolute right-3.5 top-2.5 text-sm">Kéo ngang để xoay</p>
          </div>

          <div className="grid content-start gap-5">
            <div className="grid gap-5 sm:grid-cols-[auto_1fr]">
              <canvas ref={photoCanvas} width={220} height={220} className="h-[190px] w-[190px] rounded-[10px] bg-[#e4edf3]" aria-label="Ảnh đã chọn" />
              <div className="grid content-start gap-3">
                <p>Dùng ảnh nhìn thẳng, đủ sáng, thấy rõ trán, không đeo kính.</p>
                <label className="flex items-start gap-2.5 leading-snug">
                  <input type="checkbox" className="mt-0.5 h-[22px] w-[22px] flex-none accent-[var(--navy)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                  <span>Đây là ảnh của tôi, hoặc người trong ảnh đã đồng ý cho dựng thành nhân vật giảng bài.</span>
                </label>
                <div className="flex flex-wrap gap-2.5">
                  <label className={`fx-btn ${!consent || !ready || busy ? "pointer-events-none opacity-45" : ""}`}>
                    {busy ? "Đang xử lý…" : "Chọn ảnh"}
                    <input type="file" accept="image/*" hidden disabled={!consent || !ready || busy} onChange={(e) => void onFile(e.target.files?.[0])} />
                  </label>
                  <button className="fx-btn ghost" disabled={!consent || !ready || busy} onClick={() => (camOn ? stopCam() : void startCam())}>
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
            <p className="fx-muted text-sm" role="status">
              {note}
            </p>

            <Field label="Độ giống ảnh">
              <input
                type="range"
                min={0}
                max={100}
                value={likeness}
                disabled={!hasFace}
                className="w-full accent-[var(--navy)]"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setLikeness(v);
                  if (fit.current && faceData.current) teacher.current?.applyFace(fit.current, v / 100, new Float32Array(faceData.current.p));
                }}
              />
            </Field>
            <Field label="Kiểu tóc">
              <div className="fx-seg">
                {HAIR.map((h) => (
                  <button key={h.v} aria-pressed={style.hair === h.v} onClick={() => update({ hair: h.v })}>
                    {h.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Màu tóc">
              <Swatches colors={HAIR_COLORS} value={style.hairColor} onPick={(c) => update({ hairColor: c })} />
            </Field>
            <Field label="Trang phục">
              <div className="fx-seg">
                {OUTFITS.map((o) => (
                  <button key={o.v} aria-pressed={style.outfit === o.v} onClick={() => update({ outfit: o.v })}>
                    {o.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Màu áo">
              <Swatches colors={CLOTH_COLORS} value={style.cloth} onPick={(c) => update({ cloth: c })} />
            </Field>
            <Field label="Thêm">
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {(
                  [
                    ["book", "Cầm sách"],
                    ["flower", "Hoa thêu trên tà áo"],
                    ["glasses", "Đeo kính"],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2">
                    <input type="checkbox" className="h-[22px] w-[22px] accent-[var(--navy)]" checked={style[k]} onChange={(e) => update({ [k]: e.target.checked })} /> {label}
                  </label>
                ))}
              </div>
            </Field>
            <div className="flex flex-wrap gap-2.5">
              <button className="fx-btn" disabled={!ready} onClick={() => void greet()}>
                {speaking ? "Dừng" : "Nghe cô chào lớp"}
              </button>
              {hasFace && (
                <button className="fx-btn ghost" onClick={removeFace}>
                  Xoá ảnh và khuôn mặt
                </button>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid items-center gap-3 sm:grid-cols-[130px_1fr]">
      <span className="fx-label">{label}</span>
      {children}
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
