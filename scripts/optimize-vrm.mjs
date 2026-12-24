// Makes the teacher model smaller, so the Pro classroom loads faster. The model looks the same:
//  - Face blend shapes (morph targets) that no VRM expression uses are removed. The app animates
//    only expressions (aa/ih/ou/ee/oh, blink, relaxed...), and the model had 57 shapes per face part.
//    Works for VRM 1.0 (VRMC_vrm expressions) and VRM 0.x (VRM blendShapeMaster) models.
//  - Textures become WebP (EXT_texture_webp), at most 1024 px; the thumbnail becomes 256 px.
//  - The binary buffer is repacked without the data that is no longer referenced.
//
// Usage (sharp is only needed for this script):
//   npm install --no-save sharp
//   node scripts/optimize-vrm.mjs original.vrm public/models/teacher.vrm
import fs from "node:fs";
import sharp from "sharp";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node scripts/optimize-vrm.mjs <input.vrm> <output.vrm>");
  process.exit(1);
}

// ------------------------------------------------------------------ read the GLB
const glb = fs.readFileSync(input);
if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error("not a GLB file");
const jsonLen = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
const binStart = 20 + jsonLen + 8;
const bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLen));
const viewBytes = (i) => {
  const v = json.bufferViews[i];
  return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
};

// ------------------------------------------------------------------ unused morph targets
// Every binding of an expression to a morph target, as { mesh, get index, set index }, for both
// VRM 1.0 (node + index) and VRM 0.x (mesh + index).
const vrm1 = json.extensions?.VRMC_vrm;
const vrm0 = json.extensions?.VRM;
if (!vrm1 && !vrm0) throw new Error("expected a VRM model (VRMC_vrm or VRM extension)");
const binds = [];
if (vrm1) {
  const expressions = [...Object.values(vrm1.expressions?.preset ?? {}), ...Object.values(vrm1.expressions?.custom ?? {})];
  for (const e of expressions) for (const b of e.morphTargetBinds ?? []) binds.push({ mesh: json.nodes[b.node].mesh, bind: b });
} else {
  for (const g of vrm0.blendShapeMaster?.blendShapeGroups ?? []) for (const b of g.binds ?? []) binds.push({ mesh: b.mesh, bind: b });
}
const usedByMesh = new Map(); // mesh index -> Set of target indices
for (const { mesh, bind } of binds) {
  if (!usedByMesh.has(mesh)) usedByMesh.set(mesh, new Set());
  usedByMesh.get(mesh).add(bind.index);
}
const remap = new Map(); // mesh index -> Map(old target index -> new)
json.meshes.forEach((mesh, mi) => {
  const count = mesh.primitives[0].targets?.length ?? 0;
  if (!count) return;
  const keep = [...(usedByMesh.get(mi) ?? [])].sort((a, b) => a - b);
  const map = new Map(keep.map((old, i) => [old, i]));
  remap.set(mi, map);
  for (const p of mesh.primitives) {
    p.targets = keep.map((i) => p.targets[i]);
    if (p.extras?.targetNames) p.extras.targetNames = keep.map((i) => p.extras.targetNames[i]);
    if (!p.targets.length) delete p.targets;
  }
  if (mesh.weights) mesh.weights = keep.map((i) => mesh.weights[i]);
  if (mesh.extras?.targetNames) mesh.extras.targetNames = keep.map((i) => mesh.extras.targetNames[i]);
  console.log(`mesh ${mesh.name}: kept ${keep.length} of ${count} morph targets`);
});
for (const { mesh, bind } of binds) bind.index = remap.get(mesh).get(bind.index);

// ------------------------------------------------------------------ drop accessors nobody uses
const usedAccessors = new Set();
for (const m of json.meshes) {
  for (const p of m.primitives) {
    Object.values(p.attributes).forEach((a) => usedAccessors.add(a));
    if (p.indices !== undefined) usedAccessors.add(p.indices);
    for (const t of p.targets ?? []) Object.values(t).forEach((a) => usedAccessors.add(a));
  }
}
for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) usedAccessors.add(s.inverseBindMatrices);
for (const a of json.animations ?? []) for (const s of a.samplers) usedAccessors.add(s.input), usedAccessors.add(s.output);
const accessorMap = new Map();
json.accessors = json.accessors.filter((acc, i) => {
  if (!usedAccessors.has(i)) return false;
  accessorMap.set(i, accessorMap.size);
  return true;
});
const ra = (i) => accessorMap.get(i);
for (const m of json.meshes) {
  for (const p of m.primitives) {
    for (const k of Object.keys(p.attributes)) p.attributes[k] = ra(p.attributes[k]);
    if (p.indices !== undefined) p.indices = ra(p.indices);
    for (const t of p.targets ?? []) for (const k of Object.keys(t)) t[k] = ra(t[k]);
  }
}
for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = ra(s.inverseBindMatrices);
for (const a of json.animations ?? []) for (const s of a.samplers) (s.input = ra(s.input)), (s.output = ra(s.output));

// ------------------------------------------------------------------ textures to WebP
const newImageBytes = new Map(); // image index -> Buffer
// The thumbnail: an image index in VRM 1.0, a texture index in VRM 0.x.
const thumbImage = vrm1 ? vrm1.meta?.thumbnailImage : json.textures?.[vrm0.meta?.texture]?.source;
for (const [i, img] of json.images.entries()) {
  const thumb = i === thumbImage;
  const max = thumb ? 256 : 1024;
  const out = await sharp(viewBytes(img.bufferView))
    .resize({ width: max, height: max, fit: "inside", withoutEnlargement: true })
    .webp({ quality: /_nml$/.test(img.name ?? "") ? 92 : 86, effort: 6 })
    .toBuffer();
  newImageBytes.set(i, out);
  img.mimeType = "image/webp";
}
for (const tex of json.textures) {
  tex.extensions = { ...(tex.extensions ?? {}), EXT_texture_webp: { source: tex.source } };
  delete tex.source;
}
json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), "EXT_texture_webp"])];
json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), "EXT_texture_webp"])];

// ------------------------------------------------------------------ repack the buffer
const chunks = [];
let offset = 0;
const views = [];
const viewMap = new Map();
const addView = (oldIndex, bytes) => {
  if (viewMap.has(oldIndex) && bytes === undefined) return viewMap.get(oldIndex);
  const data = bytes ?? viewBytes(oldIndex);
  const pad = (4 - (offset % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad)), (offset += pad);
  const v = { ...json.bufferViews[oldIndex], buffer: 0, byteOffset: offset, byteLength: data.length };
  chunks.push(data);
  offset += data.length;
  views.push(v);
  const ni = views.length - 1;
  if (bytes === undefined) viewMap.set(oldIndex, ni);
  return ni;
};
for (const acc of json.accessors) {
  if (acc.bufferView !== undefined) acc.bufferView = addView(acc.bufferView);
  if (acc.sparse) {
    acc.sparse.indices.bufferView = addView(acc.sparse.indices.bufferView);
    acc.sparse.values.bufferView = addView(acc.sparse.values.bufferView);
  }
}
for (const [i, img] of json.images.entries()) img.bufferView = addView(img.bufferView, newImageBytes.get(i));
json.bufferViews = views;
const newBin = Buffer.concat([...chunks, Buffer.alloc((4 - (offset % 4)) % 4)]);
json.buffers = [{ byteLength: newBin.length }];

// ------------------------------------------------------------------ write the GLB
let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + newBin.length, 8);
const chunkHeader = (len, type) => {
  const h = Buffer.alloc(8);
  h.writeUInt32LE(len, 0);
  h.writeUInt32LE(type, 4);
  return h;
};
const result = Buffer.concat([header, chunkHeader(jsonBuf.length, 0x4e4f534a), jsonBuf, chunkHeader(newBin.length, 0x004e4942), newBin]);
fs.writeFileSync(output, result);
console.log(`${input}: ${(glb.length / 1048576).toFixed(1)} MB -> ${output}: ${(result.length / 1048576).toFixed(1)} MB`);
