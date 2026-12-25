// The Pro teacher's 3D figure (public/models/teacher.vrm), shared by the classroom and the studio
// page: loading, arm poses and the soft shadows under her shoes.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { fetchTeacherModel } from "./teacher-model";

export interface TeacherFigure {
  vrm: VRM;
  hipsY: number;
}

/** The teacher model, parsed once per window: reopening the classroom doesn't load it again. */
let teacher: Promise<TeacherFigure> | null = null;
export function loadTeacher() {
  teacher ??= parseTeacher().catch((e) => {
    teacher = null;
    throw e;
  });
  return teacher;
}

/** A new copy of the teacher, from the bytes already downloaded. */
export async function parseTeacher(): Promise<TeacherFigure> {
  const bytes = await fetchTeacherModel();
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(bytes, "/models/");
  const vrm = gltf.userData.vrm as VRM;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  vrm.scene.traverse((o) => {
    o.frustumCulled = false;
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { vrm, hipsY: vrm.humanoid.getNormalizedBoneNode("hips")?.position.y ?? 0 };
}

export type V3 = [number, number, number];
export interface Pose {
  lU: V3;
  lL: V3;
  rU: V3;
  rL: V3;
  lH: V3;
  rH: V3;
  /** Fingers: how far the index finger curls, how far the others do, and how far they spread. */
  lF: V3;
  rF: V3;
  head: V3;
  spine: V3;
}
const pose = (p: Partial<Pose>): Pose => ({ lU: [0, 0, -1.22], lL: [0, 0, 0], rU: [0, 0, 1.22], rL: [0, 0, 0], lH: [0, 0, 0], rH: [0, 0, 0], lF: [0.3, 0.4, 0], rF: [0.3, 0.4, 0], head: [0, 0, 0], spine: [0, 0, 0], ...p });

// Arm angles for the normalized VRM rig (T-pose, facing +Z), in the orders of ARM_ORDER. They were
// worked out from where each forearm and hand should point and which way the palm faces, with the
// turn of the hand shared between forearm and wrist so the sleeve doesn't twist up.
export const GESTURES = {
  rest: pose({ lU: [0, 0, -1.28], lL: [0.11, -0.16, -0.09], lH: [0.1, -0.01, -0.18], lF: [0.3, 0.42, 0.03], rU: [0, 0, 1.28], rL: [0.11, 0.16, 0.09], rH: [0.1, 0.01, 0.18], rF: [0.3, 0.42, 0.03] }),
  // Both forearms forward, palms up: explaining.
  explain: pose({ lU: [-0.08, -0.11, -1.24], lL: [-1.71, -1.14, 1.26], lH: [-0.84, -0.04, 0.13], lF: [0.12, 0.3, 0.08], rU: [-0.08, 0.11, 1.24], rL: [-1.71, 1.14, -1.26], rH: [-0.84, 0.04, -0.13], rF: [0.12, 0.3, 0.08] }),
  // Arms open to the class.
  open: pose({ lU: [-0.1, -0.18, -0.97], lL: [-1.2, -0.52, 0.84], lH: [-0.97, 0.05, 0.2], lF: [0.05, 0.18, 0.12], rU: [-0.1, 0.18, 0.97], rL: [-1.2, 0.52, -0.84], rH: [-0.97, -0.05, -0.2], rF: [0.05, 0.18, 0.12], spine: [-0.03, 0, 0] }),
  // Right index finger up: this matters.
  emphasis: pose({ lU: [0, 0, -1.28], lL: [0.1, -0.29, -0.09], lH: [0.09, 0.02, -0.15], lF: [0.3, 0.42, 0.03], rU: [-0.13, 0.18, 1.21], rL: [-1.59, 0.59, -2.51], rH: [-0.09, 0.18, -0.25], rF: [0.06, 1.35, 0], head: [0.04, 0, 0] }),
  // Left palm up, weighing a point.
  weigh: pose({ lU: [-0.1, -0.14, -1.23], lL: [-2.33, -1.14, 1.77], lH: [-1, 0.05, 0.17], lF: [0.2, 0.38, 0.06], rU: [0, 0, 1.28], rL: [0.1, 0.29, 0.09], rH: [0.09, -0.02, 0.15], rF: [0.3, 0.42, 0.03], head: [0, 0, 0.06] }),
  // Right hand under the chin, the left arm across: thinking about a question.
  think: pose({ lU: [-0.23, -0.31, -1.25], lL: [1.21, -0.9, -1.37], lH: [0.53, -0.33, -0.55], lF: [0.25, 0.35, 0], rU: [-0.23, 0.4, 1.03], rL: [2.73, 0.78, 3.08], rH: [-0.2, 0.79, -0.32], rF: [0.45, 1.15, 0], head: [0.08, 0, -0.08] }),
  // Open palm toward the board after a slide change.
  present: pose({ lU: [0, 0, -1.28], lL: [0.1, -0.29, -0.09], lH: [0.09, 0.02, -0.15], lF: [0.3, 0.42, 0.03], rU: [-0.11, 0.3, 0.67], rL: [-1.08, 0.17, -0.73], rH: [-1.01, -0.05, -0.16], rF: [0.05, 0.18, 0.08] }),
  // Waving to the class, palm forward (poseArms() swings the arm and turns the hand).
  wave: pose({ lU: [0, 0, -1.28], lL: [0.11, -0.16, -0.09], lH: [0.1, -0.01, -0.18], lF: [0.3, 0.42, 0.03], rU: [-0.1, 0.23, 0.79], rL: [-0.88, 0.23, -2.08], rH: [-0.51, 0.1, -0.19], rF: [0.05, 0.1, 0.2], head: [0, 0, -0.08] }),
  // Hands together in front, waiting.
  clasp: pose({ lU: [-0.05, -0.11, -0.94], lL: [1.16, -0.78, -1.53], lH: [0.45, 0.16, -0.57], lF: [0.3, 0.35, 0], rU: [-0.11, 0.2, 0.99], rL: [1.03, 0.85, 1.32], rH: [0.4, -0.11, 0.64], rF: [0.35, 0.4, 0] }),
  // Leaning in with her head tilted: listening to a student.
  listen: pose({ lU: [-0.05, -0.11, -0.94], lL: [1.16, -0.78, -1.53], lH: [0.45, 0.16, -0.57], lF: [0.3, 0.35, 0], rU: [-0.11, 0.2, 0.99], rL: [1.03, 0.85, 1.32], rH: [0.4, -0.11, 0.64], rF: [0.35, 0.4, 0], head: [0.06, 0, 0.14], spine: [0.06, 0, 0] }),
  // Right arm is aimed by code, its hand around the pointer; left hand rests.
  point: pose({ lU: [-0.07, -0.1, -1.28], lL: [-0.01, -0.86, 0.02], lH: [0, -0.09, -0.16], lF: [0.3, 0.45, 0.03], rU: [0, 0, 0.3], rL: [0, 0.08, 0], rH: [0, 0, 0], rF: [0.9, 1.2, 0] }),
};
export type GestureName = keyof typeof GESTURES;

export function clonePose(p: Pose): Pose {
  return JSON.parse(JSON.stringify(p)) as Pose;
}

/** The order of each arm bone's angles; in the forearms and hands x turns the bone about its length. */
const ARM_ORDER = { lU: "XYZ", rU: "XYZ", lL: "ZYX", rL: "ZYX", lH: "ZYX", rH: "ZYX" } as const;
const eul = new THREE.Euler();
const from = new THREE.Quaternion();
const to = new THREE.Quaternion();

/** Moves `cur` toward `target` by k (0..1). The arms turn the shortest way. */
export function blendPose(cur: Pose, target: Pose, k: number) {
  for (const key of Object.keys(cur) as (keyof Pose)[]) {
    if (key in ARM_ORDER) {
      const order = ARM_ORDER[key as keyof typeof ARM_ORDER];
      from.setFromEuler(eul.set(...cur[key], order));
      to.setFromEuler(eul.set(...target[key], order));
      eul.setFromQuaternion(from.slerp(to, k), order);
      cur[key] = [eul.x, eul.y, eul.z];
    } else for (let i = 0; i < 3; i++) cur[key][i] += (target[key][i] - cur[key][i]) * k;
  }
}

const FINGERS = ["Index", "Middle", "Ring", "Little"] as const;
/** What moves the arms on top of the pose. */
export interface ArmMotion {
  time: number;
  breathe: number;
  /** 0..1, how much she waves. */
  wave: number;
  /** -1..1, a beat with her speech. */
  beat: number;
  /** -1..1, the arms' swing while walking. */
  swing: number;
}

/**
 * Sets the shoulders, elbows, wrists and fingers. `mirror` is -1 for VRM 0.x models, whose x and z
 * angles are mirrored.
 */
export function poseArms(vrm: VRM, mirror: number, pose: Pose, m: ArmMotion) {
  const bone = (name: string) => vrm.humanoid.getNormalizedBoneNode(name as Parameters<typeof vrm.humanoid.getNormalizedBoneNode>[0]);
  const set = (name: string, r: V3, x: number, y: number, z: number, order: THREE.EulerOrder = "XYZ") => bone(name)?.rotation.set(mirror * (r[0] + x), r[1] + y, mirror * (r[2] + z), order);
  // The wave starts in the forearm; the wrist and then the fingers follow a little later, and the
  // hand turns with it.
  const t = m.time * 8;
  const arm = Math.sin(t) * m.wave;
  const wrist = Math.sin(t - 0.7) * m.wave;
  const tips = Math.sin(t - 1.4) * m.wave;

  set("leftUpperArm", pose.lU, m.swing * 0.35, 0, m.breathe * 0.02 + m.beat * 0.04, ARM_ORDER.lU);
  set("leftLowerArm", pose.lL, 0, m.beat * 0.12, 0, ARM_ORDER.lL);
  set("leftHand", pose.lH, m.beat * 0.1, 0, m.beat * 0.1, ARM_ORDER.lH);
  set("rightUpperArm", pose.rU, -m.swing * 0.35, 0, -m.breathe * 0.02 - m.beat * 0.04 + arm * 0.05, ARM_ORDER.rU);
  set("rightLowerArm", pose.rL, wrist * 0.2, -m.beat * 0.12, arm * 0.26, ARM_ORDER.rL);
  set("rightHand", pose.rH, m.beat * 0.1 + wrist * 0.3, 0, -m.beat * 0.1 + wrist * 0.34, ARM_ORDER.rH);

  for (const side of ["left", "right"] as const) {
    const sign = side === "right" ? 1 : -1;
    const [index, others, spread] = side === "right" ? pose.rF : pose.lF;
    const flex = side === "right" ? tips * 0.1 : 0;
    FINGERS.forEach((finger, i) => {
      // Each finger curls a bit more than the one before it, as in a relaxed hand.
      const curl = (i === 0 ? index : others * (0.88 + i * 0.08)) + flex;
      const fan = (1.4 - i) * spread * sign;
      set(`${side}${finger}Proximal`, [0, 0, 0], 0, -fan, sign * curl * 0.8, "YXZ");
      set(`${side}${finger}Intermediate`, [0, 0, 0], 0, 0, sign * curl);
      set(`${side}${finger}Distal`, [0, 0, 0], 0, 0, sign * curl * 0.6);
    });
    // The thumb rests beside the palm, and folds over the fingers in a fist.
    const fist = THREE.MathUtils.smoothstep(others, 0.6, 1.3);
    set(`${side}ThumbMetacarpal`, [0, 0, 0], 0, -sign * 0.5 * fist, 0);
    set(`${side}ThumbProximal`, [0, 0, 0], 0, -sign * (0.1 + 0.6 * fist), 0);
    set(`${side}ThumbDistal`, [0, 0, 0], 0, -sign * (0.12 + 0.68 * fist), 0);
  }
}

export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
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
export function makeFootShadows() {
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
