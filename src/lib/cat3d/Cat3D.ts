// The study cat in 3D: the rigged model public/models/cat.glb (made in Blender, see
// models-src/), with its Idle, Typing and Wave animations cross-faded by what the cat is doing.
// On top of the animation: the head and eyes follow the pointer, the eyes blink, a mouth opens
// with the voice, props (laptop, book, pen, hologram) appear only while it works, and a tap
// makes it wave and hop.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fetchCatModel } from "@/lib/cat-model";

export type CatPose = "greet" | "talk" | "listen" | "think" | "happy" | "laugh" | "dizzy" | "idle" | "idle-read" | "sleep";

const MODEL = "/models/cat.glb";
const PROPS = ["laptop", "book", "pen", "hologram"];
/** Which animation each pose plays, and whether the cat is at its laptop. */
const CLIP: Record<CatPose, { clip: "Idle" | "Typing" | "Wave"; props: boolean }> = {
  greet: { clip: "Wave", props: false },
  talk: { clip: "Idle", props: false },
  listen: { clip: "Typing", props: true },
  think: { clip: "Typing", props: true },
  happy: { clip: "Wave", props: false },
  laugh: { clip: "Wave", props: false },
  dizzy: { clip: "Idle", props: false },
  idle: { clip: "Idle", props: false },
  "idle-read": { clip: "Typing", props: true },
  sleep: { clip: "Idle", props: false },
};

const damp = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.exp(-rate * dt));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** The arms are this much of the model's (shrunk toward the shoulder, so the elbow stays round). */
const ARM_SCALE = 0.72;
export type PokeKind = "head" | "body" | "tail";
type Axis = "x" | "y" | "z";

/** The bone's local axis that points most along a world direction (at rest). */
function localAxis(bone: THREE.Object3D, world: THREE.Vector3): Axis {
  const v = world.clone().applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert());
  const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
  return (["x", "y", "z"] as const)[a.indexOf(Math.max(...a))];
}

/**
 * The model's Wave bends the right elbow about 90 degrees with a twist, which the round arm can't
 * take: the joint pinches into a thin, twisted neck. This keeps a quarter of that bend and
 * lifts the upper arm instead (up and out, beside the head), so the paw still waves high, with its
 * back-and-forth swing kept. The change fades in as the arm rises, so raising and lowering the arm
 * look as before. Run on the freshly loaded clips, with the model still in its bind pose.
 */
const ELBOW_KEEP = 0.25;
const LIFT_UP = -68 * THREE.MathUtils.DEG2RAD; // about the cat's left-right axis
const LIFT_OUT = 40 * THREE.MathUtils.DEG2RAD; // about its front-back axis, away from the face

function softenWave(clips: THREE.AnimationClip[], scene: THREE.Object3D) {
  const clip = clips.find((c) => c.name === "Wave");
  const upper = clip?.tracks.find((t) => t.name === "upperarmR.quaternion");
  const fore = clip?.tracks.find((t) => t.name === "forearmR.quaternion");
  const upperBone = scene.getObjectByName("upperarmR");
  const foreBone = scene.getObjectByName("forearmR");
  const chest = upperBone?.parent;
  if (!upper || !fore || !upperBone || !foreBone || !chest) return;
  scene.updateMatrixWorld(true);

  const quat = (v: ArrayLike<number>, i: number) => new THREE.Quaternion().fromArray(v as number[], i * 4);
  // How far the arm is raised (0 at the start pose, 1 when fully up), by the upper arm's turn.
  const sampler = new THREE.QuaternionLinearInterpolant(upper.times, upper.values, 4, new Float32Array(4));
  const start = quat(upper.values, 0);
  const raise = (time: number) => quat(sampler.evaluate(time), 0).angleTo(start);
  let most = 0;
  for (const t of upper.times) most = Math.max(most, raise(t));
  if (most < 0.3) return;
  const weight = (time: number) => THREE.MathUtils.smoothstep(raise(time) / most, 0.15, 0.85);

  // The upper arm: turned in the chest's space (up, then out).
  const chestQ = chest.getWorldQuaternion(new THREE.Quaternion());
  const lift = new THREE.Quaternion()
    .setFromAxisAngle(new THREE.Vector3(0, 0, 1), LIFT_OUT)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), LIFT_UP));
  const liftLocal = chestQ.clone().invert().multiply(lift).multiply(chestQ);
  const none = new THREE.Quaternion();
  for (let i = 0; i < upper.times.length; i++) {
    const q = quat(upper.values, i);
    q.premultiply(none.clone().slerp(liftLocal, weight(upper.times[i])));
    q.toArray(upper.values as unknown as number[], i * 4);
  }

  // The forearm: the held bend is pulled toward the bind pose; the wave's swing around it stays.
  const held = new THREE.Vector4();
  let n = 0;
  const first = quat(fore.values, 0);
  for (let i = 0; i < fore.times.length; i++) {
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
  for (let i = 0; i < fore.times.length; i++) {
    const q = quat(fore.values, i);
    const swing = meanInv.clone().multiply(q); // this key's offset from the held bend
    q.slerp(softened.clone().multiply(swing), weight(fore.times[i]));
    q.toArray(fore.values as unknown as number[], i * 4);
  }
}

/**
 * Where a long wave can repeat with the arm up: two times within the Wave clip's raised part, at
 * least a second apart, where the whole pose (paw swing, head, tail, cape...) is most alike, so
 * jumping from the later back to the earlier one doesn't show.
 */
function findWaveLoop(clips: THREE.AnimationClip[]): { from: number; to: number } | null {
  const clip = clips.find((c) => c.name === "Wave");
  const upper = clip?.tracks.find((t) => t.name === "upperarmR.quaternion");
  if (!clip || !upper) return null;
  const sampler = (t: THREE.KeyframeTrack) => {
    const n = t.getValueSize();
    return t.name.endsWith(".quaternion")
      ? new THREE.QuaternionLinearInterpolant(t.times, t.values, n, new Float32Array(n))
      : new THREE.LinearInterpolant(t.times, t.values, n, new Float32Array(n));
  };
  const tracks = clip.tracks.map((t) => ({ sample: sampler(t), quat: t.name.endsWith(".quaternion"), size: t.getValueSize() }));
  const pose = (time: number): number[][] => tracks.map(({ sample }) => Array.from(sample.evaluate(time) as ArrayLike<number>));
  const differ = (a: number[][], b: number[][]) => {
    let d = 0;
    tracks.forEach(({ quat, size }, k) => {
      if (quat) {
        const dot = Math.abs(a[k][0] * b[k][0] + a[k][1] * b[k][1] + a[k][2] * b[k][2] + a[k][3] * b[k][3]);
        d += 2 * Math.acos(Math.min(1, dot));
      } else {
        let s = 0;
        for (let j = 0; j < size; j++) s += (a[k][j] - b[k][j]) ** 2;
        d += Math.sqrt(s) * 5;
      }
    });
    return d;
  };
  // The raised part: where the upper arm is (almost) as far from its start as it gets.
  const arm = sampler(upper);
  const at = (time: number) => new THREE.Quaternion().fromArray(Array.from(arm.evaluate(time) as ArrayLike<number>));
  const start = at(0);
  const raise = (time: number) => at(time).angleTo(start);
  const step = 1 / 60;
  let most = 0;
  for (let t = 0; t <= clip.duration; t += step) most = Math.max(most, raise(t));
  const held: number[] = [];
  for (let t = 0; t <= clip.duration; t += step) if (raise(t) > most * 0.97) held.push(t);
  if (held.length < 2 || held[held.length - 1] - held[0] < 1.2) return null;
  const first = held[0];
  const last = held[held.length - 1];
  const late = new Map<number, number[][]>();
  let best: { from: number; to: number; d: number } | null = null;
  for (let a = first; a < first + 0.8; a += step) {
    const pa = pose(a);
    for (let b = last; b > last - 0.8 && b - a >= 1; b -= step) {
      let pb = late.get(b);
      if (!pb) late.set(b, (pb = pose(b)));
      const d = differ(pa, pb);
      if (!best || d < best.d) best = { from: a, to: b, d };
    }
  }
  return best && { from: best.from, to: best.to };
}

export class Cat3D {
  readonly canvas: HTMLCanvasElement;
  private r: THREE.WebGLRenderer;
  private s = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(26, 1, 0.05, 50);
  private root = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Record<string, THREE.AnimationAction> = {};
  private current: THREE.AnimationAction | null = null;
  private bones: Record<string, THREE.Object3D> = {};
  private mouthMesh: THREE.Object3D | null = null;
  private center = new THREE.Vector3(0.05, 0.56, 0.15);
  private host: HTMLElement | null = null;
  private ro: ResizeObserver | null = null;
  private raf = 0;
  private last = 0;
  private time = 0;
  private blink = 2.5;
  private jaw = 0;
  private propsShown = 0;
  private hop = 0;
  private look = new THREE.Vector2();
  private lookTarget = new THREE.Vector2();
  private extra = { yaw: 0, pitch: 0, roll: 0 };
  private pokeUntil = 0;
  /** While waving on and on, the part of the Wave clip that repeats (the arm stays up). */
  private waveLoop: { from: number; to: number } | null = null;
  private q = new THREE.Quaternion();
  private qp = new THREE.Quaternion();
  private e = new THREE.Euler();
  /** Per bone: the local axis that is "up" (eyes, for blinking). */
  private axes: Record<string, Axis> = {};
  /**
   * The bones adjusted on top of the animation. The mixer only writes a bone when its animated
   * value changes, so each frame's adjustments are undone after rendering; otherwise they would
   * pile up frame after frame (arms and eyes shrinking away, the head spinning).
   */
  private touched: { bone: THREE.Object3D; q: THREE.Quaternion; s: THREE.Vector3; p: THREE.Vector3 }[] = [];
  private headY = 0.575;
  private reaction: { kind: PokeKind; until: number } | null = null;
  private drag: { x: number; yaw: number } | null = null;
  private turnYaw = 0;
  private lastPointer = 0;
  ready = false;
  pose: CatPose = "greet";
  talking = false;
  /** 0..1 loudness of the voice playing now. */
  mouth: () => number = () => 0;
  /** Called when the cat is tapped (on its head, body or tail). */
  onPoke: ((kind: PokeKind) => void) | null = null;
  /** If set, gets data-mouth = how open the mouth is (for tests). */
  probe: HTMLElement | null = null;
  /** Called once the model has loaded. */
  onReady: (() => void) | null = null;

  constructor() {
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.r.setClearColor(0, 0);
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = 1.05;
    this.canvas = this.r.domElement;
    Object.assign(this.canvas.style, { display: "block", width: "100%", height: "100%", touchAction: "none" });

    this.s.add(new THREE.HemisphereLight("#fff7ec", "#c79a78", 1.9));
    const key = new THREE.DirectionalLight("#fff1dc", 2.2);
    key.position.set(1.5, 3, 4);
    const rim = new THREE.DirectionalLight("#ffd8b0", 1.3);
    rim.position.set(-2.5, 2.5, -2);
    this.s.add(key, rim, this.root);
    this.root.add(this.shadow());

    this.canvas.addEventListener("pointerdown", (e) => this.onDown(e));
    window.addEventListener("pointermove", this.onPointer);
    void this.load();
  }

  /** A soft round shadow under the cat. */
  private shadow() {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, "rgba(60,25,15,0.45)");
    grad.addColorStop(1, "rgba(60,25,15,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(0.05, 0.002, 0.15);
    return m;
  }

  private async load() {
    const gltf = await new GLTFLoader().parseAsync(await fetchCatModel(), MODEL.slice(0, MODEL.lastIndexOf("/") + 1));
    const scene = gltf.scene;
    softenWave(gltf.animations, scene);
    this.waveLoop = findWaveLoop(gltf.animations);
    this.root.add(scene);
    scene.traverse((o) => {
      if ((o as THREE.Bone).isBone || o.name) this.bones[o.name] ??= o;
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.frustumCulled = false;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat?.map) mat.map.anisotropy = 8;
      }
    });
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    box.getCenter(this.center);

    // A mouth that opens with the voice from the "人" under the nose: its top sits where the two
    // drawn mouth lines split, and it grows downward between them (drawn just behind the lines).
    const head = this.bone("head");
    const meshByMat = (name: string) => {
      let found: THREE.Mesh | null = null;
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!found && m.isMesh && (m.material as THREE.Material)?.name === name) found = m;
      });
      return found as THREE.Mesh | null;
    };
    const nose = meshByMat("nose");
    const lines = meshByMat("brown");
    if (nose && head) {
      const nb = new THREE.Box3().setFromObject(nose);
      const nc = nb.getCenter(new THREE.Vector3());
      const nw = nb.max.x - nb.min.x;
      // The mouth lines: brown vertices just under the nose.
      // The "人" lines: brown vertices just under the nose. The short line down from the nose is
      // left out: the legs start where the lines spread sideways from the middle.
      const mb = new THREE.Box3();
      if (lines) {
        const pos = lines.geometry.attributes.position;
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i < pos.count; i++) {
          const v = lines.localToWorld(new THREE.Vector3().fromBufferAttribute(pos, i));
          if (Math.abs(v.x - nc.x) < nw * 1.6 && v.y < nb.min.y + 0.004 && v.y > nb.min.y - 0.06 && v.z > nb.min.z - 0.04) pts.push(v);
        }
        const split = Math.max(-Infinity, ...pts.filter((p) => Math.abs(p.x - nc.x) > nw * 0.12).map((p) => p.y));
        for (const p of pts) if (p.y <= split + 0.002) mb.expandByPoint(p);
      }
      // The mouth fills the "人" (from where the lines split to their two ends, so no gap along
      // them) and drops open below with the voice. It lies on the face: each point is set just
      // above the fur surface (measured once, in the rest pose) and skinned to the head bone like
      // the face, so it stays on the face from every angle.
      const fur = meshByMat("fur") as THREE.SkinnedMesh | null;
      const headIndex = fur ? fur.skeleton.bones.indexOf(head as THREE.Bone) : -1;
      if (fur && headIndex >= 0) {
        const W = mb.isEmpty() ? nw * 1.2 : mb.max.x - mb.min.x;
        const H = mb.isEmpty() ? nw * 0.5 : mb.max.y - mb.min.y;
        const apexY = mb.isEmpty() ? nb.min.y : mb.max.y;
        const x0 = nc.x;
        // Depth of the face around the mouth, on a small grid (front-on rays at the rest pose).
        const GX = 9;
        const GY = 11;
        const gx0 = x0 - W * 0.7;
        const gx1 = x0 + W * 0.7;
        const gy0 = apexY + 0.004;
        const gy1 = apexY - H - W * 1.1;
        const grid = new Float32Array(GX * GY);
        const ray = new THREE.Raycaster();
        const dirIn = new THREE.Vector3(0, 0, -1);
        for (let j = 0; j < GY; j++)
          for (let i = 0; i < GX; i++) {
            const x = gx0 + ((gx1 - gx0) * i) / (GX - 1);
            const y = gy0 + ((gy1 - gy0) * j) / (GY - 1);
            ray.set(new THREE.Vector3(x, y, 2), dirIn);
            const hit = ray.intersectObject(fur, false)[0];
            grid[j * GX + i] = hit ? hit.point.z : nb.min.z - 0.01;
          }
        const depth = (x: number, y: number) => {
          const fx = clamp(((x - gx0) / (gx1 - gx0)) * (GX - 1), 0, GX - 1.001);
          const fy = clamp(((y - gy0) / (gy1 - gy0)) * (GY - 1), 0, GY - 1.001);
          const i = Math.floor(fx);
          const j = Math.floor(fy);
          const tx = fx - i;
          const ty = fy - j;
          const g = (a: number, b: number) => grid[b * GX + a];
          return (g(i, j) * (1 - tx) + g(i + 1, j) * tx) * (1 - ty) + (g(i, j + 1) * (1 - tx) + g(i + 1, j + 1) * tx) * ty;
        };
        // Lift above the fur: half way to the painted lines, so the lines stay on top.
        const lift = mb.isEmpty() ? 0.0008 : clamp((mb.max.z - depth(x0, apexY - H * 0.5)) * 0.5, 0.0004, 0.002);
        const toLocal = fur.matrixWorld.clone().invert();
        const N = 26;
        /**
         * A filled shape (a centre and an outline around it), skinned to the head and redrawn each
         * frame. It is split into rings from the centre out, so every point inside it, not just
         * the edge, follows the curve of the face.
         */
        const RINGS = 6;
        const conformed = (color: string, outline: number, extraLift: number) => {
          const count = 1 + RINGS * outline;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
          geo.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint16Array(count * 4).map((_, k) => (k % 4 === 0 ? headIndex : 0)), 4));
          geo.setAttribute("skinWeight", new THREE.BufferAttribute(new Float32Array(count * 4).map((_, k) => (k % 4 === 0 ? 1 : 0)), 4));
          const at = (ring: number, k: number) => (ring === 0 ? 0 : 1 + (ring - 1) * outline + k);
          const index: number[] = [];
          for (let k = 0; k < outline - 1; k++) {
            index.push(0, at(1, k), at(1, k + 1));
            for (let r = 1; r < RINGS; r++) index.push(at(r, k), at(r + 1, k), at(r + 1, k + 1), at(r, k), at(r + 1, k + 1), at(r, k + 1));
          }
          geo.setIndex(index);
          const m = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
          m.frustumCulled = false;
          fur.parent!.add(m);
          m.position.copy(fur.position);
          m.quaternion.copy(fur.quaternion);
          m.scale.copy(fur.scale);
          m.bind(fur.skeleton, fur.bindMatrix);
          const pos = geo.attributes.position as THREE.BufferAttribute;
          const v = new THREE.Vector3();
          const put = (i: number, x: number, y: number) => {
            v.set(x, y, depth(x, y) + lift + extraLift).applyMatrix4(toLocal);
            pos.setXYZ(i, v.x, v.y, v.z);
          };
          /** centre, then `outline` points around it */
          const set = (c: [number, number], pts: [number, number][]) => {
            put(0, c[0], c[1]);
            for (let r = 1; r <= RINGS; r++) {
              const t = r / RINGS;
              pts.forEach(([x, y], k) => put(at(r, k), c[0] + (x - c[0]) * t, c[1] + (y - c[1]) * t));
            }
            pos.needsUpdate = true;
          };
          return { mesh: m, set };
        };
        const mouthPart = conformed("#5b1d10", N + 3, 0);
        const tonguePart = conformed("#e8857a", 21, 0.0003);
        /** The open mouth's outline for an opening d (metres below the line ends), around its centre. */
        const shapeFor = (d: number): [[number, number], [number, number][]] => {
          const pts: [number, number][] = [[x0, apexY]];
          for (let k = 0; k <= N; k++) {
            const a = (Math.PI * k) / N; // right end → bottom → left end
            pts.push([x0 + Math.cos(a) * W * 0.5, apexY - H - Math.sin(a) * d]);
          }
          pts.push([x0, apexY]);
          return [[x0, apexY - H - d * 0.3], pts];
        };
        const tongueFor = (d: number): [[number, number], [number, number][]] => {
          const cy = apexY - H - d * 0.62;
          const pts: [number, number][] = [];
          for (let k = 0; k <= 20; k++) {
            const a = (Math.PI * 2 * k) / 20;
            pts.push([x0 + Math.cos(a) * W * 0.22, cy + Math.sin(a) * d * 0.28]);
          }
          return [[x0, cy], pts];
        };
        const mouth = new THREE.Group();
        mouth.userData.update = (jaw: number) => {
          const d = W * (0.12 + jaw * 0.75);
          mouthPart.set(...shapeFor(d));
          tonguePart.set(...tongueFor(d));
        };
        mouth.userData.parts = [mouthPart.mesh, tonguePart.mesh];
        mouth.userData.update(0);
        this.mouthMesh = mouth;
      }
    }

    this.fixModel(scene);

    const up = new THREE.Vector3(0, 1, 0);
    for (const n of ["eye.L", "eye.R"]) {
      const b = this.bone(n);
      if (b) this.axes[n] = localAxis(b, up);
    }
    for (const n of ["head", "eye.L", "eye.R", "forearm.L", "forearm.R", ...PROPS]) {
      const b = this.bone(n);
      if (b) this.touched.push({ bone: b, q: new THREE.Quaternion(), s: new THREE.Vector3(), p: new THREE.Vector3() });
    }

    this.mixer = new THREE.AnimationMixer(scene);
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      a.setLoop(THREE.LoopRepeat, Infinity);
      this.actions[clip.name] = a;
    }
    this.play(CLIP[this.pose].clip, 0);
    this.ready = true;
    this.onReady?.();
  }

  /**
   * Two fixes to the model, made once in its rest pose:
   * - shorter arms: arm vertices are pulled toward the shoulder (by how much each follows the
   *   arm), and the elbow bone moves to match, so the arm keeps its shape and bends cleanly;
   * - the headset's glowing rims were partly tied to the chest, so they stayed behind when the
   *   head turned: everything cyan above the neck now follows the head.
   */
  private fixModel(scene: THREE.Object3D) {
    const head = this.bone("head");
    if (head) this.headY = head.getWorldPosition(new THREE.Vector3()).y;
    const meshes: THREE.SkinnedMesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
    });
    const v = new THREE.Vector3();
    for (const side of ["L", "R"]) {
      const upper = this.bone(`upperarm.${side}`);
      const fore = this.bone(`forearm.${side}`);
      if (!upper || !fore) continue;
      const shoulder = upper.getWorldPosition(new THREE.Vector3());
      for (const m of meshes) {
        const bones = m.skeleton.bones;
        const ui = bones.indexOf(upper as THREE.Bone);
        const fi = bones.indexOf(fore as THREE.Bone);
        if (ui < 0 && fi < 0) continue;
        const pos = m.geometry.attributes.position as THREE.BufferAttribute;
        const si = m.geometry.attributes.skinIndex;
        const sw = m.geometry.attributes.skinWeight;
        for (let i = 0; i < pos.count; i++) {
          let w = 0;
          for (let c = 0; c < 4; c++) {
            const b = si.getComponent(i, c);
            if (b === ui || b === fi) w += sw.getComponent(i, c);
          }
          if (w <= 0.001) continue;
          v.fromBufferAttribute(pos, i);
          m.localToWorld(v);
          v.sub(shoulder).multiplyScalar(1 - (1 - ARM_SCALE) * w).add(shoulder);
          m.worldToLocal(v);
          pos.setXYZ(i, v.x, v.y, v.z);
        }
        pos.needsUpdate = true;
        m.geometry.computeVertexNormals();
      }
      fore.position.multiplyScalar(ARM_SCALE);
    }
    if (head) {
      for (const m of meshes) {
        const mat = m.material as THREE.Material;
        const hi = m.skeleton.bones.indexOf(head as THREE.Bone);
        if (mat?.name !== "cyan" || hi < 0 || m.name.startsWith("Props")) continue;
        const pos = m.geometry.attributes.position as THREE.BufferAttribute;
        const si = m.geometry.attributes.skinIndex as THREE.BufferAttribute;
        const sw = m.geometry.attributes.skinWeight as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          m.localToWorld(v);
          if (v.y < this.headY + 0.025) continue; // the badge on the chest stays put
          si.setXYZW(i, hi, 0, 0, 0);
          sw.setXYZW(i, 1, 0, 0, 0);
        }
        si.needsUpdate = sw.needsUpdate = true;
      }
    }
    this.removeHeadset(meshes);
    scene.updateMatrixWorld(true);
    for (const sk of new Set(meshes.map((m) => m.skeleton))) sk.calculateInverses();
    // The animation sets the elbow back every frame; frame() shortens it again.
  }

  /**
   * Removes the headset (ear cups, band, microphone and their glowing rims). They share colours
   * with the graduation cap and the chest badge, so each separate piece of the navy and cyan
   * meshes is looked at: pieces on top of the head (the cap) and on the chest (the badge) stay,
   * the rest is folded into a point inside the head, where it can't be seen.
   */
  private removeHeadset(meshes: THREE.SkinnedMesh[]) {
    const hidden = new THREE.Vector3(0, this.headY + 0.25, -0.02);
    const v = new THREE.Vector3();
    for (const m of meshes) {
      const name = (m.material as THREE.Material)?.name;
      if ((name !== "navy" && name !== "cyan") || m.name.startsWith("Props")) continue;
      const g = m.geometry;
      const pos = g.attributes.position as THREE.BufferAttribute;
      const world = Array.from({ length: pos.count }, (_, i) => m.localToWorld(new THREE.Vector3().fromBufferAttribute(pos, i)));
      // Connected pieces (union-find over the triangles).
      const parent = Array.from({ length: pos.count }, (_, i) => i);
      const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      const idx = g.index;
      const n = idx ? idx.count : pos.count;
      for (let t = 0; t < n; t += 3) {
        const a = idx ? idx.getX(t) : t;
        for (const b of [idx ? idx.getX(t + 1) : t + 1, idx ? idx.getX(t + 2) : t + 2]) parent[find(a)] = find(b);
      }
      // Merge pieces that touch (split vertices along seams).
      const key = (p: THREE.Vector3) => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
      const seen = new Map<string, number>();
      world.forEach((p, i) => {
        const k = key(p);
        const j = seen.get(k);
        if (j === undefined) seen.set(k, i);
        else parent[find(i)] = find(j);
      });
      const boxes = new Map<number, THREE.Box3>();
      world.forEach((p, i) => {
        const r = find(i);
        if (!boxes.has(r)) boxes.set(r, new THREE.Box3());
        boxes.get(r)!.expandByPoint(p);
      });
      const remove = new Set<number>();
      for (const [r, box] of boxes) {
        const c = box.getCenter(v);
        const onChest = box.max.y < this.headY + 0.02; // the badge
        const cap = box.min.y > this.headY + 0.3 && box.max.y > this.headY + 0.45 && Math.abs(c.x) < 0.15; // the cap
        if (!onChest && !cap) remove.add(r);
      }
      if (!remove.size) continue;
      for (let i = 0; i < pos.count; i++) {
        if (!remove.has(find(i))) continue;
        v.copy(hidden);
        m.worldToLocal(v);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      pos.needsUpdate = true;
      g.computeBoundingSphere();
    }
  }

  private bone(name: string) {
    return this.bones[name] ?? this.bones[THREE.PropertyBinding.sanitizeNodeName(name)] ?? null;
  }

  private play(name: string, fade = 0.45) {
    const next = this.actions[name];
    if (!next || next === this.current) return;
    next.reset().setEffectiveWeight(1).play();
    if (this.current) this.current.crossFadeTo(next, fade, false);
    this.current = next;
  }

  /**
   * Turns a bone by pitch (x), yaw (y) and roll (z) about the scene's own axes, on top of its
   * animated pose. (The bones' local axes come from Blender and point every which way.)
   */
  private turn(bone: THREE.Object3D, pitch: number, yaw: number, roll: number) {
    this.e.set(pitch, yaw, roll, "YXZ");
    this.q.setFromEuler(this.e);
    bone.parent!.getWorldQuaternion(this.qp);
    // local' = parent⁻¹ · delta · parent · local
    const conj = this.qp.clone().invert().multiply(this.q).multiply(this.qp);
    bone.quaternion.premultiply(conj);
  }

  // ---------------------------------------------------------------- interaction
  private onPointer = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width) return;
    this.lastPointer = this.time;
    if (this.drag) {
      this.turnYaw = clamp(this.drag.yaw + (e.clientX - this.drag.x) / 160, -1.4, 1.4);
      return;
    }
    const x = ((e.clientX - r.left) / r.width) * 2 - 1;
    const y = ((e.clientY - r.top) / r.height) * 2 - 1;
    this.lookTarget.set(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)));
  };

  private onDown(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.cam);
    const hit = ray.intersectObject(this.root, true)[0];
    if (!hit) return;
    // Drag sideways to turn the cat; a tap (little movement) is a poke.
    const start = { x: e.clientX, y: e.clientY, t: this.time };
    this.drag = { x: e.clientX, yaw: this.turnYaw };
    this.canvas.style.cursor = "grabbing";
    const up = (u: PointerEvent) => {
      window.removeEventListener("pointerup", up);
      this.drag = null;
      this.canvas.style.cursor = "";
      if (Math.hypot(u.clientX - start.x, u.clientY - start.y) < 8) {
        const local = this.root.worldToLocal(hit.point.clone());
        const kind: PokeKind = local.y > this.headY + 0.04 ? "head" : local.x > this.center.x + 0.25 && local.y < this.headY - 0.1 ? "tail" : "body";
        this.poke(kind);
      }
    };
    window.addEventListener("pointerup", up);
  }

  /** A reaction to a tap: head → happy nod, body → wave and hop, tail → looks back at it. */
  poke(kind: PokeKind = "body") {
    this.reaction = { kind, until: this.time + (kind === "tail" ? 1.4 : 1.8) };
    if (kind === "body") this.pokeUntil = this.time + 1.6;
    this.onPoke?.(kind);
  }

  mount(el: HTMLElement) {
    this.host = el;
    el.append(this.canvas);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();
    const loop = (now: number) => {
      const t = now / 1000;
      const dt = Math.min(0.05, t - (this.last || t));
      this.last = t;
      this.frame(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    window.removeEventListener("pointermove", this.onPointer);
    this.canvas.remove();
    this.r.dispose();
  }

  private resize() {
    const w = this.host?.clientWidth;
    const h = this.host?.clientHeight;
    if (!w || !h) return;
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.r.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- animation
  private frame(dt: number) {
    this.time += dt;
    const t = this.time;
    const poking = t < this.pokeUntil;
    const react = this.reaction && t < this.reaction.until ? this.reaction.kind : null;
    const pose: CatPose = poking ? "greet" : react === "head" ? "happy" : this.pose;
    const spec = CLIP[pose];

    if (this.mixer) {
      this.play(spec.clip);
      // Livelier while happy or talking, calmer while working.
      const speed = pose === "happy" || pose === "laugh" ? 1.25 : pose === "sleep" ? 0.4 : spec.clip === "Typing" ? 0.9 : 1;
      if (this.current) this.current.timeScale = damp(this.current.timeScale, speed, 4, dt);
      // A long wave repeats only its raised part, instead of dropping the arm at the end of the
      // clip and raising it again.
      const wave = this.actions.Wave;
      if (wave && this.current === wave && this.waveLoop && wave.time + dt * wave.timeScale > this.waveLoop.to) {
        wave.time -= this.waveLoop.to - this.waveLoop.from;
      }
      this.mixer.update(dt);
    }
    for (const t of this.touched) {
      t.q.copy(t.bone.quaternion);
      t.s.copy(t.bone.scale);
      t.p.copy(t.bone.position);
    }

    // Props grow in while working and shrink away otherwise.
    this.propsShown = damp(this.propsShown, spec.props ? 1 : 0, 7, dt);
    const ps = Math.max(1e-4, this.propsShown);
    for (const n of PROPS) this.bone(n)?.scale.multiplyScalar(ps);

    // Head: follow the pointer (less while typing), nod while talking, tilt by mood.
    // Left alone for a while, the cat looks around by itself.
    const asleep = pose === "sleep";
    const wander = !asleep && t - this.lastPointer > 6;
    const tx = react === "tail" ? 1 : wander ? Math.sin(t * 0.45) * 0.7 + Math.sin(t * 1.3) * 0.15 : this.lookTarget.x;
    const ty = react === "tail" ? 0.4 : wander ? Math.sin(t * 0.31) * 0.3 : this.lookTarget.y;
    this.look.x = damp(this.look.x, tx, 3, dt);
    this.look.y = damp(this.look.y, ty, 3, dt);
    const working = spec.clip === "Typing";
    const k = working ? 0.35 : 1;
    let yaw = clamp(this.look.x, -1, 1) * 0.35 * k;
    let pitch = clamp(this.look.y, -0.8, 0.6) * 0.18 * k;
    let roll = Math.sin(t * 0.7) * 0.03;
    if (this.talking) {
      pitch += Math.sin(t * 6.5) * 0.05 + Math.sin(t * 2.9) * 0.04;
      roll += Math.sin(t * 1.7) * 0.05;
    }
    if (pose === "think") {
      yaw = 0.3;
      pitch = -0.35;
      roll = -0.12;
    }
    if (asleep) {
      // Dozing: head down and to one side, bobbing slowly with the breath.
      yaw = 0;
      pitch = 0.32 + Math.sin(t * 1.1) * 0.03;
      roll = 0.1;
    }
    if (pose === "listen") roll += 0.16;
    if (react === "head") pitch += Math.sin(t * 9) * 0.12;
    if (pose === "dizzy") {
      roll = Math.sin(t * 5) * 0.25;
      yaw += Math.sin(t * 3.3) * 0.2;
    }
    this.extra.yaw = damp(this.extra.yaw, yaw, 6, dt);
    this.extra.pitch = damp(this.extra.pitch, pitch, 6, dt);
    this.extra.roll = damp(this.extra.roll, roll, 6, dt);
    const head = this.bone("head");
    if (head) this.turn(head, this.extra.pitch, this.extra.yaw, this.extra.roll);

    // Eyes: look along with the head, blink now and then (squash the eyeballs).
    this.blink -= dt;
    let lid = 1;
    if (this.blink < 0.14) lid = Math.abs(Math.cos((Math.PI * Math.max(0, this.blink)) / 0.14)) * 0.9 + 0.1;
    if (this.blink <= 0) this.blink = 2.2 + Math.random() * 3.2;
    if (asleep) lid = 0.1; // eyes shut
    const happyEyes = pose === "happy" || pose === "laugh";
    for (const n of ["eye.L", "eye.R"]) {
      const eye = this.bone(n);
      if (!eye) continue;
      eye.scale[this.axes[n] ?? "y"] *= lid;
    }

    // Shorter arms: the elbow sits closer to the shoulder (the arm mesh was shrunk to match).
    for (const side of ["L", "R"]) this.bone(`forearm.${side}`)?.position.multiplyScalar(ARM_SCALE);

    // Mouth follows the voice.
    // While talking the mouth stays a little open and follows the voice: it opens fast and closes
    // more slowly, so it doesn't flicker on and off between syllables.
    const open = this.talking ? 0.3 + 0.7 * clamp(this.mouth(), 0, 1) : happyEyes ? 0.45 : 0;
    this.jaw = damp(this.jaw, open, open > this.jaw ? 22 : 7, dt);
    this.probe?.setAttribute("data-mouth", this.jaw.toFixed(2));
    if (this.mouthMesh) {
      const { update, parts } = this.mouthMesh.userData as { update(jaw: number): void; parts: THREE.Object3D[] };
      const show = this.jaw > 0.04;
      for (const p of parts) p.visible = show;
      if (show) update(this.jaw);
    }

    // Body: a hop when tapped or happy, a sway when dizzy.
    const hopTarget = poking ? Math.max(0, Math.sin((this.pokeUntil - t) * Math.PI * 2.5)) * 0.08 : pose === "laugh" ? Math.max(0, Math.sin(t * 7)) * 0.04 : 0;
    this.hop = damp(this.hop, hopTarget, 14, dt);
    this.root.position.y = this.hop;
    this.root.rotation.z = damp(this.root.rotation.z, pose === "dizzy" ? Math.sin(t * 2.6) * 0.06 : 0, 5, dt);
    // Turned by dragging; springs back to face the student when let go.
    if (!this.drag) this.turnYaw = damp(this.turnYaw, 0, 2.5, dt);
    this.root.rotation.y = damp(this.root.rotation.y, this.turnYaw, 12, dt);

    // Camera: the whole cat, a touch from above.
    const cam = this.cam;
    const height = 1.3;
    const width = 1.5;
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const dist = Math.max(height / 2 / tan, width / 2 / (tan * cam.aspect));
    cam.position.set(this.center.x, this.center.y + 0.12, this.center.z + dist);
    cam.lookAt(this.center.x, this.center.y - 0.02, this.center.z);
    this.r.render(this.s, cam);
    for (const t of this.touched) {
      t.bone.quaternion.copy(t.q);
      t.bone.scale.copy(t.s);
      t.bone.position.copy(t.p);
    }
  }
}
