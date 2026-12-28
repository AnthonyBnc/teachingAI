"use client";
// Practice mode: the study cat stands in a room and practises the lesson with the student —
// quiz (asks, listens, grades, explains), flashcards, or free questions — by voice or text.
import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, Sparkles } from "lucide-react";
import { DEMO_CONTEXT, DEMO_QUESTIONS } from "@/lib/practice/bank";
import { loadPracticeSet } from "@/lib/prep/sessions";
import { listLibrary, openItem } from "@/lib/practice/library";
import { ChatPanel } from "./ChatPanel";
import { FlashPanel } from "./FlashPanel";
import { catPose } from "./pose";
import { QuizPanel } from "./QuizPanel";
import { RoomBackdrop } from "./RoomBackdrop";
import type { PokeKind } from "@/lib/cat3d/Cat3D";
import type { Activity, ActivityDeps, Bank } from "./types";
import { ActivityMenu, CatStage, PlanSwitch, SpeedPicker, type NavTool, type Plan, ChatBubbleButton, ChatDrawer, QuizProgress, SpeechBubble, TopBar } from "./ui";
import { useCatChat } from "./useCatChat";
import { FxaShell } from "../fx/FxaShell";
import { LibraryPicker } from "./LibraryPicker";
import { useCatVoice } from "./useCatVoice";
import { useFlashcards } from "./useFlashcards";
import { useMic } from "./useMic";
import { useQuiz } from "./useQuiz";

const GREETING = "Chào bạn! Mình là mèo học tập. Hôm nay mình cùng ôn bài nhé, chọn chủ đề rồi bấm Bắt đầu!";

const DEMO_BANK: Bank = { title: "Bài mẫu: Quang hợp", meta: `${DEMO_QUESTIONS.length} câu · Sinh học 11`, questions: DEMO_QUESTIONS, context: DEMO_CONTEXT };

export function PracticeApp({ initialPlan = "standard", setId, itemId }: { initialPlan?: Plan; setId?: string; itemId?: string }) {
  const [plan, setPlanState] = useState<Plan>(initialPlan);
  // A practice set the teacher made in "Soạn bài" (?set=<id>) takes the demo lesson's place.
  const [bank, setBank] = useState<Bank>(DEMO_BANK);
  const [library, setLibrary] = useState(false);
  useEffect(() => {
    const set = setId ? loadPracticeSet(setId) : null;
    if (set?.questions.length) setBank({ title: set.title, meta: `${set.questions.length} câu · bài thầy cô giao`, questions: set.questions, context: set.context });
  }, [setId]);
  // An exercise picked in Kho học liệu (?item=<id>).
  useEffect(() => {
    if (!itemId) return;
    void listLibrary().then(async ({ items }) => {
      const item = items.find((i) => i.id === itemId);
      if (!item) return;
      try {
        const questions = await openItem(item);
        setBank({ title: item.title, meta: [`${questions.length} câu`, item.subject, item.grade].filter(Boolean).join(" · "), questions, context: item.context });
      } catch {
        /* keeps the demo set */
      }
    });
  }, [itemId]);
  const plus = plan === "plus";
  // Switching plan keeps the page (and the 3D cat) as it is: only the URL and the features change.
  const setPlan = (p: Plan) => {
    setPlanState(p);
    window.history.replaceState(null, "", `/practice?plan=${p}${setId ? `&set=${setId}` : ""}${itemId ? `&item=${encodeURIComponent(itemId)}` : ""}`);
  };
  const cat = useCatVoice(GREETING, plus);
  const [activity, setActivity] = useState<Activity>("quiz");
  const [reply, setReply] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  /** What the student is doing right now: the open chat takes over from quiz/flashcards. */
  const mode: Activity = chatOpen ? "chat" : activity;
  const [autoListen, setAutoListen] = useState(true);
  const autoRef = useRef(autoListen);
  autoRef.current = autoListen;

  // A finished spoken reply goes to whichever activity is open (set below, once they exist).
  const onSpokenRef = useRef<(text: string) => void>(() => {});
  const mic = useMic({ onText: setReply, onFinal: (t) => onSpokenRef.current(t) });

  const clearInput = useCallback(() => setReply(""), []);
  const listenNext = useCallback(() => {
    if (autoRef.current) mic.start();
  }, [mic.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const deps: ActivityDeps = { cat, stopMic: mic.stop, listenNext, clearInput, plus, bank };

  const quiz = useQuiz(deps);
  const deck = quiz.questions.length ? quiz.questions : bank.questions;
  const cards = useFlashcards(deck, deps);
  const chat = useCatChat(deck === bank.questions ? bank.context : "", deps);

  onSpokenRef.current = mode === "chat" ? (t) => void chat.send(t) : mode === "flash" ? () => !cards.flipped && cards.flip() : (t) => void quiz.submit(t);

  const reset = () => {
    cat.hush();
    mic.stop();
    mic.setError(null);
    setReply("");
  };
  const resume = (a: Activity) => {
    if (a === "flash") cards.open();
    else cat.setLine(quiz.resumeLine());
  };
  const switchActivity = (a: Activity) => {
    if (a === activity && !chatOpen) return;
    reset();
    setChatOpen(false);
    setActivity(a);
    resume(a);
  };
  const toggleChat = () => {
    reset();
    if (chatOpen) {
      setChatOpen(false);
      cat.setLine(activity === "flash" ? cards.current.prompt : quiz.resumeLine());
    } else {
      setChatOpen(true);
      chat.open();
    }
  };

  // Functions in the top nav (Plus ones are locked on Standard).
  const tools: NavTool[] = [
    {
      id: "ai-topic",
      label: "Chủ đề AI",
      Icon: Sparkles,
      plus: true,
      active: !chatOpen && activity === "quiz" && quiz.phase === "setup" && !quiz.useDemo,
      onClick: () => {
        reset();
        setChatOpen(false);
        setActivity("quiz");
        quiz.aiTopic();
      },
    },
    {
      id: "retry",
      label: quiz.wrongCount ? `Ôn câu sai (${quiz.wrongCount})` : "Ôn câu sai",
      Icon: RotateCcw,
      plus: true,
      disabled: !quiz.wrongCount,
      onClick: () => {
        reset();
        setChatOpen(false);
        setActivity("quiz");
        quiz.retryWrong();
      },
    },
  ];

  const pose = catPose({
    activity: mode,
    speaking: cat.speaking,
    recording: mic.recording,
    thinking: (mode === "chat" && chat.busy) || (activity === "quiz" && (quiz.phase === "loading" || quiz.phase === "checking" || quiz.phase === "chatting") && !cat.speaking),
    quizPhase: quiz.phase,
    lastCorrect: quiz.last?.correct,
    goodScore: quiz.score >= quiz.questions.length / 2,
    flipped: cards.flipped,
  });

  // Tapping the 3D cat: a short line, then the bubble goes back to what it said before.
  const POKE_LINES: Record<PokeKind, string[]> = {
    head: ["Hihi, bạn xoa đầu mình à?", "Mình thích được xoa đầu lắm!", "Meo~ dễ chịu quá!"],
    body: ["Ối, nhột quá!", "Chào bạn nha!", "Mình đây, mình đây!"],
    tail: ["Á, đuôi mình đó!", "Đừng kéo đuôi mình nha, hihi!"],
  };
  const onPoke = async (kind: PokeKind) => {
    if (cat.speaking || mic.recording) return;
    const lines = POKE_LINES[kind];
    const before = cat.line;
    // Keep the line up a moment even when the voice is off.
    await Promise.all([cat.say(lines[Math.floor(Math.random() * lines.length)]), new Promise((r) => setTimeout(r, 1600))]);
    cat.setLine(before);
  };

  const inQuestion = mode === "quiz" && quiz.q && quiz.phase !== "setup" && quiz.phase !== "done";

  return (
    <FxaShell bare>
      <div className={`fx relative h-[100dvh] min-h-[560px] w-full overflow-hidden bg-[#eab996] text-slate-800 max-sm:h-[calc(100dvh-60px)] ${chatOpen ? "chat-open" : ""}`}>
        <RoomBackdrop />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#2a1418]/55" />

        <TopBar
          cat={cat}
          plan={
            <PlanSwitch
              plan={plan}
              onChange={(p) => {
                if (p === "standard" && chatOpen) toggleChat();
                setPlan(p);
              }}
            />
          }
          extra={plus ? <SpeedPicker /> : undefined}
          nav={<ActivityMenu value={chatOpen ? ("chat" as Activity) : activity} onChange={switchActivity} tools={tools} locked={!plus} onUnlock={() => setPlan("plus")} />}
          progress={
            activity === "quiz" && quiz.questions.length > 0 && quiz.phase !== "setup" ? (
              <QuizProgress total={quiz.questions.length} index={quiz.index} correct={quiz.questions.map((_, i) => quiz.results[i]?.correct)} done={quiz.phase === "done"} />
            ) : null
          }
        />

        <SpeechBubble
          label={inQuestion ? `Câu ${quiz.index + 1}/${quiz.questions.length}` : undefined}
          line={cat.line}
          onRepeat={mode === "quiz" && (quiz.phase === "answer" || quiz.phase === "feedback") ? quiz.repeat : undefined}
        />

        <CatStage pose={pose} speaking={cat.speaking} onPoke={(k) => void onPoke(k)} />

        {/* quiz / flashcards, under the cat */}
        <div className="absolute inset-x-0 bottom-0 z-20 p-3 transition-[right] sm:p-4 sm:pr-[200px] lg:pr-4 [.chat-open_&]:lg:right-[420px]">
          <div className="mx-auto max-w-[760px] rounded-3xl bg-white/90 p-3 shadow-2xl backdrop-blur sm:p-4">
            {activity === "quiz" && (
              <QuizPanel
                quiz={quiz}
                mic={mic}
                reply={chatOpen ? "" : reply}
                setReply={setReply}
                autoListen={autoListen}
                setAutoListen={setAutoListen}
                plus={plus}
                onUnlock={() => setPlan("plus")}
                onLibrary={() => setLibrary(true)}
              />
            )}
            {activity === "flash" && <FlashPanel cards={cards} mic={mic} />}
          </div>
        </div>

        {/* free questions (Plus): a chat drawer on the right */}
        {plus && (
          <>
            <ChatDrawer open={chatOpen} onClose={toggleChat}>
              <ChatPanel chat={chat} mic={mic} reply={chatOpen ? reply : ""} setReply={setReply} />
            </ChatDrawer>
            <ChatBubbleButton open={chatOpen} onClick={toggleChat} />
          </>
        )}
      </div>
      {library && (
        <LibraryPicker
          onClose={() => setLibrary(false)}
          onPick={(b) => {
            setBank(b);
            quiz.setUseDemo(true);
            setLibrary(false);
            cat.setLine(`Mình ôn bài “${b.title}” nhé! Bấm Bắt đầu luyện tập khi bạn sẵn sàng.`);
          }}
        />
      )}
    </FxaShell>
  );
}
