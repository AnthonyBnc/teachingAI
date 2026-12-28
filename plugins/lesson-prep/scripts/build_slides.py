"""Build a PPTX from an approved script. Usage: build_slides.py SCRIPT.md SLIDES.json OUT.pptx"""
import json
import re
import sys
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.util import Inches, Pt

NAVY = RGBColor(0x17, 0x32, 0x4D)


def check(script, deck):
    front = re.match(r"---\n(.*?)\n---\n", script, re.S)
    if not front or not re.search(r"^status: *approved *$", front[1], re.M):
        sys.exit("Script is not approved by the teacher.")
    activities = set(re.findall(r"^## (A\d+)\b", script, re.M))
    used = {s["activity"] for s in deck["slides"]}
    if not activities or activities != used:
        sys.exit(f"Activities differ. Script: {sorted(activities)}. Slides: {sorted(used)}.")
    for n, s in enumerate(deck["slides"], 1):
        if len(s["title"]) > 70 or len(s["bullets"]) > 5 or any(len(b) > 120 for b in s["bullets"]):
            sys.exit(f"Slide {n} is too full: max title 70 characters, 5 bullets, 120 characters each.")


def place(shape, left, top, width, height):
    shape.left, shape.top, shape.width, shape.height = map(Inches, (left, top, width, height))


def fill(shape, paragraphs, size, bold=False):
    shape.text_frame.text = "\n".join(paragraphs)
    for p in shape.text_frame.paragraphs:
        p.font.size, p.font.bold, p.font.color.rgb = Pt(size), bold, NAVY
        p.font.name = "Arial"  # has every Vietnamese letter
        p.space_after = Pt(8)


def build(deck, out):
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    cover = prs.slides.add_slide(prs.slide_layouts[0])
    place(cover.shapes.title, 0.8, 2, 11.7, 1.8)
    place(cover.placeholders[1], 0.8, 4, 11.7, 1.2)
    fill(cover.shapes.title, [deck["title"]], 40, bold=True)
    fill(cover.placeholders[1], [deck.get("subtitle", "")], 24)
    for s in deck["slides"]:
        slide = prs.slides.add_slide(prs.slide_layouts[1])
        place(slide.shapes.title, 0.8, 0.4, 11.7, 1.3)
        place(slide.placeholders[1], 0.8, 1.9, 11.7, 5)
        fill(slide.shapes.title, [s["title"]], 32, bold=True)
        fill(slide.placeholders[1], s["bullets"], 24)
        slide.notes_slide.notes_text_frame.text = s.get("notes", "")
    with open(out, "xb") as f:  # x: never overwrite slides the teacher may have edited
        prs.save(f)


if __name__ == "__main__":
    script_path, deck_path, out_path = sys.argv[1:]
    deck = json.loads(Path(deck_path).read_text(encoding="utf-8"))
    check(Path(script_path).read_text(encoding="utf-8"), deck)
    build(deck, out_path)
    print(f"Wrote {out_path}: {len(deck['slides'])} slides plus the cover")
