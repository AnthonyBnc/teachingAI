// The two places a slide's voice can come from: Gemini (made in one call, kept in this browser) or
// a TTSForFree job (made in the background, kept there). The voice, or the recording's id, tells which.
import { isStoredId, readStored, recordText } from "@/lib/gemini-voice/client";
import { isGeminiVoice } from "@/lib/gemini-voice/voices";
import { audioUrl, createJob, getStatus } from "@/lib/ttsforfree/client";
import type { VoiceoverApi } from "./voiceover";

export const voiceoverApi: VoiceoverApi = {
  createJob: (text, voice) => (isGeminiVoice(voice) ? recordText(text, voice) : createJob(text, voice)),
  getStatus,
  isDirect: isGeminiVoice,
};

/** A finished recording's audio. */
export async function openRecording(id: string): Promise<Blob> {
  if (isStoredId(id)) return readStored(id);
  const res = await fetch(audioUrl(id));
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
  return res.blob();
}
