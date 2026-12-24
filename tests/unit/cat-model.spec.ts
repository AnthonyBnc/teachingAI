import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// The study cat's 3D model (exported from models-src/cat.blend). The app relies on these parts of it:
// the Idle / Typing / Wave animations, the head and eye bones, and the nose (the talking mouth is
// placed under it).

const file = path.join(__dirname, "..", "..", "public", "models", "cat.glb");

test("the cat model has the animations, bones and nose the 3D cat uses, and stays small", () => {
  const glb = fs.readFileSync(file);
  expect(glb.subarray(0, 4).toString()).toBe("glTF");
  expect(glb.length).toBeLessThan(4 * 1024 * 1024);
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  const animations = json.animations.map((a: { name: string }) => a.name);
  expect(animations).toEqual(expect.arrayContaining(["Idle", "Typing", "Wave"]));
  const nodes = json.nodes.map((n: { name: string }) => n.name);
  expect(nodes).toEqual(expect.arrayContaining(["head", "eye.L", "eye.R"]));
  expect(json.materials.map((m: { name: string }) => m.name)).toContain("nose");
});
