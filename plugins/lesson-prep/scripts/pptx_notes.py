"""Read a PowerPoint's text and notes, or write notes into a copy.

Usage: pptx_notes.py read IN.pptx
       pptx_notes.py write IN.pptx NOTES.json OUT.pptx    (NOTES.json: {"1": "notes for slide 1"})
"""
import json
import sys
from pathlib import Path

from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE


def texts(shapes):
    for shape in shapes:
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from texts(shape.shapes)
        elif getattr(shape, "has_table", False) and shape.has_table:
            for row in shape.table.rows:
                yield " | ".join(cell.text for cell in row.cells)
        elif shape.has_text_frame:
            if shape.text_frame.text.strip():
                yield shape.text_frame.text
        else:
            yield f"[not readable: {shape.name}]"


def read(path):
    for n, slide in enumerate(Presentation(path).slides, 1):
        print(f"## Slide {n}", *texts(slide.shapes), sep="\n")
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            print("Existing notes:", slide.notes_slide.notes_text_frame.text)


def write(path, notes_path, out):
    prs = Presentation(path)
    slides = {str(n): slide for n, slide in enumerate(prs.slides, 1)}
    notes = json.loads(Path(notes_path).read_text(encoding="utf-8"))
    if unknown := notes.keys() - slides.keys():
        sys.exit(f"No such slides: {sorted(unknown)}. The file has {len(slides)}.")
    for n, text in notes.items():
        frame = slides[n].notes_slide.notes_text_frame
        if frame is None:
            sys.exit(f"Slide {n}'s notes page has no text box. Restore it in PowerPoint first.")
        frame.text = text
    with open(out, "xb") as f:  # x: never overwrite the teacher's file
        prs.save(f)
    print(f"Wrote {out}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    {"read": read, "write": write}[sys.argv[1]](*sys.argv[2:])
