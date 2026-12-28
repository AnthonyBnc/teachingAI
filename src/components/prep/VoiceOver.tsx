"use client";
// "Giọng đọc cho bài": the approved script read aloud beforehand with a TTSForFree voice, one
// audio file per slide (see lib/prep/voiceover.ts). The class then plays these files instead of
// making the voice live. Languages, limits and voices come from the account at TTSForFree.
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Star } from "lucide-react";
import { slug, type LessonSlide } from "@/lib/prep/lesson";
import { findClip, narration, NO_AUDIO, Voiceover, type Clip, type LessonAudio } from "@/lib/prep/voiceover";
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

const baseLang = (code: string) => code.toLowerCase().split(/[-_]/)[0];
const count = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
const label = (v: TtsVoice) => [v.name, v.gender, v.credits !== undefined && `${v.estimate ? "khoảng " : ""}${count(v.credits)} credit/ký tự`, v.locked && "cần nâng gói"].filter(Boolean).join(" · ");
const STATE: Record<Clip["state"], string> = { asking: "Đang gửi…", unknown: "Chưa rõ đã tạo hay chưa", waiting: "Đang tạo…", stalled: "Chưa có kết quả", done: "Xong ✓", error: "Lỗi" };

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
  const languages = useLoaded<TtsLanguage[]>(api.getLanguages);
  if (languages.error === "not configured")
    return (
      <p className="fx-muted mb-6 text-sm">
        Muốn tạo sẵn giọng đọc cho cả bài? Người quản trị thêm <code>TTSFORFREE_API_KEY</code> trên máy chủ để bật TTSForFree.
      </p>
    );
  return <Panel lessonId={lessonId} title={title} slides={slides} languages={languages} />;
}

function Panel({ lessonId, title, slides, languages }: { lessonId: string; title: string; slides: LessonSlide[]; languages: ReturnType<typeof useLoaded<TtsLanguage[]>> }) {
  const limits = useLoaded<TtsLimits>(api.getLimits);
  const favorites = useLoaded<TtsVoice[]>(api.getFavorites);
  const custom = useLoaded<TtsVoice[]>(api.getCustomVoices);
  const [lang, setLang] = useState("");
  const catalog = useLoaded<TtsVoice[]>(useCallbackOrNull(lang, api.getVoices));
  const [voice, setVoice] = useState("");
  const detail = useLoaded<TtsVoice>(useCallbackOrNull(voice, api.getVoice));
  const [audio, setAudio] = useState<LessonAudio>(NO_AUDIO);
  const [error, setError] = useState("");
  const maker = useRef<Voiceover | null>(null);

  useEffect(() => {
    const m = (maker.current = new Voiceover(lessonId, api, setAudio));
    setAudio(m.audio);
    setLang(m.audio.lang);
    setVoice(m.audio.voice);
    m.resume();
    return () => m.dispose();
  }, [lessonId]);

  // The lesson's saved language, else Vietnamese when the account has it, else the first one.
  useEffect(() => {
    const all = languages.data;
    if (all?.length) setLang((l) => (all.some((x) => x.code === l) ? l : (all.find((x) => baseLang(x.code) === "vi") ?? all[0]).code));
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
  const texts = slides.map(narration);
  const tooLong = max === null ? [] : texts.flatMap((t, i) => (t.length > max ? [i + 1] : []));
  const clips = texts.map((t) => (voice ? findClip(audio, t, voice) : undefined));
  const queued = (t: string) => !!voice && !!maker.current?.isQueued(t, voice);
  const todo = [...new Set(texts.filter((t, i) => t && (!clips[i] || clips[i].state === "error") && !queued(t)))];
  const chars = todo.reduce((n, t) => n + t.length, 0);
  const busy = texts.some(queued) || clips.some((c) => c?.state === "asking" || c?.state === "waiting");
  const spoken = texts.filter(Boolean).length;
  const done = clips.filter((c) => c?.state === "done").length;
  const isFavorite = !!favorites.data?.some((v) => v.voice === voice);

  const generate = async () => {
    const m = maker.current;
    if (!m || !voice || !chosen) return;
    setError("");
    m.choose(voice, chosen.name, lang);
    m.generate(todo, voice);
  };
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
    <section aria-label="Giọng đọc cho bài" className="mb-6 grid gap-3 rounded-[10px] border-2 border-[var(--rule)] bg-white p-4 text-sm">
      <div>
        <h3 className="font-bold">Giọng đọc cho bài{spoken ? ` (${done}/${spoken} slide)` : ""}</h3>
        <p className="fx-muted">Tạo sẵn lời giảng bằng giọng TTSForFree. Khi lên lớp, cô giáo đọc bằng giọng này; câu trả lời cho học sinh dùng giọng của trình duyệt.</p>
      </div>
      {languages.error && <Retry what="danh sách ngôn ngữ" error={languages.error} onRetry={languages.retry} />}
      {languages.data?.length === 0 && <p>TTSForFree chưa có ngôn ngữ nào cho tài khoản này.</p>}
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

      {tooLong.length > 0 && (
        <p role="alert" className="text-[#a3271f]">
          Lời giảng của slide {tooLong.join(", ")} dài hơn {count(max!)} ký tự, mức tối đa cho một lần đọc. Thầy cô rút gọn hoặc tách slide giúp.
        </p>
      )}
      {limits.data && max === null && <p className="fx-muted">Không đọc được giới hạn độ dài; TTSForFree sẽ báo nếu lời giảng quá dài.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="fx-btn" disabled={!usable || !todo.length || !limits.data || tooLong.length > 0} onClick={() => void generate()}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy && !todo.length ? "Đang tạo giọng đọc…" : !todo.length && voice && spoken ? "Đã tạo đủ" : `Tạo giọng đọc cho ${todo.length} slide`}
        </button>
        {busy && (
          <button type="button" className="fx-btn ghost" onClick={() => maker.current?.cancel()}>
            Dừng
          </button>
        )}
        {usable && todo.length > 0 && (
          <span>
            {count(chars)} ký tự{credits !== undefined ? `, khoảng ${count(chars * credits)} credit` : "; giọng này không ghi giá mỗi ký tự"}
            {limits.data?.remaining !== undefined && ` (tài khoản còn ${count(limits.data.remaining)})`}
          </span>
        )}
        {audio.voice && voice && audio.voice !== voice && <span className="fx-muted">Lớp đang dùng giọng {audio.voiceName}.</span>}
        {audio.voice && voice && audio.voice !== voice && !todo.length && (
          <button type="button" className="fx-btn ghost" disabled={!chosen} onClick={() => chosen && maker.current?.choose(voice, chosen.name, lang)}>
            Dùng giọng này
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-[#a3271f]">{error}</p>}

      {(clips.some(Boolean) || texts.some(queued)) && (
        <ol className="grid max-h-80 gap-2 overflow-auto" aria-live="polite">
          {slides.map((s, i) => {
            const c = clips[i];
            if (!texts[i] || (!c && !queued(texts[i]))) return null;
            return (
              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--rule)] pt-2">
                <span className="min-w-40 flex-1 font-semibold">
                  {i + 1}. {s.title}
                </span>
                <span className={c?.state === "error" ? "text-[#a3271f]" : c?.state === "done" ? "text-[var(--wain)]" : ""}>
                  {c ? STATE[c.state] : "Đang chờ lượt"}
                  {c?.message && `: ${c.message}`}
                </span>
                {c?.state === "done" && c.jobId && (
                  <>
                    <audio controls preload="none" src={api.audioUrl(c.jobId)} aria-label={`Nghe slide ${i + 1}`} className="h-9" />
                    <a className="font-semibold underline" href={`${api.audioUrl(c.jobId)}?download=${slug(title)}-${i + 1}.mp3`}>
                      Tải MP3
                    </a>
                  </>
                )}
                {c?.state === "stalled" && c.jobId && (
                  <button type="button" className="font-semibold underline" onClick={() => maker.current?.recheck(c.jobId!)}>
                    Kiểm tra lại
                  </button>
                )}
                {(c?.state === "error" || c?.state === "unknown") && (
                  <button type="button" className="font-semibold underline" disabled={!usable} onClick={() => maker.current?.remake(c.text, c.voice)}>
                    Tạo lại
                  </button>
                )}
                {c?.state === "unknown" && <span className="fx-muted basis-full">Có thể job đã được tạo và tính credit. Xem lịch sử trên ttsforfree.com trước khi tạo lại.</span>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** `load(key)` as a loader that only changes with the key; null while there is no key. */
function useCallbackOrNull<T>(key: string, load: (key: string, signal?: AbortSignal) => Promise<T>) {
  const run = useCallback((signal: AbortSignal) => load(key, signal), [key, load]);
  return key ? run : null;
}
