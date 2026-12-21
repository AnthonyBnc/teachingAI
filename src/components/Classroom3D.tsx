"use client";
// Pro plan: the AI teacher stands in a 3D classroom next to the board. The board shows the current
// slide, or a chalkboard with the topic when no presentation was given. The teacher (a VRM model)
// breathes, blinks, looks at the class, points at the board when a bullet is discussed, and moves
// her lips with the speech. One fixed camera: no viewpoints, first-person mode or VR.
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import type { Slide } from "@/lib/types";
import { useLesson, useT } from "./lesson-context";
import { useLipSync } from "./use-lipsync";
import { NarratedText } from "./common";
import { fetchTeacherModel, onTeacherModelProgress } from "@/lib/teacher-model";

const BOARD = { x: -0.25, y: 1.62, z: -2.94, w: 3.3, h: 1.86 };
// The teacher stands well in front of the board, so that she fills most of the frame's height
// while the board behind her (farther from the camera) still fits.
const TEACHER = { x: 1.5, z: -0.7 };
/** Camera: eye height, distance, and vertical field of view (degrees). */
const CAM = { y: 0.92, z: 2.25, fov: 38 };

/** The teacher model, parsed once per window: reopening the classroom doesn't load it again. */
let teacher: Promise<{ vrm: VRM; hipsY: number }> | null = null;
function loadTeacher() {
  teacher ??= fetchTeacherModel()
    .then(
      (bytes) =>
        new Promise<{ vrm: VRM; hipsY: number }>((resolve, reject) => {
          const loader = new GLTFLoader();
          loader.register((parser) => new VRMLoaderPlugin(parser));
          loader.parse(
            bytes,
            "/models/",
            (gltf) => {
              const v = gltf.userData.vrm as VRM;
              VRMUtils.removeUnnecessaryVertices(gltf.scene);
              VRMUtils.combineSkeletons(gltf.scene);
              VRMUtils.rotateVRM0(v);
              v.scene.traverse((o) => {
                o.frustumCulled = false;
                if ((o as THREE.Mesh).isMesh) o.castShadow = true;
              });
              v.scene.position.set(TEACHER.x, 0, TEACHER.z);
              resolve({ vrm: v, hipsY: v.humanoid.getNormalizedBoneNode("hips")?.position.y ?? 0 });
            },
            reject,
          );
        }),
    )
    .catch((e) => {
      teacher = null;
      throw e;
    });
  return teacher;
}

interface BoardInput {
  slide: Slide | undefined;
  derived: boolean;
  highlight: number | null;
  index: number;
  total: number;
  placeholder: string;
  chalkLabel: string;
}

/** The sentence being spoken at `char`. */
function sentenceAt(text: string, char: number) {
  const ends = [...text.matchAll(/[.!?…]["”')\]]*(?=\s|$)/g)].map((m) => m.index! + m[0].length);
  let start = 0;
  for (const e of ends) {
    if (char < e) break;
    start = e;
  }
  const end = ends.find((e) => e > start) ?? text.length;
  const raw = text.slice(start, end);
  return { sentence: raw.trim(), offset: start + (raw.length - raw.trimStart().length) };
}

export function Classroom3D() {
  const s = useLesson();
  const t = useT();
  const lip = useLipSync();
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(0);

  const n = s.narration;
  const speaking = n.state === "playing" && !!n.tag;
  const highlight = useMemo(() => {
    if (n.tag !== "lesson" && n.tag !== "repeat") return null;
    const seg = s.explanations[s.slideIndex]?.segments.find((x) => x.id === n.segmentIds[n.seg]);
    return seg?.bulletIndex ?? null;
  }, [n.tag, n.seg, n.segmentIds, s.explanations, s.slideIndex]);

  const board: BoardInput = {
    slide: s.deck.slides[s.slideIndex],
    derived: !!s.deck.derived,
    highlight,
    index: s.slideIndex,
    total: s.deck.slides.length,
    placeholder: t.noPresentation,
    chalkLabel: t.chalkboardMode,
  };
  const boardKey = JSON.stringify([board.slide?.title, board.slide?.bullets, board.derived, highlight, board.index, board.total, t.noPresentation]);

  // Live values read by the render loop.
  const live = useRef({ speaking, pointing: false, board, boardKey: "" });
  live.current.speaking = speaking;
  live.current.pointing = speaking && highlight !== null;
  live.current.board = board;
  const boardKeyRef = useRef(boardKey);
  boardKeyRef.current = boardKey;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    } catch {
      setError(true);
      return;
    }
    let disposed = false;
    // Without a GPU (software WebGL) draw a lighter scene at a lower frame rate.
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const software = /swiftshader|llvmpipe|software|basic render/i.test(gpu);
    const frameMs = software ? 1000 / 10 : 1000 / 60;
    renderer.setPixelRatio(software ? 0.75 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !software;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.className = "block h-full w-full";
    renderer.domElement.dataset.testid = "classroom-canvas";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#d9d2c3");
    const camera = new THREE.PerspectiveCamera(CAM.fov, 16 / 9, 0.1, 50);
    const aim = (x: number) => {
      camera.position.set(x, CAM.y, CAM.z);
      camera.lookAt(x, CAM.y + 0.1, -3);
    };
    aim(0.5);

    const room = buildRoom(scene);
    const boardCanvas = document.createElement("canvas");
    boardCanvas.width = 1600;
    boardCanvas.height = 900;
    const boardTex = new THREE.CanvasTexture(boardCanvas);
    boardTex.colorSpace = THREE.SRGBColorSpace;
    boardTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.h), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.85, emissive: new THREE.Color("#ffffff"), emissiveMap: boardTex, emissiveIntensity: 0.22 }));
    boardMesh.position.set(BOARD.x, BOARD.y, BOARD.z + 0.03);
    scene.add(boardMesh);
    let drawnKey = "";
    const redrawBoard = () => {
      if (drawnKey === boardKeyRef.current) return;
      drawnKey = boardKeyRef.current;
      drawBoard(boardCanvas, live.current.board);
      boardTex.needsUpdate = true;
      el.dataset.board = live.current.board.derived ? "chalkboard" : live.current.board.slide ? "slide" : "empty";
      el.dataset.boardTitle = live.current.board.slide?.title ?? "";
    };

    // Teacher: parsed once per window and reused when the classroom is opened again.
    let vrm: VRM | null = null;
    let hipsY = 0;
    const stopProgress = onTeacherModelProgress((p) => {
      if (!vrm && !disposed) setLoaded(Math.min(0.95, p * 0.95));
    });
    loadTeacher().then(
      async (t) => {
        if (disposed) return;
        if (t.vrm.lookAt) t.vrm.lookAt.target = camera;
        // Compile her shaders before she appears, so the first frames don't stall.
        await renderer.compileAsync(t.vrm.scene, camera, scene).catch(() => {});
        if (disposed) return;
        scene.add(t.vrm.scene);
        vrm = t.vrm;
        hipsY = t.hipsY;
        el.dataset.teacher = "ready";
        setLoaded(1);
      },
      () => {
        if (!disposed) {
          el.dataset.teacher = "error";
          setLoaded(1);
        }
      },
    );

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // The vertical field of view is fixed, so the teacher keeps her size (nearly the frame's
      // height). On narrower panels the camera slides toward her and the board is cropped instead.
      camera.fov = CAM.fov;
      aim(THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(camera.aspect, 1.1, 1.7, 1.05, 0.35), 0.35, 1.05));
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    // Animation state
    const timer = new THREE.Timer();
    let nextBlink = 1.5;
    let blinkT = -1;
    let point = 0; // 0..1, eased
    let talk = 0;
    let lastClock = -1;
    let raf = 0;

    let lastFrame = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Skip frames beyond the target rate, and draw nothing while the page is hidden.
      if (document.hidden || now - lastFrame < frameMs - 2) return;
      lastFrame = now;
      timer.update();
      const dt = Math.min(0.05, timer.getDelta());
      const time = timer.getElapsed();
      redrawBoard();
      const sec = Math.floor(Date.now() / 1000);
      if (sec !== lastClock) {
        lastClock = sec;
        room.tickClock();
      }

      if (vrm) {
        const h = vrm.humanoid;
        const L = live.current;
        point += ((L.pointing ? 1 : 0) - point) * Math.min(1, dt * 3);
        talk += ((L.speaking ? 1 : 0) - talk) * Math.min(1, dt * 4);
        const breathe = Math.sin(time * 1.6);
        const bone = (name: Parameters<typeof h.getNormalizedBoneNode>[0]) => h.getNormalizedBoneNode(name);

        // Body turns from the class toward the board while pointing.
        vrm.scene.rotation.y = -0.3 - point * 0.35 + Math.sin(time * 0.4) * 0.03;
        const spine = bone("spine");
        if (spine) {
          spine.rotation.x = breathe * 0.015;
          spine.rotation.y = -point * 0.15;
        }
        const chest = bone("chest");
        if (chest) chest.rotation.z = Math.sin(time * 0.7) * 0.015 * talk;
        const neck = bone("neck");
        if (neck) neck.rotation.y = -point * 0.35;
        const head = bone("head");
        if (head) {
          head.rotation.x = Math.sin(time * 2.1) * 0.03 * talk + 0.03;
          head.rotation.z = Math.sin(time * 0.9) * 0.03;
          head.rotation.y = -point * 0.25;
        }

        // Arms: down at the sides (the model is authored in a T-pose), the right arm
        // rises toward the board while pointing; small hand gestures while talking.
        const gesture = Math.sin(time * 2.4) * talk;
        const lUpper = bone("leftUpperArm");
        const rUpper = bone("rightUpperArm");
        const lLower = bone("leftLowerArm");
        const rLower = bone("rightLowerArm");
        if (lUpper) {
          lUpper.rotation.z = -1.22 + breathe * 0.02 + gesture * 0.05;
          lUpper.rotation.x = 0.1 * talk;
        }
        if (lLower) {
          lLower.rotation.y = 0.25 + talk * (0.55 + gesture * 0.15);
        }
        if (rUpper) {
          rUpper.rotation.z = THREE.MathUtils.lerp(1.22 - breathe * 0.02, 0.25, point);
          rUpper.rotation.y = THREE.MathUtils.lerp(0, 0.35, point);
          rUpper.rotation.x = THREE.MathUtils.lerp(0.1 * talk, -0.1, point);
        }
        if (rLower) {
          rLower.rotation.y = THREE.MathUtils.lerp(-0.25 - talk * (0.5 - gesture * 0.15), -0.1, point);
        }
        const hips = bone("hips");
        if (hips) hips.position.y = hipsY + breathe * 0.003;

        // Face: blink, lip sync, a relaxed smile while quiet.
        const em = vrm.expressionManager;
        if (em) {
          if (time > nextBlink && blinkT < 0) blinkT = 0;
          let blink = 0;
          if (blinkT >= 0) {
            blinkT += dt;
            blink = blinkT < 0.08 ? blinkT / 0.08 : blinkT < 0.16 ? 1 - (blinkT - 0.08) / 0.08 : 0;
            if (blinkT >= 0.16) {
              blinkT = -1;
              nextBlink = time + 2 + Math.random() * 3.5;
            }
          }
          em.setValue("blink", blink);
          const v = lip.sample();
          em.setValue("aa", v.aa);
          em.setValue("ih", v.ih);
          em.setValue("ou", v.ou);
          em.setValue("ee", v.ee);
          em.setValue("oh", v.oh);
          em.setValue("relaxed", (1 - talk) * 0.35);
          el.dataset.mouth = v.open.toFixed(2);
        }
        vrm.update(dt);
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      stopProgress();
      // The teacher is kept (in memory) for the next time the classroom opens; only the room is freed.
      if (vrm) scene.remove(vrm.scene);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => {
            (mat as THREE.MeshStandardMaterial).map?.dispose();
            mat.dispose();
          });
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [lip]);

  if (error) {
    return <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-slate-400">{t.classroomError}</div>;
  }

  const text = n.texts[n.seg] ?? "";
  const { sentence, offset } = sentenceAt(text, n.char);
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-[#0b0f17]">
      <div ref={host} className="absolute inset-0" data-testid="classroom" />
      {loaded < 1 && (
        <div className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-56 rounded-full bg-black/50 p-1 backdrop-blur">
          <div className="h-1.5 rounded-full bg-indigo-400 transition-[width]" style={{ width: `${Math.max(6, loaded * 100)}%` }} />
          <div className="mt-1 text-center text-[10.5px] text-slate-300">{t.loadingClassroom}</div>
        </div>
      )}
      {speaking && sentence && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-6">
          <div className="max-w-3xl rounded-xl bg-black/70 px-4 py-2 text-center text-[15px] leading-relaxed backdrop-blur" data-testid="classroom-caption">
            <NarratedText text={sentence} char={n.char - offset} mode="active" />
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ room

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(...repeat);
  }
  return tex;
}

function box(w: number, h: number, d: number, color: string, x: number, y: number, z: number, opts: { rough?: number; shadow?: boolean } = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.8 }));
  m.position.set(x, y, z);
  m.castShadow = opts.shadow ?? true;
  m.receiveShadow = true;
  return m;
}

/** An original classroom: warm walls, wooden floor, a window wall, plants, a clock and desks. */
function buildRoom(scene: THREE.Scene) {
  const W = 9;
  const D = 9;
  const H = 3.3;
  const backZ = -3;

  // Lights
  scene.add(new THREE.HemisphereLight("#fff6e8", "#8a7560", 1.1));
  const sun = new THREE.DirectionalLight("#fff1d6", 2.2);
  sun.position.set(-6, 5, 1.5);
  sun.target.position.set(1, 0, -2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -5;
  sun.shadow.camera.right = 5;
  sun.shadow.camera.top = 4;
  sun.shadow.camera.bottom = -2;
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);
  const fill = new THREE.PointLight("#ffe2b8", 6, 9, 1.6);
  fill.position.set(0.5, 2.9, 0.5);
  scene.add(fill);

  // Floor: wooden planks
  const floorTex = canvasTexture(
    512,
    512,
    (c) => {
      for (let i = 0; i < 8; i++) {
        const shade = 150 + ((i * 37) % 30);
        c.fillStyle = `rgb(${shade + 40}, ${shade - 5}, ${shade - 55})`;
        c.fillRect(0, i * 64, 512, 64);
        c.fillStyle = "rgba(60,35,15,0.35)";
        c.fillRect(0, i * 64, 512, 2);
        c.fillRect(((i * 173) % 400) + 50, i * 64, 2, 64);
        for (let k = 0; k < 14; k++) {
          c.fillStyle = `rgba(90,55,25,${0.04 + Math.random() * 0.05})`;
          c.fillRect(Math.random() * 512, i * 64 + 6 + Math.random() * 52, 60 + Math.random() * 120, 1.5);
        }
      }
    },
    [3, 3],
  );
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.7 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = backZ + D / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Walls and ceiling
  const wallMat = new THREE.MeshStandardMaterial({ color: "#efe6d4", roughness: 0.95 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat);
  back.position.set(0, H / 2, backZ);
  back.receiveShadow = true;
  const right = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  right.rotation.y = -Math.PI / 2;
  right.position.set(W / 2, H / 2, backZ + D / 2);
  right.receiveShadow = true;
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: "#f7f3ea", roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, H, backZ + D / 2);
  scene.add(back, right, ceiling);

  // Left wall with two windows (built from panels around the openings)
  const lx = -W / 2;
  const leftGroup = new THREE.Group();
  const panel = (z0: number, z1: number, y0: number, y1: number) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(z1 - z0, y1 - y0), wallMat);
    p.rotation.y = Math.PI / 2;
    p.position.set(lx, (y0 + y1) / 2, (z0 + z1) / 2);
    p.receiveShadow = true;
    leftGroup.add(p);
  };
  const zEnd = backZ + D;
  const wins = [
    [-2.4, -0.6],
    [0.2, 2.0],
  ];
  const wy0 = 0.95;
  const wy1 = 2.6;
  panel(backZ, zEnd, 0, wy0);
  panel(backZ, zEnd, wy1, H);
  panel(backZ, wins[0][0], wy0, wy1);
  panel(wins[0][1], wins[1][0], wy0, wy1);
  panel(wins[1][1], zEnd, wy0, wy1);
  const sky = canvasTexture(256, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#9fd3f5");
    g.addColorStop(0.65, "#dff1fb");
    g.addColorStop(0.66, "#9cc98a");
    g.addColorStop(1, "#6fa565");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = "rgba(255,255,255,0.85)";
    for (const [x, y, r] of [
      [60, 60, 22],
      [85, 55, 28],
      [110, 64, 20],
      [190, 100, 16],
      [208, 96, 20],
    ])
      c.beginPath(), c.arc(x, y, r, 0, Math.PI * 2), c.fill();
    c.fillStyle = "#4f8a4a";
    for (let i = 0; i < 9; i++) c.beginPath(), c.arc(i * 32 + 8, 170, 24 + (i % 3) * 6, 0, Math.PI * 2), c.fill();
  });
  for (const [z0, z1] of wins) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(z1 - z0, wy1 - wy0), new THREE.MeshBasicMaterial({ map: sky }));
    glass.rotation.y = Math.PI / 2;
    glass.position.set(lx - 0.05, (wy0 + wy1) / 2, (z0 + z1) / 2);
    leftGroup.add(glass);
    const frameColor = "#ffffff";
    const zc = (z0 + z1) / 2;
    leftGroup.add(box(0.08, 0.06, z1 - z0 + 0.1, frameColor, lx + 0.02, wy0, zc, { shadow: false }));
    leftGroup.add(box(0.08, 0.06, z1 - z0 + 0.1, frameColor, lx + 0.02, wy1, zc, { shadow: false }));
    leftGroup.add(box(0.08, 0.04, z1 - z0, frameColor, lx + 0.02, (wy0 + wy1) / 2, zc, { shadow: false }));
    for (const z of [z0, zc, z1]) leftGroup.add(box(0.08, wy1 - wy0, 0.05, frameColor, lx + 0.02, (wy0 + wy1) / 2, z, { shadow: false }));
    // Window sill
    leftGroup.add(box(0.22, 0.04, z1 - z0 + 0.2, "#f4efe6", lx + 0.1, wy0 - 0.02, zc));
  }
  scene.add(leftGroup);

  // Skirting and a wainscot band
  scene.add(box(W, 0.12, 0.03, "#8a6a4a", 0, 0.06, backZ + 0.015, { shadow: false }));
  scene.add(box(W, 0.9, 0.02, "#d8cbb1", 0, 0.45, backZ + 0.01, { shadow: false }));
  scene.add(box(0.02, 0.9, D, "#d8cbb1", W / 2 - 0.01, 0.45, backZ + D / 2, { shadow: false }));

  // Board frame and chalk tray
  const fx = BOARD.x;
  const fy = BOARD.y;
  const frameC = "#6b4a2e";
  scene.add(box(BOARD.w + 0.16, 0.08, 0.06, frameC, fx, fy + BOARD.h / 2 + 0.04, backZ + 0.03));
  scene.add(box(BOARD.w + 0.16, 0.08, 0.06, frameC, fx, fy - BOARD.h / 2 - 0.04, backZ + 0.03));
  scene.add(box(0.08, BOARD.h + 0.16, 0.06, frameC, fx - BOARD.w / 2 - 0.04, fy, backZ + 0.03));
  scene.add(box(0.08, BOARD.h + 0.16, 0.06, frameC, fx + BOARD.w / 2 + 0.04, fy, backZ + 0.03));
  scene.add(box(BOARD.w * 0.9, 0.035, 0.12, frameC, fx, fy - BOARD.h / 2 - 0.1, backZ + 0.08));

  // Teacher's desk with a few things on it
  const desk = new THREE.Group();
  desk.add(box(1.5, 0.06, 0.7, "#9a6b42", 0, 0.76, 0, { rough: 0.6 }));
  desk.add(box(1.4, 0.62, 0.04, "#86593a", 0, 0.42, -0.3));
  for (const sx of [-0.7, 0.7]) desk.add(box(0.05, 0.73, 0.65, "#86593a", sx, 0.37, 0));
  desk.add(box(0.32, 0.05, 0.24, "#c0392b", -0.4, 0.815, 0.05));
  desk.add(box(0.3, 0.04, 0.22, "#2e86c1", -0.38, 0.86, 0.04));
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 16), new THREE.MeshStandardMaterial({ color: "#3d8fd1", roughness: 0.5 }));
  globe.position.set(0.45, 1.0, 0);
  globe.castShadow = true;
  desk.add(globe, box(0.03, 0.12, 0.03, "#555", 0.45, 0.85, 0));
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.1, 16), new THREE.MeshStandardMaterial({ color: "#f5b041" }));
  mug.position.set(0.1, 0.84, 0.15);
  desk.add(mug);
  desk.position.set(3.05, 0, -1.6);
  desk.rotation.y = -0.35;
  scene.add(desk);

  // Plants
  const plant = (x: number, z: number, s: number) => {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * s, 0.15 * s, 0.4 * s, 20), new THREE.MeshStandardMaterial({ color: "#d35400", roughness: 0.9 }));
    pot.position.y = 0.2 * s;
    pot.castShadow = true;
    g.add(pot);
    const leaf = new THREE.MeshStandardMaterial({ color: "#2e8b57", roughness: 0.8 });
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry((0.16 + (i % 3) * 0.04) * s, 14, 10), leaf);
      const a = (i / 7) * Math.PI * 2;
      b.position.set(Math.cos(a) * 0.14 * s, (0.55 + (i % 2) * 0.2 + (i === 6 ? 0.25 : 0)) * s, Math.sin(a) * 0.14 * s);
      b.castShadow = true;
      g.add(b);
    }
    g.position.set(x, 0, z);
    scene.add(g);
  };
  plant(4.0, -2.55, 1.2);

  // Bookshelf on the right wall
  const shelf = new THREE.Group();
  shelf.add(box(0.35, 1.6, 1.4, "#7d5a3c", 0, 0.8, 0));
  const colors = ["#c0392b", "#27ae60", "#2980b9", "#f39c12", "#8e44ad", "#16a085"];
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 9; i++) {
      const h = 0.26 + ((i * 7 + row) % 4) * 0.03;
      shelf.add(box(0.22, h, 0.1, colors[(i + row) % colors.length], -0.1, 0.25 + row * 0.5 + h / 2, -0.55 + i * 0.13, { shadow: false }));
    }
  }
  shelf.position.set(W / 2 - 0.2, 0, -0.6);
  scene.add(shelf);

  // Posters on the back wall
  const poster = (x: number, y: number, draw: (c: CanvasRenderingContext2D) => void) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.82), new THREE.MeshStandardMaterial({ map: canvasTexture(186, 246, draw), roughness: 0.9 }));
    m.position.set(x, y, backZ + 0.02);
    scene.add(m);
  };
  poster(2.25, 2.05, (c) => {
    c.fillStyle = "#fef9e7";
    c.fillRect(0, 0, 186, 246);
    c.fillStyle = "#f1c40f";
    c.beginPath();
    c.arc(93, 80, 42, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#f39c12";
    c.lineWidth = 5;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.beginPath();
      c.moveTo(93 + Math.cos(a) * 52, 80 + Math.sin(a) * 52);
      c.lineTo(93 + Math.cos(a) * 66, 80 + Math.sin(a) * 66);
      c.stroke();
    }
    c.fillStyle = "#27ae60";
    c.beginPath();
    c.ellipse(93, 190, 50, 24, -0.4, 0, Math.PI * 2);
    c.fill();
  });
  poster(3.25, 2.05, (c) => {
    c.fillStyle = "#eaf2f8";
    c.fillRect(0, 0, 186, 246);
    c.strokeStyle = "#2471a3";
    c.lineWidth = 4;
    c.beginPath();
    c.arc(93, 110, 18, 0, Math.PI * 2);
    c.stroke();
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.ellipse(93, 110, 70, 26, (i * Math.PI) / 3, 0, Math.PI * 2);
      c.stroke();
    }
    c.fillStyle = "#2471a3";
    c.fillRect(30, 200, 126, 8);
    c.fillRect(50, 218, 86, 6);
  });

  // Wall clock (redrawn every second)
  const clockCanvas = document.createElement("canvas");
  clockCanvas.width = clockCanvas.height = 256;
  const clockTex = new THREE.CanvasTexture(clockCanvas);
  clockTex.colorSpace = THREE.SRGBColorSpace;
  const clockMesh = new THREE.Mesh(new THREE.CircleGeometry(0.24, 40), new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.6 }));
  clockMesh.position.set(-2.95, 2.95, backZ + 0.03);
  scene.add(clockMesh);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.025, 10, 40), new THREE.MeshStandardMaterial({ color: "#34495e" }));
  rim.position.copy(clockMesh.position);
  scene.add(rim);
  const tickClock = () => {
    const c = clockCanvas.getContext("2d")!;
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 256, 256);
    c.translate(128, 128);
    c.fillStyle = "#2c3e50";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.fillRect(Math.cos(a) * 100 - 4, Math.sin(a) * 100 - 4, 8, 8);
    }
    const d = new Date();
    const hand = (angle: number, len: number, w: number, color: string) => {
      c.save();
      c.rotate(angle);
      c.fillStyle = color;
      c.fillRect(-w / 2, -len, w, len + 12);
      c.restore();
    };
    hand(((d.getHours() % 12) + d.getMinutes() / 60) * (Math.PI / 6), 55, 9, "#2c3e50");
    hand((d.getMinutes() + d.getSeconds() / 60) * (Math.PI / 30), 82, 6, "#2c3e50");
    hand(d.getSeconds() * (Math.PI / 30), 90, 2, "#e74c3c");
    c.setTransform(1, 0, 0, 1, 0, 0);
    clockTex.needsUpdate = true;
  };
  tickClock();

  // Ceiling lights
  for (const x of [-2, 2]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.3), new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: new THREE.Color("#fff6dc"), emissiveIntensity: 1.2 }));
    lamp.position.set(x, H - 0.03, -0.8);
    scene.add(lamp);
  }

  // Front row of student desks (seen from the back of the class)
  for (const x of [-2.5, 2.8]) {
    const g = new THREE.Group();
    g.add(box(1.2, 0.05, 0.55, "#c49a6c", 0, 0.72, 0, { rough: 0.6 }));
    g.add(box(1.1, 0.35, 0.03, "#7f8c8d", 0, 0.52, 0.26));
    for (const sx of [-0.55, 0.55]) g.add(box(0.04, 0.7, 0.04, "#7f8c8d", sx, 0.35, 0));
    g.position.set(x, 0, 1.6);
    scene.add(g);
  }

  return { tickClock };
}

// ------------------------------------------------------------------ board

function wrap(c: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (c.measureText(next).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

const SANS = `"Inter", "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
const CHALK = `"Chalkboard SE", "Segoe Print", "Comic Sans MS", "Bradley Hand", cursive, ${SANS}`;

function drawBoard(cv: HTMLCanvasElement, b: BoardInput) {
  const c = cv.getContext("2d")!;
  const W = cv.width;
  const H = cv.height;
  c.textBaseline = "top";

  if (b.derived) {
    // Chalkboard: green slate with chalk dust.
    c.fillStyle = "#2f5444";
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = `rgba(255,255,255,${Math.random() * 0.035})`;
      c.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 30, 1 + Math.random() * 2);
    }
    const g = c.createRadialGradient(W / 2, H / 2, 200, W / 2, H / 2, W * 0.7);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.25)");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    const chalk = "rgba(250,250,240,0.93)";
    c.fillStyle = "rgba(250,250,240,0.55)";
    c.font = `34px ${CHALK}`;
    c.fillText(b.chalkLabel, 70, 40);
    if (!b.slide) return;
    c.fillStyle = chalk;
    c.font = `bold 76px ${CHALK}`;
    let y = 110;
    for (const l of wrap(c, b.slide.title, W - 140).slice(0, 2)) {
      c.fillText(l, 70, y);
      y += 92;
    }
    c.strokeStyle = "rgba(250,250,240,0.75)";
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(70, y + 6);
    c.bezierCurveTo(400, y + 14, 800, y - 2, Math.min(W - 70, 1100), y + 8);
    c.stroke();
    y += 44;
    c.font = `54px ${CHALK}`;
    b.slide.bullets.forEach((bullet, i) => {
      const lines = wrap(c, bullet, W - 220).slice(0, 2);
      const hi = b.highlight === i;
      if (hi) {
        c.strokeStyle = "rgba(255,226,120,0.9)";
        c.lineWidth = 5;
        c.strokeRect(84, y - 10, W - 160, lines.length * 66 + 20);
      }
      c.fillStyle = hi ? "#ffe680" : chalk;
      c.fillText("•", 100, y);
      lines.forEach((l, k) => c.fillText(l, 150, y + k * 66));
      y += lines.length * 66 + 30;
    });
    return;
  }

  // Slide: a light presentation slide on a whiteboard.
  c.fillStyle = "#fbfbf8";
  c.fillRect(0, 0, W, H);
  if (!b.slide) {
    c.fillStyle = "#94a3b8";
    c.font = `48px ${SANS}`;
    c.fillText(b.placeholder, 80, H / 2 - 24);
    return;
  }
  if (b.slide.isTitleSlide) {
    const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#1f4e3d");
    g.addColorStop(1, "#2f7a5b");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#ffffff";
    c.font = `bold 120px ${SANS}`;
    let y = 240;
    for (const l of wrap(c, b.slide.title, W - 200).slice(0, 3)) {
      c.fillText(l, 100, y);
      y += 140;
    }
    c.fillStyle = "rgba(255,255,255,0.8)";
    c.font = `56px ${SANS}`;
    for (const bl of b.slide.bullets.slice(0, 3)) {
      c.fillText(bl, 100, y + 20);
      y += 74;
    }
    return;
  }
  c.fillStyle = "#1f4e3d";
  c.fillRect(0, 0, W, 170);
  c.fillStyle = "#ffffff";
  c.font = `bold 70px ${SANS}`;
  const titleLines = wrap(c, b.slide.title, W - 300).slice(0, 2);
  titleLines.forEach((l, i) => c.fillText(l, 70, (titleLines.length === 1 ? 52 : 18) + i * 72));
  c.font = `32px ${SANS}`;
  c.fillStyle = "rgba(255,255,255,0.75)";
  const num = `${b.index + 1} / ${b.total}`;
  c.fillText(num, W - 70 - c.measureText(num).width, 68);
  let y = 215;
  c.font = `56px ${SANS}`;
  b.slide.bullets.forEach((bullet, i) => {
    const lines = wrap(c, bullet, W - 220).slice(0, 3);
    const hi = b.highlight === i;
    const h = lines.length * 68;
    if (hi) {
      c.fillStyle = "#fff3c4";
      c.fillRect(60, y - 14, W - 120, h + 28);
    }
    c.fillStyle = "#2f7a5b";
    c.beginPath();
    c.arc(100, y + 24, 9, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#1e293b";
    lines.forEach((l, k) => c.fillText(l, 135, y + k * 68));
    y += h + 34;
  });
}
