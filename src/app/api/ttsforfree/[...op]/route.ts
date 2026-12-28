// TTSForFree (https://ttsforfree.com) through this server, so TTSFORFREE_API_KEY never reaches the
// browser. Only the calls below are possible; replies are reduced to the fields the app uses.
//   GET  languages | limits | voices?lang= | favorites | custom | voice?name=
//   GET  status/<id>?kind=single|multi|srt      how a job is going
//   GET  audio/<id>[?download=<file name>]      the MP3 of a finished CreateBy job
//   POST jobs     { text, voice } -> { id }     creates ONE paid job; never retried here
//   POST favorite { voice, on }
import { CREATE_PATH, JOB_ID, messageOf, readAudioUrl, readCustom, readDetail, readFavorites, readJobId, readLanguages, readLimits, readStatus, readVoices, refused, statusPath, totalRows, VOICE_TYPE, type JobKind } from "@/lib/ttsforfree/protocol";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BASE = "https://api.ttsforfree.com";
const MAX_BODY = 400_000;
const MAX_VOICE = 2000;
const apiKey = () => process.env.TTSFORFREE_API_KEY?.trim() || "";

class Failure extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

/** Seconds from a Retry-After header: a number, or a date. */
function retryAfter(h: string | null): number | undefined {
  if (!h) return undefined;
  const s = /^\d+$/.test(h.trim()) ? Number(h) : (Date.parse(h) - Date.now()) / 1000;
  return Number.isFinite(s) ? Math.max(0, Math.ceil(s)) : undefined;
}

async function upstream(path: string, body?: object): Promise<unknown> {
  const key = apiKey();
  if (!key) throw new Failure(503, "not configured");
  let res: Response;
  let raw: unknown;
  try {
    res = await fetch(BASE + path, {
      method: body ? "POST" : "GET",
      headers: { "X-API-Key": key, accept: "application/json", ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(body ? 45_000 : 20_000),
    });
    const said = await res.text();
    try {
      raw = JSON.parse(said);
    } catch {
      // Some refusals are a plain sentence; a page of HTML is no use to anyone.
      raw = res.ok || said.startsWith("<") ? undefined : said;
    }
  } catch (e) {
    const slow = (e as Error).name === "TimeoutError";
    console.warn(`[api/ttsforfree] ${path.split("?")[0]}: ${slow ? "timed out" : "no connection"}`);
    throw new Failure(504, slow ? "TTSForFree trả lời quá lâu" : "Không kết nối được TTSForFree");
  }
  if (!res.ok) {
    // The key is never in a reply as far as we know; this makes sure an echo doesn't show it.
    const said = messageOf(raw)?.replaceAll(key, "***");
    const own: Record<number, string> = { 401: "TTSForFree không nhận khóa API (kiểm tra TTSFORFREE_API_KEY)", 403: "Hết hạn mức hoặc tài khoản không được dùng giọng này", 429: "TTSForFree đang nhận quá nhiều yêu cầu" };
    // A wrong key is answered with 400 "Invalid signature or timestamp.", not with the documented 401.
    const status = res.status === 400 && /invalid signature/i.test(said ?? "") ? 401 : res.status;
    throw new Failure(status, [own[status], said].filter(Boolean).join(": ") || `TTSForFree báo lỗi ${res.status}`, retryAfter(res.headers.get("retry-after")));
  }
  if (raw === undefined) throw new Failure(502, "TTSForFree trả lời không đúng định dạng");
  return raw;
}

/** As upstream(), for replies that say themselves that they failed. */
async function ask(path: string, body?: object): Promise<unknown> {
  const raw = await upstream(path, body);
  if (refused(raw)) throw new Failure(422, messageOf(raw)?.replaceAll(apiKey(), "***") ?? "TTSForFree từ chối yêu cầu");
  return raw;
}

function read<T>(reader: () => T): T {
  try {
    return reader();
  } catch {
    throw new Failure(502, "TTSForFree trả lời không đúng định dạng");
  }
}

async function reply(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (e) {
    if (!(e instanceof Failure)) {
      console.error("[api/ttsforfree]", (e as Error).message);
      return Response.json({ error: "Lỗi máy chủ" }, { status: 500 });
    }
    return Response.json({ error: e.message }, { status: e.status, headers: e.retryAfter === undefined ? undefined : { "retry-after": String(e.retryAfter) } });
  }
}

const jobId = (id = "") => {
  if (!JOB_ID.test(id)) throw new Failure(400, "Mã job không hợp lệ");
  return id;
};
const voiceToken = (v: unknown) => {
  if (typeof v !== "string" || !v.trim() || v.length > MAX_VOICE) throw new Failure(400, "Chưa chọn giọng đọc");
  return v;
};

async function audio(req: Request, id: string, name: string | null): Promise<Response> {
  const url = readAudioUrl(await upstream(statusPath("single", id)));
  if (!url) throw new Failure(409, "Âm thanh chưa sẵn sàng");
  const range = req.headers.get("range");
  let res: Response;
  try {
    // A plain file address: the API key doesn't go there.
    res = await fetch(url, { headers: range ? { range } : undefined, signal: AbortSignal.any([req.signal, AbortSignal.timeout(120_000)]) });
  } catch {
    throw new Failure(504, "Không tải được âm thanh từ TTSForFree");
  }
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !res.body || /text|json|xml/.test(type)) throw new Failure(502, `Không tải được âm thanh từ TTSForFree (${res.status})`);
  const headers = new Headers({ "content-type": type.startsWith("audio/") ? type : "audio/mpeg", "cache-control": "private, max-age=86400" });
  for (const h of ["content-length", "content-range", "accept-ranges"]) {
    const v = res.headers.get(h);
    // The length of compressed bytes isn't the length of what is passed on.
    if (v && !(h === "content-length" && res.headers.has("content-encoding"))) headers.set(h, v);
  }
  if (name) headers.set("content-disposition", `attachment; filename="${name.replace(/[^\w.-]+/g, "-").slice(0, 80)}"`);
  return new Response(res.body, { status: res.status, headers });
}

type Ctx = { params: Promise<{ op: string[] }> };

export async function GET(req: Request, { params }: Ctx): Promise<Response> {
  const [op, id, more] = (await params).op;
  const q = new URL(req.url).searchParams;
  return reply(async () => {
    if (more || (id && op !== "status" && op !== "audio")) throw new Failure(404, "Not found");
    switch (op) {
      case "languages": {
        const raw = await ask("/api/Common/GetListLanguage");
        return Response.json({ languages: read(() => readLanguages(raw)) });
      }
      case "limits":
        return Response.json(readLimits(await ask("/api/Common/GetConfigMaxLength")));
      case "voices": {
        const lang = q.get("lang") ?? "";
        if (!lang || lang.length > 40) throw new Failure(400, "Chưa chọn ngôn ngữ");
        const path = `/api/Common/GetListVoice?lang=${encodeURIComponent(lang)}&type=${VOICE_TYPE}`;
        let raw = await ask(path);
        // The list can come in pages: then ask once more, for all of it.
        const total = totalRows(raw);
        if (total > read(() => readVoices(raw)).length) raw = await ask(`${path}&page=1&pageSize=${total}`);
        return Response.json({ voices: read(() => readVoices(raw)) });
      }
      case "favorites": {
        const raw = await ask("/api/FavoriteVoices/GetMyFavorites");
        return Response.json({ voices: read(() => readFavorites(raw)) });
      }
      case "custom": {
        const raw = await ask("/api/CustomVoices/GetMyVoices");
        return Response.json({ voices: read(() => readCustom(raw)) });
      }
      case "voice": {
        const voice = voiceToken(q.get("name"));
        return Response.json(readDetail(await ask(`/api/Common/GetVoiceDetail?voiceName=${encodeURIComponent(voice)}`), voice));
      }
      case "status": {
        const kind = q.get("kind") ?? "single";
        if (!Object.hasOwn(CREATE_PATH, kind)) throw new Failure(400, "Loại job không hợp lệ");
        // A failed job can come with a failing result code too, so readStatus decides first.
        const raw = await upstream(statusPath(kind as JobKind, jobId(id)));
        const status = readStatus(raw);
        if (status.state === "pending" && refused(raw)) throw new Failure(422, status.message ?? "TTSForFree từ chối yêu cầu");
        return Response.json(status);
      }
      case "audio":
        return audio(req, jobId(id), q.get("download"));
      default:
        throw new Failure(404, "Not found");
    }
  });
}

export async function POST(req: Request, { params }: Ctx): Promise<Response> {
  const op = (await params).op.join("/");
  return reply(async () => {
    // Another site's page can't send JSON here without the browser asking first, so it can't spend credits.
    if (!req.headers.get("content-type")?.startsWith("application/json")) throw new Failure(415, "Expected JSON");
    const rawBody = await req.text();
    if (rawBody.length > MAX_BODY) throw new Failure(413, "Yêu cầu quá lớn");
    let body: { text?: unknown; voice?: unknown; on?: unknown } | null;
    try {
      body = JSON.parse(rawBody);
    } catch {
      throw new Failure(400, "Invalid JSON");
    }
    const voice = voiceToken(body?.voice);
    if (op === "favorite") {
      await ask(`/api/FavoriteVoices/${body?.on === true ? "AddFavorite" : "RemoveFavorite"}`, { VoiceShortName: voice });
      return Response.json({ ok: true });
    }
    if (op !== "jobs") throw new Failure(404, "Not found");
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text) throw new Failure(400, "Chưa có lời giảng");
    const raw = await ask(CREATE_PATH.single, { Texts: text, Voice: voice });
    if (readStatus(raw).state === "error") throw new Failure(422, messageOf(raw) ?? "TTSForFree từ chối yêu cầu");
    const id = readJobId(raw);
    // It may have been created all the same: 502 tells the app not to try again by itself.
    if (!id) throw new Failure(502, "TTSForFree không trả về mã job");
    return Response.json({ id });
  });
}
