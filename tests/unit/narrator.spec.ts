import { expect, test } from "@playwright/test";
import { Narrator, type SpeechBackend } from "@/lib/speech/narrator";

/** A speech backend that "speaks" each chunk in a few milliseconds and records what was said. */
function fakeBackend() {
  const spoken: string[] = [];
  const backend = {
    kind: "simulated",
    speak(text: string, _opts: unknown, cb: { onEnd(): void }) {
      spoken.push(text);
      const t = setTimeout(() => cb.onEnd(), 15);
      return { cancel: () => clearTimeout(t) };
    },
  } as unknown as SpeechBackend;
  return { spoken, backend };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("speaks a finished narration sentence by sentence", async () => {
  const { spoken, backend } = fakeBackend();
  const n = new Narrator(backend);
  const job = n.play(["First sentence. Second sentence.", "Next segment."], "lesson");
  expect(await job.done).toBe("done");
  expect(spoken).toEqual(["First sentence.", "Second sentence.", "Next segment."]);
});

test("pause keeps the position and resume continues from it", async () => {
  const { spoken, backend } = fakeBackend();
  const n = new Narrator(backend);
  const job = n.play(["One. Two. Three."], "lesson");
  await sleep(25); // "One." finished, "Two." in progress
  n.pause();
  const said = spoken.length;
  await sleep(60);
  expect(spoken.length).toBe(said);
  n.resume();
  expect(await job.done).toBe("done");
  expect(spoken.filter((s) => s === "One.")).toHaveLength(1);
  expect(spoken.at(-1)).toBe("Three.");
});

test("an interrupting job suspends the one underneath until it is resumed", async () => {
  const { spoken, backend } = fakeBackend();
  const n = new Narrator(backend);
  n.play(["Lesson one. Lesson two."], "lesson");
  await sleep(5);
  const answer = n.play(["Answer."], "answer");
  expect(await answer.done).toBe("done");
  expect(n.activeState).toBe("suspended");
  n.resume();
  await sleep(80);
  expect(spoken).toEqual(["Lesson one.", "Answer.", "Lesson one.", "Lesson two."]);
});

test.describe("streaming (open) jobs", () => {
  test("only speaks complete sentences while text is still arriving", async () => {
    const { spoken, backend } = fakeBackend();
    const n = new Narrator(backend);
    const texts = [""];
    const job = n.play(texts, "answer", true, true);
    texts[0] = "It is 3.";
    n.update(job.id);
    await sleep(40);
    expect(spoken).toEqual([]); // "3." might be "3.5"
    texts[0] = "It is 3.5 times faster. And then";
    n.update(job.id);
    await sleep(40);
    expect(spoken).toEqual(["It is 3.5 times faster."]);
  });

  test("waits for more text, respects pause, and finishes only when closed", async () => {
    const { spoken, backend } = fakeBackend();
    const n = new Narrator(backend);
    const texts = ["First part."];
    const job = n.play(texts, "answer", true, true);
    let result: string | null = null;
    void job.done.then((r) => (result = r));
    await sleep(40);
    expect(spoken).toEqual([]); // last sentence of an open job is held: more may follow
    texts[0] = "First part. Still going.";
    texts.push("Second segment.");
    n.pause();
    n.update(job.id);
    await sleep(40);
    expect(spoken).toEqual([]);
    n.resume();
    await sleep(60);
    expect(spoken).toEqual(["First part.", "Still going."]);
    expect(result).toBeNull();
    n.close(job.id);
    expect(await job.done).toBe("done");
    expect(spoken).toEqual(["First part.", "Still going.", "Second segment."]);
  });
});
