// Gemini sends either a WAV file or bare samples (audio/L16;rate=24000), depending on the model.
// Browsers can't play bare samples, so those get a WAV header.

export function toWav(data: Buffer, mimeType = ""): { data: Buffer; type: string } {
  const type = mimeType.split(";")[0].trim().toLowerCase();
  if (data.subarray(0, 4).toString("latin1") === "RIFF") return { data, type: "audio/wav" };
  if (type && !/^audio\/(l16|pcm|x-raw|raw|wav)/.test(type)) return { data, type };
  const rate = Number(/rate=(\d+)/i.exec(mimeType)?.[1]) || 24_000;
  const channels = Number(/channels=(\d+)/i.exec(mimeType)?.[1]) || 1;
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "latin1");
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVEfmt ", 8, "latin1");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36, "latin1");
  h.writeUInt32LE(data.length, 40);
  return { data: Buffer.concat([h, data]), type: "audio/wav" };
}
