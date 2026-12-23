# VieNeu-TTS voice service

A natural Vietnamese voice for the AI teacher and the study cat, from
[VieNeu-TTS](https://github.com/pnnbao97/VieNeu-TTS). The model runs in Python, so it runs here as a
small separate service; the Next.js app talks to it through its own `/api/tts` route.

```
browser ── /api/tts (Next.js, server side) ── tts-server/server.py ── VieNeu-TTS model
```

The narrator sends one sentence at a time and fetches the next sentence while the current one plays.
If the service is down or fails, the browser voice takes over mid-lesson and the feed says why.

## 1. Try the wiring without the model

```bash
python3 tts-server/server.py --mock
```

This answers every sentence with a soft tone, so you can check the setup before downloading anything.
Then do step 3.

## 2. Install and run the model

Needs Python 3.10+ and [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (Ubuntu:
`sudo apt install espeak-ng`; macOS: `brew install espeak-ng`; Windows: the installer from its releases page).

```bash
python3 -m venv .venv-tts
```

```bash
source .venv-tts/bin/activate
```

```bash
pip install -r tts-server/requirements.txt
```

On Windows, install with
`pip install vieneu --extra-index-url https://pnnbao97.github.io/llama-cpp-python-v0.3.16/cpu/`.

Start the service (the first start downloads the model from Hugging Face):

```bash
python tts-server/server.py
```

Options:

| Option | Default | |
| --- | --- | --- |
| `--backbone` | the package default (`pnnbao-ump/VieNeu-TTS-0.3B-q4-gguf`) | model repo or local GGUF file |
| `--device` | `cpu` | `cuda` on an NVIDIA GPU |
| `--codec` | the package default | audio codec repo |
| `--voices-dir` | none | cloned voices, see below |
| `--host` / `--port` | `127.0.0.1` / `8001` | use `--host 0.0.0.0` only behind a firewall or with a token |

It prints the time each sentence takes. For a lesson to flow, a sentence should take less time to
make than to play. On a CPU, the quantized 0.3B GGUF models are the fastest.

## 3. Point the app at it

In `.env.local`:

```
VIENEU_TTS_URL=http://127.0.0.1:8001
```

Restart `npm run dev`. In **Setup → Giọng đọc** the VieNeu voices appear at the top of the list, and
for a Vietnamese lesson the first one is picked automatically. The header badge shows
**Giọng VieNeu**. VieNeu only speaks Vietnamese: an English lesson uses a browser voice.

### On another machine (e.g. a GPU server)

Start the service with a token and listen on the network:

```bash
VIENEU_TTS_TOKEN=choose-a-long-random-string python tts-server/server.py --host 0.0.0.0 --device cuda
```

and set the same value as `VIENEU_TTS_TOKEN` in the app's `.env.local`, with
`VIENEU_TTS_URL=http://that-machine:8001`. The token and the address stay on the Next.js server;
the browser never sees them. A serverless host such as Vercel can't run the model itself, but its
`/api/tts` route can call a service running elsewhere.

## Cloned voices

Put `<id>.wav` (3–10 seconds of clear speech) and `<id>.txt` (its exact transcript) in a folder and
start with `--voices-dir that-folder`. Each pair becomes a voice. Only clone a voice with the
speaker's consent.

## Licences

- **VieNeu-TTS-0.3B** (the package default, and its GGUF versions): CC BY-NC 4.0, **non-commercial
  use only** unless the author gives permission.
- **VieNeu-TTS 0.5B**: Apache 2.0 (pass its repo with `--backbone`).

Check the model card of the version you use before using it in a product. The package also adds an
inaudible watermark (Perth) to the audio.

## API

| Request | Answer |
| --- | --- |
| `GET /health` | `{"ok": true, "model": "...", "voices": [{"id": "Binh", "name": "Bình (nam miền Bắc)"}]}` |
| `POST /tts` with `{"text": "...", "voice": "Binh"}` | `audio/wav`, 24 kHz mono 16-bit |

Any service with this API works, so another TTS model can replace VieNeu without changing the app.
