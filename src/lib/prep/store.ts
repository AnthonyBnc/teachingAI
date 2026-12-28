// Where prepared lessons are kept. For now that is this browser; the calls are asynchronous so a
// server database can take over behind the same interface.
import type { Plan } from "@/lib/types";
import { lastLessonName, loadLesson, removeLesson, saveLesson } from "./lesson";
import { looksVietnamese } from "@/lib/gemini-voice/voices";
import { narration, removeAudio } from "./voiceover";
import { className, fromOldLesson, toClassLesson, type PrepLesson } from "./workflow";

export interface PrepStore {
  /** Newest first. */
  list(): Promise<PrepLesson[]>;
  /** Throws when it can't be stored. */
  save(lesson: PrepLesson): Promise<void>;
  remove(lesson: PrepLesson): Promise<void>;
}

const PREFIX = "prep-lesson:";
const MOVED = "prep-lessons-moved";

/** Brings in the one lesson the earlier version of this page could reopen. */
function moveOldLesson() {
  if (localStorage.getItem(MOVED)) return;
  const name = lastLessonName();
  const old = name ? loadLesson(name) : null;
  if (old?.slides?.length) {
    const l = fromOldLesson(old);
    localStorage.setItem(PREFIX + l.id, JSON.stringify(l));
  }
  localStorage.setItem(MOVED, "1");
}

export const browserStore: PrepStore = {
  async list() {
    try {
      moveOldLesson();
    } catch {
      /* storage full or blocked */
    }
    const all: PrepLesson[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(PREFIX)) continue;
        try {
          const l = JSON.parse(localStorage.getItem(key) ?? "") as PrepLesson;
          if (l.id && l.data && Array.isArray(l.versions)) all.push(l);
        } catch {
          /* one unreadable lesson doesn't hide the others */
        }
      }
    } catch {
      /* storage blocked */
    }
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async save(lesson) {
    localStorage.setItem(PREFIX + lesson.id, JSON.stringify(lesson));
  },
  async remove(lesson) {
    localStorage.removeItem(PREFIX + lesson.id);
    removeLesson(className(lesson));
    removeAudio(lesson.id);
  },
};

/** Puts the approved script where the class reads it, and returns the address of the setup screen with it, in the script's language. */
export function publishToClass(lesson: PrepLesson, plan: Plan = "pro"): string | null {
  const made = toClassLesson(lesson);
  if (!made) return null;
  saveLesson(made);
  const lang = looksVietnamese(made.slides.map(narration).join(" ")) ? "vi" : "en";
  return `/?plan=${plan}&lang=${lang}&lesson=${encodeURIComponent(made.name)}`;
}
