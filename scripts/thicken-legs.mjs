// Makes the Pro teacher's legs fuller, in the model file itself. (Scaling the leg bones at run time
// would also enlarge the shoes, and would skew the knees when they bend.) Each skin vertex moves
// away from the leg's bones; the change fades out above the shoes and under the skirt, and goes
// mostly outward, so that the thighs don't run into each other.
//
// Usage (run it once, on a model whose legs have not been changed yet):
//   node scripts/thicken-legs.mjs <input.vrm> <output.vrm> [amount=1.2] [skin material=BodySkin]
import fs from "node:fs";

const [input, output, amountArg = "1.2", skin = "BodySkin"] = process.argv.slice(2);
const amount = Number(amountArg);
if (!input || !output || !(amount > 0)) {
  console.error("usage: node scripts/thicken-legs.mjs <input.vrm> <output.vrm> [amount] [skin material]");
  process.exit(1);
}
const glb = fs.readFileSync(input); // edited in place: the file's layout does not change
const jsonLen = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
const bin = 20 + jsonLen + 8;
const bones = json.extensions?.VRM?.humanoid?.humanBones;
if (!bones) throw new Error("expected a VRM 0.x model");

// Rest positions of the leg bones (VRM 0.x bones have no rest rotation, so translations add up).
const parent = new Map(json.nodes.flatMap((n, i) => (n.children ?? []).map((c) => [c, i])));
const at = (name) => {
  const p = [0, 0, 0];
  for (let i = bones.find((b) => b.bone === name).node; i !== undefined; i = parent.get(i)) json.nodes[i].translation?.forEach((t, k) => (p[k] += t));
  return p;
};
const legs = ["left", "right"].map((s) => [at(`${s}UpperLeg`), at(`${s}LowerLeg`), at(`${s}Foot`)]);
const [hipY, , ankleY] = legs[0].map((p) => p[1]);
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const len = hipY - ankleY;
/** How much wider the leg gets at height y: nothing at the shoe and the hip, `amount` in between. */
const widen = (y) => 1 + (amount - 1) * smooth(ankleY, ankleY + len * 0.22, y) * (1 - smooth(hipY - len * 0.2, hipY, y));

const done = new Set();
for (const mesh of json.meshes) {
  for (const p of mesh.primitives) {
    if (!json.materials[p.material]?.name.includes(skin)) continue;
    const view = (i) => {
      const a = json.accessors[i];
      const v = json.bufferViews[a.bufferView];
      return { a, start: bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride: v.byteStride };
    };
    const ix = view(p.indices);
    const pos = view(p.attributes.POSITION);
    const [size, read] = { 5121: [1, "readUInt8"], 5123: [2, "readUInt16LE"], 5125: [4, "readUInt32LE"] }[ix.a.componentType];
    for (let k = 0; k < ix.a.count; k++) {
      const i = glb[read](ix.start + k * size);
      const key = `${p.attributes.POSITION}:${i}`;
      if (done.has(key)) continue;
      done.add(key);
      const o = pos.start + i * (pos.stride ?? 12);
      const [x, y, z] = [0, 4, 8].map((d) => glb.readFloatLE(o + d));
      const s = widen(y);
      if (s === 1 || Math.abs(x) > 0.25) continue;
      const [hip, knee, ankle] = legs.find((l) => Math.sign(l[0][0]) === Math.sign(x)) ?? legs[0];
      const [a, b] = y > knee[1] ? [hip, knee] : [knee, ankle];
      const t = (a[1] - y) / (a[1] - b[1]);
      const cx = a[0] + (b[0] - a[0]) * t;
      const cz = a[2] + (b[2] - a[2]) * t;
      const inner = cx * 0.45; // grow from a line nearer the other leg, so mostly outward
      glb.writeFloatLE(inner + (x - inner) * (1 + (s - 1) * 0.85), o);
      glb.writeFloatLE(cz + (z - cz) * s, o + 8);
    }
  }
}
fs.writeFileSync(output, glb);
console.log(`${output}: legs up to ${Math.round((amount - 1) * 100)}% fuller`);
