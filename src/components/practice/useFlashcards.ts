"use client";
// Flashcards: the cat reads the front, the student flips (by tap or by saying the answer) and
// marks whether they remembered it.
import { useState } from "react";
import type { PracticeQuestion } from "@/lib/practice/bank";
import type { ActivityDeps } from "./types";

export function useFlashcards(deck: PracticeQuestion[], { cat, stopMic }: Pick<ActivityDeps, "cat" | "stopMic">) {
  const [card, setCard] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<Record<string, boolean>>({});
  const current = deck[card];
  const knownCount = deck.filter((c) => known[c.id]).length;

  const show = (i: number, intro = "") => {
    setCard(i);
    setFlipped(false);
    void cat.say(`${intro}Thẻ ${i + 1}: ${deck[i].prompt}`);
  };

  const open = () => show(0, "Mình cùng lật thẻ nhé! ");

  const flip = () => {
    stopMic();
    if (!flipped) {
      setFlipped(true);
      void cat.say(`${current.answer}. ${current.explain}`);
    } else {
      setFlipped(false);
      cat.setLine(current.prompt);
    }
  };

  const mark = (ok: boolean) => {
    const next = { ...known, [current.id]: ok };
    setKnown(next);
    if (card + 1 < deck.length) return show(card + 1);
    const n = deck.filter((c) => next[c.id]).length;
    void cat.say(n === deck.length ? `Tuyệt! Bạn nhớ hết ${n} thẻ rồi!` : `Hết bộ thẻ! Bạn nhớ ${n} trên ${deck.length} thẻ. Ôn lại các thẻ chưa nhớ nhé.`);
  };

  return { card, current, flipped, knownCount, total: deck.length, open, flip, mark };
}

export type Flashcards = ReturnType<typeof useFlashcards>;
