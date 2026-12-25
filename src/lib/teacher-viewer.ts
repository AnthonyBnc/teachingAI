// The Pro teacher standing on her own, for the studio page: turns, gestures, blinks and moves her
// lips with the voice. She has her own copy of the model here, so she can be dressed differently
// (teacher-look.ts) without changing the classroom's teacher.
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { blendPose, clonePose, GESTURES, makeFootShadows, parseTeacher, type GestureName, type Pose, type V3 } from "./teacher-rig";
import { DEFAULT_LOOK, TeacherWardrobe, type TeacherLook } from "./teacher-look";
import type { PhotoFeatures } from "./teacher-photo";

/** Left arm carrying an open book in front of her, whatever the right one does. */
const HOLD_BOOK: Partial<Pose> = { lU: [-0.3, 0, -1.2], lL: [0, -1.35, 0], lH: [-0.9, 0, 0] };

export class TeacherViewer {
  gesture: GestureName = "rest";
  /** Turned by dragging, in radians (0 = facing the viewer). */
  yaw = 0;
  /** How open the mouth is now, 0..1. */
  mouth: () => number = () => 0;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(24, 1, 0.1, 30);
  private shadows = makeFootShadows();
  private resizer: ResizeObserver;
  private wardrobe: TeacherWardrobe | null = null;
  private look: TeacherLook = { ...DEFAULT_LOOK };
  private raf = 0;
  private disposed = false;

  /** Throws when WebGL is unavailable. */
  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = "block h-full w-full";
    host.appendChild(this.renderer.domElement);
    const sun = new THREE.DirectionalLight("#fff1d6", 2.2);
    sun.position.set(-3, 4, 5);
    this.scene.add(new THREE.HemisphereLight("#fff6e8", "#8a7560", 1.3), sun);
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(host);
    this.resize();
  }

  async load() {
    const { vrm, hipsY } = await parseTeacher();
    if (this.disposed) return;
    this.wardrobe = new TeacherWardrobe(vrm);
    this.wardrobe.apply(this.look);
    if (vrm.lookAt) vrm.lookAt.target = this.camera;
    this.scene.add(vrm.scene, this.shadows.group);
    vrm.springBoneManager?.reset();
    this.run(vrm, hipsY);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizer.disconnect();
    this.wardrobe?.dispose();
    this.shadows.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      o.material.map?.dispose();
      o.material.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  dress(look: TeacherLook) {
    this.look = look;
    this.wardrobe?.apply(look);
  }

  /** Gives her a photo's features (`likeness` 0..1), or her own back with null. */
  photo(features: PhotoFeatures | null, likeness: number) {
    this.wardrobe?.applyPhoto(features, likeness);
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Far enough to fit her whole height, or her open arms on a narrow panel.
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = Math.max(0.9 / half, 0.62 / (half * this.camera.aspect));
    this.camera.position.set(0, 0.95, dist);
    this.camera.lookAt(0, 0.8, 0);
    this.camera.updateProjectionMatrix();
  }

  private run(vrm: VRM, hipsY: number) {
    // VRM 0.x models face the other way and their bones' x/z angles are mirrored (see Classroom3D).
    const old = vrm.meta.metaVersion === "0";
    const mirror = old ? -1 : 1;
    const pose = clonePose(GESTURES.rest);
    const timer = new THREE.Timer();
    let nextBlink = 1.5;
    let talk = 0;
    const frame = () => {
      this.raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      timer.update();
      const dt = Math.min(0.05, timer.getDelta());
      const time = timer.getElapsed();
      const target = GESTURES[this.gesture];
      blendPose(pose, this.look.book ? { ...target, ...HOLD_BOOK } : target, Math.min(1, dt * 4.5));
      const open = Math.min(1, this.mouth());
      talk += ((open > 0.05 ? 1 : 0) - talk) * Math.min(1, dt * 4);
      const breathe = Math.sin(time * 1.6);
      const sway = Math.sin(time * 0.5);
      const wave = this.gesture === "wave" ? Math.sin(time * 9) * 0.3 : 0;

      vrm.scene.rotation.y = this.yaw + (old ? Math.PI : 0);
      const set = (name: Parameters<typeof vrm.humanoid.getNormalizedBoneNode>[0], r: V3, x = 0, y = 0, z = 0) =>
        vrm.humanoid.getNormalizedBoneNode(name)?.rotation.set(mirror * (r[0] + x), r[1] + y, mirror * (r[2] + z));
      set("spine", pose.spine, breathe * 0.015);
      set("chest", [0, 0, 0]);
      set("neck", [0, 0, 0]);
      set("head", pose.head, 0.03 + Math.sin(time * 2.1) * 0.03 * talk, 0, Math.sin(time * 0.9) * 0.03);
      set("leftUpperArm", pose.lU, 0, 0, breathe * 0.02);
      set("leftLowerArm", pose.lL);
      set("rightUpperArm", pose.rU, 0, 0, -breathe * 0.02);
      set("rightLowerArm", pose.rL, 0, 0, wave);
      set("leftHand", pose.lH);
      set("rightHand", pose.rH);
      set("leftUpperLeg", [0, 0, 0.02], 0, 0, sway * 0.02);
      set("rightUpperLeg", [0, 0, -0.02], 0, 0, sway * 0.02);
      set("leftLowerLeg", [0, 0, 0]);
      set("rightLowerLeg", [0, 0, 0]);
      const hips = vrm.humanoid.getNormalizedBoneNode("hips");
      if (hips) {
        hips.position.y = hipsY + breathe * 0.003;
        hips.position.x = mirror * sway * 0.015;
        hips.rotation.set(0, 0, mirror * sway * 0.02);
      }

      const em = vrm.expressionManager;
      if (em) {
        if (time > nextBlink + 0.16) nextBlink = time + 2 + Math.random() * 3.5;
        em.setValue("blink", time > nextBlink ? Math.sin(((time - nextBlink) / 0.16) * Math.PI) : 0);
        em.setValue("aa", open * 0.8);
        em.setValue("relaxed", (1 - talk) * 0.35);
        em.setValue("happy", this.gesture === "wave" ? 0.5 * (1 - open) : 0);
      }
      vrm.update(dt);
      this.wardrobe?.update();
      this.shadows.update(vrm);
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(frame);
  }
}
