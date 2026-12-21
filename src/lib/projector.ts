// Presenting on a second screen, like PowerPoint's presenter view. The teacher's window runs the
// lesson (the orchestrator, speech and AI); the projector window only shows it. The two talk over
// a BroadcastChannel: the teacher's window sends state changes, the projector sends back the few
// things a student can do on the board (tap the cat).
import type { LessonOrchestrator, LessonState } from "@/lib/orchestrator/lesson";

type Msg =
  | { type: "hello" } // projector -> teacher: send me everything
  | { type: "state"; patch: Partial<LessonState>; full?: boolean } // teacher -> projector
  | { type: "ping" } // teacher -> projector, every 2 s
  | { type: "command"; method: CommandName; args: unknown[] } // projector -> teacher
  | { type: "bye"; from: "teacher" | "projector" };

/** What the projector may ask the teacher's window to do. */
const COMMANDS = ["pokeCompanion"] as const;
type CommandName = (typeof COMMANDS)[number];

const channelName = (id: string) => `ai-teacher-projector:${id}`;

/** Copies values for postMessage (drops anything that can't be cloned, such as functions). */
function cloneable<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}

/** Runs in the teacher's window: publishes the lesson state to the projector window. */
export class ProjectorHost {
  readonly id = Math.random().toString(36).slice(2, 10);
  private bc = new BroadcastChannel(channelName(this.id));
  private sent: Partial<LessonState> = {};
  private unsubscribe: () => void;
  private ping: ReturnType<typeof setInterval>;
  private win: Window | null = null;
  private watch: ReturnType<typeof setInterval> | null = null;

  constructor(
    private orch: LessonOrchestrator,
    private onClosed: () => void,
  ) {
    this.bc.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data;
      if (m.type === "hello") this.send(true);
      else if (m.type === "command" && (COMMANDS as readonly string[]).includes(m.method)) {
        (this.orch[m.method] as (...a: unknown[]) => unknown)(...m.args);
      } else if (m.type === "bye" && m.from === "projector") this.closed();
    };
    this.unsubscribe = orch.subscribe(() => this.send(false));
    this.ping = setInterval(() => this.bc.postMessage({ type: "ping" } satisfies Msg), 2000);
  }

  get url() {
    return `/projector?channel=${this.id}`;
  }

  /** Watches the projector window, to notice when it is closed. */
  attach(win: Window) {
    this.win = win;
    this.watch = setInterval(() => {
      if (win.closed) this.closed();
    }, 700);
  }

  /** Only the parts of the state that changed (the orchestrator replaces what it changes). */
  private send(full: boolean) {
    const s = this.orch.getState();
    const patch: Partial<LessonState> = {};
    let any = false;
    for (const k of Object.keys(s) as (keyof LessonState)[]) {
      if (full || s[k] !== this.sent[k]) {
        (patch as Record<string, unknown>)[k] = s[k];
        any = true;
      }
    }
    this.sent = { ...s };
    if (any) this.bc.postMessage({ type: "state", patch: cloneable(patch), full } satisfies Msg);
  }

  private closed() {
    if (!this.watch && !this.win) return;
    this.dispose(false);
    this.onClosed();
  }

  /** Ends the presentation: closes the projector window (unless it already closed itself). */
  dispose(closeWindow = true) {
    if (this.watch) clearInterval(this.watch);
    this.watch = null;
    clearInterval(this.ping);
    this.unsubscribe();
    try {
      this.bc.postMessage({ type: "bye", from: "teacher" } satisfies Msg);
    } catch {
      // Channel already closed.
    }
    this.bc.close();
    if (closeWindow && this.win && !this.win.closed) this.win.close();
    this.win = null;
  }
}

/**
 * Opens the projector window: on the second screen, full screen, when the browser can tell where
 * that screen is (Window Management API, Chrome and Edge, after the user allows it); otherwise as
 * a separate window the teacher can drag to the projector. Returns null if the popup was blocked.
 */
export async function openProjectorWindow(url: string): Promise<{ win: Window; placed: boolean } | null> {
  let features = "popup,width=1280,height=720";
  let placed = false;
  const w = window as Window & { getScreenDetails?: () => Promise<ScreenDetailsLike> };
  if ((window.screen as Screen & { isExtended?: boolean }).isExtended && w.getScreenDetails) {
    try {
      const d = await w.getScreenDetails();
      const other = d.screens.find((x) => x !== d.currentScreen && !x.isPrimary) ?? d.screens.find((x) => x !== d.currentScreen);
      if (other) {
        features = `popup,fullscreen,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
        placed = true;
      }
    } catch {
      // Permission refused: fall back to a separate window.
    }
  }
  const win = window.open(url, "ai-teacher-projector", features);
  return win ? { win, placed } : null;
}

interface ScreenDetailsLike {
  screens: { availLeft: number; availTop: number; availWidth: number; availHeight: number; isPrimary: boolean }[];
  currentScreen: unknown;
}

/** True when the device reports a second screen (no permission needed to ask this). */
export function hasSecondScreen(): boolean {
  return typeof window !== "undefined" && !!(window.screen as Screen & { isExtended?: boolean }).isExtended;
}

/**
 * Runs in the projector window: a read-only stand-in for the orchestrator. It has the same
 * getState/subscribe as the real one, so the same components render from it; the commands the
 * projector allows are forwarded to the teacher's window, and the rest do nothing.
 */
export class RemoteLesson {
  private state: LessonState | null = null;
  private listeners = new Set<() => void>();
  private bc: BroadcastChannel;
  private lastHeard = 0;
  private hello: ReturnType<typeof setInterval>;
  ended = false;

  constructor(id: string) {
    this.bc = new BroadcastChannel(channelName(id));
    this.bc.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data;
      this.lastHeard = Date.now();
      if (m.type === "state") {
        if (!this.state && !m.full) return; // wait for the full state
        this.state = { ...(this.state ?? ({} as LessonState)), ...m.patch };
        this.emit();
      } else if (m.type === "bye" && m.from === "teacher") {
        this.ended = true;
        this.emit();
      }
    };
    const sayHello = () => {
      if (!this.state) this.bc.postMessage({ type: "hello" } satisfies Msg);
    };
    sayHello();
    this.hello = setInterval(sayHello, 1000);
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = () => this.state as LessonState;

  get connected() {
    return !!this.state && !this.ended && Date.now() - this.lastHeard < 6000;
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }

  command(method: CommandName, ...args: unknown[]) {
    this.bc.postMessage({ type: "command", method, args } satisfies Msg);
  }

  dispose() {
    clearInterval(this.hello);
    this.bc.close();
  }

  /** The orchestrator-shaped object the components use. */
  asOrchestrator(): LessonOrchestrator {
    const self = this;
    return new Proxy({} as LessonOrchestrator, {
      get(_t, prop: string) {
        if (prop === "getState") return self.getState;
        if (prop === "subscribe") return self.subscribe;
        if ((COMMANDS as readonly string[]).includes(prop)) return (...args: unknown[]) => self.command(prop as CommandName, ...args);
        return () => undefined;
      },
    });
  }
}
