---
name: make-slides
description: Build a PowerPoint (PPTX) from an approved teaching script. Use when a teacher asks for slides, a PowerPoint or bài trình chiếu for a lesson prepared with this plugin.
---

Request: $ARGUMENTS

Talk to the teacher in their language. Work in the lesson's folder under `lessons/`; if several could match, ask which.

1. Use the newest `script-vN.md`. If it is not `status: approved`, ask the teacher to review it; never change the status yourself to get past the check. Use an older approved version only if the teacher asks for it.
2. Write `slides-vN.json` beside it, with the same N, using only content from that script:

```json
{
  "title": "Lesson title",
  "subtitle": "Subject, grade",
  "slides": [
    {"activity": "A1", "title": "...", "bullets": ["..."], "notes": "What the teacher says"}
  ]
}
```

Slides are what students see: questions, tasks, key facts. Put teacher dialogue, answers and timing in `notes`. If the teacher asks for a number of slides, make exactly that many, not counting the cover. Every activity needs at least one slide, so if they ask for fewer than that, say so and ask. Limits: title 70 characters, 5 bullets, 120 characters a bullet; split a slide rather than cram it.

3. Run `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/build_slides.py" script-vN.md slides-vN.json slides-vN.pptx` in the lesson folder. If python-pptx is missing, ask the teacher before installing it. Fix what an error names. The script never overwrites a file, since the teacher may have edited it: for a rebuild, use a new name such as `slides-vN-b.pptx`.
4. Check the slide count it prints against what the teacher asked for. Give the teacher the file path and ask them to review it in PowerPoint. Say that it has no images or video. Content changes go into a new script version first, so script and slides stay in step.
