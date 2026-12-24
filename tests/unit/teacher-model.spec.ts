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

  const vrm = json.extensions.VRMC_vrm;
  const expressions = { ...vrm.expressions.preset, ...(vrm.expressions.custom ?? {}) };
  // The expressions the classroom animates.
  for (const name of ["aa", "ih", "ou", "ee", "oh", "blink", "relaxed"]) expect(expressions[name], name).toBeTruthy();
  for (const [name, e] of Object.entries<{ morphTargetBinds?: { node: number; index: number }[] }>(expressions)) {
    for (const b of e.morphTargetBinds ?? []) {
      const mesh = json.meshes[json.nodes[b.node].mesh];
      for (const p of mesh.primitives) expect(b.index, `${name} -> ${mesh.name}`).toBeLessThan(p.targets?.length ?? 0);
    }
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
