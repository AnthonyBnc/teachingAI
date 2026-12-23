// Lip sync from text-to-speech progress. Browser speech synthesis reports word boundaries but no
// audio, so the mouth is driven by the text: between two boundaries the reading position is
// estimated from the speaking rate, and the letter at that position picks a mouth shape. Vowels
// open the mouth (a, e, i, o, u shapes), m/b/p close it, spaces and punctuation rest it.
// Used by the Standard study cat (open/wide/round) and the Pro teacher (VRM expressions).
// When the voice is real audio (a TTS server), a level source gives its loudness: the letters
// still pick the shape, and the loudness decides how far the mouth opens.

export interface Visemes {
  aa: number;
  ih: number;
  ou: number;
  ee: number;
  oh: number;
  /** Overall mouth opening, 0..1. */
  open: number;
}

const ZERO: Visemes = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0, open: 0 };

/** Characters per second at rate 1 (about 165 words per minute). */
const CPS = 14;
/** How far the estimate may run ahead of the last reported boundary. */
const MAX_AHEAD = 28;

type Shape = keyof Omit<Visemes, "open"> | "closed" | "rest" | "mid";

function shapeOf(ch: string): Shape {
  switch (ch) {
    case "a":
      return "aa";
    case "e":
      return "ee";
    case "i":
    case "y":
      return "ih";
    case "o":
      return "oh";
    case "u":
    case "w":
      return "ou";
    case "m":
    case "b":
    case "p":
      return "closed";
    default:
      return /[a-z0-9]/.test(ch) ? "mid" : "rest";
  }
}

/** Lowercase, without diacritics (Vietnamese ă â ê ô ơ ư đ map to their base letters). */
function plainText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
}

export class LipSync {
  private text = "";
  private plain = "";
  private base = 0;
  private baseAt = 0;
  private speaking = false;
  private rate = 1;
  private cur: Visemes = { ...ZERO };
  private last = 0;
  private levelSource: (() => number | null) | null = null;

  /** Audio loudness (0..1) for each frame, or null while no audio is measured. */
  setLevelSource(fn: (() => number | null) | null) {
    this.levelSource = fn;
  }

  /** Call whenever the narration changes: the sentence being spoken, the reported character and whether it is playing. */
  update(text: string, char: number, speaking: boolean, rate: number, now = performance.now()) {
    if (text !== this.text) {
      this.text = text;
      this.plain = plainText(text);
      this.base = char;
      this.baseAt = now;
    } else if (char !== this.base) {
      this.base = char;
      this.baseAt = now;
    }
    if (speaking && !this.speaking) this.baseAt = now;
    this.speaking = speaking;
    this.rate = rate;
  }

  /** The mouth shape for this frame, smoothed. */
  sample(now = performance.now()): Visemes {
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016;
    this.last = now;
    const target: Visemes = { ...ZERO };
    if (this.speaking && this.plain) {
      const ahead = Math.min(MAX_AHEAD, ((now - this.baseAt) / 1000) * CPS * this.rate);
      const pos = Math.min(this.plain.length - 1, Math.floor(this.base + ahead));
      const shape = shapeOf(this.plain[pos] ?? " ");
      // A little variation so repeated letters don't look mechanical.
      const wobble = 0.85 + 0.15 * Math.sin(now / 47 + pos);
      if (shape === "aa" || shape === "ee" || shape === "ih" || shape === "oh" || shape === "ou") {
        target[shape] = (shape === "aa" ? 0.95 : shape === "ih" ? 0.6 : 0.8) * wobble;
      } else if (shape === "mid") {
        // Consonants keep a slightly open mouth, carrying the previous vowel.
        const prev = this.plain.slice(Math.max(0, pos - 3), pos).split("").reverse().map(shapeOf).find((s) => s !== "mid" && s !== "rest" && s !== "closed");
        if (prev) target[prev] = 0.3 * wobble;
        else target.aa = 0.2 * wobble;
      }
      // "closed" and "rest" leave the mouth shut.
      const level = this.levelSource?.();
      if (level != null) {
        // Real audio: silence closes the mouth, louder sound opens it wider.
        const gain = level < 0.04 ? 0 : 0.35 + 0.75 * Math.min(1, level);
        target.aa *= gain;
        target.ih *= gain;
        target.ou *= gain;
        target.ee *= gain;
        target.oh *= gain;
        if (gain > 0 && Math.max(target.aa, target.ih, target.ou, target.ee, target.oh) < 0.15) target.aa = 0.25 * gain;
      }
    }
    const k = Math.min(1, dt * 22);
    const c = this.cur;
    c.aa += (target.aa - c.aa) * k;
    c.ih += (target.ih - c.ih) * k;
    c.ou += (target.ou - c.ou) * k;
    c.ee += (target.ee - c.ee) * k;
    c.oh += (target.oh - c.oh) * k;
    c.open = Math.min(1, Math.max(c.aa, c.ih * 0.8, c.ou * 0.7, c.ee * 0.75, c.oh * 0.85));
    return c;
  }
}
