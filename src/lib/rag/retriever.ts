// Local lexical retrieval over the textbook (BM25). This is a real retrieval step over the
// text extracted from the uploaded PDF, not a lookup table, so every passage it returns
// genuinely exists on the page it cites. It is deliberately simple: swap `KeywordRetriever`
// for an embedding + vector-database implementation of `Retriever` in production.
import type { TextbookPage } from "@/lib/types";
import { splitSentences } from "@/lib/utils";

export interface Passage {
  id: string;
  page: number;
  heading: string;
  text: string;
  sentences: string[];
}

export interface RetrievedPassage extends Passage {
  score: number;
  matchedTerms: string[];
}

export interface ScoredSentence {
  sentence: string;
  page: number;
  heading: string;
  score: number;
  /** One entry per matched query concept. */
  matched: string[];
  /** Highest IDF among matched concepts: high means a rare, distinctive word matched. */
  rarity: number;
}

export interface SentenceQuery {
  k?: number;
  exclude?: Set<string>;
  /** Restrict to these pages. */
  pages?: number[];
  /** Consider every passage instead of only the top search hits. */
  all?: boolean;
  filter?: (s: string) => boolean;
}

export interface Retriever {
  readonly passageCount: number;
  search(query: string, k?: number): RetrievedPassage[];
  bestSentences(query: string, opts?: SentenceQuery): ScoredSentence[];
  /** The sentence that follows `sentence` on the same page, if any. */
  nextSentence(page: number, sentence: string): string | undefined;
}

const STOP = new Set(
  "a an and are as at be been but by can could did do does doing for from had has have how i if in into is it its it's just me more most my no not of on or our out over so some such than that the their them then there these they this those through to too up us very was we were what when where which while who why will with would you your about also any because before between both each few only other own same should after again all am being below down during further here once under until off above against let lets let's please explain tell mean means okay ok yes".split(
    " ",
  ),
);

// Vietnamese function words (kept with their diacritics: "lá" (leaf) is not "là" (is)).
const STOP_VI = new Set(
  "là của và các những có được trong cho một này đó kia với không thì mà để khi từ ra vào như về theo bị đã sẽ đang rất nào gì sao thế ạ ơi nhé nhỉ vậy hãy em anh chị bạn tôi mình cô thầy ai đâu bao nhiêu nhưng hay hoặc cũng lại nên vì nếu cái con chiếc người ta chúng làm tại giải thích hỏi biết muốn cần phải còn đây đấy ấy thôi nữa hơn nhất lắm đều chỉ mỗi".split(
    " ",
  ),
);

/** Whether a token is plain ASCII (English or a formula), which gets English stemming. */
const ascii = (t: string) => /^[a-z0-9'\-+]+$/.test(t);

// Small synonym map so that formulas and everyday words meet their textbook counterparts.
const EXPAND: Record<string, string[]> = {
  o2: ["oxygen"],
  oxygen: ["o2"],
  co2: ["carbon", "dioxid"],
  oxi: ["oxygen"],
  oxy: ["oxygen"],
  "ôxi": ["oxygen"],
  cacbonic: ["carbon", "dioxid"],
  "đường": ["glucos"],
  sugar: ["glucos"],
  glucos: ["sugar"],
  leaf: ["leav"],
  leav: ["leaf"],
  green: ["chlorophyl"],
  colour: ["color"],
  color: ["colour"],
  energi: ["atp"],
  dark: ["calvin", "light-independ"],
};

export function stem(word: string): string {
  let w = word.toLowerCase().replace(/'s$/, "");
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "i";
  if (w.endsWith("sses")) return w.slice(0, -2);
  if (w.endsWith("s") && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
  if (w.endsWith("e") && w.length > 4) w = w.slice(0, -1);
  if (w.endsWith("y") && w.length > 3) w = w.slice(0, -1) + "i";
  return w;
}

export function tokenize(text: string, expand = false): string[] {
  const raw = text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u2019']/g, "'")
    .split(/[^\p{L}\p{N}'\-+]+/u)
    .map((t) => t.replace(/^[-'+]+|[-'+]+$/g, ""))
    .map((t) => t.replace(/^\d+(?=[a-z])/, "")) // 6co2 -> co2
    .filter((t) => t.length > 1 && !STOP.has(t) && !STOP_VI.has(t) && !/^\d+$/.test(t));
  const out: string[] = [];
  for (const t of raw) {
    const s = ascii(t) ? stem(t) : t;
    out.push(s);
    if (t.includes("-")) out.push(...t.split("-").filter((p) => p.length > 2 && !STOP.has(p)).map(stem));
    if (expand && EXPAND[s]) out.push(...EXPAND[s]);
  }
  return out;
}

/**
 * Query terms grouped by concept: each word with its synonyms. A sentence that contains a word
 * and its synonym ("leaves ... leaf") matches one concept, not two.
 */
export function queryConcepts(query: string): string[][] {
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const t of tokenize(query)) {
    if (seen.has(t)) continue;
    seen.add(t);
    groups.push([t, ...(EXPAND[t] ?? [])]);
  }
  return groups;
}

export function buildPassages(pages: TextbookPage[]): Passage[] {
  const passages: Passage[] = [];
  for (const p of pages) {
    const [first, ...rest] = p.text.split("\n");
    const body = (rest.length ? rest.join(" ") : first).trim();
    const sentences = splitSentences(body).filter((s) => s.split(" ").length >= 4);
    // Skip cover pages, contents pages and other pages without real prose.
    if (sentences.filter((s) => s.split(" ").length >= 8).length < 3) continue;
    // Sliding windows of three sentences with one sentence of overlap.
    for (let i = 0; i < sentences.length; i += 2) {
      const win = sentences.slice(i, i + 3);
      if (!win.length) continue;
      passages.push({ id: `p${p.page}-${i}`, page: p.page, heading: p.heading, text: win.join(" "), sentences: win });
      if (i + 3 >= sentences.length) break;
    }
  }
  return passages;
}

export class KeywordRetriever implements Retriever {
  private docs: { passage: Passage; tf: Map<string, number>; len: number }[];
  private df = new Map<string, number>();
  private avgLen: number;
  private readonly k1 = 1.4;
  private readonly b = 0.7;

  constructor(pages: TextbookPage[]) {
    const passages = buildPassages(pages);
    this.docs = passages.map((passage) => {
      const toks = tokenize(`${passage.heading} ${passage.text}`);
      const tf = new Map<string, number>();
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      return { passage, tf, len: toks.length };
    });
    this.avgLen = this.docs.reduce((a, d) => a + d.len, 0) / Math.max(1, this.docs.length);
  }

  nextSentence(page: number, sentence: string): string | undefined {
    for (const d of this.docs) {
      if (d.passage.page !== page) continue;
      const i = d.passage.sentences.indexOf(sentence);
      if (i >= 0 && i < d.passage.sentences.length - 1) return d.passage.sentences[i + 1];
    }
    return undefined;
  }

  get passageCount() {
    return this.docs.length;
  }

  idf(term: string): number {
    const n = this.docs.length;
    const df = this.df.get(term) ?? 0;
    return Math.log(1 + (n - df + 0.5) / (df + 0.5));
  }

  search(query: string, k = 4): RetrievedPassage[] {
    const groups = queryConcepts(query);
    if (!groups.length) return [];
    const results: RetrievedPassage[] = [];
    for (const d of this.docs) {
      let score = 0;
      const matched: string[] = [];
      for (const group of groups) {
        let best = 0;
        for (const t of group) {
          const f = d.tf.get(t);
          if (!f) continue;
          best = Math.max(best, this.idf(t) * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avgLen))));
        }
        if (best > 0) {
          matched.push(group[0]);
          score += best;
        }
      }
      if (score > 0) results.push({ ...d.passage, score, matchedTerms: matched });
    }
    return results.sort((a, b) => b.score - a.score).slice(0, k);
  }

  /** Scores individual sentences inside the best passages; used to select what to cite. */
  bestSentences(query: string, opts: SentenceQuery = {}): ScoredSentence[] {
    const groups = queryConcepts(query);
    if (!groups.length) return [];
    const seen = new Set<string>();
    const out: ScoredSentence[] = [];
    const pool = opts.pages
      ? this.docs.map((d) => d.passage).filter((p) => opts.pages!.includes(p.page))
      : opts.all
        ? this.docs.map((d) => d.passage)
        : this.search(query, 6);
    for (const p of pool) {
      for (const s of p.sentences) {
        if (seen.has(s) || opts.exclude?.has(s) || (opts.filter && !opts.filter(s))) continue;
        seen.add(s);
        const toks = new Set(tokenize(s));
        const matched: string[] = [];
        let sum = 0;
        let rarity = 0;
        for (const group of groups) {
          const hits = group.filter((t) => toks.has(t));
          if (!hits.length) continue;
          const w = Math.max(...hits.map((t) => this.idf(t)));
          matched.push(group[0]);
          sum += w;
          rarity = Math.max(rarity, w);
        }
        if (!matched.length) continue;
        const score = sum / Math.sqrt(Math.max(6, toks.size));
        out.push({ sentence: s, page: p.page, heading: p.heading, score, matched, rarity });
      }
    }
    return out.sort((a, b) => b.score - a.score).slice(0, opts.k ?? 3);
  }
}

/** Minimum evidence before the instructor is allowed to cite the textbook. */
/** IDF above which a single matched word is distinctive enough (it appears in only one or two passages). */
const RARE_IDF = 3;

export function isSupported(
  s: { score: number; matched: string[]; rarity?: number } | undefined,
  minTerms = 2,
  minScore = 0.9,
  allowRare = false,
): boolean {
  if (!s || s.score < minScore) return false;
  return s.matched.length >= minTerms || (allowRare && s.matched.length >= 1 && (s.rarity ?? 0) >= RARE_IDF);
}
