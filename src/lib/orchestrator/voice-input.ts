// Spoken student questions: pause the instructor at the current word, show the live transcript,
// and hand the final text to the question handler. Cancelling resumes the lesson.
import { LANGUAGE_LABELS } from "@/lib/ai/phrases";
import { listenOnce, speechRecognitionSupported, type Listener } from "@/lib/speech/listener";
import type { LessonCore } from "./core";

export class VoiceInput {
  private listener: Listener | null = null;
  private resumeAfterListening = false;

  constructor(
    private core: LessonCore,
    /** Receives the recognised question. */
    private onQuestion: (text: string) => void,
  ) {}

  /** Records whether this browser can recognise speech (call once at start-up). */
  detectSupport() {
    this.core.set({ listening: { ...this.core.state.listening, supported: speechRecognitionSupported() } });
  }

  /** Student pressed the microphone: pause the instructor at the current word and listen. */
  start() {
    const core = this.core;
    if (core.state.listening.active) return;
    if (!core.state.listening.supported) {
      core.set({ listening: { ...core.state.listening, error: "This browser can't recognise speech. Use Chrome, Edge or Safari, or type the question." } });
      return;
    }
    this.resumeAfterListening = core.narrator.activeState === "playing";
    core.narrator.pause();
    const lang = core.pickVoice(core.state.settings.language)?.lang ?? LANGUAGE_LABELS[core.state.settings.language].bcp47;
    this.listener = listenOnce(lang, {
      onInterim: (interim) => core.set({ listening: { ...core.state.listening, interim } }),
      onFinal: (text) => {
        this.resumeAfterListening = false; // the answer flow takes over, then offers to resume
        this.finish();
        this.onQuestion(text);
      },
      onError: (error) => core.set({ listening: { ...core.state.listening, error } }),
      onEnd: () => this.finish(),
    });
    core.set({
      listening: { ...core.state.listening, active: true, interim: "", error: null },
      resumeCountdown: null,
      activity: "Listening to a student's question",
    });
  }

  /** Stop recording and submit what was heard so far. */
  stop() {
    this.listener?.stop();
  }

  /** Discard the recording and resume the lesson. */
  cancel() {
    this.listener?.abort();
    this.finish();
  }

  /** Abandon any recording without resuming (used when the lesson is stopped). */
  abort() {
    this.listener?.abort();
    this.listener = null;
  }

  clearError() {
    this.core.set({ listening: { ...this.core.state.listening, error: null } });
  }

  private finish() {
    const core = this.core;
    if (!core.state.listening.active) return;
    this.listener = null;
    core.set({ listening: { ...core.state.listening, active: false, interim: "" } });
    if (this.resumeAfterListening && !core.state.paused && !core.state.answering) {
      this.resumeAfterListening = false;
      core.narrator.resume();
    }
    if (!core.state.answering) core.set({ activity: core.activityForPhase() });
  }
}
