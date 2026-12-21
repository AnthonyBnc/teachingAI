import { expect, test } from "@playwright/test";
import { chatIntent, chatTopic, SimulatedTeachingModel, type ModelEvent, type QuestionContext } from "@/lib/ai/model";
import { KeywordRetriever } from "@/lib/rag/retriever";
import type { Slide, TextbookPage } from "@/lib/types";
import pages from "./fixtures/quang-hop-pages.json";

// The study cat's quick actions (summarize, example, simpler, quiz) with the simulated model,
// on the Vietnamese demo textbook ("Quang hợp").

const retriever = new KeywordRetriever(pages as TextbookPage[]);
const slide: Slide = { index: 0, title: "Quang hợp", bullets: ["Thực vật thu nhận năng lượng ánh sáng như thế nào"], notes: "", isTitleSlide: true };
const slides: Slide[] = [
  slide,
  { index: 1, title: "Sắc tố và ánh sáng", bullets: ["Diệp lục hấp thụ ánh sáng đỏ và xanh lam"], notes: "", isTitleSlide: false },
];
const model = new SimulatedTeachingModel();

const FIRST_Q = "Vì sao lá cây có màu xanh?";
const QUICK = {
  summary: "Tóm tắt lại điều mình vừa nói trong 3 ý ngắn.",
  example: "Cho mình một ví dụ thực tế về điều đó.",
  simpler: "Giải thích dễ hiểu hơn nữa, như cho học sinh lớp 5.",
  quiz: "Đố mình một câu hỏi ngắn về chủ đề này rồi chờ mình trả lời.",
};

async function run(ctx: Partial<QuestionContext> & { question: string }) {
  const events: ModelEvent[] = [];
  const full: QuestionContext = { slide, slides, retriever, language: "vi", offerResume: false, mode: "chat", ...ctx };
  for await (const ev of model.answer(full, new AbortController().signal)) events.push(ev);
  const segs = new Map<string, string>();
  for (const ev of events) {
    if (ev.type === "segment") segs.set(ev.segment.id, "");
    if (ev.type === "delta") segs.set(ev.segmentId, (segs.get(ev.segmentId) ?? "") + ev.text);
  }
  const sources = events.flatMap((e) => (e.type === "segment" ? e.segment.sources : []));
  return { text: [...segs.values()].join(" "), sources, events };
}

/** Asks the first question, then returns the context a quick action is sent with. */
async function afterFirstAnswer() {
  const first = await run({ question: FIRST_Q });
  const quoted = first.sources.flatMap((s) => (s.kind === "textbook" ? [s.snippet] : []));
  return { first, ctx: { previousQuestion: FIRST_Q, recentlyQuoted: new Set(quoted), history: [{ question: FIRST_Q, answer: first.text }] } };
}

test("quick-action requests are recognised, with or without a topic of their own", () => {
  expect(chatIntent(QUICK.summary)).toBe("summary");
  expect(chatIntent(QUICK.example)).toBe("example");
  expect(chatIntent(QUICK.simpler)).toBe("simpler");
  expect(chatIntent(QUICK.quiz)).toBe("quiz");
  expect(chatIntent("Summarize what we just talked about in 3 short points.")).toBe("summary");
  expect(chatIntent("Give me a real-life example of that.")).toBe("example");
  expect(chatIntent("Explain that more simply, like I'm 10 years old.")).toBe("simpler");
  expect(chatIntent("Quiz me with one short question on this topic, then wait for my answer.")).toBe("quiz");
  expect(chatIntent(FIRST_Q)).toBeNull();
  expect(chatIntent("Quang hợp là gì?")).toBeNull();

  for (const q of Object.values(QUICK)) expect(chatTopic(q), q).toBe("");
  expect(chatTopic("Summarize what we just talked about in 3 short points.")).toBe("");
  expect(chatTopic("Give me a real-life example of that.")).toBe("");
  expect(chatTopic("Cho ví dụ về chu trình Calvin")).toContain("chu trình calvin");
});

test("the cat talks as a friend (mình/bạn), not as the teacher", async () => {
  for (let i = 0; i < 6; i++) {
    const { text } = await run({ question: FIRST_Q });
    expect(text).not.toMatch(/(^|\s)(em|cô|các em)(\s|[,.!?])/i);
  }
});

test("Tóm tắt summarises what was just discussed", async () => {
  const { ctx } = await afterFirstAnswer();
  const { text, sources } = await run({ question: QUICK.summary, ...ctx });
  expect(text).toContain("Mình tóm tắt nhanh");
  expect(text).toContain("Ý thứ nhất:");
  expect(text).toContain("Ánh sáng xanh lục bị phản xạ");
  expect(text).not.toContain("Tóm tắt đầu vào và đầu ra");
  expect(sources.every((s) => s.kind !== "textbook" || s.page === 3 || s.page === 9)).toBe(true);
});

test("Cho ví dụ gives the textbook's example on the same topic", async () => {
  const { ctx } = await afterFirstAnswer();
  const { text } = await run({ question: QUICK.example, ...ctx });
  expect(text).toContain("Ví dụ nè");
  expect(text).toMatch(/ánh sáng xanh lục thuần/);
});

test("Giải thích dễ hơn restates the same point in shorter pieces", async () => {
  const { ctx } = await afterFirstAnswer();
  const { text } = await run({ question: QUICK.simpler, ...ctx });
  expect(text).toContain("Mình nói đơn giản hơn");
  expect(text).toContain("Ánh sáng xanh lục bị phản xạ hoặc truyền qua.");
  expect(text).toContain("Vì vậy phần lớn lá cây có màu xanh lục.");
});

test("Đố mình asks a review question on the topic and checks the reply", async () => {
  const { ctx } = await afterFirstAnswer();
  const quiz = await run({ question: QUICK.quiz, ...ctx });
  expect(quiz.text).toMatch(/^(Đố bạn nè!|Thử xem bạn còn nhớ không nhé:)/);
  const check = quiz.events.find((e) => e.type === "check");
  expect(check && check.type === "check" && check.text).toMatch(/xanh lục|diệp lục|sắc tố/i);
  expect(check && check.type === "check" && check.reference).toBeTruthy();

  const reply = await run({ question: "vì diệp lục phản xạ ánh sáng xanh lục", openCheck: check && check.type === "check" ? check : undefined });
  expect(reply.events.some((e) => e.type === "assessment")).toBe(true);
  expect(reply.text).toMatch(/^(Chính xác|Bạn đúng một phần|Chưa đúng lắm)/);
  expect(reply.text).not.toMatch(/(^|\s)(em|cô)(\s|[,.!?])/i);
});

