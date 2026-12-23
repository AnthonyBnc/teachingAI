#!/usr/bin/env python3
"""VieNeu-TTS voice service for the AI Virtual Teacher.

A small HTTP server around the `vieneu` package (https://github.com/pnnbao97/VieNeu-TTS).
The Next.js app calls it through /api/tts, one sentence at a time.

    GET  /health  -> {"ok": true, "model": "...", "voices": [{"id": "Binh", "name": "..."}]}
    POST /tts     {"text": "...", "voice": "Binh"} -> audio/wav (24 kHz, mono, 16-bit)

Run (see tts-server/README.md):

    python tts-server/server.py                       # default model, CPU
    python tts-server/server.py --device cuda         # on a GPU
    python tts-server/server.py --mock                # no model: a tone per sentence, to test the wiring

Set VIENEU_TTS_TOKEN to require "Authorization: Bearer <token>" on every request.
"""

from __future__ import annotations

import argparse
import hmac
import io
import json
import math
import os
import re
import struct
import sys
import threading
import time
import wave
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SAMPLE_RATE = 24_000
MAX_CHARS = 600
MAX_BODY = 8_000
VOICE_ID = re.compile(r"^[\w.-]{1,64}$")


def wav_bytes(samples, sample_rate: int = SAMPLE_RATE) -> bytes:
    """Float samples in -1..1 (any iterable or numpy array) to a 16-bit mono WAV file."""
    try:
        import numpy as np  # present whenever the real model is installed

        pcm = (np.clip(np.asarray(samples, dtype=np.float32).reshape(-1), -1.0, 1.0) * 32767).astype("<i2").tobytes()
    except ImportError:
        pcm = b"".join(struct.pack("<h", int(max(-1.0, min(1.0, s)) * 32767)) for s in samples)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(pcm)
    return buf.getvalue()


class MockEngine:
    """No model: a soft tone whose length follows the text, so the app's wiring can be tested."""

    model = "mock (no model loaded)"

    def voices(self):
        return [{"id": "Mock", "name": "Mock tone (no model)"}]

    def synthesize(self, text: str, voice: str):
        seconds = min(12.0, 0.25 + len(text) / 14.0)
        n = int(seconds * SAMPLE_RATE)
        out = []
        for i in range(n):
            t = i / SAMPLE_RATE
            # A 220 Hz tone that pulses like syllables, with short fades at both ends.
            env = 0.5 - 0.5 * math.cos(2 * math.pi * 4 * t)
            fade = min(1.0, t / 0.03, (seconds - t) / 0.03)
            out.append(0.2 * env * fade * math.sin(2 * math.pi * 220 * t))
        return out, SAMPLE_RATE


class VieNeuEngine:
    """The VieNeu-TTS model with its preset voices, plus cloned voices from --voices-dir."""

    def __init__(self, backbone: str | None, device: str, codec: str | None, voices_dir: Path | None):
        try:
            from vieneu_tts import Vieneu
        except ImportError:
            sys.exit("The vieneu package is not installed. Run: pip install -r tts-server/requirements.txt (see tts-server/README.md)")
        kwargs = {"backbone_device": device, "codec_device": device}
        if backbone:
            kwargs["backbone_repo"] = backbone
        if codec:
            kwargs["codec_repo"] = codec
        print(f"Loading VieNeu-TTS ({backbone or 'package default model'}) on {device}…", flush=True)
        started = time.time()
        self.tts = Vieneu(**kwargs)
        print(f"Model loaded in {time.time() - started:.1f}s", flush=True)
        self.model = backbone or "VieNeu-TTS (package default)"
        self.sample_rate = getattr(self.tts, "sample_rate", SAMPLE_RATE)
        presets = getattr(self.tts, "_preset_voices", {}) or {}
        self._names = {vid: label for vid, label in presets.items()}
        self._refs: dict[str, dict] = {}
        self._clones: dict[str, tuple[Path, str]] = {}
        if voices_dir:
            # A cloned voice is <id>.wav (3-10 s of clear speech) plus <id>.txt (its exact transcript).
            # Only clone a voice with the speaker's consent.
            for wav in sorted(voices_dir.glob("*.wav")):
                txt = wav.with_suffix(".txt")
                if VOICE_ID.match(wav.stem) and txt.exists():
                    self._clones[wav.stem] = (wav, txt.read_text(encoding="utf-8").strip())
                    self._names[wav.stem] = f"{wav.stem} (cloned)"
        if not self._names:
            sys.exit("No voices: the vieneu package has no preset voices and --voices-dir has none.")

    def voices(self):
        return [{"id": vid, "name": name} for vid, name in self._names.items()]

    def _ref(self, voice: str) -> dict:
        if voice not in self._refs:
            if voice in self._clones:
                path, text = self._clones[voice]
                self._refs[voice] = self.tts.clone_voice(str(path), text)
            else:
                self._refs[voice] = self.tts.get_preset_voice(voice)
        return self._refs[voice]

    def synthesize(self, text: str, voice: str):
        ref = self._ref(voice)
        wav = self.tts.infer(text, ref_codes=ref["codes"], ref_text=ref["text"])
        return wav, self.sample_rate


class Service:
    def __init__(self, engine, token: str, cache_size: int = 64):
        self.engine = engine
        self.token = token
        self.lock = threading.Lock()  # the model runs one sentence at a time
        self.cache: OrderedDict[tuple[str, str], bytes] = OrderedDict()
        self.cache_size = cache_size
        self.voice_ids = {v["id"] for v in engine.voices()}

    def tts(self, text: str, voice: str) -> bytes:
        key = (voice, text)
        with self.lock:
            if key in self.cache:
                self.cache.move_to_end(key)
                return self.cache[key]
            started = time.time()
            samples, rate = self.engine.synthesize(text, voice)
            audio = wav_bytes(samples, rate)
            print(f"[tts] {voice} {len(text)} chars in {time.time() - started:.2f}s", flush=True)
            self.cache[key] = audio
            while len(self.cache) > self.cache_size:
                self.cache.popitem(last=False)
            return audio


def make_handler(service: Service):
    class Handler(BaseHTTPRequestHandler):
        server_version = "VieNeuTTSService/1.0"

        def log_message(self, fmt, *args):  # quieter than the default access log
            pass

        def _json(self, status: int, data: dict):
            body = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self) -> bool:
            if not service.token:
                return True
            got = self.headers.get("Authorization", "")
            if hmac.compare_digest(got, f"Bearer {service.token}"):
                return True
            self._json(401, {"error": "unauthorized"})
            return False

        def do_GET(self):
            if self.path.split("?")[0] != "/health":
                return self._json(404, {"error": "not found"})
            if not self._authorized():
                return
            self._json(200, {"ok": True, "model": service.engine.model, "voices": service.engine.voices()})

        def do_POST(self):
            if self.path.split("?")[0] != "/tts":
                return self._json(404, {"error": "not found"})
            if not self._authorized():
                return
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > MAX_BODY:
                return self._json(413 if length > MAX_BODY else 400, {"error": "bad request size"})
            try:
                body = json.loads(self.rfile.read(length).decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                return self._json(400, {"error": "invalid JSON"})
            text = str(body.get("text", "")).strip()
            voice = str(body.get("voice", ""))
            if not text:
                return self._json(400, {"error": "missing text"})
            if len(text) > MAX_CHARS:
                return self._json(413, {"error": f"text longer than {MAX_CHARS} characters"})
            if voice not in service.voice_ids:
                return self._json(400, {"error": f"unknown voice '{voice[:64]}'"})
            try:
                audio = service.tts(text, voice)
            except Exception as err:  # report model errors to the app instead of dropping the connection
                print(f"[tts] error: {err}", file=sys.stderr, flush=True)
                return self._json(500, {"error": f"synthesis failed: {err}"[:300]})
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(audio)))
            self.end_headers()
            self.wfile.write(audio)

    return Handler


def main():
    p = argparse.ArgumentParser(description="VieNeu-TTS voice service for the AI Virtual Teacher")
    p.add_argument("--host", default=os.environ.get("VIENEU_HOST", "127.0.0.1"), help="address to listen on (default 127.0.0.1)")
    p.add_argument("--port", type=int, default=int(os.environ.get("VIENEU_PORT", "8001")))
    p.add_argument("--backbone", default=os.environ.get("VIENEU_BACKBONE") or None, help="model repo or GGUF path (default: the package's default model)")
    p.add_argument("--codec", default=os.environ.get("VIENEU_CODEC") or None, help="codec repo (default: the package's default)")
    p.add_argument("--device", default=os.environ.get("VIENEU_DEVICE", "cpu"), help="cpu or cuda")
    p.add_argument("--voices-dir", type=Path, default=None, help="folder of cloned voices: <id>.wav + <id>.txt")
    p.add_argument("--mock", action="store_true", help="no model: answer with a tone, to test the app's wiring")
    args = p.parse_args()

    engine = MockEngine() if args.mock else VieNeuEngine(args.backbone, args.device, args.codec, args.voices_dir)
    service = Service(engine, os.environ.get("VIENEU_TTS_TOKEN", "").strip())
    httpd = ThreadingHTTPServer((args.host, args.port), make_handler(service))
    if not args.mock:
        # The first sentence is slow (kernels load, caches fill): warm up before the lesson needs it.
        first = engine.voices()[0]["id"]
        threading.Thread(target=lambda: service.tts("Xin chào các em.", first), daemon=True).start()
    voices = ", ".join(v["id"] for v in engine.voices())
    print(f"VieNeu TTS service on http://{args.host}:{args.port}  model: {engine.model}  voices: {voices}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
