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

Use **Python 3.10, 3.11 or 3.12** (3.13 and 3.14 may lack some of the packages). Create an environment
for the service and install into it. On Windows:

```bash
py -3.12 -m venv .venv-tts
```

```bash
.venv-tts\Scripts\python -m pip install -r tts-server/requirements.txt
```

```bash
.venv-tts\Scripts\python tts-server/server.py
```

On macOS / Linux, use `python3.12 -m venv .venv-tts`, then `.venv-tts/bin/python` in the other two commands.

Calling the environment's own `python` means you don't have to activate it, and the package and the
server always use the same Python. The first start downloads the model from Hugging Face; wait for
the line `VieNeu TTS service on http://127.0.0.1:8001 …` before starting the app.

Options:

| Option | Default | |
| --- | --- | --- |
| `--mode` | `v3turbo` | `v3nano`: about 3x faster, lower quality, for weak CPUs |
| `--precision` | `fp32` | `int8`: v3 Turbo on CPU about 1.6x faster (needs a CPU with VNNI) |
| `--device` | `auto` | `cpu` or `cuda` |
| `--backbone` | the package default | another model repo (e.g. a fine-tune) |
| `--voices-dir` | none | cloned voices, see below |
| `--host` / `--port` | `127.0.0.1` / `8001` | use `--host 0.0.0.0` only behind a firewall or with a token |

It prints the time each sentence takes. For a lesson to flow, a sentence should take less time to
make than to play. On an ordinary desktop CPU, v3 Turbo makes speech faster than real time; if it
can't keep up on your machine, try `--precision int8` or `--mode v3nano`.

The service also works with the older VieNeu 1.x package (`vieneu_tts`), if that is what is installed.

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

Put `<id>.wav` files (3–10 seconds of clear speech each) in a folder and start with
`--voices-dir that-folder`. Each file becomes a voice named after it. (VieNeu 1.x also needs
`<id>.txt` with the exact transcript; v3 Nano can't clone.) Only clone a voice with the speaker's
consent.

## Licences

The `vieneu` package (3.x) and the v3 Turbo model are published under Apache 2.0. Check the model card
of the version you use before putting it in a product: older models differ (VieNeu-TTS-0.3B from 1.x
is CC BY-NC 4.0, non-commercial only).

## API

| Request | Answer |
| --- | --- |
| `GET /health` | `{"ok": true, "model": "...", "voices": [{"id": "Hải Đăng", "name": "Hải Đăng — …"}]}` (default voice first) |
| `POST /tts` with `{"text": "...", "voice": "Hải Đăng"}` | `audio/wav`, mono 16-bit (48 kHz for v3 Turbo) |

Any service with this API works, so another TTS model can replace VieNeu without changing the app.
