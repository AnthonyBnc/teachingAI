import { expect, test } from "@playwright/test";
import { Narrator, type NarrationProgress, type SpeakCallbacks, type SpeechBackend } from "@/lib/speech/narrator";
import { LipSync } from "@/lib/speech/lipsync";

// The narrator with a buffered backend (a TTS server such as VieNeu): it waits for each sentence's
// audio without moving on, prefetches the next sentence, and lips follow the audio's loudness.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A server-like backend: each sentence takes `loadMs` to arrive, then `playMs` to play. */
function bufferedBackend(loadMs = 30, playMs = 15) {
  const spoken: string[] = [];
  const prefetched: string[] = [];
  const backend: SpeechBackend = {
    kind: "server",
    buffered: true,
    speak(text: string, _opts: unknown, cb: SpeakCallbacks) {
      let t = setTimeout(() => {
        spoken.push(text);
        cb.onStart?.();
        cb.onBoundary(0);
        t = setTimeout(() => cb.onEnd(), playMs);
      }, loadMs);
      return { cancel: () => clearTimeout(t) };
    },
    prefetch(text: string) {
      prefetched.push(text);
    },
    level: () => 0.5,
  } as SpeechBackend;
  return { spoken, prefetched, backend };
}

test("waits for each sentence's audio and prefetches the next sentence, across segments", async () => {
  const { spoken, prefetched, backend } = bufferedBackend();
  const n = new Narrator(backend);
  const job = n.play(["First sentence. Second sentence.", "Next segment."], "lesson");
  expect(await job.done).toBe("done");
  expect(spoken).toEqual(["First sentence.", "Second sentence.", "Next segment."]);
  expect(prefetched).toEqual(["Second sentence.", "Next segment."]);
});

test("reports loading until the audio starts, and pausing while loading keeps the sentence", async () => {
  const { spoken, backend } = bufferedBackend(60);
  const n = new Narrator(backend);
  const seen: NarrationProgress[] = [];
  n.subscribe((p) => p && seen.push(p));
  const job = n.play(["One sentence here. Two."], "lesson");
  expect(seen.at(-1)?.loading).toBe(true);
  expect(n.level()).toBe(0); // no sound yet: lips stay closed
  await sleep(40);
  n.pause(); // still loading: the position must not have moved on
  expect(seen.at(-1)?.char).toBe(0);
  n.resume();
  await sleep(75);
  expect(seen.some((p) => p.loading === false && p.state === "playing")).toBe(true);
  expect(await job.done).toBe("done");
  expect(spoken[0]).toBe("One sentence here.");
});

test("a streaming job prefetches only sentences that are fully written", async () => {
  const { prefetched, backend } = bufferedBackend(5, 5);
  const n = new Narrator(backend);
  const segments = ["Ready now. Half writ"];
  const job = n.play(segments, "answer", true, true);
  await sleep(30);
  expect(prefetched).not.toContain("Half writ");
  segments[0] += "ten sentence. ";
  n.update(job.id);
  n.close(job.id);
  expect(await job.done).toBe("done");
});

test("lips follow the audio loudness when a level source is set", () => {
  const lip = new LipSync();
  let level = 0;
  lip.setLevelSource(() => level);
  const t0 = 1000;
  lip.update("aaaa aaaa aaaa", 0, true, 1, t0);
  let v = lip.sample(t0);
  for (let i = 1; i < 10; i++) v = lip.sample(t0 + i * 16);
  expect(v.open).toBeLessThan(0.05); // silence: closed mouth even on a vowel
  level = 0.9;
  for (let i = 10; i < 30; i++) v = lip.sample(t0 + i * 16);
  expect(v.open).toBeGreaterThan(0.5);
  lip.setLevelSource(null);
});
