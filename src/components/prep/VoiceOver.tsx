"use client";
// "Giọng đọc cho bài": the approved script read aloud beforehand, one audio file per slide (see
// lib/prep/voiceover.ts). The class then plays these files instead of making the voice live.
// Gemini's voices come first; TTSForFree is offered too when its key is set, with the languages,
// limits and voices of that account.
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Play, Square, Star } from "lucide-react";
import { geminiReady, isStoredId, sampleOf } from "@/lib/gemini-voice/client";
import { DEFAULT_VOICE, GEMINI_VOICES, geminiVoice, isGeminiVoice, looksVietnamese, MAX_CHARS } from "@/lib/gemini-voice/voices";
import { slug, type LessonSlide } from "@/lib/prep/lesson";
import { findClip, narration, NO_AUDIO, Voiceover, type Clip, type LessonAudio } from "@/lib/prep/voiceover";
import { openRecording, voiceoverApi } from "@/lib/prep/recordings";
import * as api from "@/lib/ttsforfree/client";
import type { TtsLanguage, TtsLimits, TtsVoice } from "@/lib/ttsforfree/protocol";

/** Something loaded from the server: undefined while loading. */
interface Loaded<T> {
  data?: T;
  error?: string;
}

/** Loads when `load` changes and on retry(); an answer to an older request is dropped. */
function useLoaded<T>(load: ((signal: AbortSignal) => Promise<T>) | null): Loaded<T> & { retry(): void } {
  const [state, setState] = useState<Loaded<T>>({});
  const [tries, setTries] = useState(0);
  useEffect(() => {
    setState({});
    if (!load) return;
    const ctrl = new AbortController();
    load(ctrl.signal).then(
      (data) => !ctrl.signal.aborted && setState({ data }),
      (e: Error) => !ctrl.signal.aborted && setState({ error: e.message }),
    );
    return () => ctrl.abort();
  }, [load, tries]);
  return { ...state, retry: () => setTries((n) => n + 1) };
}

/** Rough reading speed of a teacher in English. */
const CHARS_PER_MINUTE = 850;

const baseLang = (code: string) => code.toLowerCase().split(/[-_]/)[0];
/** Lessons are read in English: of the account's languages, only its kinds of English are offered. */
const getEnglish = (signal?: AbortSignal) => api.getLanguages(signal).then((all) => all.filter((l) => baseLang(l.code) === "en"));
const count = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
const label = (v: TtsVoice) => [v.name, v.gender, v.credits !== undefined && `${v.estimate ? "khoảng " : ""}${count(v.credits)} credit/ký tự`, v.locked && "cần nâng gói"].filter(Boolean).join(" · ");
const STATE: Record<Clip["state"], string> = { asking: "Đang đọc…", unknown: "Chưa rõ đã tạo hay chưa", waiting: "Đang tạo…", stalled: "Chưa có kết quả", done: "Xong ✓", error: "Lỗi" };

function Retry({ what, error, onRetry }: { what: string; error: string; onRetry(): void }) {
  return (
    <p role="alert" className="text-[#a3271f]">
      Không tải được {what}: {error}.{" "}
      <button type="button" className="font-semibold underline" onClick={onRetry}>
        Thử lại
      </button>
    </p>
  );
}

export function VoiceOver({ lessonId, title, slides }: { lessonId: string; title: string; slides: LessonSlide[] }) {
  const gemini = useLoaded<boolean>(geminiReady);
  const languages = useLoaded<TtsLanguage[]>(getEnglish);
  const [audio, setAudio] = useState<LessonAudio>(NO_AUDIO);
  const [picked, setPicked] = useState<"gemini" | "ttsforfree" | null>(null);
  const [maker, setMaker] = useState<Voiceover | null>(null);

  useEffect(() => {
    const m = new Voiceover(lessonId, voiceoverApi, setAudio);
    setMaker(m);
    setAudio(m.audio);
    m.resume();
    return () => m.dispose();
  }, [lessonId]);

  if (!maker || (gemini.data === undefined && !gemini.error)) return null;
  const noTtsForFree = languages.error === "not configured";
  if (!gemini.data && noTtsForFree)
    return (
      <p className="fx-muted mb-6 text-sm">
        Muốn tạo sẵn giọng đọc cho cả bài? Người quản trị thêm <code>GEMINI_API_KEY</code> trên máy chủ để dùng giọng Gemini.
      </p>
    );
  // The service of the lesson's current voice, else Gemini.
  const wanted = picked ?? (maker.audio.voice && !isGeminiVoice(maker.audio.voice) ? "ttsforfree" : "gemini");
  const source = !gemini.data ? "ttsforfree" : noTtsForFree ? "gemini" : wanted;
  const props = { title, slides, audio, maker };
  return (
    <section aria-label="Giọng đọc cho bài" className="mb-6 grid gap-3 rounded-[10px] border-2 border-[var(--rule)] bg-white p-4 text-sm">
      <div>
        <h3 className="font-bold">Giọng đọc cho bài</h3>
        <p className="fx-muted">Tạo sẵn lời giảng của từng slide bằng giọng tiếng Anh. Khi lên lớp, cô giáo đọc bằng giọng này; câu trả lời cho học sinh dùng giọng của trình duyệt.</p>
      </div>
      {gemini.data && languages.data && (
        <div role="group" aria-label="Nguồn giọng đọc" className="flex gap-2">
          {(["gemini", "ttsforfree"] as const).map((id) => (
            <button key={id} type="button" className={`fx-btn !px-3 ${source === id ? "" : "ghost"}`} aria-pressed={source === id} onClick={() => setPicked(id)}>
              {id === "gemini" ? "Gemini" : "TTSForFree"}
            </button>
          ))}
        </div>
      )}
      {source === "gemini" ? <GeminiPanel {...props} /> : <TtsForFreePanel {...props} languages={languages} />}
    </section>
  );
}

interface PanelProps {
  title: string;
  slides: LessonSlide[];
  audio: LessonAudio;
  maker: Voiceover;
}

/** Where each slide's reading in `voice` is up to. */
function useClips({ slides, audio, maker }: PanelProps, voice: string) {
  const texts = slides.map(narration);
  const clips = texts.map((t) => (voice ? findClip(audio, t, voice) : undefined));
  const queued = (t: string) => !!voice && maker.isQueued(t, voice);
  const todo = [...new Set(texts.filter((t, i) => t && (!clips[i] || clips[i].state === "error") && !queued(t)))];
  return {
    texts,
    clips,
    queued,
    todo,
    chars: todo.reduce((n, t) => n + t.length, 0),
    busy: texts.some(queued) || clips.some((c) => c?.state === "asking" || c?.state === "waiting"),
    spoken: texts.filter(Boolean).length,
    done: clips.filter((c) => c?.state === "done").length,
  };
}
type Clips = ReturnType<typeof useClips>;

function TooLong({ texts, max }: { texts: string[]; max: number | null }) {
  const slides = max === null ? [] : texts.flatMap((t, i) => (t.length > max ? [i + 1] : []));
  return slides.length ? (
    <p role="alert" className="text-[#a3271f]">
      Lời giảng của slide {slides.join(", ")} dài hơn {count(max!)} ký tự, mức tối đa cho một lần đọc. Thầy cô rút gọn hoặc tách slide giúp.
    </p>
  ) : null;
}

function NotEnglish({ texts }: { texts: string[] }) {
  const slides = texts.flatMap((t, i) => (looksVietnamese(t) ? [i + 1] : []));
  return slides.length ? (
    <p role="alert" className="text-[#a3271f]">
      Slide {slides.join(", ")} viết bằng tiếng Việt, còn giọng đọc là tiếng Anh nên sẽ đọc sai. Thầy cô đổi lời giảng sang tiếng Anh trước giúp.
    </p>
  ) : null;
}

/** The button that makes the readings, what it will take, and switching the class to a voice already made. */
function MakeBar({ audio, maker, clips: c, voice, name, lang, ready, estimate }: PanelProps & { clips: Clips; voice: string; name: string; lang: string; ready: boolean; estimate: string }) {
  const other = !!audio.voice && audio.voice !== voice;
  const use = () => maker.choose(voice, name, lang);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="fx-btn"
        disabled={!ready || !c.todo.length}
        onClick={() => {
          use();
          maker.generate(c.todo, voice);
        }}
      >
        {c.busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {c.busy && !c.todo.length ? "Đang tạo giọng đọc…" : !c.todo.length && voice && c.spoken ? (c.done === c.spoken ? "Đã tạo đủ" : "Xem các slide bên dưới") : `Tạo giọng đọc cho ${c.todo.length} slide`}
      </button>
      {c.busy && (
        <button type="button" className="fx-btn ghost" onClick={() => maker.cancel()}>
          Dừng
        </button>
      )}
      {voice && c.spoken > 0 && (
        <span className="font-semibold">
          {c.done}/{c.spoken} slide xong
        </span>
      )}
      {ready && c.todo.length > 0 && <span>{estimate}</span>}
      {other && <span className="fx-muted">Lớp đang dùng giọng {audio.voiceName}.</span>}
      {other && voice && !c.todo.length && (
        <button type="button" className="fx-btn ghost" disabled={!ready} onClick={use}>
          Dùng giọng này
        </button>
      )}
    </div>
  );
}

function GeminiPanel(props: PanelProps) {
  const { audio } = props;
  const [voice, setVoice] = useState(() => (GEMINI_VOICES.some((v) => geminiVoice(v.name) === audio.voice) ? audio.voice : DEFAULT_VOICE));
  const clips = useClips(props, voice);
  const chosen = GEMINI_VOICES.find((v) => geminiVoice(v.name) === voice)!;
  const minutes = Math.max(1, Math.round(clips.chars / CHARS_PER_MINUTE));
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-0 flex-1 gap-1">
          <span className="fx-label">Giọng</span>
          <select className="fx-field w-full" value={voice} onChange={(e) => setVoice(e.target.value)}>
            {(["Nữ", "Nam"] as const).map((g) => (
              <optgroup key={g} label={`Giọng ${g.toLowerCase()}`}>
                {GEMINI_VOICES.filter((v) => v.gender === g).map((v) => (
                  <option key={v.name} value={geminiVoice(v.name)}>
                    {v.name} · {v.style}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <PlayButton key={voice} label="Nghe thử giọng" open={() => sampleOf(voice)} />
      </div>
      <NotEnglish texts={clips.texts} />
      <TooLong texts={clips.texts} max={MAX_CHARS} />
      <MakeBar {...props} clips={clips} voice={voice} name={chosen.name} lang="" ready={!clips.texts.some((t) => t.length > MAX_CHARS)} estimate={`Khoảng ${minutes} phút âm thanh, tính vào hạn mức Gemini. Giữ trang này mở đến khi xong.`} />
      <ClipList {...props} clips={clips} usable />
      {clips.done > 0 && <p className="fx-muted">Âm thanh lưu trong trình duyệt này; thầy cô lên lớp trên cùng máy và trình duyệt.</p>}
    </>
  );
}

function TtsForFreePanel({ languages, ...props }: PanelProps & { languages: ReturnType<typeof useLoaded<TtsLanguage[]>> }) {
  const { audio } = props;
  const limits = useLoaded<TtsLimits>(api.getLimits);
  const favorites = useLoaded<TtsVoice[]>(api.getFavorites);
  const custom = useLoaded<TtsVoice[]>(api.getCustomVoices);
  const [lang, setLang] = useState(audio.lang);
  const catalog = useLoaded<TtsVoice[]>(useCallbackOrNull(lang, api.getVoices));
  const [voice, setVoice] = useState(isGeminiVoice(audio.voice) ? "" : audio.voice);
  const detail = useLoaded<TtsVoice>(useCallbackOrNull(voice, api.getVoice));
  const [error, setError] = useState("");

  // The lesson's saved kind of English, else American, else the first one.
  useEffect(() => {
    const all = languages.data;
    if (all?.length) setLang((l) => (all.some((x) => x.code === l) ? l : (all.find((x) => /^en[-_]us$/i.test(x.code)) ?? all[0]).code));
  }, [languages.data]);

  const fits = (v: TtsVoice) => !v.lang || !lang || baseLang(v.lang) === baseLang(lang);
  const groups = [
    { label: "Giọng yêu thích", voices: favorites.data ?? [] },
    { label: "Giọng của tôi", voices: custom.data ?? [] },
    { label: "Tất cả giọng", voices: catalog.data ?? [] },
  ];
  const chosen = groups.flatMap((g) => g.voices).find((v) => v.voice === voice);
  const settled = [favorites, custom, catalog].every((l) => l.data || l.error);
  const usable = !!chosen && !chosen.locked && (fits(chosen) || !!catalog.data?.some((v) => v.voice === voice));
  // Once every list is in, a voice that isn't there for this language can't stay chosen.
  useEffect(() => {
    if (voice && catalog.data && settled && !usable) setVoice("");
  }, [voice, catalog.data, settled, usable]);

  const credits = detail.data?.credits ?? chosen?.credits;
  const max = limits.data?.maxChars ?? null;
  const clips = useClips(props, voice);
  const isFavorite = !!favorites.data?.some((v) => v.voice === voice);

  const toggleFavorite = async () => {
    setError("");
    try {
      await api.setFavorite(voice, !isFavorite);
      favorites.retry();
    } catch (e) {
      setError(`Chưa đổi được giọng yêu thích: ${(e as Error).message}`);
    }
  };

  return (
    <>
      {languages.error && <Retry what="danh sách ngôn ngữ" error={languages.error} onRetry={languages.retry} />}
      {languages.data?.length === 0 && <p>TTSForFree chưa có giọng tiếng Anh cho tài khoản này.</p>}
      {limits.error && <Retry what="giới hạn độ dài" error={limits.error} onRetry={limits.retry} />}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1">
          <span className="fx-label">Ngôn ngữ</span>
          <select className="fx-field" value={lang} disabled={!languages.data?.length} onChange={(e) => setLang(e.target.value)}>
            {!languages.data && <option value="">{languages.error ? "Chưa tải được" : "Đang tải…"}</option>}
            {languages.data?.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-0 flex-1 gap-1">
          <span className="fx-label">Giọng</span>
          <select className="fx-field w-full" value={chosen ? voice : ""} disabled={!lang || !settled} onChange={(e) => setVoice(e.target.value)}>
            <option value="">{lang && !settled ? "Đang tải giọng…" : "Chọn giọng đọc"}</option>
            {groups.map((g, k) => {
              // A voice listed higher up isn't repeated below, so each one is chosen in one place.
              const list = g.voices.filter((v) => (k === 2 || fits(v)) && !groups.slice(0, k).some((h) => h.voices.some((x) => x.voice === v.voice && fits(x))));
              return list.length ? (
                <optgroup key={g.label} label={g.label}>
                  {list.map((v) => (
                    <option key={v.voice} value={v.voice} disabled={v.locked}>
                      {label(v)}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </select>
        </label>
        {voice && (
          <button type="button" className="fx-btn ghost !px-3" aria-pressed={isFavorite} disabled={!favorites.data} title={isFavorite ? "Bỏ khỏi giọng yêu thích" : "Thêm vào giọng yêu thích"} onClick={() => void toggleFavorite()}>
            <Star className={`h-4 w-4 ${isFavorite ? "fill-current" : ""}`} />
          </button>
        )}
      </div>
      {catalog.error && <Retry what="giọng của ngôn ngữ này" error={catalog.error} onRetry={catalog.retry} />}
      {favorites.error && <Retry what="giọng yêu thích" error={favorites.error} onRetry={favorites.retry} />}
      {custom.error && <Retry what="giọng của tôi" error={custom.error} onRetry={custom.retry} />}
      {settled && catalog.data?.length === 0 && <p>Ngôn ngữ này chưa có giọng nào.</p>}
      {voice && chosen && (
        <div className="flex flex-wrap items-center gap-3">
          {(detail.data?.preview ?? chosen.preview) && <audio key={voice} controls preload="none" src={detail.data?.preview ?? chosen.preview} aria-label="Nghe thử giọng" className="h-9" />}
          <span className="fx-muted">{detail.data?.about ?? chosen.about}</span>
        </div>
      )}

      <NotEnglish texts={clips.texts} />
      <TooLong texts={clips.texts} max={max} />
      {limits.data && max === null && <p className="fx-muted">Không đọc được giới hạn độ dài; TTSForFree sẽ báo nếu lời giảng quá dài.</p>}
      <MakeBar
        {...props}
        clips={clips}
        voice={voice}
        name={chosen?.name ?? ""}
        lang={lang}
        ready={usable && !!limits.data && (max === null || !clips.texts.some((t) => t.length > max))}
        estimate={`${count(clips.chars)} ký tự${credits !== undefined ? `, khoảng ${count(clips.chars * credits)} credit` : "; giọng này không ghi giá mỗi ký tự"}${limits.data?.remaining !== undefined ? ` (tài khoản còn ${count(limits.data.remaining)})` : ""}`}
      />
      {error && <p role="alert" className="text-[#a3271f]">{error}</p>}

      <ClipList {...props} clips={clips} usable={usable} />
    </>
  );
}

function ClipList({ title, slides, maker, clips: { texts, clips, queued }, usable }: PanelProps & { clips: Clips; usable: boolean }) {
  if (!clips.some(Boolean) && !texts.some(queued)) return null;
  return (
    <ol className="grid max-h-80 gap-2 overflow-auto" aria-live="polite">
      {slides.map((s, i) => {
        const c = clips[i];
        if (!texts[i] || (!c && !queued(texts[i]))) return null;
        const file = `${slug(title)}-${i + 1}`;
        return (
          <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--rule)] pt-2">
            <span className="min-w-40 flex-1 font-semibold">
              {i + 1}. {s.title}
            </span>
            <span className={c?.state === "error" ? "text-[#a3271f]" : c?.state === "done" ? "text-[var(--wain)]" : ""}>
              {c ? STATE[c.state] : "Đang chờ lượt"}
              {c?.message && `: ${c.message}`}
            </span>
            {c?.state === "done" && c.jobId && (isStoredId(c.jobId) ? <StoredAudio key={c.jobId} id={c.jobId} slide={i + 1} file={file} /> : <JobAudio id={c.jobId} slide={i + 1} file={file} />)}
            {c?.state === "stalled" && c.jobId && (
              <button type="button" className="font-semibold underline" onClick={() => maker.recheck(c.jobId!)}>
                Kiểm tra lại
              </button>
            )}
            {(c?.state === "error" || c?.state === "unknown") && (
              <button type="button" className="font-semibold underline" disabled={!usable} onClick={() => maker.remake(c.text, c.voice)}>
                Tạo lại
              </button>
            )}
            {c?.state === "unknown" && (
              <span className="fx-muted basis-full">
                {isGeminiVoice(c.voice) ? "Trang đã đóng trước khi nhận được âm thanh. Tạo lại sẽ dùng thêm một lượt Gemini." : "Có thể job đã được tạo và tính credit. Xem lịch sử trên ttsforfree.com trước khi tạo lại."}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function JobAudio({ id, slide, file }: { id: string; slide: number; file: string }) {
  return (
    <>
      <audio controls preload="none" src={api.audioUrl(id)} aria-label={`Nghe slide ${slide}`} className="h-9" />
      <a className="font-semibold underline" href={`${api.audioUrl(id)}?download=${file}.mp3`}>
        Tải MP3
      </a>
    </>
  );
}

/** A recording kept in this browser: opened only when the teacher asks for it. */
function StoredAudio({ id, slide, file }: { id: string; slide: number; file: string }) {
  const [error, setError] = useState("");
  const download = async () => {
    try {
      const url = URL.createObjectURL(await openRecording(id));
      const a = Object.assign(document.createElement("a"), { href: url, download: `${file}.wav` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <>
      <PlayButton label={`Nghe slide ${slide}`} open={() => openRecording(id)} />
      <button type="button" className="font-semibold underline" onClick={() => void download()}>
        Tải WAV
      </button>
      {error && <span role="alert" className="text-[#a3271f]">{error}</span>}
    </>
  );
}

/** Loads a sound when pressed and plays it; pressed again, it stops. */
function PlayButton({ label, open }: { label: string; open(): Promise<Blob> }) {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [error, setError] = useState("");
  const playing = useRef<{ stop(): void } | null>(null);
  useEffect(() => () => playing.current?.stop(), []);
  const press = async () => {
    if (playing.current) return playing.current.stop();
    let url = "";
    const audio = new Audio();
    const me = {
      stop() {
        if (playing.current !== me) return;
        playing.current = null;
        audio.pause();
        URL.revokeObjectURL(url);
        setState("idle");
      },
    };
    playing.current = me;
    setError("");
    setState("loading");
    try {
      const blob = await open();
      if (playing.current !== me) return;
      audio.src = url = URL.createObjectURL(blob);
      audio.onended = me.stop;
      await audio.play();
      if (playing.current === me) setState("playing");
    } catch (e) {
      if (playing.current !== me) return;
      me.stop();
      setError((e as Error).message);
    }
  };
  return (
    <>
      <button type="button" className="fx-btn ghost !px-3" aria-label={label} aria-pressed={state !== "idle"} onClick={() => void press()}>
        {state === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : state === "playing" ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        {state === "playing" ? "Dừng" : label.startsWith("Nghe thử") ? "Nghe thử" : "Nghe"}
      </button>
      {error && (
        <span role="alert" className="text-[#a3271f]">
          {error}
        </span>
      )}
    </>
  );
}

/** `load(key)` as a loader that only changes with the key; null while there is no key. */
function useCallbackOrNull<T>(key: string, load: (key: string, signal?: AbortSignal) => Promise<T>) {
  const run = useCallback((signal: AbortSignal) => load(key, signal), [key, load]);
  return key ? run : null;
}
