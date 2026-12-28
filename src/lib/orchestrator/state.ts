// The lesson's observable state and small shared helpers. Everything the UI renders comes from
// one LessonState snapshot; the orchestrator modules update it through LessonCore.set().
import type { CheckQuestion, DeckMaterial, Explanation, FeedItem, LessonStatus, Plan, PrepStep, Settings, SourceRef, TextbookMaterial } from "@/lib/types";
import type { JobState } from "@/lib/speech/narrator";

export const SIMULATED_VOICE = "__simulated__";
/** Prefix of the NghiTTS voices run in the browser ("__cloud__:piper.<model>"). */
export const CLOUD_VOICE = "__cloud__";
/** The audio made for this lesson in "Soạn bài" (TTSForFree), one recording per slide. */
export const RECORDED_VOICE = "__recorded__";

export interface VoiceOption {
  uri: string;
  name: string;
  lang: string;
  /** A voice of the TTS server (VieNeu-TTS) rather than of the browser. */
  server?: boolean;
}

/** The TTS server, as the app sees it. */
export interface TtsView {
  configured: boolean;
  online: boolean;
  model: string;
  error: string | null;
}

export interface NarrationView {
  tag: string | null;
  state: JobState | null;
  seg: number;
  char: number;
  depth: number;
  texts: string[];
  segmentIds: string[];
  /** The voice is fetching the current sentence's audio (TTS server). */
  loading?: boolean;
}

export type AiEngine = "gemini" | "simulated";

export type Phase = "none" | "prepare" | "narrate" | "wait" | "decide" | "complete";

export interface LessonState {
  /** Demo plan: "standard" (chat with the study cat) or "pro" (3D classroom teacher, plus chat). */
  plan: Plan;
  /** Plan of a lesson built in "Soạn bài" (null for other materials: everything is on). */
  lessonTier: "standard" | "pro" | null;
  textbook: TextbookMaterial;
  deck: DeckMaterial;
  status: LessonStatus;
  activity: string;
  phase: Phase;
  running: boolean;
  paused: boolean;
  answering: boolean;
  slideIndex: number;
  prepSteps: PrepStep[];
  retrieved: { page: number; heading: string; score: number }[];
  explanations: Record<number, Explanation>;
  narration: NarrationView;
  feed: FeedItem[];
  settings: Settings;
  voices: VoiceOption[];
  engine: "browser" | "simulated" | "server" | "cloud";
  tts: TtsView;
  resumeCountdown: number | null;
  waitCountdown: number | null;
  waitTotal: number;
  /** `hinted`: a wrong answer already got the teacher's hint, so the next one gets the answer. */
  openCheck: (CheckQuestion & { slide: number; hinted?: boolean }) | null;
  completedSlides: number[];
  startedAt: number | null;
  model: {
    label: string;
    simulated: boolean;
    engine: AiEngine;
    /** Whether the server has a Gemini key configured, and which model it uses. */
    gemini: { configured: boolean; model: string } | null;
    lastError: string | null;
  };
  textbookPage: number;
  /** Passage to call out when the textbook is opened from a citation. */
  textbookSnippet: string | null;
  centerTab: "classroom" | "slides" | "textbook";
  demo: { active: boolean; draft: string; step: string };
  /** Spoken student question being captured by the microphone. */
  listening: { active: boolean; interim: string; error: string | null; supported: boolean };
  /** Bumped when the companion is tapped, so the UI can play a reaction. */
  poke: number;
}

/** Thrown inside the teaching loop when its run was cancelled (stop, slide change). */
export class Cancelled extends Error {
  constructor() {
    super("cancelled");
  }
}

export const emptyNarration: NarrationView = { tag: null, state: null, seg: 0, char: 0, depth: 0, texts: [], segmentIds: [] };

export function initialState(): LessonState {
  return {
    plan: "standard",
    lessonTier: null,
    textbook: { status: "empty", fileName: "", source: "sample", progress: 0, pages: [], pageCount: 0, chunkCount: 0 },
    deck: { status: "empty", fileName: "", source: "sample", progress: 0, slides: [] },
    status: "idle",
    activity: "Đang chờ học liệu",
    phase: "none",
    running: false,
    paused: false,
    answering: false,
    slideIndex: 0,
    prepSteps: [],
    retrieved: [],
    explanations: {},
    narration: emptyNarration,
    feed: [],
    settings: { rate: 1, volume: 0.8, voiceURI: null, language: "vi", uiLanguage: "vi", difficulty: "intermediate", waitSeconds: 8 },
    voices: [],
    engine: "simulated",
    tts: { configured: false, online: false, model: "", error: null },
    resumeCountdown: null,
    waitCountdown: null,
    waitTotal: 0,
    openCheck: null,
    completedSlides: [],
    startedAt: null,
    model: { label: "", simulated: true, engine: "simulated", gemini: null, lastError: null },
    textbookPage: 1,
    textbookSnippet: null,
    centerTab: "classroom",
    demo: { active: false, draft: "", step: "" },
    listening: { active: false, interim: "", error: null, supported: false },
    poke: 0,
  };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function dedupeSources(sources: SourceRef[]): SourceRef[] {
  const seen = new Set<string>();
  return sources.filter((s) => {
    const key = s.kind === "slide" ? `s${s.slide}${s.part}` : `t${s.page}${s.snippet}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
