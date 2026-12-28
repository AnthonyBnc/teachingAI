// The TTSForFree API as this app uses it: endpoints, and readers that turn its replies into plain
// types. Used on the server (route) and in the browser (types only, and the poller).
//
// Workflow: lessons are new text read by one teacher, and the class waits for the voice, so there is
// no timeline to keep. That is CreateBy (one text, one voice) for each slide. The status endpoints of
// the other two job kinds are here because they share the poller; the app never creates such jobs.
//
// Fields as in https://api.ttsforfree.com/swagger (User API) and https://ttsforfree.com/en/docs/.
// Lists come as { Id, Message, Data }, where Id is a result code; for jobs Id is the job's number.
// Names are matched whatever their case, and a missing field is left out, not guessed.

export type JobKind = "single" | "multi" | "srt";

export const CREATE_PATH: Record<JobKind, string> = { single: "/api/TTS/CreateBy", multi: "/api/TTS/CreateMulti", srt: "/api/TTS/CreateSrt" };
export const statusPath = (kind: JobKind, id: string) => `/api/TTS/${kind === "single" ? "" : "Multi/"}Status/${encodeURIComponent(id)}`;

/** Voices that CreateBy reads one text with. */
export const VOICE_TYPE = "singlevoice";
export const JOB_ID = /^[1-9]\d{0,17}$/;

export interface TtsLanguage {
  code: string;
  name: string;
}
export interface TtsVoice {
  /** Opaque: sent back exactly as it came. */
  voice: string;
  name: string;
  lang?: string;
  gender?: string;
  /** Credits for each character. */
  credits?: number;
  /** Billed by tokens: `credits` is only an estimate. */
  estimate?: boolean;
  /** This account's plan can't use it. */
  locked?: boolean;
  preview?: string;
  about?: string;
}
export interface TtsLimits {
  /** Longest text of one CreateBy job; null when the reply has no limit this app can read. */
  maxChars: number | null;
  /** What the account has left. */
  remaining?: number;
}
export interface JobStatus {
  state: "pending" | "done" | "error";
  message?: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** The first of `names` with a value in `o`, ignoring case. */
export function pick(o: unknown, ...names: string[]): unknown {
  if (!isObj(o)) return undefined;
  const byName = new Map(Object.keys(o).map((k) => [k.toLowerCase(), o[k]]));
  for (const n of names) {
    const v = byName.get(n.toLowerCase());
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}
const text = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};
const https = (v: unknown) => (/^https:\/\//i.test(text(v)) ? text(v) : undefined);

/** The list in a reply: Data, or a list inside Data (Data.Voices). */
function rows(raw: unknown, name = ""): unknown[] {
  const data = pick(raw, "Data");
  if (Array.isArray(data)) return data;
  const inner = pick(data, name);
  if (Array.isArray(inner)) return inner;
  throw new Error("The reply has no list");
}

export const messageOf = (raw: unknown) => text(typeof raw === "string" ? raw : pick(raw, "Message", "Error", "title")).slice(0, 300) || undefined;
/** The reply says the request failed, although HTTP said 200: a result code below 1 and no data. */
export const refused = (raw: unknown) => {
  const id = num(pick(raw, "Id"));
  return id !== undefined && id < 1 && pick(raw, "Data") === undefined;
};

export function readLanguages(raw: unknown): TtsLanguage[] {
  const all = rows(raw).map((r): TtsLanguage => {
    const code = text(pick(r, "Code"));
    return { code, name: text(pick(r, "NameVi", "Name")) || code };
  });
  return all.filter((l, i) => l.code && all.findIndex((x) => x.code === l.code) === i);
}

function readVoice(r: unknown, token: string): TtsVoice | null {
  // The token is not trimmed or changed in any way.
  const voice = pick(r, token);
  if (typeof voice !== "string") return null;
  const about = [pick(r, "Persona"), pick(r, "UseCase"), pick(r, "Accent"), pick(r, "Description")].map(text).filter(Boolean);
  return {
    voice,
    // "FreindlyName" is how GetListVoice spells it.
    name: text(pick(r, "DisplayName", "FriendlyName", "FreindlyName")) || "Giọng không tên",
    lang: text(pick(r, "LanguageCode", "Locale")) || undefined,
    gender: text(pick(r, "Gender")) || undefined,
    credits: num(pick(r, "BaseCreditsPerCharacter")),
    estimate: pick(r, "TokenPricedBilling") === true || undefined,
    locked: pick(r, "CanUse") === false || undefined,
    preview: https(pick(r, "ReviewAudio", "SampleAudioUrl")),
    about: about.join(" · ") || undefined,
  };
}
const voices = (list: unknown[], token: string) => {
  const all = list.map((r) => readVoice(r, token)).filter((v): v is TtsVoice => !!v);
  return all.filter((v, i) => all.findIndex((x) => x.voice === v.voice) === i);
};
/** GetListVoice: Data[].VoiceName. */
export const readVoices = (raw: unknown) => voices(rows(raw), "VoiceName");
export const totalRows = (raw: unknown) => num(pick(raw, "TotalRows")) ?? 0;
/** GetMyFavorites: Data[].Voice. */
export const readFavorites = (raw: unknown) => voices(rows(raw), "Voice");
/** GetMyVoices: Data.Voices[].VoiceName. */
export const readCustom = (raw: unknown) => voices(rows(raw, "Voices"), "VoiceName");
export const readDetail = (raw: unknown, voice: string): TtsVoice => {
  const d = pick(raw, "Data") ?? raw;
  return { ...readVoice({ ...(isObj(d) ? d : {}), VoiceName: voice }, "VoiceName")!, voice };
};

/** GetConfigMaxLength: Data is the longest text of one job on this account's plan. */
export function readLimits(raw: unknown): TtsLimits {
  const max = num(pick(raw, "Data"));
  return { maxChars: max && max > 0 ? max : null, remaining: num(pick(raw, "RemainingCharacters")) };
}

/** The new job's id, or null when the reply has none. */
export function readJobId(raw: unknown): string | null {
  const id = text(pick(raw, "Id"));
  return JOB_ID.test(id) ? id : null;
}

export function readStatus(raw: unknown): JobStatus {
  const status = text(pick(raw, "Status")).toUpperCase();
  const id = num(pick(raw, "StatusId"));
  const message = messageOf(raw);
  if (status === "ERROR" || id === -100) return { state: "error", message };
  if (status === "SUCCESS" || id === 200) return { state: "done" };
  return { state: "pending" };
}

/** The finished audio's address, only of a finished job (ExpectUrl is a promise, not a file). */
export const readAudioUrl = (raw: unknown): string | null => (readStatus(raw).state === "done" ? (https(pick(raw, "Data")) ?? https(pick(raw, "FinalAudioUrl")) ?? null) : null);
