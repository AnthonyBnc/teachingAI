import { expect, test } from "@playwright/test";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { blendPose, clonePose, GESTURES, poseArms } from "../../src/lib/teacher-rig";

/** Only the bones: enough to see how the arms are turned. */
function bones() {
  const all = new Map<string, THREE.Object3D>();
  const get = (name: string) => all.get(name) ?? (all.set(name, new THREE.Object3D()), all.get(name)!);
  return { get, vrm: { humanoid: { getNormalizedBoneNode: get } } as unknown as VRM };
}
const still = { breathe: 0, beat: 0, swing: 0 };

test("the teacher's hand swings and turns while she waves", () => {
  const { get, vrm } = bones();
  const range = (wave: number) => {
    const seen = Array.from({ length: 48 }, (_, i) => {
      poseArms(vrm, 1, GESTURES.wave, { ...still, time: i / 48, wave });
      const { x, z } = get("rightHand").rotation;
      return { x, z };
    });
    const span = (v: number[]) => Math.max(...v) - Math.min(...v);
    return { turn: span(seen.map((s) => s.x)), swing: span(seen.map((s) => s.z)) };
  };
  expect(range(1).turn).toBeGreaterThan(0.4);
  expect(range(1).swing).toBeGreaterThan(0.4);
  expect(range(0)).toEqual({ turn: 0, swing: 0 });
});

test("a gesture is reached by the shortest turn of the arms", () => {
  const pose = clonePose(GESTURES.rest);
  const at = (r: [number, number, number]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...r, "ZYX"));
  const goal = at(GESTURES.think.rL);
  let left = at(pose.rL).angleTo(goal);
  for (let i = 0; i < 90; i++) {
    blendPose(pose, GESTURES.think, 0.08);
    const now = at(pose.rL).angleTo(goal);
    expect(now).toBeLessThanOrEqual(left + 1e-6);
    left = now;
  }
  expect(left).toBeLessThan(0.01);
});
