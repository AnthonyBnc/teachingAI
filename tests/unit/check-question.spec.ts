import { expect, test } from "@playwright/test";
import { answerLabel, gradeByKey } from "@/lib/ai/check";
import { GeminiTeachingModel } from "@/lib/ai/gemini";
import { SimulatedTeachingModel, type ModelEvent, type QuestionContext } from "@/lib/ai/model";
import { KeywordRetriever } from "@/lib/rag/retriever";
import type { Slide } from "@/lib/types";

// Check questions written in "Soạn bài": replies are marked against the teacher's own answer, and
// a first wrong answer gets the teacher's hint.

const gas = { options: ["Nitơ", "Oxi", "Hiđro", "Khí CO2"], answer: "Oxi", hint: "Đó là khí chúng ta hít vào để thở" };

test("replies to a multiple-choice question are marked by letter or by the option's words", () => {
  for (const r of ["B", "b.", "B. Oxi", "Oxi", "oxi ạ", "Em chọn đáp án B ạ", "đáp án bê", "Dạ là oxi", "I think it's B"]) expect(gradeByKey(r, gas), r).toBe("good");
  for (const r of ["A", "câu D", "Nitơ", "em nghĩ là khí CO₂"]) expect(gradeByKey(r, gas), r).toBe("miss");
  // Not a clear choice: left to the teaching model.
  for (const r of ["Oxi là gì?", "không phải oxi", "oxi hoặc nitơ", "em chưa biết", "E", ""]) expect(gradeByKey(r, gas), r).toBeNull();
});

test("an option that contains another one is told apart, and the answer may be a letter", () => {
  const key = { options: ["CO2", "CO2 và nước", "Nước", "Ánh sáng"], answer: "B" };
  expect(answerLabel(key)).toBe("B. CO2 và nước");
  expect(gradeByKey("em nghĩ là CO2 và nước", key)).toBe("good");
  expect(gradeByKey("em nghĩ là CO2", key)).toBe("miss");
});

test("a short answer is marked right when it contains the teacher's answer", () => {
  const key = { options: [], answer: "Diệp lục" };
  expect(answerLabel(key)).toBe("Diệp lục");
  expect(gradeByKey("nhờ có diệp lục ạ", key)).toBe("good");
  expect(gradeByKey("nhờ nước", key)).toBeNull();
});

const slide: Slide = { index: 0, title: "Quang hợp", bullets: [], notes: "", isTitleSlide: false };
async function say(model: SimulatedTeachingModel | GeminiTeachingModel, question: string, hinted = false) {
  const ctx: QuestionContext = { question, slide, slides: [slide], retriever: new KeywordRetriever([]), language: "vi", offerResume: true, mode: "lesson", openCheck: { text: "Khí gì?", key: gas, hinted } };
  const events: ModelEvent[] = [];
  for await (const ev of model.answer(ctx, new AbortController().signal)) events.push(ev);
  return {
    verdict: events.find((e) => e.type === "assessment")?.verdict,
    text: events.map((e) => (e.type === "segment" ? ` ${e.segment.text}` : e.type === "delta" ? e.text : "")).join(""),
  };
}

for (const model of [new SimulatedTeachingModel(), new GeminiTeachingModel("test")]) {
  test(`${model.simulated ? "simulated" : "Gemini"} teacher: hint first without the answer, then the answer`, async () => {
    const first = await say(model, "A");
    expect(first.verdict).toBe("miss");
    expect(first.text).toContain(gas.hint);
    expect(first.text).not.toContain("Oxi");
    const second = await say(model, "C", true);
    expect(second.verdict).toBe("miss");
    expect(second.text).toContain("Đáp án đúng là B. Oxi");
    expect((await say(model, "B")).verdict).toBe("good");
  });
}

test("a reply that names no option also gets the hint from the simulated teacher", async () => {
  const r = await say(new SimulatedTeachingModel(), "em chưa biết ạ");
  expect(r.verdict).toBe("miss");
  expect(r.text).toContain(gas.hint);
});
