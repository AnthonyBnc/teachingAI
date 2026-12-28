"use client";
// The setup screen's link to "Soạn bài": which lesson to teach (the demo, or one prepared and
// approved there), and the way back to its script.
import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpenCheck, PenLine, Plus } from "lucide-react";
import { adoptLessons } from "@/lib/prep/sessions";
import { browserStore, publishToClass } from "@/lib/prep/store";
import { className, type PrepLesson } from "@/lib/prep/workflow";
import { useLesson, useT } from "./lesson-context";
import { SectionLabel } from "./common";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export interface Prepared {
  lesson: PrepLesson;
  /** Its session in "Soạn bài". */
  href: string;
}

const DEMO = "demo";

/** The lessons prepared in this browser, newest first, and the one now open in the class. */
export function usePrepared() {
  const deck = useLesson().deck;
  const [lessons, setLessons] = useState<Prepared[]>([]);
  useEffect(() => {
    void browserStore.list().then((all) => {
      const sessions = adoptLessons(all);
      setLessons(all.map((lesson) => {
        const s = sessions.find((x) => x.lessonId === lesson.id);
        return { lesson, href: s ? `/prep?session=${s.id}&open=script` : "/prep" };
      }));
    });
  }, []);
  return { lessons, current: lessons.find((p) => className(p.lesson) === deck.fileName) };
}

export function LessonPicker({ lessons, current }: ReturnType<typeof usePrepared>) {
  const s = useLesson();
  const t = useT();
  const [error, setError] = useState(false);

  // A full page load: the lesson brings its own language, materials and recorded voice.
  const choose = (id: string) => {
    if (id === DEMO) return window.location.assign(`/?plan=${s.plan}`);
    const lesson = lessons.find((p) => p.lesson.id === id)?.lesson;
    try {
      const url = lesson && publishToClass(lesson, s.plan);
      if (url) window.location.assign(url);
    } catch {
      setError(true); // storage full
    }
  };

  return (
    <div className="space-y-2.5 p-3">
      <SectionLabel icon={<BookOpenCheck className="h-3 w-3" />}>{t.setup.lesson}</SectionLabel>
      <Select value={current?.lesson.id ?? (s.deck.source === "sample" ? DEMO : "")} onValueChange={choose}>
        <SelectTrigger className="w-full" aria-label={t.setup.lesson}>
          <SelectValue placeholder={s.deck.slides[0]?.title ?? s.deck.fileName} />
        </SelectTrigger>
        <SelectContent>
          {lessons.map(({ lesson: l }) => (
            <SelectItem key={l.id} value={l.id} disabled={l.approved == null}>
              {l.data.title}
              {l.approved == null && ` · ${t.setup.notApproved}`}
            </SelectItem>
          ))}
          <SelectItem value={DEMO}>{t.setup.demoLesson}</SelectItem>
        </SelectContent>
      </Select>
      {error && <p className="text-[13px] text-[#a3271f]" role="alert">{t.setup.storageFull}</p>}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[14px] font-medium text-[var(--tl)]">
        {current && (
          <Link href={current.href} className="inline-flex min-h-8 items-center gap-1.5 hover:underline">
            <PenLine className="h-4 w-4" /> {t.setup.editLesson}
          </Link>
        )}
        <Link href="/prep" className="inline-flex min-h-8 items-center gap-1.5 hover:underline">
          <Plus className="h-4 w-4" /> {t.setup.prepareLesson}
        </Link>
      </div>
    </div>
  );
}
