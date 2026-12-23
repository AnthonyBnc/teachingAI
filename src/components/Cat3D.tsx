"use client";
// The Standard plan's study cat in 3D (public/models/cat.glb). Mascot.tsx decides the pose; this
// plays the model's animations for it (Idle, Typing, Wave) and adds small touches on top: a head
// bob, a tilt while listening, a wobble when dizzy, closed eyes when asleep, and a mouth
// that opens with the speech (the model has no mouth shapes, so a mouth is attached to its head
// bone, under the painted one, and scaled by the lip sync).
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { fetchCatModel } from "@/lib/cat-model";
import type { Pose } from "./Mascot";
import { useLipSync } from "./use-lipsync";

type Clip = "Idle" | "Typing" | "Wave";

/** Animation and speed for each pose. */
const POSE_CLIP: Record<Pose, { clip: Clip; speed: number }> = {
  idle: { clip: "Idle", speed: 1 },
  talk: { clip: "Idle", speed: 1 },
  greet: { clip: "Wave", speed: 1 },
  "idle-work": { clip: "Typing", speed: 1 },
  "idle-read": { clip: "Idle", speed: 0.8 },
  listen: { clip: "Idle", speed: 0.9 },
  think: { clip: "Typing", speed: 1.25 },
  happy: { clip: "Wave", speed: 1.2 },
  laugh: { clip: "Wave", speed: 1.5 },
  dash: { clip: "Wave", speed: 1.8 },
  dizzy: { clip: "Idle", speed: 1 },
  sleep: { clip: "Idle", speed: 0.35 },
};

let parsed: Promise<GLTF> | null = null;

/** The model, parsed once per window; each cat on screen uses its own clone. */
function loadCat(): Promise<GLTF> {
  parsed ??= fetchCatModel()
    .then((bytes) => new GLTFLoader().parseAsync(bytes, "/models/"))
    .then((gltf) => {
      softenWave(gltf);
      return gltf;
    })
    .catch((e) => {
      parsed = null;
      throw e;
    });
  return parsed;
}

/**
 * The model's Wave bends the right elbow about 90 degrees with a twist, which the round arm can't
 * take: it creases on the inside and bulges at the joint. This keeps less than half of that bend
 * and lifts the upper arm (up and out, beside the head) so the paw still ends up high, keeping the
 * paw's back-and-forth swing as it was. The fix fades in as the arm rises, so raising and lowering
 * the arm look as before.
 */
const ELBOW_KEEP = 0.45;
const LIFT_UP = -55 * THREE.MathUtils.DEG2RAD; // about the cat's left-right axis
const LIFT_OUT = 40 * THREE.MathUtils.DEG2RAD; // about its front-back axis, away from the face

function softenWave(gltf: GLTF) {
  const clip = gltf.animations.find((c) => c.name === "Wave");
  const upper = clip?.tracks.find((t) => t.name === "upperarmR.quaternion");
  const fore = clip?.tracks.find((t) => t.name === "forearmR.quaternion");
  const upperBone = gltf.scene.getObjectByName("upperarmR");
  const foreBone = gltf.scene.getObjectByName("forearmR");
  const chest = upperBone?.parent;
  if (!upper || !fore || !upperBone || !foreBone || !chest) return;
  gltf.scene.updateMatrixWorld(true);

  const quat = (v: ArrayLike<number>, i: number) => new THREE.Quaternion().fromArray(v as number[], i * 4);
  // How far the arm is raised at each key (0 at the start pose, 1 when fully up) by the upper arm.
  const sampler = new THREE.QuaternionLinearInterpolant(upper.times, upper.values, 4, new Float32Array(4));
  const start = quat(upper.values, 0);
  const raise = (time: number) => quat(sampler.evaluate(time), 0).angleTo(start);
  let most = 0;
  for (const t of upper.times) most = Math.max(most, raise(t));
  if (most < 0.3) return;
  const weight = (time: number) => THREE.MathUtils.smoothstep(raise(time) / most, 0.15, 0.85);

  // The upper arm: rotated in the chest's space (up, then out).
  const chestQ = chest.getWorldQuaternion(new THREE.Quaternion());
  const lift = new THREE.Quaternion()
    .setFromAxisAngle(new THREE.Vector3(0, 0, 1), LIFT_OUT)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), LIFT_UP));
  const liftLocal = chestQ.clone().invert().multiply(lift).multiply(chestQ);
  const ident = new THREE.Quaternion();
  for (let i = 0; i < upper.times.length; i++) {
    const q = quat(upper.values, i);
    q.premultiply(ident.clone().slerp(liftLocal, weight(upper.times[i])));
    q.toArray(upper.values as unknown as number[], i * 4);
  }

  // The forearm: the held bend is pulled toward the bind pose; the wave's swing around it stays.
  const keys = fore.times.length;
  const held = new THREE.Vector4();
  let n = 0;
  const first = quat(fore.values, 0);
  for (let i = 0; i < keys; i++) {
    if (weight(fore.times[i]) < 0.95) continue;
    const q = quat(fore.values, i);
    if (q.dot(first) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    held.add(new THREE.Vector4(q.x, q.y, q.z, q.w));
    n++;
  }
  if (!n) return;
  held.normalize();
  const mean = new THREE.Quaternion(held.x, held.y, held.z, held.w);
  const softened = foreBone.quaternion.clone().slerp(mean, ELBOW_KEEP);
  const meanInv = mean.clone().invert();
  for (let i = 0; i < keys; i++) {
    const q = quat(fore.values, i);
    const swing = meanInv.clone().multiply(q); // this key's offset from the held bend
    const target = softened.clone().multiply(swing);
    q.slerp(target, weight(fore.times[i]));
    q.toArray(fore.values as unknown as number[], i * 4);
  }
}

interface Rig {
  root: THREE.Object3D;
  head: THREE.Object3D | null;
  eyes: THREE.Object3D[];
  mouth: THREE.Group | null;
  inner: THREE.Mesh | null;
  tongue: THREE.Mesh | null;
  height: number;
  center: THREE.Vector3;
  size: THREE.Vector3;
}

/** Builds the open mouth on the head bone, just under the painted mouth (found from the nose mesh). */
function attachMouth(root: THREE.Object3D, head: THREE.Object3D) {
  let nose: THREE.Mesh | null = null;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material) && m.material?.name === "nose") nose = m;
  });
  if (!nose) return null;
  const mesh = nose as THREE.Mesh;
  const pos = mesh.geometry.attributes.position;
  const v = new THREE.Vector3();
  const pts: THREE.Vector3[] = [];
  // A cloned skeleton has no bone matrices until its first render: compute them to read the rest pose.
  (mesh as THREE.SkinnedMesh).skeleton?.update();
  for (let i = 0; i < pos.count; i++) {
    (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh).getVertexPosition(i, v) : v.fromBufferAttribute(pos, i);
    pts.push(v.clone().applyMatrix4(mesh.matrixWorld));
  }
  const minY = Math.min(...pts.map((p) => p.y));
  const maxY = Math.max(...pts.map((p) => p.y));
  // The bottom of the nose line, where the painted "^" mouth starts.
  const low = pts.filter((p) => p.y < minY + (maxY - minY) * 0.15);
  const anchor = new THREE.Vector3(low.reduce((a, p) => a + p.x, 0) / low.length, minY, Math.max(...low.map((p) => p.z)) + 0.002);
  const width = (Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x))) || 0.05;

  const group = new THREE.Group();
  group.name = "mouth";
  const material = (color: number) => new THREE.MeshBasicMaterial({ color, polygonOffset: true, polygonOffsetFactor: -2 });
  const inner = new THREE.Mesh(new THREE.CircleGeometry(1, 28), material(0x6b2410));
  const tongue = new THREE.Mesh(new THREE.CircleGeometry(1, 20), material(0xf2907c));
  tongue.position.z = 0.0008;
  group.add(inner, tongue);
  head.updateMatrixWorld(true);
  group.position.copy(head.worldToLocal(anchor.clone()));
  // Face forward (+Z, toward the camera) in the rest pose, whatever the bone's own axes are; sized
  // like the model's nose. From then on it moves with the head.
  group.quaternion.copy(head.getWorldQuaternion(new THREE.Quaternion()).invert());
  group.scale.setScalar(width / head.getWorldScale(new THREE.Vector3()).x);
  group.visible = false;
  head.add(group);
  return { group, inner, tongue };
}

function buildRig(gltf: GLTF): Rig {
  const root = SkeletonUtils.clone(gltf.scene);
  root.traverse((o) => (o.frustumCulled = false));
  root.updateMatrixWorld(true);
  const head = root.getObjectByName("head") ?? null;
  // three.js drops the dot from node names when loading ("eye.L" becomes "eyeL").
  const eyes = ["eyeL", "eyeR"].map((n) => root.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o);
  const box = new THREE.Box3().setFromObject(root);
  const m = head ? attachMouth(root, head) : null;
  return {
    root,
    head,
    eyes,
    mouth: m?.group ?? null,
    inner: m?.inner ?? null,
    tongue: m?.tongue ?? null,
    height: box.max.y - box.min.y,
    center: box.getCenter(new THREE.Vector3()),
    size: box.getSize(new THREE.Vector3()),
  };
}

/** How open the mouth is this frame (0..1), with optional mouth shape (round "o/u", wide "e/i"). */
export type MouthSource = () => { open: number; round?: number; wide?: number };

/** The study cat in the Standard chat: the 3D scene with the lesson's lip sync. */
export default function MascotCat3D({ pose, onFail }: { pose: Pose; onFail: () => void }) {
  const lip = useLipSync();
  const mouth = useRef<MouthSource>(() => {
    const v = lip.sample();
    return { open: v.open, round: Math.min(1, v.ou + v.oh * 0.6), wide: Math.min(1, v.ee + v.ih * 0.8) };
  });
  return <Cat3DScene pose={pose} onFail={onFail} mouth={mouth.current} />;
}

/**
 * The 3D cat. `mouth` is read every frame while it talks (pose "talk", or `speaking`); pages
 * without the lesson's lip sync (e.g. practice) pass their own, such as the voice's loudness.
 */
export function Cat3DScene({ pose, onFail, mouth, speaking = false }: { pose: Pose; onFail: () => void; mouth: MouthSource; speaking?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const mouthProbe = useRef<HTMLSpanElement>(null);
  const poseRef = useRef(pose);
  poseRef.current = pose;
  const speakingRef = useRef(speaking);
  speakingRef.current = speaking;
  const mouthRef = useRef(mouth);
  mouthRef.current = mouth;
  const failRef = useRef(onFail);
  failRef.current = onFail;

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      failRef.current();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x50506a, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(1.5, 3, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fd8ff, 0.8);
    rim.position.set(-3, 2, -2);
    scene.add(rim);
    const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 50);

    let rig: Rig | null = null;
    let mixer: THREE.AnimationMixer | null = null;
    const actions = new Map<Clip, THREE.AnimationAction>();
    let current: THREE.AnimationAction | null = null;
    let disposed = false;

    const frame = () => {
      if (!rig) return;
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Fit the whole cat (with its props) in view, standing on the bottom edge.
      const vfov = THREE.MathUtils.degToRad(camera.fov);
      const fitH = (rig.size.y * 1.08) / 2 / Math.tan(vfov / 2);
      const fitW = (rig.size.x * 1.08) / 2 / Math.tan(vfov / 2) / camera.aspect;
      const dist = Math.max(fitH, fitW);
      camera.position.set(rig.center.x, rig.center.y + rig.size.y * 0.04, rig.center.z + dist);
      camera.lookAt(rig.center.x, rig.center.y + rig.size.y * 0.02, rig.center.z);
      camera.updateProjectionMatrix();
    };
    const resize = new ResizeObserver(frame);
    resize.observe(el);

    loadCat().then(
      async (gltf) => {
        if (disposed) return;
        rig = buildRig(gltf);
        mixer = new THREE.AnimationMixer(rig.root);
        for (const c of gltf.animations) actions.set(c.name as Clip, mixer.clipAction(c));
        scene.add(rig.root);
        frame();
        await renderer.compileAsync(scene, camera).catch(() => {});
        if (disposed) return;
        el.dataset.cat = "ready";
      },
      () => !disposed && failRef.current(),
    );

    const clock = new THREE.Clock();
    let t = 0;
    // The animated head and eye values, put back before each update: the mixer only writes a
    // value when the animation changes it, so otherwise the touches below would pile up frame
    // after frame whenever the animation holds still.
    const baseHead = new THREE.Quaternion();
    const baseEyes: THREE.Vector3[] = [];
    let haveBase = false;
    const tilt = new THREE.Euler();
    const q = new THREE.Quaternion();
    const smooth = { nod: 0, tiltZ: 0, tiltX: 0, eyes: 1, bounce: 0, sway: 0 };

    renderer.setAnimationLoop(() => {
      const dt = Math.min(clock.getDelta(), 0.1);
      t += dt;
      if (!rig || !mixer) return;
      const p = poseRef.current;
      const want = POSE_CLIP[p] ?? POSE_CLIP.idle;
      const next = actions.get(want.clip) ?? actions.get("Idle") ?? null;
      if (next && next !== current) {
        next.reset().fadeIn(0.3).play();
        current?.fadeOut(0.3);
        current = next;
      }
      if (current) current.timeScale = want.speed;
      if (haveBase) {
        rig.head?.quaternion.copy(baseHead);
        rig.eyes.forEach((e, i) => e.scale.copy(baseEyes[i]));
      }
      mixer.update(dt);
      if (rig.head) baseHead.copy(rig.head.quaternion);
      rig.eyes.forEach((e, i) => (baseEyes[i] = (baseEyes[i] ?? new THREE.Vector3()).copy(e.scale)));
      haveBase = true;

      // Touches on top of the animation, eased so pose changes look smooth.
      const k = 1 - Math.exp(-dt * 8);
      const talking = p === "talk" || speakingRef.current;
      const v = talking ? mouthRef.current() : null;
      const open = Math.max(0, Math.min(1, v?.open ?? 0));
      const target = {
        nod: talking ? open * 0.07 + Math.sin(t * 6.5) * 0.02 : p === "sleep" ? 0.32 : p === "think" ? 0.06 : 0,
        tiltZ: p === "listen" ? 0.2 : p === "dizzy" ? Math.sin(t * 8) * 0.28 : p === "idle-read" ? 0.08 : 0,
        tiltX: p === "listen" ? -0.06 : 0,
        eyes: p === "sleep" ? 0.1 : 1,
        bounce: p === "laugh" || p === "happy" ? Math.abs(Math.sin(t * 11)) * 0.035 : 0,
        sway: p === "dizzy" ? Math.sin(t * 6) * 0.35 : 0,
      };
      for (const key of Object.keys(smooth) as (keyof typeof smooth)[]) smooth[key] += (target[key] - smooth[key]) * k;

      if (rig.head) {
        tilt.set(smooth.nod + smooth.tiltX, 0, smooth.tiltZ);
        rig.head.quaternion.multiply(q.setFromEuler(tilt));
      }
      // Whole-body moves in world units (the model's own root has no animation of its own).
      rig.root.position.y = smooth.bounce;
      rig.root.rotation.y = smooth.sway;
      // The animations blink by themselves (scaling the eyes along z); asleep, they stay shut.
      for (const e of rig.eyes) e.scale.z *= smooth.eyes;

      if (rig.mouth && rig.inner && rig.tongue) {
        const round = v?.round ?? 0;
        const wide = v?.wide ?? 0;
        rig.mouth.visible = open > 0.08;
        // In units of the nose's width: about as wide as the nose, opening downward.
        const rx = 0.36 + wide * 0.12 - round * 0.1;
        const ry = 0.08 + open * 0.42;
        rig.inner.scale.set(rx, ry, 1);
        rig.inner.position.y = -0.03 - ry;
        rig.tongue.scale.set(rx * 0.62, ry * 0.42, 1);
        rig.tongue.position.y = -0.03 - ry * 1.5;
        rig.tongue.visible = open > 0.25;
      }
      mouthProbe.current?.setAttribute("data-mouth", open.toFixed(2));
      renderer.render(scene, camera);
    });

    return () => {
      disposed = true;
      renderer.setAnimationLoop(null);
      resize.disconnect();
      mixer?.stopAllAction();
      if (rig) {
        scene.remove(rig.root);
        rig.mouth?.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
          }
        });
      }
      renderer.dispose();
      renderer.domElement.remove();
      delete el.dataset.cat;
    };
  }, []);

  return (
    <div ref={host} className="absolute inset-0" data-testid="cat-3d">
      {(pose === "talk" || speaking) && <span ref={mouthProbe} data-testid="cat-mouth" hidden />}
    </div>
  );
}
