"use client";
// Free conversation: the student asks the cat anything about the lesson.
import { useState } from "react";
import { askCat } from "./api";
import type { ActivityDeps } from "./types";

export const CHAT_SUGGESTIONS = ["Diệp lục là gì?", "Vì sao lá cây màu xanh?", "Pha sáng tạo ra những gì?", "Giải thích lại chu trình Calvin"];

export function useCatChat(context: string, { cat, stopMic, listenNext, clearInput }: ActivityDeps) {
  const [log, setLog] = useState<{ who: "me" | "cat"; text: string }[]>([]);
  const [busy, setBusy] = useState(false);

  const open = () => void cat.say("Bạn muốn hỏi mình điều gì về bài học? Bấm nút micro rồi nói nhé!");

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    stopMic();
    clearInput();
    setBusy(true);
    setLog((l) => [...l, { who: "me", text: t }]);
    cat.setLine(`Bạn hỏi: “${t}”`);
    const answer = await askCat(t, { context });
    setLog((l) => [...l, { who: "cat", text: answer }]);
    setBusy(false);
    await cat.say(answer);
    listenNext();
  };

  return { log, busy, open, send };
}

export type CatChat = ReturnType<typeof useCatChat>;
