# AI Virtual Teacher (interactive demo)

An AI instructor teaches a lesson from two learning materials, a **PowerPoint deck** (the lesson sequence) and a **PDF textbook** (the knowledge base). A human **coordinator** supervises and can override the AI at any time. **Students** watch, listen and ask questions.

> **Demo honesty.** No LLM is connected. The instructor is a rule-based *simulated* model that composes explanations from the current slide and from textbook passages found by a real local keyword (BM25) search over the text extracted from the PDF. Every textbook citation points to a page that search actually returned. If nothing relevant is found, the instructor says so rather than inventing a source. The UI labels all of this.

## Run it

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. The demo textbook and deck load automatically. Press **Start Lesson**, or **Guided demo** for a scripted walkthrough.

Requires Node 20+. `npm install` copies the pdf.js worker and fonts into `public/` (the `postinstall` script).

## What to try

1. **Start Lesson.** The AI analyses the slide, retrieves textbook passages (listed in the left sidebar), streams an explanation, then narrates it with live captions and word highlighting. The bullet being discussed is highlighted on the slide.
2. **Pause / Resume** (or Space). Narration stops and continues from the exact word.
3. Drag **Speed** or **Volume** while it speaks. Playback continues from the current word; the explanation is not regenerated.
4. **Ask a question** in the right panel. The AI pauses, retrieves, answers with slide and page references, reads the answer aloud, then offers to resume (it resumes on its own after 10 s unless someone keeps typing).
5. **Ask by voice.** Tap the microphone next to the question box and speak. The instructor pauses at the current word, shows your words as they are recognised, and answers once you stop talking. Cancelling resumes the lesson. This needs a browser with speech recognition (Chrome, Edge or Safari) and microphone permission. Chrome and Edge process the audio with their online speech service.
6. **Answer a check question.** After each slide the AI asks a question (taken from the textbook's review questions when one matches) and waits for answers. A typed answer is compared with the textbook passage, and the AI gives feedback.
7. **Repeat** replays the slide's explanation. **Explain Further** pulls more detail from the textbook. If there is none, it says so.
8. Click any **Textbook p. N** chip to open that page in the built-in PDF viewer with the cited passage called out.
9. **Replace** either file in the left sidebar with your own `.pdf` / `.pptx`.

The AI moves on by itself and logs its **AI decisions** in the interaction feed, for example adding a recap when students seemed unsure. The coordinator can jump slides, stop, change language (English / Español / Français) or difficulty at any time.

## Architecture

```
src/lib/
  materials/pdf.ts        pdf.js text extraction + rendering (browser)
  materials/pptx.ts       PPTX parser (JSZip + OOXML): titles, bullets, speaker notes
  rag/retriever.ts        Retriever interface + KeywordRetriever (BM25 over sentence windows)
  ai/model.ts             TeachingModel interface + SimulatedTeachingModel (streams events)
  ai/phrases.ts           instructor phrasing per language (simulated mode)
  speech/listener.ts      spoken student questions (browser SpeechRecognition)
  speech/narrator.ts      Narrator: sentence-level playback with exact position tracking
                          backends: BrowserSpeechBackend (Web Speech API), SimulatedSpeechBackend
  orchestrator/lesson.ts  LessonOrchestrator: the teaching loop + state store (no React)
src/components/           React UI (Tailwind, shadcn-style Radix components, Lucide icons)
scripts/generate_samples.py  builds the demo PDF + PPTX (original content)
```

The orchestrator owns all state and exposes `subscribe` / `getState`; the UI reads it with `useSyncExternalStore`. For each slide the loop runs: analyse → retrieve → generate (streamed) → narrate → check question → wait → decide (recap?) → advance. Questions push an answer narration on top of the lesson narration, which stays suspended at its exact position until resumed.

### Swapping in real services

| Concern | Replace | With |
| --- | --- | --- |
| LLM | `SimulatedTeachingModel` | a `TeachingModel` that calls an API route and maps streamed tokens to the same `segment` / `delta` / `check` events. Pass the retrieved passages in the prompt and ask for citations by page. |
| Retrieval | `KeywordRetriever` | an embedding + vector-DB implementation of `Retriever` (`search`, `bestSentences`, `nextSentence`). |
| Documents | `parsePptx`, `extractPdfPages` | server-side processing (e.g. slide images via LibreOffice, OCR for scanned PDFs). |
| Speech input | `listenOnce` in `speech/listener.ts` | a cloud or self-hosted speech-to-text service with the same callbacks. |
| Voice | `BrowserSpeechBackend` | a cloud TTS backend implementing `SpeechBackend`. With audio elements, `setRate` / `setVolume` can apply live. |

## Demo materials

`public/samples/` contains *Foundations of Plant Biology, Chapter 4: Photosynthesis (Demo Edition)* and an 8-slide lesson deck. Both are original sample content written for this demo; they are not a published textbook and quote none. To regenerate them (needs `reportlab` and `python-pptx`):

```bash
python3 scripts/generate_samples.py
```

## Known limitations

- Slides are rendered from extracted text with a built-in template, not pixel-identical to PowerPoint. Images and custom layouts are not shown.
- Scanned (image-only) PDFs are rejected because OCR is not included.
- In simulated mode, changing the language translates only the instructor's own phrasing; slide and textbook text stay in their original language.
- The Web Speech API cannot change speed or volume mid-utterance, so the narrator restarts from the current word with the new setting. If the browser has no voices, narration falls back to silent timed captions.
