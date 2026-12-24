import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// The Pro teacher model is optimized by scripts/optimize-vrm.mjs (unused face shapes removed,
// WebP textures). These checks keep it small and loadable if it is ever regenerated.

const file = path.join(__dirname, "..", "..", "public", "models", "teacher.vrm");

function readGlb() {
  const glb = fs.readFileSync(file);
  const jsonLen = glb.readUInt32LE(12);
  return { size: glb.length, json: JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8")) };
}

test("the teacher model is small and every expression points at a face shape that exists", () => {
  const { size, json } = readGlb();
  expect(size).toBeLessThan(4 * 1024 * 1024);

  // The expressions the classroom animates, under their VRM 1.0 names. VRM 0.x files name them
  // after their blend shape presets (three-vrm maps a -> aa, fun -> relaxed, ...).
  const needed = ["aa", "ih", "ou", "ee", "oh", "blink", "relaxed"];
  const binds: { expression: string; mesh: number; index: number }[] = [];
  const vrm1 = json.extensions.VRMC_vrm;
  if (vrm1) {
    const expressions = { ...vrm1.expressions.preset, ...(vrm1.expressions.custom ?? {}) };
    for (const name of needed) expect(expressions[name], name).toBeTruthy();
    for (const [name, e] of Object.entries<{ morphTargetBinds?: { node: number; index: number }[] }>(expressions)) {
      for (const b of e.morphTargetBinds ?? []) binds.push({ expression: name, mesh: json.nodes[b.node].mesh, index: b.index });
    }
  } else {
    const groups: { presetName: string; binds?: { mesh: number; index: number }[] }[] = json.extensions.VRM.blendShapeMaster.blendShapeGroups;
    const v0: Record<string, string> = { aa: "a", ih: "i", ou: "u", ee: "e", oh: "o", blink: "blink", relaxed: "fun" };
    const presets = new Set(groups.map((g) => g.presetName));
    for (const name of needed) expect(presets.has(v0[name]), name).toBe(true);
    for (const g of groups) for (const b of g.binds ?? []) binds.push({ expression: g.presetName, mesh: b.mesh, index: b.index });
  }
  expect(binds.length).toBeGreaterThan(0);
  for (const b of binds) {
    const mesh = json.meshes[b.mesh];
    for (const p of mesh.primitives) expect(b.index, `${b.expression} -> ${mesh.name}`).toBeLessThan(p.targets?.length ?? 0);
  }
});

test("the teacher model's textures are WebP, declared with EXT_texture_webp", () => {
  const { json } = readGlb();
  expect(json.extensionsUsed).toContain("EXT_texture_webp");
  for (const tex of json.textures) {
    const src = tex.extensions?.EXT_texture_webp?.source;
    expect(src).toBeGreaterThanOrEqual(0);
    expect(json.images[src].mimeType).toBe("image/webp");
  }
  // Every accessor and image points at buffer data that exists.
  const bytes = json.buffers[0].byteLength;
  for (const v of json.bufferViews) expect((v.byteOffset ?? 0) + v.byteLength).toBeLessThanOrEqual(bytes);
});
