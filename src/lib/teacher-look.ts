// Dressing the Pro teacher's figure (public/models/teacher.vrm), in the studio and the classroom: hairstyle and
// colour, outfit and colour, embroidery, book, glasses, and features taken from a photo. The model
// has one hairstyle and one outfit; the others are made here from its own hair strands and body.
// Coordinates are the model's own: metres, y up, she faces -z, arms out along x.
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { canvasTexture, type Pose } from "./teacher-rig";
import type { PhotoFeatures } from "./teacher-photo";

export interface TeacherLook {
  hair: "long" | "shoulder" | "pony";
  hairColor: string;
  outfit: "jacket" | "aodai" | "tee";
  /** null: the outfit's own colour. */
  cloth: string | null;
  book: boolean;
  flower: boolean;
  glasses: boolean;
}

/** The model's own hair colour. */
export const NATURAL_HAIR = "#1a1412";
export const OUTFIT_COLOR: Record<TeacherLook["outfit"], string> = { jacket: "#9ba57c", aodai: "#0d8683", tee: "#f4f1ea" };
/** The teacher as her model was made. */
export const DEFAULT_LOOK: TeacherLook = { hair: "long", hairColor: NATURAL_HAIR, outfit: "jacket", cloth: null, book: false, flower: true, glasses: false };

const LOOK_KEY = "teacher-look";

/** The look chosen in the studio, kept in this browser. */
export function savedLook(): TeacherLook {
  try {
    const s = JSON.parse(localStorage.getItem(LOOK_KEY) ?? "{}") as Partial<TeacherLook>;
    const color = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
    return {
      hair: s.hair === "shoulder" || s.hair === "pony" ? s.hair : "long",
      hairColor: color(s.hairColor) ? s.hairColor : DEFAULT_LOOK.hairColor,
      outfit: s.outfit === "aodai" || s.outfit === "tee" ? s.outfit : "jacket",
      cloth: color(s.cloth) ? s.cloth : null,
      book: s.book ?? DEFAULT_LOOK.book,
      flower: s.flower ?? DEFAULT_LOOK.flower,
      glasses: s.glasses ?? DEFAULT_LOOK.glasses,
    };
  } catch {
    return { ...DEFAULT_LOOK };
  }
}

export function saveLook(look: TeacherLook) {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(look));
  } catch {}
}

/** The left arm carrying an open book in front of her, whatever the right one does. */
export const HOLD_BOOK: Partial<Pose> = { lU: [-0.3, 0, -1.2], lL: [0, -1.35, 0], lH: [-0.9, 0, 0], lF: [0.2, 0.25, 0.05] };

const wardrobes = new WeakMap<VRM, TeacherWardrobe>();
/** Dresses the classroom's teacher, who is kept between lessons; null when she wears her own look. */
export function dressTeacher(vrm: VRM, look: TeacherLook): TeacherWardrobe | null {
  let w = wardrobes.get(vrm) ?? null;
  if (!w) {
    const own = (Object.keys(DEFAULT_LOOK) as (keyof TeacherLook)[]).every((k) => k === "flower" || look[k] === DEFAULT_LOOK[k]);
    if (own) return null;
    w = new TeacherWardrobe(vrm);
    wardrobes.set(vrm, w);
  }
  w.apply(look);
  return w;
}

type V3 = [number, number, number];
type Skinned = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
/** The parts of the MToon material used here. */
type Toon = THREE.ShaderMaterial & { map: THREE.Texture | null; shadeMultiplyTexture: THREE.Texture | null; color: THREE.Color; shadeColorFactor: THREE.Color; outlineColorFactor: THREE.Color; outlineWidthFactor: number };

/** Size of the mask of her top. */
const MASK = 256;
/** Height the áo dài's panels swing from. */
const HINGE_Y = 0.85;
/** Height of the T-shirt's hem, below the skirt's waistband. */
const TEE_HEM = 0.915;
/** Below this height the T-shirt hangs free of the body. */
const HANG_Y = 1.13;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const materials = (m: Skinned) => (Array.isArray(m.material) ? m.material : [m.material]) as Toon[];
const rgb = (hex: string): V3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as V3;

export class TeacherWardrobe {
  private meshes: Skinned[] = [];
  private body: Skinned;
  private skeleton: THREE.Skeleton;
  private bones = new Map<string, number>();
  private bodyIndex: number[];
  private hair: Skinned;
  private hairStyles = new Map<TeacherLook["hair"], { position: Float32Array; index: Uint16Array; weight: Float32Array }>();
  private tie: THREE.Mesh;
  private aodai: Skinned[] = [];
  private tee: Skinned[] = [];
  private frontPanel!: Skinned;
  /** The áo dài's panels hang from these; her legs push them as she walks. */
  private hinges = { front: new THREE.Bone(), back: new THREE.Bone() };
  private panelSkeleton!: THREE.Skeleton;
  private book = makeBook();
  private glasses = makeGlasses();
  private painters = new Map<string, Painter>();
  private faceRest: Float32Array;
  private look: TeacherLook = { ...DEFAULT_LOOK };
  private photo: PhotoFeatures | null = null;
  private likeness = 0;
  private hairLine: number;
  private painted = "";
  private embroidered = "";
  private top: Uint8Array | null = null;
  private draped: { ids: Map<number, number>; points: V3[]; normals: V3[] } | null = null;

  constructor(private vrm: VRM) {
    vrm.scene.updateMatrixWorld(true);
    vrm.scene.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) this.meshes.push(o as Skinned);
    });
    this.body = this.mesh("BodySkin");
    this.hair = this.mesh("Hair");
    this.skeleton = this.body.skeleton;
    this.skeleton.bones.forEach((b, i) => this.bones.set(b.name, i));
    this.bodyIndex = Array.from(this.body.geometry.index!.array);
    this.faceRest = Float32Array.from(this.mesh("FaceSkin").geometry.attributes.position.array);

    this.hairLine = materials(this.hair)[1]?.outlineWidthFactor ?? 0;
    const hip = this.inBone("J_Bip_C_Hips", [0, HINGE_Y, -0.007]);
    const inverse = new THREE.Matrix4().makeTranslation(0, -HINGE_Y, 0.007);
    for (const h of [this.hinges.front, this.hinges.back]) {
      h.position.set(...hip);
      this.bone("J_Bip_C_Hips").add(h);
    }
    this.panelSkeleton = new THREE.Skeleton([...this.skeleton.bones, this.hinges.front, this.hinges.back], [...this.skeleton.boneInverses, inverse, inverse.clone()]);
    this.makeHairStyles();
    this.makeOutfits();
    this.tie = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.007, 10, 24), new THREE.MeshStandardMaterial({ color: "#1b3154", roughness: 0.7 }));
    this.tie.position.set(...this.inBone("J_Bip_C_Head", [0, 1.4, 0.157]));
    this.tie.rotation.x = -0.35;
    this.bone("J_Bip_C_Head").add(this.tie);
    this.glasses.position.set(...this.inBone("J_Bip_C_Head", [0, 1.379, -0.098]));
    this.bone("J_Bip_C_Head").add(this.glasses);
    vrm.scene.add(this.book);
    for (const o of [this.tie, ...this.book.children, ...this.glasses.children]) o.castShadow = true;
    this.apply(this.look);
  }

  apply(look: TeacherLook) {
    this.look = { ...look };
    const { hair, outfit } = look;
    const style = this.hairStyles.get(hair)!;
    const g = this.hair.geometry;
    for (const [name, data] of [
      ["position", style.position],
      ["skinIndex", style.index],
      ["skinWeight", style.weight],
    ] as const) {
      g.attributes[name].array.set(data);
      g.attributes[name].needsUpdate = true;
    }
    // The gathered strands lie close together: no line around each.
    const line = materials(this.hair)[1];
    if (line) line.outlineWidthFactor = this.hairLine * (hair === "long" ? 1 : 0);
    this.tie.visible = hair === "pony";

    this.mesh("Jacket").visible = outfit === "jacket";
    this.mesh("Skirt").visible = outfit !== "aodai";
    this.aodai.forEach((m) => (m.visible = outfit === "aodai"));
    this.tee.forEach((m) => (m.visible = outfit === "tee"));
    // Skin that is under the clothes isn't drawn, so it can't show through them.
    const p = this.body.geometry.attributes.position;
    const covered = (i: number) => {
      const x = Math.abs(p.getX(i));
      const y = p.getY(i);
      if (outfit === "aodai") return x < 0.5 && y < 1.262;
      if (outfit === "tee") return x < 0.17 && y > 0.7 && y < 1.252 + 0.3 * p.getZ(i);
      return false;
    };
    const index: number[] = [];
    for (let i = 0; i < this.bodyIndex.length; i += 3) {
      const tri = this.bodyIndex.slice(i, i + 3);
      if (!tri.every(covered)) index.push(...tri);
    }
    this.body.geometry.setIndex(index);
    this.body.geometry.clearGroups();
    materials(this.body).forEach((_, k) => this.body.geometry.addGroup(0, index.length, k));

    const cloth = look.cloth ?? OUTFIT_COLOR[outfit];
    for (const m of [...this.aodai, ...this.tee]) if (m.userData.cloth) tint(m, cloth);
    const key = cloth + look.flower;
    if (outfit === "aodai" && key !== this.embroidered) {
      this.embroidered = key;
      const mat = materials(this.frontPanel)[0];
      mat.map?.dispose();
      mat.map = mat.shadeMultiplyTexture = embroider(cloth, look.flower);
      // The colour is in the picture.
      mat.color.set("#fff");
      mat.shadeColorFactor.set("#c9bfc6");
    }
    this.glasses.visible = look.glasses;
    this.book.visible = look.book;
    this.paint();
  }

  /** Moves her features toward a photo's; `likeness` 0..1. null puts her own back. */
  applyPhoto(photo: PhotoFeatures | null, likeness: number) {
    this.photo = photo;
    this.likeness = photo ? likeness : 0;
    const attr = this.mesh("FaceSkin").geometry.attributes.position as THREE.BufferAttribute;
    const out = attr.array as Float32Array;
    out.set(this.faceRest);
    if (photo) for (let i = 0; i < out.length; i += 3) reshape(out, i, photo, this.likeness);
    // The face's parts share their points, but not always the attribute object.
    for (const m of this.meshes) {
      const a = m.geometry.attributes.position as THREE.BufferAttribute;
      if (m.geometry.morphAttributes.position?.length && a.count === attr.count) {
        if (a !== attr) (a.array as Float32Array).set(out);
        a.needsUpdate = true;
      }
    }
    this.paint();
  }

  /** Moves the clothes and the book with her; call after the pose is updated. */
  update(dt: number) {
    if (this.look.outfit === "aodai") this.swingPanels(dt);
    if (!this.book.visible) return;
    const p = this.vrm.scene.worldToLocal(this.vrm.humanoid.getRawBoneNode("leftHand")!.getWorldPosition(new THREE.Vector3()));
    this.book.position.set(p.x + 0.035, p.y + 0.035, p.z - 0.075);
  }

  /** Lets the front panel ride on the leg that is forward, and the back one on the leg behind. */
  private swingPanels(dt: number) {
    const hips = this.bone("J_Bip_C_Hips");
    hips.updateWorldMatrix(true, true);
    const p = new THREE.Vector3();
    let front = 0;
    let back = 0;
    for (const s of ["L", "R"]) {
      const top = this.worldOf(`J_Bip_${s}_UpperLeg`).sub(this.worldOf("J_Bip_C_Hips"));
      for (const part of ["LowerLeg", "Foot"]) {
        const name = `J_Bip_${s}_${part}`;
        const rest = this.worldOf(name).sub(this.worldOf(`J_Bip_${s}_UpperLeg`));
        hips.worldToLocal(this.bone(name).getWorldPosition(p)).sub(top);
        // Forward is -z.
        const angle = Math.atan2(-p.z, -p.y) - Math.atan2(-rest.z, -rest.y);
        front = Math.max(front, angle);
        back = Math.max(back, -angle);
      }
    }
    // Pushed out at once, falls back softly.
    const { front: f, back: b } = this.hinges;
    const fall = Math.min(1, dt * 7);
    f.rotation.x = Math.max(front, lerp(f.rotation.x, front, fall));
    b.rotation.x = -Math.max(back, lerp(-b.rotation.x, back, fall));
  }

  dispose() {
    this.vrm.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as Toon[]) {
        m.map?.dispose();
        m.shadeMultiplyTexture?.dispose();
        m.dispose();
      }
    });
    this.painters.forEach((p) => p.texture.dispose());
  }

  // ---------------------------------------------------------------- colours

  /** Repaints the hair, skin, lips and jacket textures for the chosen colours. */
  private paint() {
    const { hairColor } = this.look;
    const jacket = this.look.outfit === "jacket" ? this.look.cloth : null;
    const k = this.likeness;
    const key = [hairColor, jacket, this.photo ? k : 0, this.photo?.skin, this.photo?.lips].join();
    if (key === this.painted) return;
    this.painted = key;
    const natural = hairColor === NATURAL_HAIR;
    // Her own black is painted at a brightness of 54; other colours start from there, and duller
    // than asked for because the lights and tone mapping make browns redder.
    const asked = rgb(hairColor);
    const grey = (asked[0] + asked[1] + asked[2]) / 3;
    const hc = asked.map((c) => (lerp(c, grey, 0.3) * (54 + Math.max(0, grey - 21) * 0.45)) / Math.max(1, grey)) as V3;
    const mix = (r: V3 | undefined): V3 => (r ? (r.map((v) => lerp(1, v, k)) as V3) : [1, 1, 1]);
    const skin = mix(this.photo?.skin);
    const lips = mix(this.photo?.lips);
    // Hair painted at a brightness of about 54: keep its strands, change its colour.
    const hairAt = (px: Uint8ClampedArray, i: number, w: number) => {
      const l = (px[i] + px[i + 1] + px[i + 2]) / 3 / 54;
      for (let c = 0; c < 3; c++) px[i + c] = lerp(px[i + c], hc[c] * Math.pow(l, 0.8), w);
    };
    const skinAt = (px: Uint8ClampedArray, i: number, ratio: V3, w = 1) => {
      for (let c = 0; c < 3; c++) px[i + c] *= lerp(1, ratio[c], w);
    };
    const dark = (px: Uint8ClampedArray, i: number) => 1 - smooth(75, 150, (px[i] + px[i + 1] + px[i + 2]) / 3);

    this.painter("Hair").paint((px, i) => !natural && hairAt(px, i, 1));
    this.painter("FaceSkin").paint((px, i, u, v) => {
      // The scalp is painted above the forehead and behind the cheeks; the dark lines near the eyes are lashes.
      const eyes = v > 0.4 && u > 0.2 && u < 0.8;
      const w = v < 0.58 && !eyes ? dark(px, i) : 0;
      if (w < 1 && k) skinAt(px, i, Math.hypot((u - 0.5) / 0.055, (v - 0.752) / 0.028) < 1 && px[i] - px[i + 1] > 45 ? lips : skin);
      if (w > 0 && !natural) hairAt(px, i, w);
    });
    const body = this.painter("BodySkin");
    const top = this.topMask();
    body.paint((px, i, u, v) => {
      const w = v > 0.76 && u > 0.36 && u < 0.64 ? dark(px, i) : 0;
      if (w > 0 && !natural) hairAt(px, i, w);
      else if (k) {
        // Her white top and socks are painted on the same picture: they are less pink than skin.
        if (!top[Math.floor(v * MASK) * MASK + Math.floor(u * MASK)]) skinAt(px, i, skin, (u < 0.235 || u > 0.765) && v < 0.94 ? 1 : smooth(11, 19, body.pinkness(u, v)));
      }
    });
    const jc = jacket ? rgb(jacket) : null;
    this.painter("Jacket").paint((px, i) => {
      if (!jc) return;
      const l = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 158;
      for (let c = 0; c < 3; c++) px[i + c] = jc[c] * l;
    });
    const outline = materials(this.hair)[1];
    outline?.outlineColorFactor.set(natural ? "#000000" : hairColor).multiplyScalar(0.25);
    const brow = materials(this.mesh("Brow"))[0];
    brow.color.set(natural ? "#ffffff" : hairColor).lerp(new THREE.Color("#ffffff"), natural ? 0 : 0.35);
  }

  /** Where on the body's picture the front and back of her top are (they are not skin). */
  private topMask() {
    if (this.top) return this.top;
    const c = document.createElement("canvas");
    c.width = c.height = MASK;
    const g = c.getContext("2d")!;
    const { position: p, uv } = this.body.geometry.attributes;
    for (let i = 0; i < this.bodyIndex.length; i += 3) {
      const tri = this.bodyIndex.slice(i, i + 3);
      if (!tri.every((k) => Math.abs(p.getX(k)) < 0.13 && p.getY(k) > 0.8 && p.getY(k) < 1.185)) continue;
      g.beginPath();
      tri.forEach((k) => g.lineTo(uv.getX(k) * MASK, uv.getY(k) * MASK));
      g.closePath();
      g.fill();
      g.stroke();
    }
    const d = g.getImageData(0, 0, MASK, MASK).data;
    return (this.top = Uint8Array.from({ length: MASK * MASK }, (_, i) => (d[i * 4 + 3] > 0 ? 1 : 0)));
  }

  /** The editable picture behind a material's texture. */
  private painter(name: string) {
    let p = this.painters.get(name);
    if (!p) {
      const all = this.meshes.filter((m) => materials(m)[0].name === name).flatMap(materials);
      p = new Painter(all[0].map!);
      for (const m of all) {
        const base = m.map;
        if (m.shadeMultiplyTexture && m.shadeMultiplyTexture.source === base?.source) m.shadeMultiplyTexture = p.texture;
        if (base) m.map = p.texture;
      }
      this.painters.set(name, p);
    }
    return p;
  }

  // ---------------------------------------------------------------- hair

  /**
   * Seven strands hang from the head, each on its own chain of bones. Shoulder length shortens
   * them; the ponytail gathers the back ones into a tail behind the head.
   */
  private makeHairStyles() {
    const g = this.hair.geometry;
    const pos = g.attributes.position;
    const si = g.attributes.skinIndex;
    const sw = g.attributes.skinWeight;
    const n = pos.count;
    const bones = this.hair.skeleton.bones;
    const at = bones.map((_, i) => restOf(this.hair.skeleton, i));
    const head = bones.findIndex((b) => b.name === "J_Bip_C_Head");
    const chains = new Map<string, number[]>();
    bones.forEach((b, i) => {
      const m = /^(Hair_\w+)_(\d+)$/.exec(b.name);
      if (m) (chains.get(m[1]) ?? chains.set(m[1], []).get(m[1])!)[Number(m[2])] = i;
    });
    // Which strand each vertex belongs to ("" for the hair on the head).
    const strand: string[] = [];
    for (let i = 0; i < n; i++) {
      let best = 0;
      for (let k = 1; k < 4; k++) if (sw.getComponent(i, k) > sw.getComponent(i, best)) best = k;
      strand.push(/^(Hair_\w+)_\d+$/.exec(bones[si.getComponent(i, best)].name)?.[1] ?? "");
    }
    const original = () => {
      const position = new Float32Array(n * 3);
      const index = new Uint16Array(n * 4);
      const weight = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) position[i * 3 + k] = pos.getComponent(i, k);
        for (let k = 0; k < 4; k++) {
          index[i * 4 + k] = si.getComponent(i, k);
          weight[i * 4 + k] = sw.getComponent(i, k);
        }
      }
      return { position, index, weight };
    };
    /** Hangs a vertex on the part of a chain at its height (on the head above the chain). */
    const hang = (s: ReturnType<typeof original>, i: number, chain: number[]) => {
      const y = s.position[i * 3 + 1];
      let a = head;
      let b = chain[0];
      let t = smooth(at[chain[0]].y + 0.03, at[chain[0]].y - 0.01, y);
      for (let k = 0; k + 1 < chain.length && y < at[chain[k]].y - 0.01; k++) {
        a = chain[k];
        b = chain[k + 1];
        t = Math.min(1, (at[a].y - y) / Math.max(0.001, at[a].y - at[b].y));
      }
      s.index.set([a, b, 0, 0], i * 4);
      s.weight.set([1 - t, t, 0, 0], i * 4);
    };
    /** The middle (x, z) of a strand at a height. */
    const middle = (chain: number[], y: number): [number, number] => {
      let k = 0;
      while (k + 2 < chain.length && y < at[chain[k + 1]].y) k++;
      const [a, b] = [at[chain[k]], at[chain[k + 1]]];
      const f = Math.max(0, Math.min(1, (a.y - y) / Math.max(0.001, a.y - b.y)));
      return [lerp(a.x, b.x, f), lerp(a.z, b.z, f)];
    };
    const shorten = (s: ReturnType<typeof original>, i: number, chain: number[], k: number) => {
      const y = s.position[i * 3 + 1];
      const top = 1.335;
      if (y >= top) return;
      const to = top - (top - y) * k;
      // Follow the strand's own path, only less far.
      const [ax, az] = middle(chain, y);
      const [bx, bz] = middle(chain, to);
      s.position[i * 3] += bx - ax;
      s.position[i * 3 + 1] = to;
      s.position[i * 3 + 2] += bz - az;
      hang(s, i, chain);
    };

    this.hairStyles.set("long", original());

    const bob = original();
    for (let i = 0; i < n; i++) if (strand[i]) shorten(bob, i, chains.get(strand[i])!, strand[i].includes("Front") ? 0.4 : 0.34);
    this.hairStyles.set("shoulder", bob);

    const pony = original();
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.395, 0.12),
      new THREE.Vector3(0, 1.402, 0.165),
      new THREE.Vector3(0, 1.365, 0.2),
      new THREE.Vector3(0, 1.25, 0.192),
      new THREE.Vector3(0, 1.12, 0.165),
      new THREE.Vector3(0, 0.99, 0.155),
    ]);
    const back = [...chains.keys()].filter((c) => c.includes("Back"));
    const p = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const name = strand[i];
      const [x, y, z] = [0, 1, 2].map((k) => pos.getComponent(i, k));
      if (name.includes("Front")) {
        // Two thin locks stay loose at the temples.
        const [cx, cz] = middle(chains.get(name)!, y);
        const w = 1 - 0.65 * smooth(1.36, 1.25, y);
        pony.position[i * 3] = cx + (x - cx) * w;
        pony.position[i * 3 + 2] = cz + (z - cz) * w;
        shorten(pony, i, chains.get(name)!, 0.24);
      } else if (name) {
        const chain = chains.get(name)!;
        const t = Math.max(0, Math.min(1, (1.345 - y) / 0.46));
        const [cx, cz] = middle(chain, y);
        path.getPointAt(t, p);
        const full = smooth(0.06, 0.4, t) * (1 - 0.45 * smooth(0.55, 1, t));
        const a = (back.indexOf(name) / back.length) * Math.PI * 2;
        const r = 0.004 + 0.02 * full;
        const w = 0.18 + 0.42 * full;
        pony.position[i * 3] = p.x + Math.cos(a) * r + (x - cx) * w;
        pony.position[i * 3 + 1] = p.y;
        pony.position[i * 3 + 2] = p.z + Math.sin(a) * r * 0.8 + (z - cz) * w;
        hang(pony, i, chains.get("Hair_BackC")!);
      } else {
        // The hair around the neck is swept up under the plait.
        const w = smooth(1.385, 1.345, y) * smooth(-0.03, 0.04, z);
        pony.position[i * 3] = x * (1 - 0.3 * w);
        pony.position[i * 3 + 2] = lerp(z, 0.02 + (z - 0.02) * 0.68, w);
      }
    }
    this.hairStyles.set("pony", pony);
  }

  // ---------------------------------------------------------------- clothes

  private makeOutfits() {
    // T-shirt: the body's own surface moved outward, cut at the neck and sleeves
    // and hem. It hangs from the chest and falls over the skirt's waistband.
    const neck = (p: V3) => 1.256 + 0.3 * p[2] - p[1];
    const tee = this.shell(
      (p) => 0.006 + 0.013 * smooth(0.1, 0.19, Math.abs(p[0])),
      [neck, (p) => 0.185 - Math.abs(p[0]), (p) => p[1] - TEE_HEM],
      this.overSkirt(),
    );
    this.tee = [this.wear(tee, true)];

    // Áo dài: fitted bodice with a high collar and long sleeves, two long panels open at the
    // sides, and wide white trousers.
    const bodice = this.shell(
      (p) => 0.006 + 0.006 * smooth(0.36, 0.5, Math.abs(p[0])) + 0.012 * smooth(1.12, 1, p[1]),
      [(p) => 1.292 + 0.25 * p[2] - p[1], (p) => 0.517 - Math.abs(p[0]), (p) => p[1] - 0.92],
    );
    const hips = this.shell(() => 0.005, [(p) => 0.965 - p[1], (p) => p[1] - 0.76, (p) => 0.2 - Math.abs(p[0])]);
    this.frontPanel = this.wear(this.panel(-1), false);
    this.aodai = [this.wear(bodice, true), this.frontPanel, this.wear(this.panel(1), true), this.wear(hips, false, false), this.wear(this.leg(-1), false, false), this.wear(this.leg(1), false, false)];
  }

  /** Puts a piece of clothing on her skeleton, shaded like the rest of her. */
  private wear(g: THREE.BufferGeometry, cloth: boolean, over = true) {
    const count = g.index!.count;
    const jacket = this.mesh("Jacket");
    const mats = materials(jacket).map((m, k) => {
      const c = m.clone() as Toon;
      c.map = c.shadeMultiplyTexture = null;
      // The trousers' edges must not show through the panels in front of them.
      if (!over) Object.assign(c, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
      g.addGroup(0, count, k);
      return c;
    });
    const m = new THREE.SkinnedMesh(g, mats) as unknown as Skinned;
    m.userData.cloth = cloth;
    m.frustumCulled = false;
    this.body.parent!.add(m);
    m.castShadow = true;
    m.bind(this.panelSkeleton, this.body.bindMatrix);
    if (!cloth) tint(m, "#f4f1ea");
    return m;
  }

  /**
   * The body as cloth lies on it: hanging straight from the chest and smooth over the shoulders.
   * Points at the same place are joined, so moving them outward leaves no gaps.
   */
  private drape() {
    if (this.draped) return this.draped;
    const pos = this.body.geometry.attributes.position;
    const ids = new Map<number, number>();
    const points: V3[] = [];
    const places = new Map<string, number>();
    for (const i of new Set(this.bodyIndex)) {
      const p: V3 = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const key = p.map((v) => Math.round(v * 5000)).join();
      if (!places.has(key)) places.set(key, points.push(p) - 1);
      ids.set(i, places.get(key)!);
    }
    const near = points.map(() => new Set<number>());
    const tris: number[][] = [];
    for (let i = 0; i < this.bodyIndex.length; i += 3) {
      const t = [0, 1, 2].map((k) => ids.get(this.bodyIndex[i + k])!);
      tris.push(t);
      t.forEach((a) => t.forEach((b) => a !== b && near[a].add(b)));
    }
    const front = Math.min(...points.filter((p) => p[1] > 1.05 && p[1] < 1.2 && Math.abs(p[0]) < 0.1).map((p) => p[2]));
    for (const p of points) {
      const [x, y, z] = p;
      if (z > -0.02 || y > 1.2 || y < 0.88 || Math.abs(x) > 0.1) continue;
      // A gently rounded front, narrowing toward the waist.
      const line = (front + 0.012) * Math.sqrt(1 - (x / 0.125) ** 2) * lerp(1, 0.86, smooth(1.12, 0.95, y));
      p[2] = lerp(z, line, 0.85 * smooth(1.2, 1.13, y) * smooth(0.88, 0.95, y) * smooth(0.1, 0.075, Math.abs(x)));
    }
    for (let n = 0; n < 14; n++) {
      const next = points.map((p, i) => {
        const w = 0.6 * smooth(0.14, 0.1, Math.abs(p[0])) * smooth(0.75, 0.85, p[1]) * (p[2] < 0 ? smooth(1.25, 1.225, p[1]) : smooth(1.225, 1.17, p[1]));
        if (!w || near[i].size < 3) return p;
        const mean: V3 = [0, 0, 0];
        near[i].forEach((j) => points[j].forEach((v, k) => (mean[k] += v / near[i].size)));
        return p.map((v, k) => lerp(v, mean[k], w)) as V3;
      });
      next.forEach((p, i) => (points[i] = p));
    }
    const sums = points.map(() => new THREE.Vector3());
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const t of tris) {
      a.set(...points[t[0]]);
      b.set(...points[t[1]]).sub(a);
      c.set(...points[t[2]]).sub(a);
      b.cross(c);
      t.forEach((i) => sums[i].add(b));
    }
    const normals = sums.map((v) => v.normalize().toArray() as V3);
    return (this.draped = { ids, points, normals });
  }

  /** The body's surface where every `keep` is positive, moved out by `offset`; cut cleanly at the edges. */
  private shell(offset: (p: V3) => number, keep: ((p: V3) => number)[], shape?: (p: V3) => V3) {
    const g = this.body.geometry;
    const { skinIndex, skinWeight } = g.attributes;
    interface Vert {
      p: V3;
      n: V3;
      w: Map<number, number>;
    }
    const { ids, points, normals } = this.drape();
    const vert = (i: number): Vert => {
      const w = new Map<number, number>();
      for (let k = 0; k < 4; k++) if (skinWeight.getComponent(i, k) > 0) w.set(skinIndex.getComponent(i, k), (w.get(skinIndex.getComponent(i, k)) ?? 0) + skinWeight.getComponent(i, k));
      return { p: points[ids.get(i)!], n: normals[ids.get(i)!], w };
    };
    const between = (a: Vert, b: Vert, t: number): Vert => {
      const w = new Map<number, number>();
      a.w.forEach((v, k) => w.set(k, v * (1 - t)));
      b.w.forEach((v, k) => w.set(k, (w.get(k) ?? 0) + v * t));
      return { p: a.p.map((v, k) => lerp(v, b.p[k], t)) as V3, n: a.n.map((v, k) => lerp(v, b.n[k], t)) as V3, w };
    };
    const build = new Build();
    for (let i = 0; i < this.bodyIndex.length; i += 3) {
      let poly = [0, 1, 2].map((k) => vert(this.bodyIndex[i + k]));
      for (const f of keep) {
        const next: Vert[] = [];
        poly.forEach((a, k) => {
          const b = poly[(k + 1) % poly.length];
          const fa = f(a.p);
          const fb = f(b.p);
          if (fa >= 0) next.push(a);
          if (fa >= 0 !== fb >= 0) next.push(between(a, b, fa / (fa - fb)));
        });
        poly = next;
      }
      const add = (v: Vert) => {
        const d = offset(v.p);
        const p = v.p.map((c, k) => c + v.n[k] * d) as V3;
        return build.vertex(shape ? shape(p) : p, v.n, [0, 0], [...v.w]);
      };
      // Reshaped parts need more points than the body has there.
      const parts = shape && poly.some((v) => v.p[1] < HANG_Y) ? 5 : 1;
      for (let k = 2; k < poly.length; k++) {
        const [a, b, c] = [poly[0], poly[k - 1], poly[k]];
        const rows: number[][] = [];
        for (let i = 0; i <= parts; i++) {
          const [left, right] = [between(a, b, i / parts), between(a, c, i / parts)];
          rows.push(Array.from({ length: i + 1 }, (_, j) => add(i ? between(left, right, j / i) : a)));
        }
        for (let i = 0; i < parts; i++)
          for (let j = 0; j <= i; j++) {
            build.triangle(rows[i][j], rows[i + 1][j], rows[i + 1][j + 1]);
            if (j < i) build.triangle(rows[i][j], rows[i + 1][j + 1], rows[i][j + 1]);
          }
      }
    }
    if (shape) build.joinNormals();
    return build.geometry(false);
  }

  /** Moves the T-shirt's lower part out to fall over the skirt. */
  private overSkirt() {
    const BINS = 72;
    const CZ = -0.015;
    const g = this.mesh("Skirt").geometry;
    const pos = g.attributes.position;
    const index = g.index!.array;
    const turn = (x: number, z: number) => ((Math.atan2(x, z - CZ) / (2 * Math.PI) + 1) % 1) * BINS;
    // How far out the skirt is in each direction, at a few heights from the hem of the shirt up.
    const levels = [TEE_HEM - 0.01, 0.935, 0.955, 0.975];
    const reach = levels.map(() => new Array<number>(BINS).fill(0));
    for (let i = 0; i < index.length; i++) {
      const a = index[i];
      const b = index[i % 3 === 2 ? i - 2 : i + 1];
      for (let k = 0; k <= 40; k++) {
        const [x, y, z] = [0, 1, 2].map((c) => lerp(pos.getComponent(a, c), pos.getComponent(b, c), k / 40));
        const l = levels.findIndex((v) => Math.abs(v - y) <= 0.0125);
        if (l < 0) continue;
        const bin = Math.floor(turn(x, z)) % BINS;
        reach[l][bin] = Math.max(reach[l][bin], Math.hypot(x, z - CZ));
      }
    }
    const smoothReach = reach.map((ring) => {
      const wide = ring.map((_, i) => Math.max(...[-2, -1, 0, 1, 2].map((d) => ring[(i + d + BINS) % BINS])));
      return wide.map((_, i) => [-3, -2, -1, 0, 1, 2, 3].reduce((s, d) => s + wide[(i + d + BINS) % BINS], 0) / 7);
    });
    return ([x, y, z]: V3): V3 => {
      if (y >= HANG_Y || Math.abs(x) > 0.16) return [x, y, z];
      const own = Math.hypot(x, z - CZ);
      const f = turn(x, z);
      const level = Math.max(0, Math.min(levels.length - 1.001, ((y - levels[0]) / (levels[3] - levels[0])) * 3));
      const at = (l: number) => lerp(smoothReach[l][Math.floor(f) % BINS], smoothReach[l][(Math.floor(f) + 1) % BINS], f % 1);
      const skirt = lerp(at(Math.floor(level)), at(Math.floor(level) + 1), level % 1) + 0.009;
      // A straight line from the chest to the hem, but never inside the skirt.
      const straight = lerp(own, at(0) + 0.009, (HANG_Y - y) / (HANG_Y - TEE_HEM));
      const r = Math.max(own, straight, lerp(own, skirt, smooth(HANG_Y, 0.99, y)));
      return [(x / own) * r, y, CZ + ((z - CZ) / own) * r];
    };
  }

  /** One of the áo dài's long panels: hangs from the waist over the hips, straight down to the shins. */
  private panel(side: 1 | -1) {
    const COLS = 24;
    const ROWS = 40;
    const TOP = 0.985;
    const BOTTOM = 0.2;
    const used = this.drape().points.filter(([x, y]) => Math.abs(x) < 0.16 && y > 0.6 && y < 1.02);
    // How far the body reaches at each angle, never less than higher up: cloth hangs from the hips.
    const foot = this.worldOf("J_Bip_L_Foot");
    const reach: number[][] = [];
    for (let r = 0; r <= ROWS; r++) {
      const y = lerp(TOP, BOTTOM, r / ROWS);
      reach.push([]);
      for (let c = 0; c <= COLS; c++) {
        const a = lerp(-1.45, 1.45, c / COLS);
        let far = 0;
        for (const p of used) {
          if (Math.abs(p[1] - y) > 0.02) continue;
          // The body's outline seen along this direction.
          far = Math.max(far, p[0] * Math.sin(a) + (p[2] + 0.012) * side * Math.cos(a));
        }
        // …nor less than the trousers under it.
        const pants = 0.068 * Math.sqrt(Math.sin(a) ** 2 + 0.03) + 0.069 + (foot.z * smooth(0.6, 0.2, y) + 0.012) * side * Math.cos(a);
        far = Math.max(far, pants * smooth(0, 0.25, r / ROWS));
        reach[r].push(Math.max(far, r ? reach[r - 1][c] : 0));
      }
    }
    const soft = (r: number, c: number) => {
      let sum = 0;
      let w = 0;
      const span = Math.min(3, r);
      for (let dr = -span; dr <= span; dr++)
        for (let dc = -3; dc <= 3; dc++) {
          const v = reach[Math.max(0, Math.min(ROWS, r + dr))][Math.max(0, Math.min(COLS, c + dc))];
          sum += v;
          w++;
        }
      return sum / w;
    };
    const build = new Build();
    const hips = this.bones.get("J_Bip_C_Hips")!;
    const hinge = this.skeleton.bones.length + (side < 0 ? 0 : 1);
    for (let r = 0; r <= ROWS; r++) {
      let last = -1;
      for (let c = 0; c <= COLS; c++) {
        const t = r / ROWS;
        const a = lerp(-1.45, 1.45, c / COLS);
        // Point on the outline from its reach (support) and how the reach changes with the angle.
        const d = 2.9 / COLS;
        const h = soft(r, c);
        const dh = (soft(r, Math.min(COLS, c + 1)) - soft(r, Math.max(0, c - 1))) / (d * (c === 0 || c === COLS ? 1 : 2));
        const gap = 0.0165 + 0.007 * smooth(0, 0.25, t);
        const fold = Math.sin(a * 6 + side) * 0.007 * smooth(0.25, 1, t);
        const R = h + gap + fold;
        // Always onward to the side, so the cloth never doubles back on itself.
        const x = Math.max(last + 0.002, R * Math.sin(a) + dh * Math.cos(a));
        last = x;
        const z = side * (R * Math.cos(a) - dh * Math.sin(a)) - 0.012;
        const y = lerp(TOP, BOTTOM, t);
        const loose = smooth(HINGE_Y + 0.05, HINGE_Y - 0.08, y);
        build.vertex([x * (1 + 0.06 * t), y, z], [0, 0, side], [side < 0 ? 1 - c / COLS : c / COLS, t], [
          [hips, 1 - loose],
          [hinge, loose],
        ]);
      }
    }
    build.grid(ROWS, COLS, side > 0);
    return build.geometry(true);
  }

  /** One wide trouser leg. */
  private leg(side: 1 | -1) {
    const COLS = 24;
    const ROWS = 24;
    const TOP = 0.815;
    const BOTTOM = 0.035;
    const s = side < 0 ? "L" : "R";
    const upper = this.bones.get(`J_Bip_${s}_UpperLeg`)!;
    const lower = this.bones.get(`J_Bip_${s}_LowerLeg`)!;
    const knee = this.worldOf(`J_Bip_${s}_LowerLeg`);
    const hip = this.worldOf(`J_Bip_${s}_UpperLeg`);
    const foot = this.worldOf(`J_Bip_${s}_Foot`);
    const build = new Build();
    for (let r = 0; r <= ROWS; r++) {
      const t = r / ROWS;
      const y = lerp(TOP, BOTTOM, t);
      const [a, b] = y > knee.y ? [hip, knee] : [knee, foot];
      const k = Math.min(1.2, (a.y - y) / (a.y - b.y));
      const cx = lerp(a.x, b.x, k);
      const cz = lerp(a.z, b.z, k);
      const rx = lerp(0.069, 0.06, t);
      const rz = lerp(0.077, 0.063, t);
      for (let c = 0; c <= COLS; c++) {
        const ang = (c / COLS) * Math.PI * 2;
        const crease = 1 + 0.05 * smooth(0.2, 1, t) * Math.cos(ang * 5);
        let x = cx + Math.sin(ang) * rx * crease;
        x = side * Math.max(0.0015, x * side);
        const bend = smooth(knee.y + 0.05, knee.y - 0.05, y);
        build.vertex([x, y, cz + Math.cos(ang) * rz * crease], [Math.sin(ang), 0, Math.cos(ang)], [c / COLS, t], [
          [upper, 1 - bend],
          [lower, bend],
        ]);
      }
    }
    build.grid(ROWS, COLS, true);
    return build.geometry(true);
  }

  // ---------------------------------------------------------------- helpers

  private mesh(material: string) {
    const m = this.meshes.find((o) => materials(o)[0].name === material);
    if (!m) throw new Error(`The teacher model has no "${material}" part`);
    return m;
  }

  private bone(name: string) {
    return this.skeleton.bones[this.bones.get(name)!];
  }

  /** Where a bone is at rest, in the model's coordinates. */
  private worldOf(name: string) {
    return restOf(this.skeleton, this.bones.get(name)!);
  }

  /** A model point as a position inside a bone (the bones aren't turned at rest). */
  private inBone(name: string, p: V3): V3 {
    const b = this.worldOf(name);
    return [p[0] - b.x, p[1] - b.y, p[2] - b.z];
  }
}

/** Collects vertices and triangles into a skinned geometry. */
class Build {
  private p: number[] = [];
  private n: number[] = [];
  private uv: number[] = [];
  private si: number[] = [];
  private sw: number[] = [];
  private ix: number[] = [];

  vertex(p: V3, n: V3, uv: [number, number], weights: [number, number][]) {
    this.p.push(...p);
    this.n.push(...n);
    this.uv.push(...uv);
    const top = weights.sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, w) => s + w[1], 0) || 1;
    for (let k = 0; k < 4; k++) {
      this.si.push(top[k]?.[0] ?? 0);
      this.sw.push((top[k]?.[1] ?? 0) / sum);
    }
    return this.p.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number) {
    this.ix.push(a, b, c);
  }

  /** Joins vertices added row by row. */
  grid(rows: number, cols: number, flip: boolean) {
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c;
        const b = a + cols + 1;
        if (flip) this.ix.push(a, b, a + 1, b, b + 1, a + 1);
        else this.ix.push(a, a + 1, b, b, a + 1, b + 1);
      }
  }

  /** Works out the normals again, shared by the points at the same place. */
  joinNormals() {
    const sums = new Map<string, THREE.Vector3>();
    const key = (i: number) => [0, 1, 2].map((k) => Math.round(this.p[i * 3 + k] * 5000)).join();
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < this.ix.length; i += 3) {
      a.fromArray(this.p, this.ix[i] * 3);
      b.fromArray(this.p, this.ix[i + 1] * 3).sub(a);
      c.fromArray(this.p, this.ix[i + 2] * 3).sub(a);
      b.cross(c);
      for (let k = 0; k < 3; k++) {
        const at = key(this.ix[i + k]);
        if (!sums.has(at)) sums.set(at, new THREE.Vector3());
        sums.get(at)!.add(b);
      }
    }
    sums.forEach((v) => v.normalize());
    for (let i = 0; i < this.p.length / 3; i++) sums.get(key(i))?.toArray(this.n, i * 3);
  }

  geometry(computeNormals: boolean) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.ix);
    if (computeNormals) g.computeVertexNormals();
    return g;
  }
}

/** A texture whose picture can be repainted from the original pixels. */
class Painter {
  readonly texture: THREE.CanvasTexture;
  private canvas = document.createElement("canvas");
  private original: ImageData;
  private small: ImageData | null = null;

  constructor(base: THREE.Texture) {
    const img = base.image as CanvasImageSource & { width: number; height: number };
    this.canvas.width = img.width;
    this.canvas.height = img.height;
    const g = this.canvas.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    this.original = g.getImageData(0, 0, img.width, img.height);
    const t = (this.texture = new THREE.CanvasTexture(this.canvas));
    t.flipY = base.flipY;
    t.colorSpace = base.colorSpace;
    t.wrapS = base.wrapS;
    t.wrapT = base.wrapT;
    t.minFilter = base.minFilter;
    t.magFilter = base.magFilter;
    t.anisotropy = base.anisotropy;
    t.channel = base.channel;
  }

  /** How much redder than green the original is around a place (0..1): skin is, white cloth isn't. */
  pinkness(u: number, v: number) {
    const N = 96;
    if (!this.small) {
      const c = document.createElement("canvas");
      c.width = c.height = N;
      const g = c.getContext("2d")!;
      const full = document.createElement("canvas");
      full.width = this.original.width;
      full.height = this.original.height;
      full.getContext("2d")!.putImageData(this.original, 0, 0);
      g.imageSmoothingQuality = "high";
      g.drawImage(full, 0, 0, N, N);
      this.small = g.getImageData(0, 0, N, N);
    }
    const d = this.small.data;
    const at = (x: number, y: number) => {
      const i = (Math.max(0, Math.min(N - 1, y)) * N + Math.max(0, Math.min(N - 1, x))) * 4;
      return d[i] - d[i + 1];
    };
    const [x, y] = [u * N - 0.5, v * N - 0.5];
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    return lerp(lerp(at(x0, y0), at(x0 + 1, y0), x - x0), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), x - x0), y - y0);
  }

  /** Runs `fn` for every pixel of the original picture (index, and position 0..1 from the top left). */
  paint(fn: (px: Uint8ClampedArray, i: number, u: number, v: number) => void) {
    const { width, height } = this.original;
    const out = new ImageData(new Uint8ClampedArray(this.original.data), width, height);
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) fn(out.data, i, x / width, y / height);
    this.canvas.getContext("2d")!.putImageData(out, 0, 0);
    this.texture.needsUpdate = true;
  }
}

/** Where a bone was when the model was made, whatever pose it is in now. */
function restOf(s: THREE.Skeleton, i: number) {
  return new THREE.Vector3().setFromMatrixPosition(s.boneInverses[i].clone().invert());
}

function tint(m: Skinned, color: string) {
  const mat = materials(m)[0];
  mat.color.set(color);
  mat.shadeColorFactor.set(color).multiply(new THREE.Color("#c9bfc6"));
}

/** Moves one point of the face toward the photo's proportions. */
function reshape(a: Float32Array, i: number, f: PhotoFeatures, k: number) {
  const x = a[i];
  const y = a[i + 1];
  const side = x < 0 ? -1 : 1;
  // Only part of the way: her drawn proportions are not a real face's.
  const m = (v: number) => lerp(1, v, k * 0.5);
  let nx = x;
  let ny = y;
  // Eyes: size, openness and distance apart (everything around them moves along).
  const eye = Math.exp(-(((Math.abs(x) - 0.038) / 0.03) ** 2) - ((y - 1.38) / 0.024) ** 2);
  nx += side * ((Math.abs(x) - 0.038) * (m(f.eyeWidth) - 1) + 0.038 * (m(f.eyeGap) - 1) * 0.5) * eye;
  ny += (y - 1.38) * (m(f.eyeOpen) - 1) * eye;
  ny += 0.02 * (m(f.browHeight) - 1) * Math.exp(-(((y - 1.415) / 0.014) ** 2));
  // Mouth: width and fullness.
  const mouth = Math.exp(-((x / 0.028) ** 2) - ((y - 1.327) / 0.013) ** 2);
  nx += x * (m(f.mouthWidth) - 1) * mouth;
  ny += (y - 1.327) * (m(f.lipHeight) - 1) * 0.6 * mouth;
  // Cheeks and jaw; the forehead stays under the hair. The neck joins at the back.
  const low = smooth(1.395, 1.33, y) * smooth(0.02, -0.03, a[i + 2]);
  nx *= 1 + (m(f.jawWidth) - 1) * low;
  const chin = smooth(1.335, 1.29, y) * smooth(0, -0.04, a[i + 2]);
  ny -= 0.03 * (m(f.faceLength) - 1) * chin;
  a[i] = nx;
  a[i + 1] = ny;
}

/** The áo dài's front panel: the cloth's colour, with flowers growing up from one side. */
function embroider(color: string, flowers: boolean) {
  const W = 750;
  const H = 1400;
  const light = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.72;
  const petal = light ? "#e79bb0" : "#fdf6ea";
  const edge = light ? "#b9546f" : "#e2b14a";
  const stem = light ? "#5d8f6b" : "#d9c792";
  const texture = canvasTexture(W, H, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
    if (!flowers) return;
    // Clear of the sides, where the panel turns away.
    g.translate(W * 0.1, 0);
    g.scale(0.8, 1);
    const flower = (x: number, y: number, r: number, turn: number) => {
      g.save();
      g.translate(x, y);
      g.rotate(turn);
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
    g.moveTo(220, H);
    g.bezierCurveTo(190, 1130, 498, 1070, 425, 760);
    g.stroke();
    g.beginPath();
    g.moveTo(388, 1050);
    g.bezierCurveTo(483, 1040, 549, 960, 564, 890);
    g.stroke();
    for (const [x, y, r, turn] of [
      [422, 750, 42, 0.2],
      [565, 878, 35, 0.8],
      [359, 900, 38, 0.5],
      [454, 990, 50, 1],
      [278, 1080, 58, 0.1],
      [527, 1120, 38, 0.6],
      [242, 1240, 65, 0.9],
      [425, 1255, 50, 0.3],
      [579, 1290, 45, 0.7],
    ])
      flower(x, y, r, turn);
  });
  texture.flipY = false;
  return texture;
}

/** An open book, lying in her hand and tilted toward her. */
function makeBook() {
  const book = new THREE.Group();
  const text = canvasTexture(256, 340, (g) => {
    g.fillStyle = "#fbf3df";
    g.fillRect(0, 0, 256, 340);
    g.fillStyle = "#8b8377";
    for (let y = 36; y < 310; y += 15) g.fillRect(26, y, (y * 7) % 5 === 0 ? 140 : 200, 3.5);
  });
  const cover = new THREE.MeshStandardMaterial({ color: "#9a6b3c", emissive: "#5a3816", roughness: 0.8 });
  const paper = new THREE.MeshStandardMaterial({ color: "#eadfc6", roughness: 0.9 });
  const page = new THREE.MeshStandardMaterial({ map: text, roughness: 0.9 });
  for (const side of [-1, 1]) {
    const g = new THREE.BoxGeometry(0.115, 0.011, 0.165, 10, 1, 1);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const u = side * (p.getX(k) / 0.115) + 0.5;
      p.setY(k, p.getY(k) + Math.sin(Math.min(1, u * 1.15) * Math.PI) * 0.01 + u * 0.012);
    }
    g.computeVertexNormals();
    const leaf = new THREE.Mesh(g, [paper, paper, page, cover, paper, paper]);
    leaf.position.x = (side * 0.115) / 2;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.119, 0.003, 0.175), cover);
    board.position.set(side * 0.0595, -0.004, 0);
    board.rotation.z = side * 0.09;
    book.add(leaf, board);
  }
  // She faces -z: the page's bottom is toward her, the far edge higher.
  book.rotation.set(0.42, 0.15, 0);
  return book;
}

/** Thin round-cornered frames, sized for her eyes; the origin is on the bridge of the nose. */
function makeGlasses() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: "#2a2433", roughness: 0.35 });
  const tube = (pts: V3[], closed = false) =>
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), closed ? 64 : 16, 0.0014, 6, closed), mat));
  const CX = 0.037;
  const RX = 0.029;
  const RY = 0.0235;
  // The lenses follow the curve of the face.
  const depth = (x: number) => Math.abs(x) ** 2 * 6.5;
  for (const s of [-1, 1]) {
    const rim: V3[] = [];
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      const [c, d] = [Math.cos(a), Math.sin(a)];
      const x = s * CX + Math.sign(c) * Math.abs(c) ** 0.75 * RX;
      rim.push([x, Math.sign(d) * Math.abs(d) ** 0.75 * RY, depth(x)]);
    }
    tube(rim, true);
    tube([
      [s * 0.066, 0.008, depth(0.066)],
      [s * 0.079, 0.008, 0.05],
      [s * 0.086, 0.006, 0.09],
      [s * 0.086, -0.002, 0.115],
    ]);
  }
  tube([
    [-0.0085, 0.005, 0],
    [0, 0.008, -0.002],
    [0.0085, 0.005, 0],
  ]);
  return g;
}
