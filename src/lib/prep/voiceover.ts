// The teacher's voice for a prepared lesson, made beforehand: one recording per slide, from Gemini
// (ready in one call) or from a TTSForFree job. Each one costs money, so what was asked for is written down BEFORE asking and the job's
// id as soon as it is known. That record is what makes a page refresh continue the wait, a second
// click or tab do nothing, and a slide whose words didn't change keep its audio.
import { backoff, pollJob, sleep, type ApiError, type PollOptions } from "@/lib/ttsforfree/poll";
import { isStoredId, removeStored } from "@/lib/gemini-voice/client";
import { inOrder, readCues } from "./cues";
import type { LessonSlide } from "./lesson";
import { questionText } from "./lesson";

export interface Clip {
  text: string;
  /** "gemini:<name>", or a voice token exactly as TTSForFree gave it. */
  voice: string;
  /**
   * asking:  the job is being created (no id yet)
   * unknown: asked, but the answer got lost: there may be a paid job
   * waiting: created, not finished
   * stalled: created, but nobody is checking it now; checking again is free
   */
  state: "asking" | "unknown" | "waiting" | "stalled" | "done" | "error";
  /** The TTSForFree job, or the id a Gemini recording is stored under. */
  jobId?: string;
  message?: string;
}
export interface LessonAudio {
  /** The voice the lesson is read in. */
  voice: string;
  voiceName: string;
  lang: string;
  clips: Clip[];
}
export const NO_AUDIO: LessonAudio = { voice: "", voiceName: "", lang: "", clips: [] };

/** What the teacher says on a slide, as the class reads it out: her lines, and the question in its place. */
export const narration = (s: LessonSlide) => {
  const { said, askAfter } = readCues(s.teach);
  return inOrder(
    said.map((l) => l.text),
    askAfter,
    questionText(s.question).trim() || null,
  ).join(" ");
};

export const findClip = (a: LessonAudio, text: string, voice = a.voice) => a.clips.find((c) => c.text === text && c.voice === voice);

const KEY = (lessonId: string) => `lesson-audio:${lessonId}`;
type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

export function loadAudio(lessonId: string, storage: Storage = localStorage): LessonAudio {
  try {
    const a = JSON.parse(storage.getItem(KEY(lessonId)) ?? "null") as LessonAudio | null;
    return a && Array.isArray(a.clips) ? { ...NO_AUDIO, ...a } : NO_AUDIO;
  } catch {
    return NO_AUDIO;
  }
}
/** The finished recording of each slide in the lesson's voice (job ids), for the class. */
export function slideJobs(lessonId: string, slides: LessonSlide[]): ({ text: string; jobId: string } | null)[] {
  const audio = loadAudio(lessonId);
  return slides.map((s) => {
    const text = narration(s);
    const c = findClip(audio, text);
    return c?.state === "done" && c.jobId ? { text, jobId: c.jobId } : null;
  });
}
export function removeAudio(lessonId: string) {
  for (const { jobId } of loadAudio(lessonId).clips) if (jobId && isStoredId(jobId)) void removeStored(jobId).catch(() => undefined);
  localStorage.removeItem(KEY(lessonId));
}

/** Slides worked on at the same time: enough to be quick without running into rate limits. */
const AT_ONCE = 2;
const CREATE_TRIES = 4;

export interface VoiceoverApi {
  createJob(text: string, voice: string): Promise<string>;
  getStatus: PollOptions["fetchStatus"];
  /** createJob answers with the finished recording's id: nothing to wait for, and no answer means nothing was made. */
  isDirect?(voice: string): boolean;
}

export class Voiceover {
  audio: LessonAudio;
  private stop = new AbortController();
  private checking = new Set<string>();
  private queue: { text: string; voice: string }[] = [];
  private creating = 0;

  constructor(
    private lessonId: string,
    private api: VoiceoverApi,
    private onChange: (a: LessonAudio) => void,
    private storage: Storage = localStorage,
    private timing: Pick<PollOptions, "intervalMs" | "timeoutMs" | "maxFailures"> = {},
  ) {
    this.audio = loadAudio(lessonId, storage);
  }

  /** Slides still waiting for their job to be created. */
  get queued() {
    return this.queue.length + this.creating;
  }

  isQueued(text: string, voice: string) {
    return this.queue.some((q) => q.text === text && q.voice === voice);
  }

  /** After a page load: goes on waiting for jobs that already exist. Creates nothing. */
  resume() {
    // An answer that was still on its way when the page closed never arrived.
    if (this.audio.clips.some((c) => c.state === "asking")) this.save({ clips: this.audio.clips.map((c) => (c.state === "asking" ? { ...c, state: "unknown" } : c)) });
    for (const c of this.audio.clips) if (c.jobId && (c.state === "waiting" || c.state === "stalled")) void this.check(c.jobId, true);
  }

  choose(voice: string, voiceName: string, lang: string) {
    this.save({ voice, voiceName, lang });
  }

  /** Creates a job for each text that has none in this voice. Texts already made, waiting or lost are left alone. */
  generate(texts: string[], voice: string) {
    if (this.stop.signal.aborted) this.stop = new AbortController();
    for (const text of new Set(texts)) if (text && !this.queue.some((q) => q.text === text && q.voice === voice)) this.queue.push({ text, voice });
    this.next();
    this.onChange(this.audio);
  }

  /** The teacher asked for a new job for a slide that failed or got lost. */
  remake(text: string, voice: string) {
    const c = findClip(this.reload(), text, voice);
    if (c && c.state !== "error" && c.state !== "unknown") {
      // Its id turned up after all.
      if (c.jobId && c.state === "waiting") void this.check(c.jobId, true);
      return this.onChange(this.audio);
    }
    this.save({ clips: this.audio.clips.filter((x) => x !== c) });
    this.generate([text], voice);
  }

  /** "Check again": looks at an existing job, and never creates one. */
  recheck(jobId: string) {
    if (this.stop.signal.aborted) this.stop = new AbortController();
    this.patch((c) => c.jobId === jobId && c.state === "stalled", { state: "waiting", message: undefined });
    void this.check(jobId, true);
  }

  /** Stops waiting and creates nothing more. Jobs already created go on at TTSForFree and can be checked later. */
  cancel() {
    this.dispose();
    this.patch((c) => c.state === "waiting", { state: "stalled", message: "Đã dừng theo dõi" });
  }

  /** The page is closing: the record stays as it is, so the next visit continues. */
  dispose() {
    this.queue = [];
    this.stop.abort(new DOMException("Stopped", "AbortError"));
  }

  private next() {
    while (this.queue.length && this.creating + this.checking.size < AT_ONCE) {
      const { text, voice } = this.queue.shift()!;
      this.creating++;
      void this.create(text, voice).finally(() => {
        this.creating--;
        this.next();
        this.onChange(this.audio);
      });
    }
  }

  private async create(text: string, voice: string) {
    const { signal } = this.stop;
    const direct = this.api.isDirect?.(voice) ?? false;
    // Another tab may have made it since: the stored record decides, read right before writing to it.
    if (findClip(this.reload(), text, voice)) {
      if (findClip(this.audio, text, voice)!.state !== "error") return;
      this.audio = { ...this.audio, clips: this.audio.clips.filter((c) => !(c.text === text && c.voice === voice)) };
    }
    const mine = (c: Clip) => c.text === text && c.voice === voice;
    if (!this.save({ clips: [...this.audio.clips, { text, voice, state: "asking" }] })) {
      // Without a record, a refresh would pay twice.
      this.audio = { ...this.audio, clips: this.audio.clips.map((c) => (mine(c) ? { ...c, state: "error", message: "Trình duyệt không lưu được (bộ nhớ đầy hoặc bị chặn), nên chưa tạo giọng đọc" } : c)) };
      return this.onChange(this.audio);
    }
    for (let attempt = 0; ; attempt++) {
      try {
        const jobId = await this.api.createJob(text, voice);
        if (direct) return this.patch(mine, { state: "done", jobId, message: undefined });
        this.patch(mine, { state: "waiting", jobId });
        if (signal.aborted) return;
        return void this.check(jobId, false);
      } catch (e) {
        const { status = 0, message, retryAfter } = e as ApiError;
        // 429 is a refusal before anything was made: the only failure where asking again is safe.
        if (status === 429 && attempt < CREATE_TRIES - 1) {
          try {
            await sleep(backoff(attempt, retryAfter, this.timing.intervalMs), signal);
            continue;
          } catch {
            return this.patch(mine, { state: "error", message: "Đã dừng trước khi tạo" });
          }
        }
        const refused = direct || (status >= 400 && status < 500) || message === "not configured";
        return this.patch(mine, refused ? { state: "error", message } : { state: "unknown", message });
      }
    }
  }

  private async check(id: string, immediate: boolean) {
    if (this.checking.has(id)) return;
    const { signal } = this.stop;
    this.checking.add(id);
    const mine = (c: Clip) => c.jobId === id;
    try {
      const r = await pollJob({
        kind: "single",
        id,
        signal,
        immediate,
        fetchStatus: this.api.getStatus,
        onStatus: () => this.patch(mine, { state: "waiting", message: undefined }),
        ...this.timing,
      });
      if (r.state === "done") this.patch(mine, { state: "done", message: undefined });
      else if (r.state === "error") this.patch(mine, { state: "error", message: r.message ?? "TTSForFree không tạo được âm thanh" });
      else this.patch(mine, { state: "stalled", message: r.reason === "timeout" ? "Chờ quá lâu chưa xong" : r.message });
    } catch {
      /* stopped: cancel() or the next visit decides what to show */
    } finally {
      this.checking.delete(id);
      this.next();
    }
  }

  /** What is stored now, including changes from another tab. */
  private reload() {
    const stored = loadAudio(this.lessonId, this.storage);
    const same = (a: Clip, b: Clip) => a.text === b.text && a.voice === b.voice;
    // A job id that couldn't be written down (storage full since) is still known here.
    const clips = stored.clips.map((c) => (c.jobId ? c : (this.audio.clips.find((x) => same(x, c) && x.jobId) ?? c)));
    this.audio = { ...this.audio, clips: [...clips, ...this.audio.clips.filter((c) => !clips.some((x) => same(x, c)))] };
    return this.audio;
  }

  private patch(which: (c: Clip) => boolean, change: Partial<Clip>) {
    this.reload();
    this.save({ clips: this.audio.clips.map((c) => (which(c) ? { ...c, ...change } : c)) });
  }

  private save(change: Partial<LessonAudio>): boolean {
    this.audio = { ...this.audio, ...change };
    let ok = true;
    try {
      this.storage.setItem(KEY(this.lessonId), JSON.stringify(this.audio));
    } catch {
      ok = false;
    }
    this.onChange(this.audio);
    return ok;
  }
}
