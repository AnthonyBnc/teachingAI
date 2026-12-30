import { expect, test } from "@playwright/test";
import { PHRASES, vary } from "@/lib/ai/phrases";
import { dropLastPause, readCues, spokenLines } from "@/lib/prep/cues";
import { checkScript, cleanPlanData, cleanScript, speechMinutes } from "@/lib/prep/script";
import { narration } from "@/lib/prep/voiceover";
import { Narrator, type SpeechBackend } from "@/lib/speech/narrator";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("cues give pauses and the question's place, and are never spoken", () => {
  expect(readCues(["Look. [pause]", "[pause 3]", "Why is that?", "[question]", "Here's why.", "[dừng 2,5]"])).toEqual({
    said: [{ text: "Look.", pause: 3 }, { text: "Why is that?" }, { text: "Here's why.", pause: 2.5 }],
    askAfter: 2,
  });
  // One line can hold several; a pause is never absurdly long; other brackets are the teacher's words.
  expect(readCues(["A [pause 99] B [hỏi] C"])).toEqual({ said: [{ text: "A", pause: 8 }, { text: "B" }, { text: "C" }], askAfter: 2 });
  expect(spokenLines(["x is in [0, 1].", "[pause]"])).toEqual(["x is in [0, 1]."]);
  expect(readCues(["Only words."]).askAfter).toBeNull();
});

test("a pause at the end of a slide goes; a question right after the question is pointed out", () => {
  expect(dropLastPause(["A.", "[pause]", "B.", "[pause 3]", "[pause]"])).toEqual(["A.", "[pause]", "B."]);
  expect(dropLastPause(["A.", "[question]", "[pause]"])).toEqual(["A.", "[question]"]);
  const from = { id: "a1", name: "A", type: "knowledge" as const, minutes: 10, content: ["x"] };
  const data = cleanPlanData({ activities: [from] });
  const said = (after: string) => {
    const s = cleanScript({ activities: [{ id: "a1", parts: [{ title: "T", bullets: ["b"], teach: ["Push a box.", "[question]", after], question: { prompt: "Q?", options: ["a", "b"], answer: "a" } }] }] }, data, 5).activities;
    return checkScript(data, s).filter((i) => i.text.includes("[question]")).length;
  };
  expect([said("What do you think?"), said("Exactly, it's rough."), said("Rough surfaces catch.")]).toEqual([1, 1, 0]);
});

test("what the AI wrote for after the question follows it at a cue", () => {
  const from = { id: "a1", name: "A", type: "knowledge" as const, minutes: 10, content: ["x"] };
  const question = { prompt: "Q?", options: ["a", "b"], answer: "a" };
  const teach = (extra: object) => cleanScript({ activities: [{ id: "a1", parts: [{ title: "T", bullets: ["b"], teach: ["Push a box."], ...extra }] }] }, cleanPlanData({ activities: [from] }), 5).activities[0].parts[0].teach;
  expect(teach({ question, after: ["It catches."] })).toEqual(["Push a box.", "[question]", "It catches."]);
  expect(teach({ question, after: [] })).toEqual(["Push a box."]);
  expect(teach({ after: ["It catches."] })).toEqual(["Push a box.", "It catches."]);
});

test("a recording reads the question where it is asked", () => {
  const question = { prompt: "Why?", options: [], answer: "Light" };
  const slide = { title: "T", bullets: [], teach: ["One. [pause]", "[question]", "Two."], question };
  expect(narration(slide)).toBe("One. Why? Two.");
  expect(narration({ ...slide, teach: ["One.", "Two."] })).toBe("One. Two. Why?");
});

test("the thinking time is kept within reason, and cues don't count as speech", () => {
  const from = { id: "a1", name: "A", type: "knowledge" as const, minutes: 10, content: ["x"] };
  const write = (wait: unknown, teach: string[]) =>
    cleanScript({ activities: [{ id: "a1", parts: [{ title: "T", bullets: ["b"], teach, question: { prompt: "Q?", options: ["a", "b"], answer: "a", wait } }] }] }, cleanPlanData({ activities: [from] }), 5).activities[0];
  expect([12, 500, 1, "x"].map((w) => write(w, ["Hi."]).parts[0].question!.wait)).toEqual([12, 60, 3, undefined]);
  expect(speechMinutes(write(5, ["Hi.", "[pause 3]", "[question]"]))).toBe(speechMinutes(write(5, ["Hi."])));
});

test("she is silent for a pause, and stopping during it goes on with the next sentence", async () => {
  const spoken: string[] = [];
  const backend = {
    kind: "simulated",
    speak(text: string, _o: unknown, cb: { onEnd(): void }) {
      spoken.push(text);
      const t = setTimeout(() => cb.onEnd(), 5);
      return { cancel: () => clearTimeout(t) };
    },
  } as unknown as SpeechBackend;
  const n = new Narrator(backend);
  let holding = false;
  n.subscribe((p) => (holding = !!p?.holding));
  const job = n.play(["One.", "Two."], "lesson", true, false, [400]);
  await sleep(120);
  expect(spoken).toEqual(["One."]);
  expect(holding).toBe(true);
  n.pause();
  await sleep(450);
  expect(spoken).toEqual(["One."]);
  n.resume();
  expect(await job.done).toBe("done");
  expect(spoken).toEqual(["One.", "Two."]);
});

test("praise doesn't repeat from one answer to the next", () => {
  for (const P of Object.values(PHRASES)) {
    const said = P.answerGood.map(() => vary(P.answerGood));
    expect(new Set(said).size).toBe(P.answerGood.length);
  }
});
