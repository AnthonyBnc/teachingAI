// Which picture of the cat fits what is happening.
import type { Activity, Pose, QuizPhase } from "./types";

export function catPose(s: { activity: Activity; speaking: boolean; recording: boolean; thinking: boolean; quizPhase: QuizPhase; lastCorrect?: boolean; goodScore: boolean; flipped: boolean }): Pose {
  if (s.thinking) return "think";
  if (s.speaking) return "talk";
  if (s.recording) return "listen";
  if (s.activity === "chat") return "idle";
  if (s.activity === "flash") return s.flipped ? "happy" : "idle-read";
  switch (s.quizPhase) {
    case "setup":
      return "greet";
    case "feedback":
      return s.lastCorrect ? "happy" : "dizzy";
    case "done":
      return s.goodScore ? "laugh" : "idle";
    case "answer":
      return "listen";
    default:
      return "idle";
  }
}
