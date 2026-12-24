"use client";
// Pro plan: the AI teacher teaches in a 3D classroom at the board. The board shows the current
// slide, or a chalkboard with the topic when no presentation was given; new slides appear on it line
// by line (written in chalk on the chalkboard) and the bullet being discussed is marked. The teacher
// (a VRM model) walks to the board and points at that bullet with a telescopic pointer, presents each
// new slide, gestures while she talks, thinks with a hand at her chin while preparing an answer,
// waves when she arrives or is tapped, looks around and at the board while waiting, leans in to
// listen, blinks and moves her lips with the speech. One fixed camera: no viewpoints, first-person
// mode or VR.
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
const BOARD_PX = { w: 1600, h: 900 };
/** Where she stands facing the class, and the line in front of the board where she points from. */
const HOME = TEACHER;
const SPOT_Z = -1.95;
const SPOT_X = { min: -0.4, max: 1.6, gap: 0.75 }; // she stands this far to the right of the point
const WALK_SPEED = 0.9; // m/s
/** Seconds the teacher presents a new slide (turned toward it) before facing the class again. */
const PRESENT_S = 1.8;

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
  const text = n.texts[n.seg] ?? "";
  const { sentence, offset } = sentenceAt(text, n.char);

  const board: BoardInput = {
    slide: s.deck.slides[s.slideIndex],
    derived: !!s.deck.derived,
    highlight,
    index: s.slideIndex,
    total: s.deck.slides.length,
    placeholder: t.noPresentation,
    chalkLabel: t.chalkboardMode,
  };
  // The board content (without the highlight, which animates on its own).
  const slideKey = JSON.stringify([board.slide?.title, board.slide?.bullets, board.derived, board.index, board.total, t.noPresentation]);

  // Live values read by the render loop.
  const live = useRef({ speaking, highlight, board, slideKey, beat: "", answering: false, listening: false, tag: n.tag as string | null });
  live.current.speaking = speaking;
  live.current.highlight = speaking ? highlight : null;
  live.current.board = board;
  live.current.slideKey = slideKey;
  live.current.beat = speaking ? `${n.tag}|${n.seg}|${offset}` : "";
  live.current.answering = s.answering;
  live.current.listening = s.listening.active;
  live.current.tag = n.tag;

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
    const place = (x: number) => {
      camera.position.set(x, CAM.y, CAM.z);
      // Level with her: any higher and her shoes touch the frame's bottom edge, as if she floated.
      camera.lookAt(x, CAM.y, -3);
    };
    place(0.5);

    const room = buildRoom(scene);
    const boardCanvas = document.createElement("canvas");
    boardCanvas.width = BOARD_PX.w;
    boardCanvas.height = BOARD_PX.h;
    const boardTex = new THREE.CanvasTexture(boardCanvas);
    boardTex.colorSpace = THREE.SRGBColorSpace;
    boardTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.h), new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.85, emissive: new THREE.Color("#ffffff"), emissiveMap: boardTex, emissiveIntensity: 0.22 }));
    boardMesh.position.set(BOARD.x, BOARD.y, BOARD.z + 0.03);
    scene.add(boardMesh);

    // Pointer dot where the teacher points on the board.
    const dot = new THREE.Group();
    const dotCore = new THREE.Mesh(new THREE.CircleGeometry(0.03, 24), new THREE.MeshBasicMaterial({ color: "#ff3b3b", transparent: true, depthWrite: false }));
    const dotGlow = new THREE.Mesh(new THREE.CircleGeometry(0.085, 32), new THREE.MeshBasicMaterial({ color: "#ff6b6b", transparent: true, opacity: 0.25, depthWrite: false }));
    dot.add(dotGlow, dotCore);
    dot.visible = false;
    scene.add(dot);

    // Board animation state: when the slide and the highlighted bullet last changed.
    let drawnSlide = "";
    let slideAt = -10;
    let lastHi: number | null = null;
    let hiAt = -10;
    let layout: BoardLayout = { bullets: [], title: null };
    const redrawBoard = (time: number) => {
      const L = live.current;
      if (drawnSlide !== L.slideKey) {
        drawnSlide = L.slideKey;
        slideAt = time;
        lastHi = null;
        el.dataset.board = L.board.derived ? "chalkboard" : L.board.slide ? "slide" : "empty";
        el.dataset.boardTitle = L.board.slide?.title ?? "";
      }
      if (L.highlight !== lastHi) {
        lastHi = L.highlight;
        hiAt = time;
      }
      const reveal = time - slideAt;
      const hi = time - hiAt;
      const count = L.board.slide?.bullets.length ?? 0;
      const animating = reveal < revealDuration(count, L.board.derived) + 0.1 || hi < HIGHLIGHT_S + 0.1;
      if (!animating && boardCanvas.dataset.drawn === `${drawnSlide}|${lastHi}`) return;
      boardCanvas.dataset.drawn = `${drawnSlide}|${lastHi}`;
      layout = drawBoard(boardCanvas, { ...L.board, highlight: lastHi }, { reveal, hi });
      boardTex.needsUpdate = true;
    };

    const lookTarget = new THREE.Object3D();
    scene.add(lookTarget);

    // Teacher: parsed once per window and reused when the classroom is opened again.
    let vrm: VRM | null = null;
    let hipsY = 0;
    // VRM 0.x models are built facing the other way: rotateVRM0 turns them around when loaded, but
    // the yaw set every frame replaces that turn, and their bones' angles come out mirrored (an
    // arm lowered for VRM 1.0 goes up). So for them: half a turn more, and x/z angles mirrored.
    let mirror = 1;
    let stick: THREE.Group | null = null;
    const footShadows = makeFootShadows();
    const stopProgress = onTeacherModelProgress((p) => {
      if (!vrm && !disposed) setLoaded(Math.min(0.95, p * 0.95));
    });
    loadTeacher().then(
      async (t) => {
        if (disposed) return;
        if (t.vrm.lookAt) t.vrm.lookAt.target = lookTarget;
        t.vrm.scene.position.set(HOME.x, 0, HOME.z);
        stick = makePointer(t.vrm);
        // Compile her shaders before she appears, so the first frames don't stall.
        await renderer.compileAsync(t.vrm.scene, camera, scene).catch(() => {});
        if (disposed) return;
        scene.add(t.vrm.scene);
        scene.add(footShadows.group);
        vrm = t.vrm;
        hipsY = t.hipsY;
        mirror = t.vrm.meta.metaVersion === "0" ? -1 : 1;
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

    // Tapping the teacher makes her wave and smile.
    let poked = -10;
    const ray = new THREE.Raycaster();
    const onTap = (e: PointerEvent) => {
      if (!vrm) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      if (ray.intersectObject(vrm.scene, true).length) poked = timer.getElapsed();
    };
    const onHover = (e: PointerEvent) => {
      if (!vrm) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      renderer.domElement.style.cursor = ray.intersectObject(vrm.scene, true).length ? "pointer" : "";
    };
    renderer.domElement.addEventListener("pointerdown", onTap);
    renderer.domElement.addEventListener("pointermove", onHover);

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // The vertical field of view is fixed, so the teacher keeps her size (nearly the frame's
      // height). On narrower panels the camera slides toward her and the board is cropped instead.
      camera.fov = CAM.fov;
      place(THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(camera.aspect, 1.1, 1.7, 1.05, 0.35), 0.35, 1.05));
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    // Animation state
    const timer = new THREE.Timer();
    let nextBlink = 1.5;
    let blinkT = -1;
    let point = 0; // 0..1, arm aimed at the board
    let talk = 0;
    let walk = 0; // 0..1, how much the legs are walking
    let phase = 0; // walk cycle
    let yaw = Math.atan2(camera.position.x - HOME.x, camera.position.z - HOME.z);
    lookTarget.position.copy(camera.position);
    const pos = new THREE.Vector2(HOME.x, HOME.z);
    const vel = new THREE.Vector2();
    const pose = clonePose(GESTURES.rest);
    let beat = "";
    let gesture: GestureName = "rest";
    let gestureAt = 0;
    let gestureIdx = 0;
    let nod = 0;
    // Idle behaviour: small things she does on her own while nobody is talking.
    let idle: GestureName | "look" | null = null;
    let idleUntil = 0;
    let nextIdle = 6;
    let greeted = false;
    let lastClock = -1;
    let raf = 0;
    const aim = new THREE.Vector3(BOARD.x, BOARD.y, BOARD.z + 0.04);
    const aimGoal = new THREE.Vector3();
    const tmpV = new THREE.Vector3();
    const tmpQ = new THREE.Quaternion();
    const ikQ = new THREE.Quaternion();

    let lastFrame = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Skip frames beyond the target rate, and draw nothing while the page is hidden.
      if (document.hidden || now - lastFrame < frameMs - 2) return;
      lastFrame = now;
      timer.update();
      const dt = Math.min(0.05, timer.getDelta());
      const time = timer.getElapsed();
      redrawBoard(time);
      const sec = Math.floor(Date.now() / 1000);
      if (sec !== lastClock) {
        lastClock = sec;
        room.tickClock();
      }

      if (vrm) {
        const h = vrm.humanoid;
        const L = live.current;
        const bone = (name: Parameters<typeof h.getNormalizedBoneNode>[0]) => h.getNormalizedBoneNode(name);
        const sinceSlide = time - slideAt;
        const sinceHi = time - hiAt;

        // 1. Where on the board to point: the highlighted bullet, else the title after a slide change.
        const rect = L.highlight !== null ? layout.bullets[L.highlight] : sinceSlide < PRESENT_S ? layout.title : null;
        if (rect) {
          boardPoint(rect, aimGoal);
          aim.lerp(aimGoal, Math.min(1, dt * 6));
        }
        const wantBoard = L.highlight !== null && !!rect;

        // 2. Walk to the board while a bullet is discussed, back to the class otherwise.
        const goal = wantBoard ? { x: THREE.MathUtils.clamp(aimGoal.x + SPOT_X.gap, SPOT_X.min, SPOT_X.max), z: SPOT_Z } : HOME;
        tmpV.set(goal.x - pos.x, 0, goal.z - pos.y);
        const dist = tmpV.length();
        const speed = Math.min(WALK_SPEED, dist * 2.2);
        const desired = dist > 0.01 ? new THREE.Vector2(tmpV.x / dist, tmpV.z / dist).multiplyScalar(speed) : new THREE.Vector2();
        vel.lerp(desired, Math.min(1, dt * 5));
        pos.addScaledVector(vel, dt);
        const moving = vel.length();
        walk += ((moving > 0.12 ? 1 : 0) - walk) * Math.min(1, dt * 6);
        phase += dt * moving * 6.5;
        vrm.scene.position.set(pos.x, 0, pos.y);

        // 3. Facing: the way it walks, toward the board while pointing, else the class.
        const atBoard = wantBoard && dist < 0.25;
        point += ((atBoard ? 1 : 0) - point) * Math.min(1, dt * 4);
        const classYaw = Math.atan2(camera.position.x - pos.x, camera.position.z - pos.y);
        const boardYaw = Math.atan2(aim.x - pos.x, aim.z - pos.y);
        const presenting = !wantBoard && sinceSlide < PRESENT_S && !!layout.title;
        const glance = presenting || idle === "look";
        let goalYaw = THREE.MathUtils.lerp(classYaw, boardYaw, point * 0.55 + (glance ? 0.25 : 0));
        if (moving > 0.12) goalYaw = Math.atan2(vel.x, vel.y);
        yaw += angleDelta(yaw, goalYaw) * Math.min(1, dt * 5);
        vrm.scene.rotation.y = yaw + (mirror < 0 ? Math.PI : 0) + Math.sin(time * 0.4) * 0.03 * (1 - walk);

        // 4. Gestures while talking: a new one with each sentence, held while it is spoken.
        talk += ((L.speaking ? 1 : 0) - talk) * Math.min(1, dt * 4);
        if (L.beat !== beat) {
          if (L.beat) {
            gestureIdx = (gestureIdx + 1 + (hash(L.beat) % 2)) % TALK_GESTURES.length;
            nod = 1;
          }
          beat = L.beat;
          gestureAt = time;
        }
        // Idle: greet once when she appears, then now and then look at the board, clasp her hands or
        // look around the class.
        const quiet = !L.speaking && !L.answering && !L.listening && !wantBoard && walk < 0.3 && !presenting;
        if (!greeted) {
          greeted = true;
          idle = "wave";
          idleUntil = time + 2.4;
        }
        if (time - poked < 0.05) {
          idle = "wave";
          idleUntil = time + 2.2;
        }
        if (idle && time > idleUntil) {
          idle = null;
          nextIdle = time + 5 + Math.random() * 5;
        }
        if (!quiet && idle !== "wave") idle = null;
        if (quiet && !idle && time > nextIdle) {
          idle = IDLE_ACTIONS[Math.floor(Math.random() * IDLE_ACTIONS.length)];
          idleUntil = time + (idle === "look" ? 2.6 : 3.5);
        }
        let want: GestureName;
        if (idle === "wave" && walk < 0.3) want = "wave";
        else if (walk > 0.3) want = "rest";
        else if (point > 0.05) want = "point";
        else if (presenting) want = "present";
        else if (L.answering && !L.speaking) want = "think";
        else if (L.speaking) want = L.tag === "answer" && time - gestureAt < 2 ? "open" : TALK_GESTURES[gestureIdx];
        else if (L.listening) want = "listen";
        else if (idle === "clasp") want = "clasp";
        else if (idle === "look") want = "present";
        else want = "rest";
        if (want !== gesture) gesture = want;
        const target = GESTURES[gesture];
        blendPose(pose, target, Math.min(1, dt * (gesture === "point" ? 7 : 4.5)));
        nod = Math.max(0, nod - dt * 2.2);

        // 5. Apply the pose (with a little life on top).
        const breathe = Math.sin(time * 1.6);
        const beatWave = Math.sin(time * 4.2) * talk * (1 - point) * (1 - walk);
        const setRot = (name: Parameters<typeof h.getNormalizedBoneNode>[0], r: V3, add: V3 = [0, 0, 0]) => {
          const b = bone(name);
          if (b) b.rotation.set(mirror * (r[0] + add[0]), r[1] + add[1], mirror * (r[2] + add[2]));
        };
        const swing = Math.sin(phase) * walk;
        setRot("spine", pose.spine, [breathe * 0.015, 0, 0]);
        setRot("chest", [0, 0, 0], [0, -swing * 0.06, Math.sin(time * 0.7) * 0.015 * talk]);
        setRot("neck", [0, 0, 0]);
        // Head: nods at the start of a sentence, turns toward the board when presenting or pointing.
        const headTurn = point * 0.35 + (presenting || idle === "look" ? 0.25 : 0);
        setRot("head", pose.head, [0.03 + Math.sin(time * 2.1) * 0.03 * talk + Math.sin(nod * Math.PI) * 0.12, headTurn * Math.sign(angleDelta(classYaw, boardYaw)), Math.sin(time * 0.9) * 0.03]);
        setRot("leftUpperArm", pose.lU, [swing * 0.35, 0, breathe * 0.02 + beatWave * 0.04]);
        setRot("leftLowerArm", pose.lL, [0, beatWave * 0.12, 0]);
        setRot("rightUpperArm", pose.rU, [-swing * 0.35, 0, -breathe * 0.02 - beatWave * 0.04]);
        setRot("rightLowerArm", pose.rL, [0, -beatWave * 0.12, gesture === "wave" ? Math.sin(time * 9) * 0.35 * Math.min(1, (idleUntil - time) * 2) : 0]);
        setRot("leftHand", pose.lH);
        setRot("rightHand", pose.rH);
        // Legs: a walk cycle, else a slow shift of weight.
        const sway = Math.sin(time * 0.5) * (1 - walk);
        setRot("leftUpperLeg", [-Math.sin(phase) * 0.45 * walk, 0, 0.02 + sway * 0.02]);
        setRot("rightUpperLeg", [Math.sin(phase) * 0.45 * walk, 0, -0.02 + sway * 0.02]);
        setRot("leftLowerLeg", [Math.max(0, Math.sin(phase - 1.2)) * 0.7 * walk, 0, 0]);
        setRot("rightLowerLeg", [Math.max(0, Math.sin(phase + Math.PI - 1.2)) * 0.7 * walk, 0, 0]);
        const hips = bone("hips");
        if (hips) {
          hips.position.y = hipsY + breathe * 0.003 - Math.abs(Math.cos(phase)) * 0.025 * walk;
          hips.position.x = mirror * sway * 0.015;
          hips.rotation.set(0, swing * 0.08, mirror * sway * 0.02);
        }

        // 6. Aim the right arm at the board (and tap it when a new bullet comes up).
        const rUpper = bone("rightUpperArm");
        const rLower = bone("rightLowerArm");
        const rHand = bone("rightHand");
        if (rUpper && rLower && rHand && point > 0.001) {
          // Aim the upper arm, then the forearm, so the pointer's line ends on the board point.
          const tap = sinceHi < 0.45 ? Math.sin((sinceHi / 0.45) * Math.PI) : 0;
          const aimBone = (b: THREE.Object3D, child: THREE.Object3D, weight: number) => {
            vrm!.scene.updateMatrixWorld(true);
            b.getWorldPosition(tmpV);
            const dir = aim.clone().sub(tmpV);
            dir.y -= tap * 0.12;
            dir.normalize().applyQuaternion(b.parent!.getWorldQuaternion(tmpQ).invert());
            ikQ.setFromUnitVectors(child.position.clone().normalize(), dir);
            b.quaternion.slerp(ikQ, weight);
          };
          aimBone(rUpper, rLower, point);
          aimBone(rLower, rHand, point);
        }
        if (stick) stick.scale.set(1, 0.05 + point * 0.95, 1);
        dot.visible = point > 0.2;
        if (dot.visible) {
          dot.position.set(aim.x, aim.y, BOARD.z + 0.045);
          (dotCore.material as THREE.MeshBasicMaterial).opacity = point;
          (dotGlow.material as THREE.MeshBasicMaterial).opacity = point * (0.2 + 0.12 * Math.sin(time * 6));
          dotGlow.scale.setScalar(1 + 0.15 * Math.sin(time * 6));
        }

        // Eyes follow the board point while pointing, the class otherwise.
        lookTarget.position.lerpVectors(camera.position, aim, Math.min(1, point + (presenting || idle === "look" ? 0.6 : 0)));
        // While idle her eyes wander slowly over the class.
        if (!L.speaking && point < 0.1) lookTarget.position.x += Math.sin(time * 0.35) * 1.6 * (1 - walk);

        // 7. Face: blink, lip sync, a relaxed smile while quiet, a happy face when greeting.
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
          em.setValue("happy", gesture === "wave" ? 0.7 * (1 - v.open) : gesture === "open" || gesture === "present" ? 0.25 * (1 - v.open) : 0);
          el.dataset.mouth = v.open.toFixed(2);
        }
        el.dataset.gesture = gesture;
        el.dataset.walking = walk > 0.5 ? "true" : "false";
        vrm.update(dt);
        footShadows.update(vrm);
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      stopProgress();
      renderer.domElement.removeEventListener("pointerdown", onTap);
      renderer.domElement.removeEventListener("pointermove", onHover);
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

// ------------------------------------------------------------------ teacher motion

type V3 = [number, number, number];
interface Pose {
  lU: V3;
  lL: V3;
  rU: V3;
  rL: V3;
  lH: V3;
  rH: V3;
  head: V3;
  spine: V3;
}
const pose = (p: Partial<Pose>): Pose => ({ lU: [0, 0, -1.22], lL: [0, 0, 0], rU: [0, 0, 1.22], rL: [0, 0, 0], lH: [0, 0, 0], rH: [0, 0, 0], head: [0, 0, 0], spine: [0, 0, 0], ...p });

// Arm angles for the normalized VRM rig (T-pose, facing +Z): upper arm z lowers the arm,
// x swings it forward (negative) or back; lower arm y bends the elbow.
const GESTURES = {
  rest: pose({ lU: [0, 0, -1.22], rU: [0, 0, 1.22], lL: [0, -0.15, 0], rL: [0, 0.15, 0] }),
  // Both forearms forward, palms open: explaining.
  explain: pose({ lU: [-0.35, 0, -1.15], lL: [0, -1.15, 0], rU: [-0.35, 0, 1.15], rL: [0, 1.15, 0], lH: [-0.5, 0, 0], rH: [-0.5, 0, 0] }),
  // Arms open to the class.
  open: pose({ lU: [-0.3, 0, -0.8], lL: [0, -0.55, 0], rU: [-0.3, 0, 0.8], rL: [0, 0.55, 0], lH: [-0.6, 0, 0], rH: [-0.6, 0, 0], spine: [-0.03, 0, 0] }),
  // Right hand up for emphasis.
  emphasis: pose({ lU: [-0.1, 0, -1.2], lL: [0, -0.3, 0], rU: [-0.45, 0, 1.0], rL: [0, 1.45, 0], rH: [-0.3, 0, 0], head: [0.04, 0, 0] }),
  // Left hand counts / weighs a point.
  weigh: pose({ lU: [-0.45, 0, -1.0], lL: [0, -1.4, 0], lH: [-0.4, 0, 0], rU: [-0.1, 0, 1.2], rL: [0, 0.35, 0], head: [0, 0, 0.06] }),
  // Hand at the chin: thinking about a question.
  think: pose({ lU: [-0.35, 0, -1.2], lL: [0, -1.6, 0], rU: [-0.55, 0, 1.15], rL: [0, 2.3, 0], rH: [0, 0, 0.3], head: [0.08, 0, -0.08] }),
  // Open palm toward the board after a slide change.
  present: pose({ lU: [-0.2, 0, -1.15], lL: [0, -0.5, 0], rU: [-0.6, 0, 0.55], rL: [0, 0.35, 0], rH: [-0.4, 0, 0] }),
  // Waving to the class (the forearm swings in code).
  wave: pose({ lU: [0, 0, -1.2], lL: [0, -0.2, 0], rU: [0, 0, 0.15], rL: [0, 0, -1.5], head: [0, 0, -0.08] }),
  // Hands together in front, waiting.
  clasp: pose({ lU: [-0.2, 0.25, -1.25], lL: [0, -1.25, 0], rU: [-0.2, -0.25, 1.25], rL: [0, 1.25, 0] }),
  // Leaning in with her head tilted: listening to a student.
  listen: pose({ lU: [-0.2, 0.25, -1.25], lL: [0, -1.25, 0], rU: [-0.2, -0.25, 1.25], rL: [0, 1.25, 0], head: [0.06, 0, 0.14], spine: [0.06, 0, 0] }),
  // Right arm is aimed by code; left hand rests.
  point: pose({ lU: [-0.15, 0, -1.2], lL: [0, -0.8, 0], rU: [0, 0, 0.3], rL: [0, 0.08, 0] }),
};
type GestureName = keyof typeof GESTURES;
const IDLE_ACTIONS = ["clasp", "look", "clasp", "look"] as const;
const TALK_GESTURES: GestureName[] = ["explain", "emphasis", "rest", "weigh", "explain", "open"];

function clonePose(p: Pose): Pose {
  return JSON.parse(JSON.stringify(p)) as Pose;
}

function blendPose(cur: Pose, target: Pose, k: number) {
  for (const key of Object.keys(cur) as (keyof Pose)[]) for (let i = 0; i < 3; i++) cur[key][i] += (target[key][i] - cur[key][i]) * k;
}

/** Shortest signed angle from a to b. */
function angleDelta(a: number, b: number) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** A board point (world space) just after the end of a bullet's or the title's text. */
function boardPoint(r: Rect, out: THREE.Vector3) {
  const u = (r.x + r.w + 24) / BOARD_PX.w;
  const v = (r.y + r.h / 2) / BOARD_PX.h;
  return out.set(BOARD.x - BOARD.w / 2 + u * BOARD.w, BOARD.y + BOARD.h / 2 - v * BOARD.h, BOARD.z + 0.04);
}

/** A telescopic pointer in the teacher's right hand; it extends while she points. */
function makePointer(v: VRM) {
  const hand = v.humanoid.getNormalizedBoneNode("rightHand");
  if (!hand) return null;
  const existing = hand.getObjectByName("teacher-pointer");
  if (existing) return existing as THREE.Group;
  const dir = hand.position.clone().normalize(); // forearm direction in the T-pose
  const group = new THREE.Group();
  group.name = "teacher-pointer";
  const len = 0.85;
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, len, 10), new THREE.MeshStandardMaterial({ color: "#c9ced6", metalness: 0.8, roughness: 0.3 }));
  rod.position.y = len / 2;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.013, 12, 8), new THREE.MeshStandardMaterial({ color: "#ff4d4d", emissive: "#ff2020", emissiveIntensity: 0.6 }));
  tip.position.y = len;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 10), new THREE.MeshStandardMaterial({ color: "#2b2f36", roughness: 0.6 }));
  grip.position.y = 0.02;
  group.add(rod, tip, grip);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  group.position.copy(dir).multiplyScalar(0.07);
  group.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).castShadow = true) : null));
  hand.add(group);
  return group;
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

/**
 * Soft dark patches on the floor under her shoes. The sun's shadow falls behind her, and is off
 * without a GPU, so without these she seems to float.
 */
function makeFootShadows() {
  const tex = canvasTexture(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(38,20,8,0.85)");
    grad.addColorStop(0.45, "rgba(38,20,8,0.5)");
    grad.addColorStop(1, "rgba(38,20,8,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const patch = (w: number, d: number, y: number) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.scale.set(w, 1, d);
    m.position.y = y;
    m.renderOrder = -1; // on the floor, so before her own see-through parts
    group.add(m);
    return m;
  };
  const body = patch(0.95, 0.7, 0.003);
  body.material.opacity = 0.45;
  const feet = (["left", "right"] as const).map((side) => ({ side, mesh: patch(0.2, 0.42, 0.005) }));
  const heel = new THREE.Vector3();
  const toe = new THREE.Vector3();
  let restY = 0;
  const update = (vrm: VRM) => {
    vrm.scene.updateMatrixWorld();
    body.position.x = vrm.scene.position.x;
    body.position.z = vrm.scene.position.z;
    for (const { side, mesh } of feet) {
      const foot = vrm.humanoid.getRawBoneNode(`${side}Foot`);
      mesh.visible = !!foot;
      if (!foot) continue;
      foot.getWorldPosition(heel);
      const toes = vrm.humanoid.getRawBoneNode(`${side}Toes`);
      if (toes) toes.getWorldPosition(toe);
      else toe.copy(heel);
      mesh.position.x = (heel.x + toe.x) / 2;
      mesh.position.z = (heel.z + toe.z) / 2;
      if (toes) mesh.rotation.y = Math.atan2(toe.x - heel.x, toe.z - heel.z);
      // Fades as the foot lifts in a step.
      restY ||= heel.y;
      mesh.material.opacity = THREE.MathUtils.clamp(1 - (heel.y - restY) / 0.15, 0, 1);
    }
  };
  return { group, update };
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

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface BoardLayout {
  title: Rect | null;
  bullets: Rect[];
}
/** Seconds since the slide changed and since the highlighted bullet changed. */
interface BoardAnim {
  reveal: number;
  hi: number;
}
const HIGHLIGHT_S = 0.5;
const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

/** How long a new slide takes to appear on the board: the title first, then each bullet. */
function revealDuration(count: number, chalk: boolean) {
  return chalk ? 0.9 + count * 0.55 : 0.5 + count * 0.22 + 0.35;
}
function bulletStart(i: number, chalk: boolean) {
  return chalk ? 0.9 + i * 0.55 : 0.5 + i * 0.22;
}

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

/** Small seeded random generator, so the chalk dust looks the same on every redraw. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Draws text written left to right: only the first `p` (0..1) of it is visible. */
function writeText(c: CanvasRenderingContext2D, text: string, x: number, y: number, p: number, lineH: number) {
  if (p <= 0) return;
  const w = c.measureText(text).width;
  c.save();
  c.beginPath();
  c.rect(x - 4, y - 10, (w + 8) * Math.min(1, p), lineH + 20);
  c.clip();
  c.fillText(text, x, y);
  c.restore();
}

const SANS = `"Inter", "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
const CHALK = `"Chalkboard SE", "Segoe Print", "Comic Sans MS", "Bradley Hand", cursive, ${SANS}`;

function drawBoard(cv: HTMLCanvasElement, b: BoardInput, anim: BoardAnim): BoardLayout {
  const c = cv.getContext("2d")!;
  const W = cv.width;
  const H = cv.height;
  c.textBaseline = "top";
  c.globalAlpha = 1;
  const layout: BoardLayout = { title: null, bullets: [] };
  const focus = b.highlight !== null;
  const hiP = easeOut(anim.hi / HIGHLIGHT_S);

  if (b.derived) {
    // Chalkboard: green slate with chalk dust; the teacher writes the title and bullets on it.
    c.fillStyle = "#2f5444";
    c.fillRect(0, 0, W, H);
    const rnd = seeded(b.index + 7);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = `rgba(255,255,255,${rnd() * 0.035})`;
      c.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 30, 1 + rnd() * 2);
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
    if (!b.slide) return layout;
    c.fillStyle = chalk;
    c.font = `bold 76px ${CHALK}`;
    let y = 110;
    const titleLines = wrap(c, b.slide.title, W - 140).slice(0, 2);
    const titleP = anim.reveal / 0.8;
    titleLines.forEach((l, i) => writeText(c, l, 70, y + i * 92, titleP * titleLines.length - i, 80));
    layout.title = { x: 70, y, w: Math.min(W - 140, c.measureText(titleLines[0] ?? "").width), h: titleLines.length * 92 };
    y += titleLines.length * 92;
    // Underline, drawn after the title.
    const uP = easeOut((anim.reveal - 0.6) / 0.4);
    if (uP > 0) {
      c.strokeStyle = "rgba(250,250,240,0.75)";
      c.lineWidth = 4;
      c.beginPath();
      const ex = Math.min(W - 70, 1100);
      c.moveTo(70, y + 6);
      c.bezierCurveTo(70 + (400 - 70) * uP, y + 14, 70 + (800 - 70) * uP, y - 2, 70 + (ex - 70) * uP, y + 8);
      c.stroke();
    }
    y += 44;
    c.font = `54px ${CHALK}`;
    b.slide.bullets.forEach((bullet, i) => {
      const lines = wrap(c, bullet, W - 220).slice(0, 2);
      const hi = b.highlight === i;
      const h = lines.length * 66;
      layout.bullets.push({ x: 150, y, w: Math.max(...lines.map((l) => c.measureText(l).width)), h });
      const p = (anim.reveal - bulletStart(i, true)) / 0.55;
      c.globalAlpha = focus && !hi ? 0.6 : 1;
      if (hi) {
        // A chalk ring drawn around the bullet being discussed.
        c.strokeStyle = "rgba(255,226,120,0.9)";
        c.lineWidth = 5;
        const cx = W / 2 + 10;
        const cy = y + h / 2 - 2;
        c.beginPath();
        c.ellipse(cx, cy, (W - 150) / 2, h / 2 + 22, -0.01, -Math.PI * 0.9, -Math.PI * 0.9 + Math.PI * 2.05 * hiP);
        c.stroke();
      }
      c.fillStyle = hi ? "#ffe680" : chalk;
      if (p > 0) c.fillText("•", 100, y);
      lines.forEach((l, k) => writeText(c, l, 150, y + k * 66, p * lines.length - k, 60));
      c.globalAlpha = 1;
      y += h + 30;
    });
    return layout;
  }

  // Slide: a light presentation slide on a whiteboard; the title and bullets slide in one by one.
  c.fillStyle = "#fbfbf8";
  c.fillRect(0, 0, W, H);
  if (!b.slide) {
    c.fillStyle = "#94a3b8";
    c.font = `48px ${SANS}`;
    c.fillText(b.placeholder, 80, H / 2 - 24);
    return layout;
  }
  const tP = easeOut(anim.reveal / 0.5);
  if (b.slide.isTitleSlide) {
    const g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#1f4e3d");
    g.addColorStop(1, "#2f7a5b");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.globalAlpha = tP;
    c.fillStyle = "#ffffff";
    c.font = `bold 120px ${SANS}`;
    let y = 240;
    const lines = wrap(c, b.slide.title, W - 200).slice(0, 3);
    layout.title = { x: 100, y, w: Math.min(W - 200, c.measureText(lines[0] ?? "").width), h: lines.length * 140 };
    for (const l of lines) {
      c.fillText(l, 100 - (1 - tP) * 60, y);
      y += 140;
    }
    c.fillStyle = "rgba(255,255,255,0.8)";
    c.font = `56px ${SANS}`;
    b.slide.bullets.slice(0, 3).forEach((bl, i) => {
      c.globalAlpha = easeOut((anim.reveal - bulletStart(i, false)) / 0.35);
      c.fillText(bl, 100, y + 20);
      y += 74;
    });
    c.globalAlpha = 1;
    return layout;
  }
  c.fillStyle = "#1f4e3d";
  c.fillRect(0, 0, W, 170);
  c.globalAlpha = tP;
  c.fillStyle = "#ffffff";
  c.font = `bold 70px ${SANS}`;
  const titleLines = wrap(c, b.slide.title, W - 300).slice(0, 2);
  titleLines.forEach((l, i) => c.fillText(l, 70 - (1 - tP) * 50, (titleLines.length === 1 ? 52 : 18) + i * 72));
  layout.title = { x: 70, y: 30, w: Math.min(W - 300, c.measureText(titleLines[0] ?? "").width), h: 110 };
  c.font = `32px ${SANS}`;
  c.fillStyle = "rgba(255,255,255,0.75)";
  const num = `${b.index + 1} / ${b.total}`;
  c.fillText(num, W - 70 - c.measureText(num).width, 68);
  c.globalAlpha = 1;
  let y = 215;
  c.font = `56px ${SANS}`;
  b.slide.bullets.forEach((bullet, i) => {
    const lines = wrap(c, bullet, W - 220).slice(0, 3);
    const hi = b.highlight === i;
    const h = lines.length * 68;
    layout.bullets.push({ x: 135, y, w: Math.max(...lines.map((l) => c.measureText(l).width)), h });
    const p = easeOut((anim.reveal - bulletStart(i, false)) / 0.35);
    if (hi) {
      // A marker sweeps across the bullet being discussed.
      c.fillStyle = "#fff3c4";
      c.fillRect(60, y - 14, (W - 120) * hiP, h + 28);
      c.fillStyle = "#f2b705";
      c.fillRect(60, y - 14, 8, h + 28);
    }
    c.globalAlpha = p * (focus && !hi ? 0.45 : 1);
    const dx = (1 - p) * 40;
    c.fillStyle = "#2f7a5b";
    c.beginPath();
    c.arc(100 + dx, y + 24, hi ? 12 : 9, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#1e293b";
    lines.forEach((l, k) => c.fillText(l, 135 + dx, y + k * 68));
    c.globalAlpha = 1;
    y += h + 34;
  });
  return layout;
}
