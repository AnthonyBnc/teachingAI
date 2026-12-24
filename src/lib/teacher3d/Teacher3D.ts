// The 3D teacher of the FelixAI design (MakeHuman-based model in public/teacher/): loading,
// styling (hair, áo dài or T-shirt, colours, embroidery, glasses, book), arm poses, idle motion,
// blinking and a mouth that follows the voice, and fitting the face to a photo (see face.ts).
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { FaceFit } from "./face";

export interface TeacherStyle {
  hair: "long01" | "bob02" | "pony";
  hairColor: string;
  outfit: "aodai" | "tee";
  cloth: string;
  glasses: boolean;
  book: boolean;
  flower: boolean;
}

export const DEFAULT_STYLE: TeacherStyle = { hair: "long01", hairColor: "#1a1412", outfit: "aodai", cloth: "#0d8683", glasses: false, book: true, flower: false };

type V3 = [number, number, number];
interface ArmPose {
  u: V3;
  f: V3;
  h: V3;
  c: number;
  idx?: 1;
  r?: number;
}

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const dir = (a: V3) => v3(...a).normalize();
const mirror = (a: V3): V3 => [-a[0], a[1], a[2]];
const smooth = (a: number, b: number, x: number) => {
  x = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

// Directions of the upper arm (u), forearm (f) and hand (h) for the left arm; finger curl (c).
const ARM: Record<string, ArmPose> = {
  rest: { u: [0.2, -1, 0.06], f: [-0.5, -0.12, 0.8], h: [-0.92, -0.05, 0.4], c: 0.35 },
  open: { u: [0.3, -1, 0.1], f: [0.12, 0.12, 1], h: [0.35, 0.15, 0.95], c: 0.18 },
  up: { u: [0.34, -0.95, 0.18], f: [0.1, 0.62, 0.75], h: [0.12, 0.85, 0.5], c: 0.2 },
  side: { u: [0.55, -0.85, 0.15], f: [0.62, 0.2, 0.72], h: [0.85, 0.15, 0.5], c: 0.15 },
  point: { u: [0.5, -0.8, 0.3], f: [0.72, 0.5, 0.48], h: [0.88, 0.4, 0.25], c: 1.35, idx: 1 },
  chin: { u: [0.12, -0.9, 0.42], f: [-0.52, 0.86, 0.28], h: [-0.45, 0.85, -0.1], c: 0.9 },
  wave: { u: [0.62, -0.72, 0.22], f: [0.2, 0.95, 0.3], h: [0.05, 1, 0.12], c: 0.08 },
  down: { u: [0.17, -1, 0.02], f: [0.1, -1, 0.22], h: [0.02, -1, 0.16], c: 0.3 },
  hold: { u: [0.13, -1, 0.12], f: [-0.3, -0.06, 0.95], h: [-0.62, 0.02, 0.78], c: 0.5, r: 0.55 },
  holdR: { u: [0.15, -1, 0.1], f: [-0.25, -0.11, 0.95], h: [-0.5, 0, 0.86], c: 0.55, r: 0.55 },
};
/** Whole-body poses: [left arm, right arm]. */
export const POSES: Record<string, [string, string]> = {
  rest: ["rest", "rest"],
  open: ["open", "open"],
  leftUp: ["up", "rest"],
  rightUp: ["rest", "up"],
  both: ["up", "up"],
  side: ["side", "rest"],
  sideR: ["rest", "side"],
  point: ["rest", "point"],
  think: ["rest", "chin"],
  wave: ["down", "wave"],
  listen: ["rest", "rest"],
};
const TALK_POSES = ["open", "rightUp", "leftUp", "rest", "side", "open", "sideR", "both"];

interface ArmState {
  u: THREE.Vector3;
  f: THREE.Vector3;
  h: THREE.Vector3;
  c: number;
  i: number;
  r: number;
  init?: boolean;
}

export class Teacher3D {
  readonly canvas: HTMLCanvasElement;
  private r: THREE.WebGLRenderer;
  private s = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(20, 1, 0.1, 30);
  private root = new THREE.Group();
  private M: Record<string, THREE.SkinnedMesh> = {};
  private b: Record<string, THREE.Bone> = {};
  private rq: Record<string, THREE.Quaternion> = {};
  private rl: Record<string, THREE.Quaternion> = {};
  private rp: Record<string, THREE.Vector3> = {};
  private fing: Record<string, { ax: THREE.Vector3 }> = {};
  private dirR: Record<string, { u: THREE.Vector3; f: THREE.Vector3; h: THREE.Vector3 }> = {};
  private arm: Record<"L" | "R", ArmState | null> = { L: null, R: null };
  private scalp = new Float32Array();
  private baseHead: THREE.Texture | null = null;
  private faceTex: THREE.CanvasTexture | null = null;
  private emb: HTMLCanvasElement | null = null;
  private embT: THREE.CanvasTexture | null = null;
  private embC = "";
  private glasses = new THREE.Group();
  private gBase = v3();
  private book = new THREE.Group();
  private host: HTMLElement | null = null;
  private ro: ResizeObserver | null = null;
  private raf = 0;
  private last = 0;
  private nextBeat = 0;
  private talkPose = "rest";
  private blink = 2;
  private mood = 0.62;
  private jaw = 0;
  opt: TeacherStyle = { ...DEFAULT_STYLE };
  pose = "rest";
  /** Turned by dragging (radians). */
  yaw = 0;
  /** 0..1 while the teacher speaks (from the voice's loudness). */
  mouth: () => number = () => 0;
  talking = false;
  ready = false;

  constructor() {
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
    this.r.setClearColor(0, 0);
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = 1.02;
    this.canvas = this.r.domElement;
    this.canvas.style.display = "block";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.s.add(new THREE.HemisphereLight("#ffffff", "#d3bda6", 2.05));
    const key = new THREE.DirectionalLight("#fff3e2", 2.1);
    key.position.set(1.4, 2.9, 2.8);
    const fill = new THREE.DirectionalLight("#dbe9ff", 0.75);
    fill.position.set(-2.4, 1.7, 1.8);
    const rim = new THREE.DirectionalLight("#ffffff", 1.5);
    rim.position.set(-1.2, 2.6, -2.4);
    this.s.add(key, fill, rim, this.root);
  }

  async load(base = "/teacher/") {
    const [gltf, tex] = await Promise.all([new GLTFLoader().loadAsync(`${base}teacher.glb`), fetch(`${base}textures.json`).then((r) => r.json() as Promise<Record<string, Record<string, string>>>)]);
    const root = this.root;
    root.add(gltf.scene);
    root.updateMatrixWorld(true);
    const M = this.M;
    const b = this.b;
    gltf.scene.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isMesh) M[o.name] = o as THREE.SkinnedMesh;
      if ((o as THREE.Bone).isBone) b[o.name] = o as THREE.Bone;
    });

    // Bake each mesh into world space (slimming the arms and waist a little, as the design
    // does), move the bones to match, and bind everything to one skeleton.
    const slim = (p: V3): V3 => {
      const line: V3[] = [
        [0.181, 1.398, 0.02],
        [0.352, 1.208, 0.019],
        [0.48, 1.078, 0.191],
      ];
      let [x, y, z] = p;
      const w = 1 - smooth(1.455, 1.54, y);
      if (w <= 0) return p;
      const sign = x < 0 ? -1 : 1;
      let ax = Math.abs(x);
      const armW = smooth(0.165, 0.25, ax) * smooth(0.95, 1.02, y);
      if (armW > 0) {
        let best = 9;
        let near: V3 = line[0];
        let k = 0;
        for (let s = 0; s < 2; s++) {
          const a = line[s];
          const c = line[s + 1];
          const d: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          const t = ((ax - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2);
          const tc = Math.max(0, Math.min(1, t));
          const q: V3 = [a[0] + d[0] * tc, a[1] + d[1] * tc, a[2] + d[2] * tc];
          const dist = Math.hypot(ax - q[0], y - q[1], z - q[2]);
          if (dist < best) {
            best = dist;
            near = q;
            k = s === 1 && t > 0.92 ? 1 - smooth(0.92, 1.02, t) : 1;
          }
        }
        const sc = 1 - 0.17 * armW * k;
        ax = near[0] + (ax - near[0]) * sc;
        y = near[1] + (y - near[1]) * sc;
        z = near[2] + (z - near[2]) * sc;
      }
      const L = 0.855;
      const nx = ax < 0.17 ? ax * L : ax - 0.17 * (1 - L);
      const nz = 0.02 + (z - 0.02) * (1 - 0.09 * (1 - armW));
      return [sign * (ax + (nx - ax) * w), y, z + (nz - z) * w];
    };
    const toWorld = new Map<THREE.SkinnedMesh, THREE.Matrix4>();
    for (const m of Object.values(M)) toWorld.set(m, m.skeleton.bones[0].matrixWorld.clone().multiply(m.skeleton.boneInverses[0]));
    let skeleton: THREE.Skeleton | null = null;
    for (const m of Object.values(M)) {
      const mat = toWorld.get(m)!;
      const nrm = new THREE.Matrix3().setFromMatrix4(mat);
      const g = m.geometry;
      const bake = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, isDelta = false) => {
        const out = new Float32Array(attr.count * 3);
        const p = v3();
        for (let k = 0; k < attr.count; k++) {
          p.fromBufferAttribute(attr, k);
          if (isDelta) p.applyMatrix3(nrm);
          else p.applyMatrix4(mat);
          p.toArray(out, k * 3);
        }
        return new THREE.BufferAttribute(out, 3);
      };
      g.setAttribute("position", bake(g.attributes.position));
      const arr = g.attributes.position.array as Float32Array;
      for (let k = 0; k < arr.length; k += 3) {
        const q = slim([arr[k], arr[k + 1], arr[k + 2]]);
        arr[k] = q[0];
        arr[k + 1] = q[1];
        arr[k + 2] = q[2];
      }
      g.computeBoundingSphere();
      if (g.morphAttributes.position) g.morphAttributes.position = g.morphAttributes.position.map((a) => bake(a, true));
      if (!skeleton) {
        const pos = new Map<THREE.Object3D, THREE.Vector3>();
        const rot = new Map<THREE.Object3D, THREE.Quaternion>();
        for (const bone of m.skeleton.bones) {
          pos.set(bone, v3(...slim(bone.getWorldPosition(v3()).toArray() as V3)));
          rot.set(bone, bone.getWorldQuaternion(new THREE.Quaternion()));
        }
        for (const bone of m.skeleton.bones) {
          const parent = bone.parent!;
          const pp = pos.get(parent) ?? parent.getWorldPosition(v3());
          const pq = rot.get(parent) ?? parent.getWorldQuaternion(new THREE.Quaternion());
          bone.position.copy(pos.get(bone)!.clone().sub(pp).applyQuaternion(pq.clone().invert()));
        }
        root.updateMatrixWorld(true);
        skeleton = new THREE.Skeleton(m.skeleton.bones);
      }
      m.userData.rest = (g.attributes.position.array as Float32Array).slice();
      m.frustumCulled = false;
      m.skeleton = m.skeleton.bones.every((bone, k) => bone === skeleton!.bones[k]) ? skeleton : new THREE.Skeleton(m.skeleton.bones);
      m.bindMatrix.identity();
      m.bindMatrixInverse.identity();
      m.bindMode = THREE.DetachedBindMode;
    }
    for (const m of Object.values(M)) {
      this.s.add(m);
      m.position.set(0, 0, 0);
      m.quaternion.identity();
      m.scale.set(1, 1, 1);
    }
    for (const n in b) {
      this.rq[n] = b[n].getWorldQuaternion(new THREE.Quaternion());
      this.rl[n] = b[n].quaternion.clone();
      this.rp[n] = b[n].getWorldPosition(v3());
    }

    // Textures and materials
    const loader = new THREE.TextureLoader();
    const maps: Record<string, THREE.Texture> = {};
    await Promise.all(
      Object.entries(tex.$).map(async ([k, file]) => {
        const t = await loader.loadAsync(base + file);
        t.flipY = false;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        maps[k] = t;
      }),
    );
    for (const mesh in tex)
      if (mesh !== "$" && M[mesh])
        for (const slot in tex[mesh]) {
          const t = maps[tex[mesh][slot]];
          if (slot === "map") t.colorSpace = THREE.SRGBColorSpace;
          M[mesh].material = (M[mesh].material as THREE.Material).clone();
          (M[mesh].material as unknown as Record<string, unknown>)[slot] = t;
        }
    const set = (name: string, props: Partial<THREE.MeshStandardMaterial>) => {
      const m = M[name];
      m.material = (m.material as THREE.MeshStandardMaterial).clone();
      Object.assign(m.material, props);
      return m.material as THREE.MeshStandardMaterial;
    };
    set("head", { roughness: 0.62 });
    set("limbs", { roughness: 0.62 });
    set("eyes", { roughness: 0.12 });
    set("teeth", { roughness: 0.35 }).color.set("#fbf7f0");
    set("tongue", { roughness: 0.6 }).color.set("#8a4a48");
    for (const n of ["brows", "lashes"]) set(n, { roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    (M.lashes.material as THREE.MeshStandardMaterial).color.set("#17100d");
    set("locks", { roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
    for (const n of ["bob02", "long01", "pony"]) {
      const m = set(n, { roughness: 0.5, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.42 });
      m.alphaToCoverage = true;
      if (m.map) m.map.anisotropy = 4;
    }
    for (const n of ["top", "topA", "pants", "pantsA", "sleeves", "collar", "taF", "taB"]) {
      const m = set(n, { roughness: 0.55, side: THREE.DoubleSide });
      if (m.normalMap) m.normalScale.set(0.55, 0.55);
    }
    const head = M.head.material as THREE.MeshStandardMaterial;
    if (head.map) head.map.colorSpace = THREE.SRGBColorSpace;
    this.baseHead = head.map;
    {
      // Tuck the tongue back a little.
      const rest = M.tongue.userData.rest as Float32Array;
      for (let k = 0; k < rest.length; k += 3) {
        rest[k + 1] -= 0.011;
        rest[k + 2] -= 0.01;
      }
      (M.tongue.geometry.attributes.position.array as Float32Array).set(rest);
    }
    {
      // How much each head vertex is scalp (tinted with the hair colour).
      const g = M.head.geometry;
      const uv = g.attributes.uv;
      const p = g.attributes.position;
      this.scalp = new Float32Array(p.count);
      for (let k = 0; k < p.count; k++) this.scalp[k] = Math.max(smooth(0.4, 0.31, uv.getX(k)), smooth(0.015, -0.02, p.getZ(k)) * smooth(1.535, 1.56, p.getY(k)));
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3));
      head.vertexColors = true;
    }
    M.brows.visible = false;
    this.makeGlasses();
    this.makeBook();
    this.axes();
    this.ready = true;
    this.style(this.opt);
    return this;
  }

  private axes() {
    for (const side of ["Left", "Right"]) {
      const hand = this.rp[side + "Hand"];
      const mid = this.rp[side + "HandMiddle1"];
      const idx = this.rp[side + "HandIndex1"];
      const pinky = this.rp[side + "HandPinky1"];
      const d = mid.clone().sub(hand).normalize();
      const across = idx.clone().sub(pinky).normalize();
      this.fing[side] = { ax: across.clone().sub(d.clone().multiplyScalar(across.dot(d))).normalize() };
      const t = (a: string, c: string) => this.rp[c].clone().sub(this.rp[a]).normalize();
      this.dirR[side] = { u: t(side + "Arm", side + "ForeArm"), f: t(side + "ForeArm", side + "Hand"), h: t(side + "Hand", side + "HandMiddle1") };
    }
  }

  private embroider(color: string, flowers: boolean) {
    const c = (this.emb ??= document.createElement("canvas"));
    c.width = 512;
    c.height = 1024;
    const g = c.getContext("2d")!;
    const light = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.72;
    const petal = light ? "#e79bb0" : "#fdf6ea";
    const edge = light ? "#b9546f" : "#e2b14a";
    const stem = light ? "#5d8f6b" : "#d9c792";
    g.fillStyle = color;
    g.fillRect(0, 0, 512, 1024);
    if (flowers) {
      const flower = (x: number, y: number, r: number, a: number) => {
        g.save();
        g.translate(x, y);
        g.rotate(a);
        for (let k = 0; k < 5; k++) {
          g.rotate((Math.PI * 2) / 5);
          g.beginPath();
          g.ellipse(0, -r * 0.62, r * 0.4, r * 0.6, 0, 0, 7);
          g.fillStyle = petal;
          g.fill();
          g.lineWidth = r * 0.07;
          g.strokeStyle = edge;
          g.stroke();
        }
        g.beginPath();
        g.arc(0, 0, r * 0.24, 0, 7);
        g.fillStyle = "#e8a92f";
        g.fill();
        g.restore();
      };
      g.strokeStyle = stem;
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(110, 1024);
      g.bezierCurveTo(90, 760, 330, 700, 270, 430);
      g.stroke();
      g.beginPath();
      g.moveTo(235, 700);
      g.bezierCurveTo(330, 690, 390, 610, 400, 540);
      g.stroke();
      for (const f of [
        [268, 420, 40, 0.2],
        [402, 528, 32, 0.8],
        [215, 560, 34, 0.5],
        [300, 640, 46, 1],
        [160, 730, 52, 0.1],
        [350, 770, 34, 0.6],
        [130, 880, 58, 0.9],
        [270, 900, 44, 0.3],
        [400, 930, 40, 0.7],
      ])
        flower(f[0], f[1], f[2], f[3]);
    }
    if (!this.embT) {
      this.embT = new THREE.CanvasTexture(c);
      this.embT.flipY = false;
      this.embT.colorSpace = THREE.SRGBColorSpace;
      this.embT.anisotropy = 8;
    }
    this.embT.needsUpdate = true;
    return this.embT;
  }

  private makeBook() {
    const inner = new THREE.Group();
    this.book.add(inner);
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 340;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fbf3df";
    g.fillRect(0, 0, 256, 340);
    g.fillStyle = "#8b8377";
    for (let y = 36; y < 310; y += 15) g.fillRect(26, y, (y * 7) % 5 === 0 ? 140 : 200, 3.5);
    const text = new THREE.CanvasTexture(c);
    text.colorSpace = THREE.SRGBColorSpace;
    text.anisotropy = 8;
    const cover = new THREE.MeshStandardMaterial({ color: "#7a5532", roughness: 0.8 });
    const paper = new THREE.MeshStandardMaterial({ color: "#eadfc6", roughness: 0.9 });
    const page = new THREE.MeshStandardMaterial({ map: text, roughness: 0.9 });
    for (const side of [-1, 1]) {
      const geo = new THREE.BoxGeometry(0.125, 0.012, 0.185, 10, 1, 1);
      const p = geo.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const t = (p.getX(k) + 0.0625) / 0.125;
        const u = side > 0 ? t : 1 - t;
        p.setY(k, p.getY(k) + Math.sin(Math.min(1, u * 1.15) * Math.PI) * 0.01 + u * 0.012);
      }
      geo.computeVertexNormals();
      const leaf = new THREE.Mesh(geo, [paper, paper, page, cover, paper, paper]);
      leaf.position.x = (side * 0.125) / 2;
      inner.add(leaf);
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.129, 0.003, 0.195), cover);
      board.position.set(side * (0.125 / 2 + 0.002), -0.004, 0);
      board.rotation.z = side * 0.09;
      inner.add(board);
    }
    inner.rotation.set(0.62, 0.12, 0);
    this.s.add(this.book);
  }

  private makeGlasses() {
    const g = this.glasses;
    const mat = new THREE.MeshStandardMaterial({ color: "#2a2433", roughness: 0.35 });
    const rim = (cx: number) => {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k < 40; k++) {
        const a = (k / 40) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        pts.push(v3(cx + Math.sign(c) * Math.pow(Math.abs(c), 0.75) * 0.0235, Math.sign(s) * Math.pow(Math.abs(s), 0.75) * 0.0185, -Math.abs(cx + c * 0.0235) * 0.12));
      }
      return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 64, 0.0013, 6, true), mat);
    };
    g.add(rim(0.0325), rim(-0.0325));
    const bar = (pts: THREE.Vector3[]) => g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.0013, 6), mat));
    bar([v3(-0.0095, 0.004, -0.001), v3(0, 0.0065, 0.001), v3(0.0095, 0.004, -0.001)]);
    for (const s of [1, -1]) bar([v3(s * 0.0555, 0.006, -0.007), v3(s * 0.066, 0.007, -0.014), v3(s * 0.0745, 0.006, -0.05), v3(s * 0.0755, 0.002, -0.1)]);
    const head = this.rp.Head;
    g.position.set(0, 1.65 - head.y, 0.166 - head.z);
    const holder = new THREE.Group();
    holder.quaternion.copy(this.rq.Head).invert();
    holder.add(g);
    this.b.Head.add(holder);
    this.gBase = g.position.clone();
  }

  style(patch: Partial<TeacherStyle>) {
    Object.assign(this.opt, patch);
    if (!this.ready) return;
    const M = this.M;
    const o = this.opt;
    const mat = (n: string) => M[n].material as THREE.MeshStandardMaterial;
    for (const h of ["bob02", "long01", "pony"]) {
      M[h].visible = o.hair === h;
      mat(h)
        .color.set(o.hairColor)
        .multiplyScalar(h === "bob02" ? 1.5 : h === "pony" ? 1.7 : 2.1);
    }
    const hc = new THREE.Color(o.hairColor);
    const col = M.head.geometry.attributes.color as THREE.BufferAttribute;
    for (let k = 0; k < this.scalp.length; k++) {
      const w = this.scalp[k];
      col.setXYZ(k, 1 + (hc.r * 2.2 - 1) * w, 1 + (hc.g * 2.2 - 1) * w, 1 + (hc.b * 2.2 - 1) * w);
    }
    col.needsUpdate = true;
    mat("brows").color.copy(hc.clone().multiplyScalar(0.55));
    M.locks.visible = o.hair === "long01";
    mat("locks").color.set(o.hairColor).multiplyScalar(2.1);
    const aodai = o.outfit === "aodai";
    M.topA.visible = M.pantsA.visible = aodai;
    M.top.visible = M.pants.visible = !aodai;
    for (const n of ["sleeves", "collar", "taF", "taB"]) M[n].visible = aodai;
    for (const n of ["top", "topA", "sleeves", "collar", "taF", "taB"]) mat(n).color.set(o.cloth);
    const key = o.cloth + o.flower;
    if (this.embC !== key) {
      this.embC = key;
      const first = !mat("taF").map;
      mat("taF").map = this.embroider(o.cloth, o.flower);
      if (first) mat("taF").needsUpdate = true;
    }
    mat("taF").color.set("#fff");
    mat("pantsA").color.set("#f4f1ea");
    mat("pants").color.set(aodai ? "#f4f1ea" : "#2d3a52");
    this.glasses.visible = o.glasses;
  }

  /** Fits the head to a photo (see face.ts); null puts the original face back. */
  applyFace(fit: FaceFit | null, likeness = 0.85, pts?: Float32Array) {
    const M = this.M;
    const head = M.head.material as THREE.MeshStandardMaterial;
    if (!fit || !pts) {
      for (const n of ["head", "brows", "lashes", "eyes", "teeth", "tongue"]) {
        (M[n].geometry.attributes.position.array as Float32Array).set(M[n].userData.rest as Float32Array);
        M[n].geometry.attributes.position.needsUpdate = true;
      }
      head.map = this.baseHead;
      head.needsUpdate = true;
      (M.limbs.material as THREE.MeshStandardMaterial).color.set("#fff");
      this.glasses.position.copy(this.gBase);
      return;
    }
    const disp = fit.disp;
    const N = 468;
    const offset = (x: number, y: number, z: number, out: number[]) => {
      let wsum = 0;
      let dx = 0;
      let dy = 0;
      let dz = 0;
      let nearest = 9;
      for (let k = 0; k < N; k++) {
        const ex = x - pts[k * 3];
        const ey = y - pts[k * 3 + 1];
        const ez = (z - pts[k * 3 + 2]) * 0.8;
        const d = ex * ex + ey * ey + ez * ez;
        if (d < nearest) nearest = d;
        const w = 1 / (d * d + 3e-9);
        wsum += w;
        dx += w * disp[k * 3];
        dy += w * disp[k * 3 + 1];
        dz += w * disp[k * 3 + 2];
      }
      const fall = likeness * Math.exp(-(Math.max(0, Math.sqrt(nearest) - 0.006) ** 2) / 0.0018);
      out[0] = (dx / wsum) * fall;
      out[1] = (dy / wsum) * fall;
      out[2] = (dz / wsum) * fall;
    };
    const o = [0, 0, 0];
    for (const n of ["head", "brows", "lashes"]) {
      const rest = M[n].userData.rest as Float32Array;
      const arr = M[n].geometry.attributes.position.array as Float32Array;
      for (let k = 0; k < rest.length; k += 3) {
        offset(rest[k], rest[k + 1], rest[k + 2], o);
        arr[k] = rest[k] + o[0];
        arr[k + 1] = rest[k + 1] + o[1];
        arr[k + 2] = rest[k + 2] + o[2];
      }
      M[n].geometry.attributes.position.needsUpdate = true;
    }
    const avg = (ids: number[]) => {
      let x = 0;
      let y = 0;
      let z = 0;
      for (const k of ids) {
        x += disp[k * 3];
        y += disp[k * 3 + 1];
        z += disp[k * 3 + 2];
      }
      return [(x / ids.length) * likeness, (y / ids.length) * likeness, (z / ids.length) * likeness];
    };
    const eyeR = avg([33, 133, 159, 145, 158, 153]);
    const eyeL = avg([263, 362, 386, 374, 385, 380]);
    const mouth = avg([61, 291, 0, 17]);
    {
      const rest = M.eyes.userData.rest as Float32Array;
      const arr = M.eyes.geometry.attributes.position.array as Float32Array;
      for (let k = 0; k < rest.length; k += 3) {
        const d = rest[k] > 0 ? eyeL : eyeR;
        arr[k] = rest[k] + d[0];
        arr[k + 1] = rest[k + 1] + d[1];
        arr[k + 2] = rest[k + 2] + d[2] - 6e-4;
      }
      M.eyes.geometry.attributes.position.needsUpdate = true;
    }
    for (const n of ["teeth", "tongue"]) {
      const rest = M[n].userData.rest as Float32Array;
      const arr = M[n].geometry.attributes.position.array as Float32Array;
      for (let k = 0; k < rest.length; k += 3) {
        arr[k] = rest[k];
        arr[k + 1] = rest[k + 1] + mouth[1];
        arr[k + 2] = rest[k + 2] + Math.min(0, mouth[2]);
      }
      M[n].geometry.attributes.position.needsUpdate = true;
    }
    this.glasses.position.y = this.gBase.y + (eyeL[1] + eyeR[1]) / 2;
    const t = this.faceTex?.image === fit.canvas ? this.faceTex : new THREE.CanvasTexture(fit.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.anisotropy = 8;
    t.needsUpdate = true;
    this.faceTex = t;
    head.map = t;
    head.needsUpdate = true;
    (M.limbs.material as THREE.MeshStandardMaterial).color.setRGB(fit.ratio[0], fit.ratio[1], fit.ratio[2], THREE.LinearSRGBColorSpace);
  }

  /** The head's original texture, the base the photo is painted onto. */
  get headImage(): CanvasImageSource | null {
    return (this.baseHead?.image as CanvasImageSource) ?? null;
  }

  mount(el: HTMLElement) {
    this.host = el;
    el.append(this.canvas);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
      this.last = now;
      this.frame(now / 1000, dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.canvas.remove();
    this.r.dispose();
  }

  private resize() {
    const w = this.host?.clientWidth;
    const h = this.host?.clientHeight;
    if (!w || !h) return;
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.r.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }

  private frame(t: number, dt: number) {
    if (!this.ready || !this.host?.clientWidth) return;
    const b = this.b;
    const k = Math.min(1, dt * 5.2);
    const qa = new THREE.Quaternion();
    const qb = new THREE.Quaternion();
    const eul = new THREE.Euler();
    const talking = this.talking;
    let pose = this.pose;
    if (pose === "talk") {
      if (talking && t > this.nextBeat) {
        let p;
        do p = TALK_POSES[(Math.random() * TALK_POSES.length) | 0];
        while (p === this.talkPose);
        this.talkPose = p;
        this.nextBeat = t + 1.3 + Math.random() * 1.7;
      }
      if (!talking && t > this.nextBeat + 0.6) this.talkPose = "rest";
      pose = this.talkPose;
    }
    let arms = POSES[pose] ?? POSES.rest;
    if (this.opt.book) arms = ["hold", arms[1] === "rest" && arms[0] !== "rest" && arms[0] !== "down" ? ({ open: "open", up: "up", side: "side" } as Record<string, string>)[arms[0]] || "holdR" : arms[1] === "rest" || arms[1] === "down" ? "holdR" : arms[1]];
    const breathe = Math.sin(t * 1.7);
    const rot = (n: string, x: number, y: number, z: number) => {
      eul.set(x, y, z, "YXZ");
      qa.setFromEuler(eul);
      const q0 = this.rq[n];
      b[n].quaternion.copy(this.rl[n]).multiply(q0.clone().invert().multiply(qa).multiply(q0));
    };
    const nod = talking ? Math.sin(t * 4.3) * 0.022 + Math.sin(t * 2.3) * 0.02 : 0;
    const sway = Math.sin(t * 0.55) * 0.02;
    const listen = pose === "listen" ? 0.1 : 0;
    rot("Hips", 0, sway, 0);
    rot("Spine", 0.01 + breathe * 0.006, 0, sway * 0.6);
    rot("Spine1", breathe * 0.008 + listen * 0.4, 0, 0);
    rot("Spine2", -0.02 + breathe * 0.006, 0, 0);
    rot("Neck", 0.02 + nod * 0.5 + listen, 0, listen * 0.8);
    rot("Head", nod, talking ? Math.sin(t * 1.1) * 0.04 : 0, (talking ? Math.sin(t * 0.9) * 0.035 : Math.sin(t * 0.5) * 0.02) + listen);
    this.root.updateMatrixWorld(true);

    (["Left", "Right"] as const).forEach((side, i) => {
      const key = side[0] as "L" | "R";
      const target = ARM[arms[i]];
      const d = (a: V3) => dir(side === "Left" ? a : mirror(a));
      let st = this.arm[key];
      if (!st) st = this.arm[key] = { u: d(target.u), f: d(target.f), h: d(target.h), c: target.c, i: target.idx ? 0 : target.c, r: 0 };
      const jig = talking ? 0.045 : 0.012;
      const fw = d(target.f);
      fw.y += Math.sin(t * 3.7 + i * 2) * jig;
      fw.x += Math.sin(t * 2.3 + i) * jig;
      const hw = d(target.h);
      if (arms[i] === "wave") {
        fw.x += Math.sin(t * 7) * 0.16;
        hw.x += Math.sin(t * 7 - 0.5) * 0.3;
      }
      st.u.lerp(d(target.u), k).normalize();
      st.f.lerp(fw.normalize(), k).normalize();
      st.h.lerp(hw.normalize(), k).normalize();
      st.c += (target.c - st.c) * k;
      st.i += ((target.idx ? 0.02 : target.c) - st.i) * k;
      const chest = b.Spine2.getWorldQuaternion(new THREE.Quaternion()).multiply(this.rq.Spine2.clone().invert());
      rot(side + "Shoulder", 0, 0, (side === "Left" ? 1 : -1) * Math.max(0, st.u.y + 0.75) * 0.35);
      b[side + "Shoulder"].updateMatrixWorld(true);
      const aim = (n: string, from: THREE.Vector3, to: THREE.Vector3) => {
        qa.setFromUnitVectors(from, to.clone().applyQuaternion(chest)).multiply(this.rq[n]);
        b[n].parent!.getWorldQuaternion(qb);
        b[n].quaternion.copy(qb.invert().multiply(qa));
        b[n].updateMatrixWorld(true);
      };
      aim(side + "Arm", this.dirR[side].u, st.u);
      aim(side + "ForeArm", this.dirR[side].f, st.f);
      aim(side + "Hand", this.dirR[side].h, st.h);
      st.r += ((target.r ?? 0) - st.r) * k;
      if (st.r > 0.01) {
        const roll = (n: string, a: number, axis: THREE.Vector3) => {
          qa.setFromAxisAngle(axis, (side === "Left" ? 1 : -1) * a);
          b[n].getWorldQuaternion(qb);
          qa.multiply(qb);
          b[n].parent!.getWorldQuaternion(qb);
          b[n].quaternion.copy(qb.invert().multiply(qa));
          b[n].updateMatrixWorld(true);
        };
        roll(side + "ForeArm", st.r * 0.5, st.f.clone().applyQuaternion(chest));
        roll(side + "Hand", st.r * 0.5, st.h.clone().applyQuaternion(chest));
      }
      for (const finger of ["Index", "Middle", "Ring", "Pinky"])
        for (let j = 1; j < 4; j++) {
          const n = `${side}Hand${finger}${j}`;
          if (!b[n]) continue;
          const curl = (finger === "Index" ? st.i : st.c) * (j === 1 ? 0.55 : 0.7);
          qa.setFromAxisAngle(this.fing[side].ax, (side === "Left" ? -1 : 1) * curl);
          const q0 = this.rq[n];
          b[n].quaternion.copy(this.rl[n]).multiply(q0.clone().invert().multiply(qa).multiply(q0));
        }
    });

    this.book.visible = this.opt.book;
    if (this.opt.book) {
      const chest = b.Spine2.getWorldQuaternion(new THREE.Quaternion()).multiply(this.rq.Spine2.clone().invert());
      b.LeftHand.getWorldPosition(this.book.position);
      this.book.position.add(v3(-0.112, 0.036, 0.05).applyQuaternion(chest));
      this.book.quaternion.copy(chest);
    }

    // Face: blink, smile, and a mouth that follows the voice.
    this.blink -= dt;
    let blink = 0;
    if (this.blink < 0.16) blink = Math.sin((Math.PI * Math.max(0, this.blink)) / 0.16);
    if (this.blink <= 0) this.blink = 1.8 + Math.random() * 3.6;
    const open = talking ? this.mouth() : 0;
    this.jaw += (open - this.jaw) * Math.min(1, dt * 20);
    const smile = Math.min(0.55, this.mood) * (this.faceTex ? 0.7 : 1) * (talking ? 0.4 : 1);
    const morph: Record<string, number> = {
      jawOpen: talking ? this.jaw * 0.32 : 0.03,
      viseme_aa: this.jaw * 0.2,
      viseme_E: this.jaw * 0.12,
      viseme_SS: talking ? 0 : Math.max(0, this.mood - 0.22) * 1.05,
      eyeBlinkLeft: blink + this.mood * 0.06,
      eyeBlinkRight: blink + this.mood * 0.06,
      mouthSmileLeft: smile,
      mouthSmileRight: smile,
      eyeSquintLeft: smile * 0.3,
      eyeSquintRight: smile * 0.3,
      cheekSquintLeft: this.mood * 0.5,
      cheekSquintRight: this.mood * 0.5,
      browInnerUp: (talking ? 0.1 + Math.max(0, Math.sin(t * 1.9)) * 0.3 : 0.15) + (pose === "listen" ? 0.3 : 0),
      browOuterUpLeft: 0.12,
      browOuterUpRight: 0.12,
    };
    for (const m of [this.M.head, this.M.brows, this.M.lashes, this.M.teeth, this.M.tongue]) {
      const dict = m.morphTargetDictionary;
      if (dict && m.morphTargetInfluences) for (const n in dict) m.morphTargetInfluences[dict[n]] = morph[n] ?? 0;
    }

    // Camera: the whole teacher, a little from above.
    const cam = this.cam;
    let height = 1.34;
    if (height * cam.aspect < 0.86) height = 0.86 / cam.aspect;
    const y = 1.835 - height / 2;
    const dist = height / 2 / Math.tan((cam.fov * Math.PI) / 360);
    cam.position.set(0, y + 0.06, dist);
    cam.lookAt(0, y, 0);
    this.root.rotation.y += (this.yaw - this.root.rotation.y) * Math.min(1, dt * 8);
    this.r.render(this.s, cam);
  }
}
