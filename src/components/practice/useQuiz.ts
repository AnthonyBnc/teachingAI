"use client";
// The question-and-answer activity: the cat asks, the student answers (or asks back), the cat
// grades and explains, and the results are kept at the end.
import { useCallback, useState } from "react";
import { DEMO_CONTEXT, DEMO_QUESTIONS, DEMO_TOPIC, gradeLocally, matchOption, type PracticeQuestion } from "@/lib/practice/bank";
import { askCat, checkAnswer, generateQuestions, isDemo } from "./api";
import { saveHistory, scoreLine } from "./results";
import type { ActivityDeps, QuizPhase, QuizResult } from "./types";

/** "Vì sao…", "… là gì?" and the like: the student is asking, not answering. */
const looksLikeQuestion = (text: string) =>
  /\?\s*$|^(tại sao|vì sao|sao |cho mình hỏi|mèo ơi|giải thích|là gì|thế nào|như thế nào|nghĩa là gì)|( là gì| thế nào| như nào| nghĩa là gì)\s*$/i.test(text.trim());

export function useQuiz({ cat, stopMic, listenNext, clearInput, plus }: ActivityDeps) {
  const [phase, setPhase] = useState<QuizPhase>("setup");
  const [topic, setTopic] = useState("");
  const [useDemo, setUseDemo] = useState(true);
  const [questions, setQuestions] = useState<PracticeQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<QuizResult[]>([]);
  const [lastReply, setLastReply] = useState("");
  const [askMode, setAskMode] = useState(false);

  const q = questions[index] as PracticeQuestion | undefined;
  const last = results[results.length - 1];
  const score = results.filter((r) => r.correct).length;
  const context = isDemo(questions) ? DEMO_CONTEXT : "";

  const ask = useCallback(
    async (list: PracticeQuestion[], i: number) => {
      setIndex(i);
      clearInput();
      setPhase("ask");
      const item = list[i];
      const opts = item.options ? " " + item.options.map((o, k) => `${"ABCD"[k]}: ${o}.`).join(" ") : "";
      await cat.say(`Câu ${i + 1}. ${item.prompt}${opts}`);
      cat.setLine(item.prompt);
      setPhase((p) => (p === "ask" ? "answer" : p));
      listenNext();
    },
    [cat, clearInput, listenNext],
  );

  const start = async () => {
    setResults([]);
    if (!plus || useDemo || !topic.trim()) {
      setQuestions(DEMO_QUESTIONS);
      return void ask(DEMO_QUESTIONS, 0);
    }
    setPhase("loading");
    cat.setLine(`Đợi mình chút, mình đang soạn câu hỏi về "${topic.trim()}"…`);
    const generated = await generateQuestions(topic.trim());
    if (generated) {
      setQuestions(generated);
      return void ask(generated, 0);
    }
    setQuestions(DEMO_QUESTIONS);
    await cat.say("Mình chưa soạn được câu hỏi cho chủ đề này, nên mình ôn bài Quang hợp với bạn nhé!");
    void ask(DEMO_QUESTIONS, 0);
  };

  /** The student asks the cat something; it answers (hinting only), then asks the question again. */
  const askBack = async (text: string) => {
    if (!q) return;
    stopMic();
    clearInput();
    setAskMode(false);
    setPhase("chatting");
    cat.setLine(`Bạn hỏi: “${text}”`);
    const answer = await askCat(text, { question: q.prompt, context });
    setPhase("answer");
    await cat.say(answer);
    await cat.say(`Quay lại câu ${index + 1} nhé: ${q.prompt}`);
    listenNext();
  };

  const submit = async (text: string) => {
    if (!q || !text.trim() || phase === "checking" || phase === "feedback" || phase === "chatting") return;
    if (plus && (askMode || looksLikeQuestion(text)) && (askMode || !(q.options && matchOption(text, q.options)))) return askBack(text.trim());
    stopMic();
    cat.hush();
    const answer = q.options ? (matchOption(text, q.options) ?? text.trim()) : text.trim();
    setLastReply(answer);
    setPhase("checking");
    cat.setLine("Để mình xem nào…");
    let correct = gradeLocally(q, answer);
    let feedback = "";
    if (plus && !q.options) {
      const verdict = await checkAnswer(q, answer, context);
      if (verdict) ({ correct, feedback } = verdict);
    }
    if (!feedback) feedback = correct ? `Chính xác! ${q.explain}` : `Chưa đúng rồi. Đáp án là: ${q.answer}. ${q.explain}`;
    setResults((rs) => [...rs, { question: q, reply: answer, correct, feedback }]);
    setPhase("feedback");
    await cat.say(feedback);
  };

  /** Plus: a hint from the AI without giving the answer away. */
  const hint = () => askBack("Cho mình một gợi ý cho câu này, đừng nói đáp án nhé.");

  /** Plus: practise again only the questions answered wrong. */
  const wrongCount = results.filter((r) => !r.correct).length;
  const retryWrong = () => {
    const wrong = results.filter((r) => !r.correct).map((r) => r.question);
    if (!wrong.length) return;
    cat.hush();
    setResults([]);
    setQuestions(wrong);
    void ask(wrong, 0);
  };

  const next = async () => {
    cat.hush();
    if (index + 1 < questions.length) return ask(questions, index + 1);
    setPhase("done");
    saveHistory(useDemo ? DEMO_TOPIC : topic, results);
    await cat.say(scoreLine(score, questions.length));
  };

  const changeTopic = () => {
    cat.hush();
    setPhase("setup");
    setQuestions([]);
    cat.setLine("Bạn muốn ôn chủ đề nào tiếp?");
  };

  /** Plus: back to the topic box, ready for the AI to write questions. */
  const aiTopic = () => {
    changeTopic();
    setUseDemo(false);
    cat.setLine("Bạn muốn ôn chủ đề gì? Gõ vào ô Chủ đề khác, mình sẽ soạn câu hỏi cho bạn!");
  };

  /** The bubble's line when coming back to this activity. */
  const resumeLine = () => (phase === "setup" ? "Chọn chủ đề rồi bấm Bắt đầu nhé!" : phase === "done" ? "Đây là kết quả của bạn." : (q?.prompt ?? ""));

  /** Reads the question (or the feedback) again. */
  const repeat = () => void cat.say(phase === "feedback" && last ? last.feedback : (q?.prompt ?? cat.line));

  return { hint, retryWrong, wrongCount, aiTopic, phase, topic, setTopic, useDemo, setUseDemo, questions, index, q, results, last, score, lastReply, askMode, setAskMode, start, submit, next, changeTopic, resumeLine, repeat };
}

export type Quiz = ReturnType<typeof useQuiz>;
