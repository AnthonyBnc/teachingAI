"use client";
// The projector window: the screen the class sees while the teacher coordinates from their own
// device (like PowerPoint's slide show next to the presenter view). It shows the AI only; the
// lesson runs in the teacher's window and arrives here over a BroadcastChannel.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { Expand, Loader2, MonitorX, Unplug } from "lucide-react";
import { RemoteLesson } from "@/lib/projector";
import { cn } from "@/lib/utils";
import { OrchestratorProvider, useLesson, useT } from "./lesson-context";
import { CatStage, ChatConversation } from "./ChatStage";
import { TooltipProvider } from "./ui/tooltip";

const Classroom3D = dynamic(() => import("./Classroom3D").then((m) => m.Classroom3D), { ssr: false });

const noSubscribe = () => () => {};

export function ProjectorApp() {
  const [remote, setRemote] = useState<RemoteLesson | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("channel");
    if (!id) {
      setMissing(true);
      return;
    }
    const r = new RemoteLesson(id);
    setRemote(r);
    return () => r.dispose();
  }, []);
  const state = useSyncExternalStore(remote?.subscribe ?? noSubscribe, () => remote?.getState() ?? null, () => null);
  const orch = useMemo(() => remote?.asOrchestrator() ?? null, [remote]);
  // Re-check the connection every couple of seconds (the teacher's window sends a ping).
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 2000);
    return () => clearInterval(id);
  }, []);

  if (missing || remote?.ended) {
    return (
      <Notice icon={<MonitorX className="h-6 w-6" />}>
        <p>Trình chiếu đã kết thúc. Bạn có thể đóng cửa sổ này.</p>
        <p className="text-slate-500">The presentation has ended. You can close this window.</p>
      </Notice>
    );
  }
  if (!remote || !state || !orch) {
    return (
      <Notice icon={<Loader2 className="h-6 w-6 animate-spin" />}>
        <p>Đang kết nối với thiết bị của giáo viên…</p>
        <p className="text-slate-500">Connecting to the teacher&apos;s device…</p>
      </Notice>
    );
  }
  return (
    <OrchestratorProvider orch={orch}>
      <TooltipProvider>
        <ProjectorView disconnected={!remote.connected} />
      </TooltipProvider>
    </OrchestratorProvider>
  );
}

function Notice({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex h-screen flex-col items-center justify-center gap-3 bg-[#0b0f17] text-center text-[15px] text-slate-300">
      {icon}
      {children}
    </div>
  );
}

function ProjectorView({ disconnected }: { disconnected: boolean }) {
  const s = useLesson();
  const t = useT();
  useEffect(() => {
    document.documentElement.lang = s.settings.uiLanguage;
    document.title = `${t.present.projectorTitle} · ${t.appName}`;
  }, [s.settings.uiLanguage, t]);

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className="group relative h-screen overflow-hidden bg-[#0b0f17]" data-testid="projector" data-plan={s.plan} onDoubleClick={fullscreen}>
      {s.plan === "pro" ? <ProClassroom /> : <StandardChat />}

      {disconnected && (
        <div className="absolute inset-x-0 top-4 z-40 mx-auto flex w-fit items-center gap-2 rounded-full bg-rose-500/90 px-4 py-1.5 text-[13px] font-medium text-white shadow-lg">
          <Unplug className="h-4 w-4" /> {t.present.disconnected}
        </div>
      )}
      {/* Full screen: double-click anywhere, or this button (shown when the mouse moves). */}
      <button
        onClick={fullscreen}
        className="absolute bottom-4 right-4 z-40 flex cursor-pointer items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-[12px] text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100"
      >
        <Expand className="h-3.5 w-3.5" /> {t.present.fullscreen}
      </button>
    </div>
  );
}

/** Pro: the 3D classroom fills the projector, with the current question shown while it is answered. */
function ProClassroom() {
  const s = useLesson();
  const t = useT();
  const slide = s.deck.slides[s.slideIndex];
  const lastQuestion = [...s.feed].reverse().find((f) => f.kind === "student");
  const answeringNow = s.answering || s.narration.tag === "answer";
  return (
    <div className="flex h-full flex-col">
      <Classroom3D />
      <div className="pointer-events-none absolute left-4 top-4 flex items-center gap-2 rounded-xl bg-black/55 px-3 py-1.5 text-[14px] text-white backdrop-blur">
        <span className="tabular-nums text-white/70">
          {s.slideIndex + 1}/{s.deck.slides.length}
        </span>
        <span className="font-medium">{slide?.title}</span>
      </div>
      {answeringNow && lastQuestion && (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center px-6" data-testid="projector-question">
          <div className="max-w-3xl rounded-xl bg-violet-950/80 px-4 py-2 text-[16px] text-violet-50 shadow-xl backdrop-blur">
            <span className="mr-2 text-[12px] font-semibold uppercase tracking-wide text-violet-300">{t.present.question}</span>
            {lastQuestion.text}
          </div>
        </div>
      )}
    </div>
  );
}

/** Standard: the cat and the conversation, without the typing box (the teacher's device types). */
function StandardChat() {
  return (
    <main className="fx fxa fxa-light grid h-full gap-3 p-3" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(360px, 34%)" }}>
      <CatStage projector />
      <ChatConversation readOnly />
    </main>
  );
}
