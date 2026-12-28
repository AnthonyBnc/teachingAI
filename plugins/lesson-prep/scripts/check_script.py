"""Check a script's timing, objectives, teacher lines and answers. Usage: check_script.py SCRIPT.md"""
import re
import sys
from pathlib import Path


def problems(text):
    found = []
    total = re.search(r"^minutes: *(\d+) *$", text, re.M)
    objectives = set(re.findall(r"^- (O\d+):", text, re.M))
    if not total:
        found.append("The header has no 'minutes: <lesson length>'.")
    if not objectives:
        found.append("No objectives ('- O1: ...') are listed.")
    parts = re.split(r"^## (?=A\d+\b)", text, flags=re.M)[1:]
    if not parts:
        found.append("No activities ('## A1: ...') found.")
    minutes, covered = 0, set()
    for part in parts:
        heading, _, body = part.partition("\n")
        name = heading.split(":")[0].strip()
        time = re.search(r"\((\d+) *(?:minutes?|phút)\)", heading)
        if time:
            minutes += int(time[1])
        else:
            found.append(f"{name}: no minutes in the heading.")
        # A field runs from its "- Label:" to the next unindented one.
        fields = re.findall(r"^- ([A-Z][^:\n]*):(.*?)(?=^- [A-Z][^:\n]*:|^#|\Z)", body, re.M | re.S)
        filled = [(label, value.strip(" \t\r\n-")) for label, value in fields]
        linked = {o for label, value in filled if label == "Objectives" for o in re.findall(r"O\d+", value)}
        covered |= linked
        if not linked:
            found.append(f"{name}: not linked to an objective.")
        for unknown in sorted(linked - objectives):
            found.append(f"{name}: {unknown} is not a listed objective.")
        if not any(label == "Teacher says" and value for label, value in filled):
            found.append(f"{name}: the teacher's lines are missing.")
        for i, (label, value) in enumerate(filled):
            if label == "Question":
                following = filled[i + 1] if i + 1 < len(filled) else ("", "")
                if not value:
                    found.append(f"{name}: a question is empty.")
                if following[0] != "Answer" or not following[1]:
                    found.append(f"{name}: no answer for the question '{value[:60]}'.")
    for missing in sorted(objectives - covered):
        found.append(f"{missing} is not covered by any activity.")
    if total and minutes != int(total[1]):
        found.append(f"Activities add up to {minutes} minutes, but the lesson is {total[1]}.")
    return found


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    result = problems(Path(sys.argv[1]).read_text(encoding="utf-8"))
    print("\n".join(result) or "No problems found.")
    sys.exit(bool(result))
