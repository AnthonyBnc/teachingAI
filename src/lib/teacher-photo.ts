// Reading a photo for the studio's teacher: the face's proportions and the skin, lip and hair
// colours, which teacher-look.ts gives to the drawn-style 3D figure. The photo itself is never put
// on her and never leaves the device; only the face finder's code comes from the network.
import { findFace, type FaceMeshData } from "./teacher3d/face";

type RGB = [number, number, number];

/** Proportions relative to an average face (1 = average); skin and lips relative to an average photo. */
export interface PhotoFeatures {
  eyeWidth: number;
  eyeOpen: number;
  eyeGap: number;
  browHeight: number;
  mouthWidth: number;
  lipHeight: number;
  jawWidth: number;
  faceLength: number;
  skin: RGB;
  lips: RGB;
  hair: string;
  /** The face is turned away or tilted, so the proportions are less certain. */
  turned: boolean;
}

/** Usual colours in photos of a light complexion in normal light: these leave the figure's own colours. */
const SKIN: RGB = [214, 172, 150];
const LIPS: RGB = [186, 112, 106];

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function proportions(p: (k: number) => number[]) {
  const d = (a: number, b: number) => Math.hypot(p(a)[0] - p(b)[0], p(a)[1] - p(b)[1]);
  const width = d(234, 454);
  const length = d(10, 152);
  const eyes = d(33, 133) + d(263, 362);
  return {
    eyeWidth: eyes / width,
    eyeOpen: (d(159, 145) + d(386, 374)) / eyes,
    eyeGap: d(133, 362) / width,
    browHeight: (d(105, 159) + d(334, 386)) / length,
    mouthWidth: d(61, 291) / width,
    lipHeight: (d(0, 13) + d(14, 17)) / length,
    jawWidth: d(172, 397) / width,
    faceLength: length / width,
  };
}

/** The face in the photo, or null if none was found. Throws when the face finder can't be loaded. */
export async function readPhoto(photo: HTMLCanvasElement): Promise<PhotoFeatures | null> {
  const [average, lm] = await Promise.all([fetch("/teacher/face-mesh.json").then((r) => r.json() as Promise<FaceMeshData>), findFace(photo)]);
  if (!lm) return null;
  const own = proportions((k) => lm[k]);
  const usual = proportions((k) => [average.p[k * 3], average.p[k * 3 + 1]]);
  const ratio = (k: keyof typeof own) => clamp(own[k] / usual[k], 0.8, 1.25);

  const g = photo.getContext("2d")!;
  const px = g.getImageData(0, 0, photo.width, photo.height).data;
  /** The middle colour (by brightness) of small patches around the points. */
  const sample = (points: number[][], size: number, at = 0.5): RGB | null => {
    const all: RGB[] = [];
    for (const [cx, cy] of points)
      for (let y = Math.round(cy - size); y <= cy + size; y++)
        for (let x = Math.round(cx - size); x <= cx + size; x++) {
          if (x < 0 || y < 0 || x >= photo.width || y >= photo.height) continue;
          const i = (y * photo.width + x) * 4;
          all.push([px[i], px[i + 1], px[i + 2]]);
        }
    all.sort((a, b) => a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11 - (b[0] * 0.3 + b[1] * 0.59 + b[2] * 0.11));
    return all[Math.floor(all.length * at)] ?? null;
  };
  const width = Math.hypot(lm[234][0] - lm[454][0], lm[234][1] - lm[454][1]);
  const patch = Math.max(1, Math.round(width * 0.02));
  const skin = sample([50, 280, 205, 425, 151].map((k) => lm[k]), patch) ?? SKIN;
  const lips = sample([0, 17, 37, 267, 84, 314].map((k) => [(lm[k][0] * 2 + lm[14][0]) / 3, (lm[k][1] * 2 + lm[14][1]) / 3]), Math.max(1, patch >> 1)) ?? LIPS;
  // Hair: a little above the top of the face.
  const up = [lm[10][0] - lm[152][0], lm[10][1] - lm[152][1]];
  const above: number[][] = [];
  for (let s = 0.16; s < 0.32; s += 0.04) for (let w = -0.2; w <= 0.2; w += 0.1) above.push([lm[10][0] + up[0] * s - up[1] * w, lm[10][1] + up[1] * s + up[0] * w]);
  const hair = sample(above, 1, 0.35) ?? [45, 33, 28];

  const nose = (lm[1][0] - lm[234][0]) / (lm[454][0] - lm[234][0]);
  const usualTilt = (average.p[10 * 3 + 1] - average.p[4]) / (average.p[10 * 3 + 1] - average.p[152 * 3 + 1]);
  const tilt = Math.hypot(lm[10][0] - lm[1][0], lm[10][1] - lm[1][1]) / Math.hypot(up[0], up[1]);
  return {
    eyeWidth: ratio("eyeWidth"),
    eyeOpen: ratio("eyeOpen"),
    eyeGap: ratio("eyeGap"),
    browHeight: ratio("browHeight"),
    mouthWidth: ratio("mouthWidth"),
    lipHeight: ratio("lipHeight"),
    jawWidth: ratio("jawWidth"),
    faceLength: ratio("faceLength"),
    skin: skin.map((c, i) => clamp(c / SKIN[i], 0.3, 1.02)) as RGB,
    lips: lips.map((c, i) => clamp(c / LIPS[i], 0.45, 1.08)) as RGB,
    hair: "#" + hair.map((c) => Math.round(Math.min(160, c)).toString(16).padStart(2, "0")).join(""),
    turned: nose < 0.33 || nose > 0.67 || Math.abs(tilt - usualTilt) > 0.12,
  };
}
