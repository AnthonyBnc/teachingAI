# Lesson Prep

A Claude Code plugin that turns a teacher's Kế hoạch bài dạy (PDF, DOCX, TXT, MD or pasted text) into a Kịch bản dạy học and a simple PowerPoint. The teacher confirms or approves each step before the next one starts.

1. `/lesson-prep:analyze-lesson path/to/plan.docx` extracts objectives, activities and timing, and lists what is missing.
2. `/lesson-prep:write-script` writes the script. Every revision is a new version.
3. `/lesson-prep:make-slides` builds a PPTX from the approved script, with speaker notes.

Starting from something else:

- `/lesson-prep:import-script path/to/script.docx` takes a script you already wrote, keeps your wording, and lists every line that changed or is missing.
- `/lesson-prep:annotate-slides path/to/slides.pptx` writes what to say and ask on each slide, as speaker notes in a copy.

Ask in chat for a number of slides, a change to one activity, or an earlier version of the script.

Files go to `lessons/<lesson>/` in the folder where you started Claude.

Needs Python 3.9 or later: `pip install python-docx python-pptx`

Try it: `claude --plugin-dir path/to/lesson-prep`

Lesson plans are sent to Claude. Remove student names and other personal data first.
