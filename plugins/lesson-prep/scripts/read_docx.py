"""Print a DOCX as text, keeping tables in document order. Usage: read_docx.py FILE"""
import sys

from docx import Document
from docx.table import Table


def lines(container):
    for block in container.iter_inner_content():
        if not isinstance(block, Table):
            if block.text.strip():
                yield block.text
            continue
        seen = set()  # merged cells are returned once per grid position
        for row in block.rows:
            cells = []
            for cell in row.cells:
                if cell._tc not in seen:
                    seen.add(cell._tc)
                    cells.append("\n".join(lines(cell)))
            yield " | ".join(cells)


def main(path):
    sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to a non-Vietnamese code page
    doc = Document(path)
    print("\n".join(lines(doc)))
    for label, tag in (("equation", "m:oMath"), ("image", "w:drawing"), ("text box", "w:txbxContent")):
        ns, name = tag.split(":")
        uri = {
            "m": "http://schemas.openxmlformats.org/officeDocument/2006/math",
            "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
        }[ns]
        count = sum(1 for _ in doc.element.body.iter(f"{{{uri}}}{name}"))
        if count:
            print(f"WARNING: {count} {label}(s) not extracted", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1])
