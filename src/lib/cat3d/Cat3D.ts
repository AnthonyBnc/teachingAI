// The study cat in 3D (toon-shaded, built from simple shapes so it stays light): orange tabby
// with glasses, an "AI" headset, a graduation cap, a blue scarf with a badge and a cape. It
// breathes, blinks, sways its tail, looks at the pointer, moves its mouth with the voice, takes
// a pose for what it is doing, and reacts when tapped.
import * as THREE from "three";

export type CatPose = "greet" | "talk" | "listen" | "think" | "happy" | "laugh" | "dizzy" | "idle" | "idle-read";

const C = {
  fur: "#f0913a",
  furDark: "#c9621c",
  cream: "#fde6c4",
  pink: "#f4a3a0",
  navy: "#1f3758",
  blue: "#2b5f9e",
  teal: "#46c3d4",
  ink: "#3b2314",
  lens: "#ffffff",
};

function toonGradient() {
  const data = new Uint8Array([90, 170, 255]);
  const t = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** Tabby stripes for the fur (vertical stripes in UV space, wavy). */
function stripes(base: string, dark: string, n: number) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = dark;
  for (let k = 0; k < n; k++) {
    const x0 = (k + 0.5) * (512 / n);
    g.beginPath();
    for (let y = 30; y <= 150; y += 6) g.lineTo(x0 + Math.sin(y / 18 + k) * 6 - 7 * (1 - (y - 30) / 120), y);
    for (let y = 150; y >= 30; y -= 6) g.lineTo(x0 + Math.sin(y / 18 + k) * 6 + 7 * (1 - (y - 30) / 120), y);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function label(text: string, bg: string, fg: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = bg;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = fg;
  g.font = "bold 60px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Cat3D {
  readonly canvas: HTMLCanvasElement;
  private r: THREE.WebGLRenderer;
  private s = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  private grad = toonGradient();
  private outlineMat = new THREE.MeshBasicMaterial({ color: C.ink, side: THREE.BackSide });
  private root = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private eyes: { open: THREE.Group; closed: THREE.Object3D; spiral: THREE.Object3D; pupil: THREE.Group }[] = [];
  private lids: THREE.Mesh[] = [];
  private ears: THREE.Group[] = [];
  private mouthOpen!: THREE.Mesh;
  private mouthSmile!: THREE.Object3D;
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private tail: THREE.Mesh[] = [];
  private cape!: THREE.Mesh;
  private host: HTMLElement | null = null;
  private ro: ResizeObserver | null = null;
  private raf = 0;
  private last = 0;
  private blink = 2;
  private jaw = 0;
  private look = new THREE.Vector2();
  private lookTarget = new THREE.Vector2();
  private pokeT = -10;
  private pokeKind = 0;
  private armState = { l: new THREE.Euler(), r: new THREE.Euler() };
  pose: CatPose = "greet";
  talking = false;
  /** 0..1 loudness of the voice playing now. */
  mouth: () => number = () => 0;
  onPoke: (() => void) | null = null;

  constructor() {
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.r.setClearColor(0, 0);
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.canvas = this.r.domElement;
    Object.assign(this.canvas.style, { display: "block", width: "100%", height: "100%", touchAction: "none" });
    this.s.add(new THREE.HemisphereLight("#fff6ea", "#b98a6a", 1.6));
    const key = new THREE.DirectionalLight("#fff1dc", 2.4);
    key.position.set(2, 4, 5);
    const rim = new THREE.DirectionalLight("#ffd9b0", 1.2);
    rim.position.set(-3, 3, -2);
    this.s.add(key, rim, this.root);
    this.build();
    this.canvas.addEventListener("pointerdown", (e) => this.onDown(e));
    window.addEventListener("pointermove", this.onPointer);
  }

  // ---------------------------------------------------------------- building
  private mat(color: string, extra: Partial<THREE.MeshToonMaterialParameters> = {}) {
    return new THREE.MeshToonMaterial({ color, gradientMap: this.grad, ...extra });
  }

  /** A mesh with a thin dark outline (inverted hull), like the drawn mascot. */
  private part(geo: THREE.BufferGeometry, material: THREE.Material, outline = 0.025) {
    const m = new THREE.Mesh(geo, material);
    if (outline > 0) {
      const o = new THREE.Mesh(geo, this.outlineMat);
      geo.computeBoundingSphere();
      const r = geo.boundingSphere!.radius || 1;
      o.scale.setScalar(1 + outline / r);
      m.add(o);
    }
    return m;
  }

  private build() {
    const furTex = stripes(C.fur, C.furDark, 7);
    const fur = this.mat("#ffffff", { map: furTex });
    const furPlain = this.mat(C.fur);
    const cream = this.mat(C.cream);
    const navy = this.mat(C.navy);
    const blue = this.mat(C.blue);
    const teal = this.mat(C.teal, { emissive: new THREE.Color(C.teal), emissiveIntensity: 0.35 });
    const ink = new THREE.MeshBasicMaterial({ color: C.ink });

    this.root.add(this.body);

    // Body and belly
    const torso = this.part(new THREE.SphereGeometry(0.5, 40, 28), fur);
    torso.scale.set(1, 1.08, 0.9);
    torso.position.y = 0.62;
    this.body.add(torso);
    const belly = this.part(new THREE.SphereGeometry(0.36, 32, 24), cream, 0);
    belly.scale.set(1, 1.1, 0.6);
    belly.position.set(0, 0.56, 0.27);
    this.body.add(belly);

    // Feet
    for (const s of [-1, 1]) {
      const foot = this.part(new THREE.SphereGeometry(0.16, 24, 16), cream);
      foot.scale.set(1, 0.6, 1.3);
      foot.position.set(s * 0.2, 0.09, 0.2);
      this.body.add(foot);
    }

    // Cape behind the body
    const capeGeo = new THREE.CylinderGeometry(0.42, 0.62, 0.95, 32, 1, true, Math.PI * 0.62, Math.PI * 0.76);
    this.cape = this.part(capeGeo, this.mat(C.navy, { side: THREE.DoubleSide }), 0);
    this.cape.position.set(0, 0.62, -0.02);
    this.body.add(this.cape);

    // Tail: a chain of spheres moved every frame
    for (let k = 0; k < 12; k++) {
      const seg = this.part(new THREE.SphereGeometry(0.085 - k * 0.002, 16, 12), k % 3 === 2 ? this.mat(C.furDark) : furPlain, 0.012);
      this.tail.push(seg);
      this.body.add(seg);
    }

    // Arms (pivot at the shoulder)
    for (const [arm, s] of [
      [this.armL, -1],
      [this.armR, 1],
    ] as const) {
      arm.position.set(s * 0.4, 0.88, 0.06);
      const limb = this.part(new THREE.CapsuleGeometry(0.1, 0.3, 8, 16), fur);
      limb.position.y = -0.2;
      arm.add(limb);
      const paw = this.part(new THREE.SphereGeometry(0.12, 20, 14), cream);
      paw.position.y = -0.4;
      arm.add(paw);
      this.body.add(arm);
    }

    // Scarf and badge
    const scarf = this.part(new THREE.TorusGeometry(0.33, 0.075, 16, 40), blue, 0.015);
    scarf.rotation.x = Math.PI / 2 + 0.15;
    scarf.position.y = 1.02;
    this.body.add(scarf);
    const badge = this.part(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 32), teal, 0.01);
    badge.rotation.x = Math.PI / 2;
    badge.position.set(0, 0.96, 0.36);
    this.body.add(badge);
    const emblem = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 0.09), navy);
    emblem.rotation.set(Math.PI / 2, 0, Math.PI / 4);
    emblem.position.set(0, 0.965, 0.385);
    this.body.add(emblem);

    // Head
    this.head.position.set(0, 1.3, 0);
    this.body.add(this.head);
    const skull = this.part(new THREE.SphereGeometry(0.5, 48, 32), fur);
    skull.scale.set(1.12, 0.92, 0.95);
    skull.rotation.y = Math.PI / 2;
    this.head.add(skull);
    for (const s of [-1, 1]) {
      const cheek = this.part(new THREE.SphereGeometry(0.2, 24, 16), furPlain, 0.015);
      cheek.scale.set(1, 0.8, 0.9);
      cheek.position.set(s * 0.42, -0.14, 0.12);
      this.head.add(cheek);
    }
    const muzzle = this.part(new THREE.SphereGeometry(0.22, 32, 20), cream, 0);
    muzzle.scale.set(1.25, 0.8, 0.7);
    muzzle.position.set(0, -0.15, 0.36);
    this.head.add(muzzle);
    const nose = this.part(new THREE.SphereGeometry(0.045, 16, 12), this.mat(C.pink), 0.008);
    nose.scale.set(1.3, 0.8, 0.8);
    nose.position.set(0, -0.07, 0.5);
    this.head.add(nose);

    // Mouth: a smile line, and an open mouth that grows with the voice
    const smileCurve = (s: number) =>
      new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.1, 0.505), new THREE.Vector3(s * 0.03, -0.135, 0.5), new THREE.Vector3(s * 0.065, -0.115, 0.485)]);
    const smile = new THREE.Group();
    for (const s of [-1, 1]) smile.add(new THREE.Mesh(new THREE.TubeGeometry(smileCurve(s), 12, 0.007, 6), ink));
    this.mouthSmile = smile;
    this.head.add(smile);
    this.mouthOpen = new THREE.Mesh(new THREE.SphereGeometry(0.05, 20, 12), new THREE.MeshBasicMaterial({ color: "#7c2a10" }));
    this.mouthOpen.scale.set(1, 0.1, 0.4);
    this.mouthOpen.position.set(0, -0.15, 0.49);
    this.head.add(this.mouthOpen);

    // Whiskers
    for (const s of [-1, 1])
      for (const k of [0, 1]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.28, 4), ink);
        w.rotation.z = Math.PI / 2 + s * (0.05 + k * 0.18);
        w.position.set(s * 0.36, -0.12 - k * 0.04, 0.38);
        this.head.add(w);
      }

    // Eyes (open, closed "^^", dizzy spiral) and eyelids for blinking
    for (const s of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(s * 0.19, 0.06, 0.4);
      const white = this.part(new THREE.SphereGeometry(0.11, 24, 16), this.mat("#ffffff"), 0.01);
      white.scale.set(1, 1.1, 0.5);
      const pupil = new THREE.Group();
      const iris = new THREE.Mesh(new THREE.CircleGeometry(0.075, 24), new THREE.MeshBasicMaterial({ color: "#5a3418" }));
      const dark = new THREE.Mesh(new THREE.CircleGeometry(0.045, 20), new THREE.MeshBasicMaterial({ color: "#1b0f08" }));
      dark.position.z = 0.001;
      const shine = new THREE.Mesh(new THREE.CircleGeometry(0.022, 12), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
      shine.position.set(0.025, 0.03, 0.002);
      pupil.add(iris, dark, shine);
      pupil.position.z = 0.056;
      const open = new THREE.Group();
      open.add(white, pupil);
      const lid = new THREE.Mesh(new THREE.SphereGeometry(0.118, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), furPlain);
      lid.scale.set(1, 1.15, 0.55);
      lid.rotation.x = -Math.PI / 2;
      lid.scale.z = 0.01;
      open.add(lid);
      this.lids.push(lid);
      const closed = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.07, -0.01, 0.06), new THREE.Vector3(0, 0.04, 0.07), new THREE.Vector3(0.07, -0.01, 0.06)]), 12, 0.012, 6),
        ink,
      );
      const spiralPts: THREE.Vector3[] = [];
      for (let a = 0; a < Math.PI * 5; a += 0.2) spiralPts.push(new THREE.Vector3(Math.cos(a) * a * 0.006, Math.sin(a) * a * 0.006, 0.06));
      const spiral = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiralPts), 80, 0.006, 5), ink);
      eye.add(open, closed, spiral);
      this.eyes.push({ open, closed, spiral, pupil });
      this.head.add(eye);
    }

    // Glasses
    const frame = this.mat("#6b3d1f");
    for (const s of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 10, 40), frame);
      rim.position.set(s * 0.19, 0.06, 0.47);
      this.head.add(rim);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.125, 32), new THREE.MeshBasicMaterial({ color: C.lens, transparent: true, opacity: 0.12 }));
      lens.position.set(s * 0.19, 0.06, 0.475);
      this.head.add(lens);
      const temple = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 6), frame);
      temple.rotation.x = Math.PI / 2;
      temple.position.set(s * 0.33, 0.07, 0.32);
      this.head.add(temple);
    }
    const bridge = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 8, 16, Math.PI), frame);
    bridge.position.set(0, 0.07, 0.48);
    this.head.add(bridge);

    // Ears with pink insides
    for (const s of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.set(s * 0.3, 0.36, -0.02);
      ear.rotation.z = -s * 0.35;
      const outer = this.part(new THREE.ConeGeometry(0.16, 0.3, 4, 1), furPlain, 0.015);
      outer.rotation.y = Math.PI / 4;
      outer.scale.z = 0.5;
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 4, 1), this.mat(C.pink));
      inner.rotation.y = Math.PI / 4;
      inner.scale.z = 0.3;
      inner.position.set(0, -0.02, 0.04);
      ear.add(outer, inner);
      this.ears.push(ear);
      this.head.add(ear);
    }

    // Headset: band over the head, "AI" ear cups, microphone
    const band = this.part(new THREE.TorusGeometry(0.55, 0.035, 10, 40, Math.PI), navy, 0.01);
    band.position.y = 0.02;
    band.rotation.z = 0;
    band.scale.set(1, 0.85, 1);
    this.head.add(band);
    const ai = label("AI", "#1f3758", "#7ff0ff");
    for (const s of [-1, 1]) {
      const cup = this.part(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 32), [navy, teal, navy] as unknown as THREE.Material, 0.012);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(s * 0.55, 0.0, 0.02);
      this.head.add(cup);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.12, 32), new THREE.MeshBasicMaterial({ map: ai }));
      face.position.set(s * 0.606, 0, 0.02);
      face.rotation.y = s * Math.PI / 2;
      this.head.add(face);
    }
    const boom = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.55, -0.05, 0.08), new THREE.Vector3(-0.5, -0.2, 0.3), new THREE.Vector3(-0.3, -0.26, 0.45)]), 16, 0.016, 8),
      navy,
    );
    this.head.add(boom);
    const mic = this.part(new THREE.SphereGeometry(0.035, 12, 10), navy, 0.008);
    mic.position.set(-0.29, -0.26, 0.46);
    this.head.add(mic);

    // Graduation cap with tassel
    const cap = new THREE.Group();
    cap.position.set(0.02, 0.43, -0.02);
    cap.rotation.set(-0.12, 0, 0.12);
    const crown = this.part(new THREE.CylinderGeometry(0.3, 0.33, 0.16, 32), navy, 0.012);
    const board = this.part(new THREE.BoxGeometry(0.78, 0.04, 0.78), navy, 0.012);
    board.position.y = 0.1;
    board.rotation.y = Math.PI / 4;
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), teal);
    button.position.y = 0.13;
    const cord = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.13, 0), new THREE.Vector3(0.3, 0.12, 0.15), new THREE.Vector3(0.42, -0.08, 0.2)]), 12, 0.01, 6), teal);
    cap.add(crown, board, button, cord);
    this.head.add(cap);
  }

  // ---------------------------------------------------------------- interaction
  private onPointer = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width) return;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1;
    const y = ((e.clientY - r.top) / r.height) * 2 - 1;
    this.lookTarget.set(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)));
  };

  private onDown(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.cam);
    if (ray.intersectObject(this.root, true).length) this.poke();
  }

  /** A little reaction: a hop, a wave or a spin. */
  poke() {
    this.pokeT = this.last;
    this.pokeKind = (this.pokeKind + 1) % 3;
    this.onPoke?.();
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
      this.frame(t, dt);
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
  private frame(t: number, dt: number) {
    const pose = this.pose;
    const k = Math.min(1, dt * 6);
    const since = t - this.pokeT;
    const poking = since < 1.2;

    // Whole body: breathing, a hop when happy or poked, a wobble when dizzy
    const happy = pose === "happy" || pose === "laugh";
    let hop = happy ? Math.max(0, Math.sin(t * 6)) * 0.06 : 0;
    let spin = 0;
    if (poking) {
      const p = since / 1.2;
      if (this.pokeKind === 0) hop = Math.sin(p * Math.PI) * 0.25;
      if (this.pokeKind === 2) spin = p * Math.PI * 2;
    }
    this.root.position.y = hop;
    this.root.rotation.y = spin + (pose === "dizzy" ? Math.sin(t * 5) * 0.08 : 0);
    this.body.scale.set(1, 1 + Math.sin(t * 2.2) * 0.012, 1);
    this.root.rotation.z = pose === "dizzy" ? Math.sin(t * 3) * 0.06 : 0;

    // Head: look at the pointer, tilt for listening/thinking, nod while talking
    this.look.lerp(this.lookTarget, Math.min(1, dt * 4));
    const lookX = pose === "think" ? 0.35 : this.look.x;
    const lookY = pose === "think" ? -0.6 : this.look.y;
    const talkNod = this.talking ? Math.sin(t * 7) * 0.05 + Math.sin(t * 3.1) * 0.04 : 0;
    this.head.rotation.y += (lookX * 0.45 - this.head.rotation.y) * k;
    this.head.rotation.x += (lookY * 0.25 + talkNod - this.head.rotation.x) * k;
    const tilt = pose === "listen" ? 0.22 : pose === "think" ? -0.15 : pose === "dizzy" ? Math.sin(t * 5) * 0.2 : Math.sin(t * 0.7) * 0.03;
    this.head.rotation.z += (tilt - this.head.rotation.z) * k;
    for (const e of this.eyes) {
      e.pupil.position.x = lookX * 0.02;
      e.pupil.position.y = -lookY * 0.02;
    }

    // Ears: perk up when listening, twitch now and then
    this.ears.forEach((ear, i) => {
      const s = i === 0 ? -1 : 1;
      const twitch = Math.sin(t * 9 + i) > 0.985 ? 0.25 : 0;
      const target = -s * (pose === "listen" ? 0.15 : 0.35) + twitch * s;
      ear.rotation.z += (target - ear.rotation.z) * Math.min(1, dt * 12);
    });

    // Eyes: blink; "^^" when happy; spirals when dizzy
    this.blink -= dt;
    let lid = 0;
    if (this.blink < 0.15) lid = Math.sin((Math.PI * Math.max(0, this.blink)) / 0.15);
    if (this.blink <= 0) this.blink = 2 + Math.random() * 3;
    const closedEyes = happy || (poking && this.pokeKind === 1);
    for (const e of this.eyes) {
      e.open.visible = !closedEyes && pose !== "dizzy";
      e.closed.visible = closedEyes && pose !== "dizzy";
      e.spiral.visible = pose === "dizzy";
      e.spiral.rotation.z = t * 6;
    }
    for (const l of this.lids) l.scale.z = 0.01 + lid * 0.6;

    // Mouth follows the voice
    const target = this.talking ? this.mouth() : happy ? 0.35 : 0;
    this.jaw += (target - this.jaw) * Math.min(1, dt * 18);
    this.mouthOpen.scale.y = 0.1 + this.jaw * 0.9;
    this.mouthOpen.visible = this.jaw > 0.05;
    this.mouthSmile.visible = this.jaw < 0.2;

    // Arms by pose
    const L = new THREE.Euler(0, 0, -0.15);
    const R = new THREE.Euler(0, 0, 0.15);
    if (pose === "greet" || (poking && this.pokeKind === 1)) R.set(0, 0, 2.6 + Math.sin(t * 9) * 0.35);
    else if (pose === "think") R.set(-1.9, 0, 0.9);
    else if (happy) {
      L.set(0, 0, -2.4 + Math.sin(t * 6) * 0.2);
      R.set(0, 0, 2.4 - Math.sin(t * 6) * 0.2);
    } else if (pose === "talk" || this.talking) {
      L.set(-0.4 + Math.sin(t * 2.1) * 0.25, 0, -0.35);
      R.set(-0.7 + Math.sin(t * 2.7 + 1) * 0.3, 0, 0.45 + Math.sin(t * 1.7) * 0.15);
    } else if (pose === "listen") {
      L.set(-0.5, 0, -0.2);
      R.set(-0.5, 0, 0.2);
    } else if (pose === "dizzy") {
      L.set(0, 0, -0.9 + Math.sin(t * 4) * 0.3);
      R.set(0, 0, 0.9 - Math.sin(t * 4) * 0.3);
    }
    const lerpE = (cur: THREE.Euler, to: THREE.Euler) => cur.set(cur.x + (to.x - cur.x) * k, cur.y + (to.y - cur.y) * k, cur.z + (to.z - cur.z) * k);
    lerpE(this.armState.l, L);
    lerpE(this.armState.r, R);
    this.armL.rotation.copy(this.armState.l);
    this.armR.rotation.copy(this.armState.r);

    // Tail: an S-curve swaying behind
    const wag = happy ? 3.5 : 1.4;
    this.tail.forEach((seg, i) => {
      const u = i / (this.tail.length - 1);
      const sway = Math.sin(t * wag - u * 2.2) * 0.18 * u;
      seg.position.set(0.32 + u * 0.25 + sway, 0.18 + Math.sin(u * Math.PI * 0.9) * 0.55 + u * 0.15, -0.38 - u * 0.12);
    });
    this.cape.rotation.y = Math.sin(t * 1.3) * 0.04;

    // Camera: the whole cat
    const cam = this.cam;
    const height = 2.25;
    const dist = Math.max(height / 2 / Math.tan((cam.fov * Math.PI) / 360), 1.1 / cam.aspect / Math.tan((cam.fov * Math.PI) / 360));
    cam.position.set(0, 1.05, dist + 0.3);
    cam.lookAt(0, 0.95, 0);
    this.r.render(this.s, cam);
  }
}
