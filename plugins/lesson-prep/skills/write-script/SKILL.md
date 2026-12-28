---
name: write-script
description: Write, check, revise or restore a detailed teaching script (Kịch bản dạy học), and record the teacher's approval. Use when a teacher asks for a teaching script, wants to change one, go back to an earlier version, or approves one.
---

Request: $ARGUMENTS

Talk to the teacher in their language. Work in the lesson's folder under `lessons/`; if several could match, ask which.

**Before writing a new script:** `lesson.md` must say `status: confirmed`. If it does not, or does not exist, do the analyze-lesson skill first.

**Write** `script-v1.md`, in the lesson's language (both languages if the lesson is bilingual):

```markdown
---
status: draft
minutes: <lesson length>
---
# <lesson title>

## Objectives
- O1: <from lesson.md>

## A1: <name> (<n> minutes)
- Objectives: O1
- Teacher says: <words they can actually say>
- Question: <one question the teacher asks>
- Answer:
- Hint:
- Teacher does:
- Students do:
- If students struggle:
- Resources:
```

Keep the field labels in English exactly as above, because a script checks them; their content is in the lesson's language. Repeat Question, Answer and Hint, in that order, for each question. For an open question, the answer is what a good response contains.

Keep the activity IDs, order, timing and objectives from `lesson.md`. If reference material (a textbook, curriculum) was provided, use it and name the source. Do not invent textbook page numbers, quotations or curriculum codes.

**Check before showing it**, and fix what fails. First run `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/check_script.py" <script file>`, which checks timing, objective links, teacher lines and answers. If a fix is the teacher's decision, such as where missing minutes go, ask. Then check yourself:
- Every objective is really taught and assessed, not only linked.
- Each activity can really be done in its time.
- Facts, worked answers and calculations are correct. Redo the calculations.
- Language and tasks suit the grade.
- In a bilingual script, both versions say the same thing.

Tell the teacher what you could not verify.

**Revise:** never edit an existing version. Copy the latest to the next number (`script-v2.md`) with `status: draft`, change only what was asked, run all the checks again, and summarise the difference.

**Restore:** copy the version the teacher names to the next number with `status: draft`, even if it was approved before, and say what changes from the latest. Never delete or renumber versions.

**Approve:** run `check_script.py` again and tell the teacher about anything it finds. Set `status: approved` only when the teacher explicitly approves that version. Silence, "looks nice" followed by a change, or your own checks passing is not approval. Then offer to make the slides.
