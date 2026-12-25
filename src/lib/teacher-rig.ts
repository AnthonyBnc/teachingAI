// The Pro teacher's 3D figure (public/models/teacher.vrm), shared by the classroom and the studio
// page: loading, arm poses and the soft shadows under her shoes.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { fetchTeacherModel } from "./teacher-model";

/** The teacher model, parsed once per window: reopening the classroom doesn't load it again. */
let teacher: Promise<{ vrm: VRM; hipsY: number }> | null = null;
export function loadTeacher() {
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

export type V3 = [number, number, number];
export interface Pose {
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
export const GESTURES = {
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
export type GestureName = keyof typeof GESTURES;

export function clonePose(p: Pose): Pose {
  return JSON.parse(JSON.stringify(p)) as Pose;
}

export function blendPose(cur: Pose, target: Pose, k: number) {
  for (const key of Object.keys(cur) as (keyof Pose)[]) for (let i = 0; i < 3; i++) cur[key][i] += (target[key][i] - cur[key][i]) * k;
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
