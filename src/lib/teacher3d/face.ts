// Fitting the 3D teacher's face to a photo, in the browser: MediaPipe Face Mesh finds 468
// points on the face, they are aligned to the model's own face points (face-mesh.json), and the
// photo is painted into the head texture while the head shape moves toward the photo's.
// Nothing leaves the device apart from loading MediaPipe's code from the CDN.

export interface FaceMeshData {
  /** The model's 468 face points (x, y, z). */
  p: number[];
  /** Where each point sits in the head texture (u, v). */
  uv: number[];
  /** Triangles over the points. */
  tri: number[];
  /** The mirror point of each point. */
  mir: number[];
}

export interface FaceFit {
  canvas: HTMLCanvasElement;
  /** How far each face point moves (x, y, z). */
  disp: Float32Array;
  /** Skin colour of the photo relative to the model, for the arms and hands. */
  ratio: number[];
  /** A guess at the hair colour. */
  hair: string;
  yaw: number;
  pitch: number;
}

const CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@0.4.1633559619/";
const EYE_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const EYE_L = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const LIP_UP = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
const LIP_DOWN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

interface FaceMeshApi {
  setOptions(o: Record<string, unknown>): void;
  onResults(cb: (r: { multiFaceLandmarks?: { x: number; y: number; z: number }[][] }) => void): void;
  send(i: { image: HTMLCanvasElement }): Promise<void>;
  reset?: () => void;
}
let mesh: Promise<FaceMeshApi> | null = null;

function faceMesh(): Promise<FaceMeshApi> {
  return (mesh ??= (async () => {
    const w = window as unknown as { FaceMesh?: new (o: { locateFile(f: string): string }) => FaceMeshApi };
    if (!w.FaceMesh)
      await new Promise<void>((resolve, reject) => {
        const s = document.createElement("script");
        s.src = CDN + "face_mesh.js";
        s.crossOrigin = "anonymous";
        const timer = setTimeout(() => reject(new Error("net")), 25_000);
        s.onload = () => (clearTimeout(timer), resolve());
        s.onerror = () => (clearTimeout(timer), reject(new Error("net")));
        document.head.append(s);
      });
    const m = new w.FaceMesh!({ locateFile: (f) => CDN + f });
    m.setOptions({ maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: 0.4 });
    return m;
  })().catch((e) => {
    mesh = null;
    throw e;
  }));
}

/** The 468 face points in the photo (pixels), or null if no face was found. */
export async function findFace(photo: HTMLCanvasElement): Promise<number[][] | null> {
  const m = await faceMesh();
  let found: { x: number; y: number; z: number }[] | null = null;
  m.onResults((r) => (found = r.multiFaceLandmarks?.[0] ?? null));
  const run = async () => {
    m.reset?.();
    await m.send({ image: photo });
    if (!found) await m.send({ image: photo });
  };
  await Promise.race([run(), new Promise((_, reject) => setTimeout(() => reject(new Error("net")), 60_000))]);
  const pts = found as { x: number; y: number; z: number }[] | null;
  return pts ? pts.slice(0, 468).map((p) => [p.x * photo.width, p.y * photo.height, p.z * photo.width]) : null;
}

const toLinear = (c: number) => ((c /= 255), c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luma = (c: number[]) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

/** Rotation + scale that best lays the photo's points onto the model's (Horn's method). */
function align(lm: number[][], U: FaceMeshData) {
  const e = U.p;
  const mouth = new Set([...LIP_UP, ...LIP_DOWN, 14, 17, 87, 317, 152, 148, 377, 176, 400]);
  const use = Array.from({ length: 468 }, (_, k) => k).filter((k) => !mouth.has(k));
  const r = lm.map((p) => [p[0], -p[1], -p[2]]);
  const a = [0, 0, 0];
  const o = [0, 0, 0];
  for (const k of use)
    for (let d = 0; d < 3; d++) {
      a[d] += r[k][d] / use.length;
      o[d] += e[k * 3 + d] / use.length;
    }
  const S = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  let ss = 0;
  for (const k of use)
    for (let i = 0; i < 3; i++) {
      ss += (r[k][i] - a[i]) ** 2;
      for (let j = 0; j < 3; j++) S[i][j] += (r[k][i] - a[i]) * (e[k * 3 + j] - o[j]);
    }
  const [[h, u, d], [f, _, x], [g, m, v]] = S;
  const A = [
    [h + _ + v, x - m, g - d, u - f],
    [x - m, h - _ - v, u + f, g + d],
    [g - d, u + f, -h + _ - v, x + m],
    [u - f, g + d, x + m, -h - _ + v],
  ];
  const shift = Math.max(...A.map((row) => row.reduce((s2, q) => s2 + Math.abs(q), 0)));
  let q = [1, 0.01, 0.01, 0.01];
  for (let it = 0; it < 400; it++) {
    const n = A.map((row, i) => row.reduce((s2, y, j) => s2 + y * q[j], 0) + shift * q[i]);
    const len = Math.hypot(...n);
    q = n.map((y) => y / len);
  }
  const [w0, x0, y0, z0] = q;
  const R = [
    [1 - 2 * (y0 * y0 + z0 * z0), 2 * (x0 * y0 - w0 * z0), 2 * (x0 * z0 + w0 * y0)],
    [2 * (x0 * y0 + w0 * z0), 1 - 2 * (x0 * x0 + z0 * z0), 2 * (y0 * z0 - w0 * x0)],
    [2 * (x0 * z0 - w0 * y0), 2 * (y0 * z0 + w0 * x0), 1 - 2 * (x0 * x0 + y0 * y0)],
  ];
  let dot = 0;
  for (const k of use)
    for (let i = 0; i < 3; i++) {
      let t = 0;
      for (let j = 0; j < 3; j++) t += R[i][j] * (r[k][j] - a[j]);
      dot += t * (e[k * 3 + i] - o[i]);
    }
  const scale = dot / ss;
  return {
    P: r.map((p) => [0, 1, 2].map((i) => o[i] + scale * R[i].reduce((s2, y, j) => s2 + y * (p[j] - a[j]), 0))),
    yaw: Math.atan2(R[0][2], R[2][2]) * 57.3,
    pitch: Math.asin(-R[1][2]) * 57.3,
  };
}

const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

/** Paints the photo into the head texture and works out how the face shape should move. */
export function fitFace(photo: HTMLCanvasElement, lm: number[][], baseHead: CanvasImageSource, U: FaceMeshData): FaceFit {
  const al = align(lm, U);
  const p0 = U.p;
  const raw = new Float32Array(1404);
  for (let k = 0; k < 468; k++) {
    raw[k * 3] = al.P[k][0] - p0[k * 3];
    raw[k * 3 + 1] = al.P[k][1] - p0[k * 3 + 1];
    raw[k * 3 + 2] = (al.P[k][2] - p0[k * 3 + 2]) * 0.45;
  }
  for (let k = 1; k < 10; k++) {
    const up = LIP_UP[k];
    const dn = LIP_DOWN[k];
    const y = (raw[up * 3 + 1] + raw[dn * 3 + 1]) / 2;
    raw[up * 3 + 1] = raw[dn * 3 + 1] = y;
  }
  // Half symmetric, and never more than 1.6 cm: likeness without distortion.
  const disp = raw.slice();
  for (let k = 0; k < 468; k++) {
    const m = U.mir[k];
    disp[k * 3] = raw[k * 3] * 0.6 - raw[m * 3] * 0.4;
    disp[k * 3 + 1] = raw[k * 3 + 1] * 0.6 + raw[m * 3 + 1] * 0.4;
    disp[k * 3 + 2] = raw[k * 3 + 2] * 0.5 + raw[m * 3 + 2] * 0.5;
  }
  for (let k = 0; k < 468; k++) {
    const len = Math.hypot(disp[k * 3], disp[k * 3 + 1], disp[k * 3 + 2]);
    const max = 0.016;
    if (len > max) for (let d = 0; d < 3; d++) disp[k * 3 + d] *= max / len;
  }

  // The photo, warped triangle by triangle into texture space.
  const W = 1024;
  const H = 2016;
  const uv = U.uv;
  const warp = canvas(W, H);
  const wg = warp.getContext("2d", { willReadFrequently: true })!;
  for (let t = 0; t < U.tri.length; t += 3) {
    const ids = [U.tri[t], U.tri[t + 1], U.tri[t + 2]];
    const dst = ids.map((id) => [uv[id * 2] * W, uv[id * 2 + 1] * H]);
    const src = ids.map((id) => lm[id]);
    const cx = (dst[0][0] + dst[1][0] + dst[2][0]) / 3;
    const cy = (dst[0][1] + dst[1][1] + dst[2][1]) / 3;
    const grown = dst.map((p) => {
      const len = Math.hypot(p[0] - cx, p[1] - cy) || 1;
      const s = 1 + 1.3 / len;
      return [cx + (p[0] - cx) * s, cy + (p[1] - cy) * s];
    });
    const sx1 = src[1][0] - src[0][0];
    const sy1 = src[1][1] - src[0][1];
    const sx2 = src[2][0] - src[0][0];
    const sy2 = src[2][1] - src[0][1];
    const det = sx1 * sy2 - sx2 * sy1;
    if (Math.abs(det) < 1e-6) continue;
    const dx1 = dst[1][0] - dst[0][0];
    const dy1 = dst[1][1] - dst[0][1];
    const dx2 = dst[2][0] - dst[0][0];
    const dy2 = dst[2][1] - dst[0][1];
    const a = (dx1 * sy2 - dx2 * sy1) / det;
    const c = (dx2 * sx1 - dx1 * sx2) / det;
    const bb = (dy1 * sy2 - dy2 * sy1) / det;
    const d = (dy2 * sx1 - dy1 * sx2) / det;
    wg.save();
    wg.beginPath();
    wg.moveTo(grown[0][0], grown[0][1]);
    wg.lineTo(grown[1][0], grown[1][1]);
    wg.lineTo(grown[2][0], grown[2][1]);
    wg.clip();
    wg.setTransform(a, bb, c, d, dst[0][0] - a * src[0][0] - c * src[0][1], dst[0][1] - bb * src[0][0] - d * src[0][1]);
    wg.drawImage(photo, 0, 0);
    wg.restore();
  }

  // A soft mask: the face oval, minus the eyes (the model keeps its own eyes).
  const F = 8;
  const small = canvas(W / F, H / F);
  const sg = small.getContext("2d", { willReadFrequently: true })!;
  const poly = (ids: number[], s: number) => {
    let mx = 0;
    let my = 0;
    for (const id of ids) {
      mx += uv[id * 2] / ids.length;
      my += uv[id * 2 + 1] / ids.length;
    }
    sg.beginPath();
    ids.forEach((id, i) => {
      const x = ((mx + (uv[id * 2] - mx) * s) * W) / F;
      const y = ((my + (uv[id * 2 + 1] - my) * s) * H) / F;
      if (i) sg.lineTo(x, y);
      else sg.moveTo(x, y);
    });
    sg.closePath();
    sg.fill();
  };
  sg.fillStyle = "#000";
  sg.fillRect(0, 0, W / F, H / F);
  sg.filter = "blur(3px)";
  sg.fillStyle = "#fff";
  poly(OVAL, 0.9);
  sg.filter = "blur(.6px)";
  sg.fillStyle = "#000";
  poly(EYE_R, 0.86);
  poly(EYE_L, 0.86);
  const mask = canvas(W, H);
  const mg = mask.getContext("2d", { willReadFrequently: true })!;
  mg.imageSmoothingQuality = "high";
  mg.drawImage(small, 0, 0, W, H);

  const out = canvas(W, H);
  const og = out.getContext("2d", { willReadFrequently: true })!;
  og.drawImage(baseHead, 0, 0, W, H);
  const base = og.getImageData(0, 0, W, H);
  const warped = wg.getImageData(0, 0, W, H);
  const mk = mg.getImageData(0, 0, W, H);

  // Skin colour at the cheeks, in the photo and on the model.
  const CHEEKS = [50, 205, 117, 118, 101, 36, 280, 425, 346, 347, 330, 266];
  const sample = (px: Uint8ClampedArray) => {
    const ch: number[][] = [[], [], []];
    for (const id of CHEEKS) {
      const x = (uv[id * 2] * W) | 0;
      const y = (uv[id * 2 + 1] * H) | 0;
      for (let ox = -8; ox <= 8; ox += 4)
        for (let oy = -8; oy <= 8; oy += 4) {
          const i = ((y + oy) * W + x + ox) * 4;
          if (px[i + 3] > 200) for (let d = 0; d < 3; d++) ch[d].push(px[i + d]);
        }
    }
    return ch.map((c) => c.sort((p, q) => p - q)[c.length >> 1] || 180);
  };
  const photoSkin = sample(warped.data);
  const modelSkin = sample(base.data);
  const gain = Math.max(0.8, Math.min(1.45, (luma(photoSkin) < 175 ? 175 : Math.min(luma(photoSkin), 212)) / luma(photoSkin)));
  const skin = photoSkin.map((c) => Math.min(245, c * gain));
  const tint = skin.map((c, d) => c / modelSkin[d]);

  // Even out the photo's lighting with a coarse brightness grid.
  const GW = 16;
  const GH = 32;
  const shrink = (src: HTMLCanvasElement) => {
    const g = canvas(GW, GH).getContext("2d", { willReadFrequently: true })!;
    g.imageSmoothingQuality = "high";
    let cur: HTMLCanvasElement = src;
    for (let s = W / 2; s >= GW * 2; s /= 2) {
      const c = canvas(s, s * 2);
      const cg = c.getContext("2d")!;
      cg.imageSmoothingQuality = "high";
      cg.drawImage(cur, 0, 0, s, s * 2);
      cur = c;
    }
    g.drawImage(cur, 0, 0, GW, GH);
    return g.getImageData(0, 0, GW, GH).data;
  };
  const gw = shrink(warp);
  const gb = shrink(out);
  const skinL = luma(skin);
  const light = new Float32Array(GW * GH);
  for (let k = 0; k < GW * GH; k++) {
    const alpha = gw[k * 4 + 3];
    const pl = luma([gw[k * 4], gw[k * 4 + 1], gw[k * 4 + 2]]) * gain;
    const bl = luma([gb[k * 4] * tint[0], gb[k * 4 + 1] * tint[1], gb[k * 4 + 2] * tint[2]]);
    light[k] = alpha > 60 ? Math.max(0.7, Math.min(1.5, 1 + ((0.5 * bl + 0.5 * skinL) / Math.max(pl, 20) - 1) * 0.7)) : 1;
  }
  const hairEdge = Math.min(uv[210], uv[334 * 2], uv[132], uv[296 * 2]) * W - 4;
  const B = base.data;
  const P = warped.data;
  const K = mk.data;
  for (let y = 0; y < H; y++) {
    const gy = Math.max(0, Math.min(GH - 1.001, ((y + 0.5) / H) * GH - 0.5));
    const y0 = gy | 0;
    const fy = gy - y0;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let wgt = (K[i] / 255) * (P[i + 3] / 255);
      let mul = 1;
      if (wgt > 0) {
        const gx = Math.max(0, Math.min(GW - 1.001, ((x + 0.5) / W) * GW - 0.5));
        const x0 = gx | 0;
        const fx = gx - x0;
        const c = y0 * GW + x0;
        mul = ((light[c] * (1 - fx) + light[c + 1] * fx) * (1 - fy) + (light[c + GW] * (1 - fx) + light[c + GW + 1] * fx) * fy) * gain;
        // Near the hairline, drop pixels that look like hair rather than skin.
        const near = Math.max(0, Math.min(1, (hairEdge - x) / 34));
        if (near > 0) {
          const r = (P[i] * mul) / skin[0];
          const g = (P[i + 1] * mul) / skin[1];
          const b = (P[i + 2] * mul) / skin[2];
          const off = Math.max(0, 1 - g) * 1.2 + Math.abs(r - b) * 0.9;
          wgt *= 1 - near * Math.max(0, Math.min(1, (off - 0.13) / 0.16));
        }
      }
      for (let d = 0; d < 3; d++) {
        const bv = Math.min(255, B[i + d] * tint[d]);
        B[i + d] = bv + (Math.min(255, P[i + d] * mul) - bv) * wgt;
      }
    }
  }
  og.putImageData(base, 0, 0);

  // Hair colour: a darker pixel above the forehead.
  const pg = photo.getContext("2d", { willReadFrequently: true })!;
  const top = lm[10];
  const chin = lm[152];
  const vx = top[0] - chin[0];
  const vy = top[1] - chin[1];
  const hair: number[][] = [];
  for (let s = 0.16; s < 0.34; s += 0.02)
    for (let w = -0.25; w <= 0.25; w += 0.05) {
      const x = (top[0] + vx * s - vy * w) | 0;
      const y = (top[1] + vy * s + vx * w) | 0;
      if (x < 0 || y < 0 || x >= photo.width || y >= photo.height) continue;
      const px = pg.getImageData(x, y, 1, 1).data;
      hair.push([px[0], px[1], px[2]]);
    }
  hair.sort((p, q) => luma(p) - luma(q));
  const hc = hair[(hair.length * 0.35) | 0] ?? [45, 33, 28];
  const hairHex = "#" + hc.map((c) => Math.round(Math.min(120, c * 0.8)).toString(16).padStart(2, "0")).join("");
  const ratio = skin.map((c, d) => Math.min(1.3, toLinear(c) / toLinear(modelSkin[d])));
  return { canvas: out, disp, ratio, hair: hairHex, yaw: al.yaw, pitch: al.pitch };
}
