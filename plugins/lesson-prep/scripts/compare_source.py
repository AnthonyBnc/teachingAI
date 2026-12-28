"""List sentences of a teacher's original that a script changed or lost. Usage: compare_source.py SOURCE.txt SCRIPT.md"""
import re
import sys
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path


def sentences(text):
    text = unicodedata.normalize("NFC", text)  # Word files may store Vietnamese accents as separate characters
    for piece in re.split(r"\n| \| |(?<=[.!?…])[\"”’]?\s+", text):
        piece = re.sub(r"^[\s\-*#•>]+", "", piece)
        piece = re.sub(r"^(GV|HS|Giáo viên|Học sinh)\s*:\s*", "", piece, flags=re.I)
        piece = " ".join(re.sub(r"[\"“”*]", "", piece).split())
        if re.search(r"\w", piece):
            yield piece


def compare(source, script):
    kept = list(sentences(script))
    everything = " ".join(kept).casefold()
    for s in sentences(source):
        core = s.casefold().rstrip(" .:;,")
        if re.search(rf"(?<!\w){re.escape(core)}(?!\w)", everything):
            continue
        # shortcut: compares every pair, fine for one lesson; index the script if sources reach book length
        score, best = max(((SequenceMatcher(None, s, k).ratio(), k) for k in kept), default=(0, ""))
        yield (s, best) if score >= 0.6 else (s, None)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    source, script = (Path(p).read_text(encoding="utf-8-sig") for p in sys.argv[1:])
    if not any(sentences(source)):
        sys.exit("The source file has no text.")
    differences = list(compare(source, script))
    for original, now in differences:
        print(f"CHANGED: {original}\n     TO: {now}" if now else f"MISSING: {original}")
    print(f"{len(differences)} of {sum(1 for _ in sentences(source))} original sentences changed or missing.")
