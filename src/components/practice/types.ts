import type { PracticeQuestion } from "@/lib/practice/bank";
import type { CatVoice } from "./useCatVoice";

export type Activity = "quiz" | "flash" | "chat";
export type QuizPhase = "setup" | "loading" | "ask" | "answer" | "checking" | "chatting" | "feedback" | "done";
export type Pose = "greet" | "talk" | "listen" | "think" | "happy" | "laugh" | "dizzy" | "idle" | "idle-read";

export interface QuizResult {
  question: PracticeQuestion;
  reply: string;
  correct: boolean;
  feedback: string;
}

/** What the activity hooks need from the page. */
export interface ActivityDeps {
  cat: CatVoice;
  /** Stops listening. */
  stopMic(): void;
  /** Starts listening again if "listen after asking" is on. */
  listenNext(): void;
  /** Empties the answer box. */
  clearInput(): void;
  /** Plus plan: AI topics, AI grading and asking the cat. */
  plus: boolean;
  /** The set to practise: the demo lesson, or one the teacher made in "Soạn bài". */
  bank: Bank;
}

export interface Bank {
  title: string;
  /** Under the title, e.g. "6 câu · Sinh học 11". */
  meta: string;
  questions: import("@/lib/practice/bank").PracticeQuestion[];
  context: string;
}
