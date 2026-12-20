// PDF text extraction and rendering with pdf.js (runs in the browser).
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { TextbookPage } from "@/lib/types";

type PdfJs = typeof import("pdfjs-dist");
let pdfjsPromise: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return mod;
    });
  }
  return pdfjsPromise;
}

const docCache = new Map<string, Promise<PDFDocumentProxy>>();

export async function openPdf(url: string): Promise<PDFDocumentProxy> {
  let p = docCache.get(url);
  if (!p) {
    p = loadPdfJs().then((pdfjs) => pdfjs.getDocument({ url, standardFontDataUrl: "/pdfjs/standard_fonts/" }).promise);
    docCache.set(url, p);
  }
  return p;
}

function guessHeading(lines: string[]): string {
  for (const line of lines.slice(0, 4)) {
    const t = line.trim();
    if (t.length > 3 && t.length < 80 && !/[.:,;]$/.test(t) && !/^page \d+$/i.test(t)) return t;
  }
  return "";
}

export async function extractPdfPages(url: string, onProgress?: (done: number, total: number) => void): Promise<TextbookPage[]> {
  const doc = await openPdf(url);
  const pages: TextbookPage[] = [];
  // Lines that repeat on most pages (running headers/footers) are dropped before indexing.
  const raw: string[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let line = "";
    const lines: string[] = [];
    for (const item of content.items) {
      if (!("str" in item)) continue;
      line += item.str;
      if (item.hasEOL) {
        lines.push(line.trim());
        line = "";
      } else if (item.str && !item.str.endsWith(" ")) {
        line += " ";
      }
    }
    if (line.trim()) lines.push(line.trim());
    raw.push(lines.filter(Boolean));
    onProgress?.(i, doc.numPages);
  }
  const lineFreq = new Map<string, number>();
  for (const lines of raw) for (const l of new Set(lines.map((x) => x.replace(/\d+/g, "#")))) lineFreq.set(l, (lineFreq.get(l) ?? 0) + 1);
  const repeated = (l: string) => raw.length > 2 && (lineFreq.get(l.replace(/\d+/g, "#")) ?? 0) >= Math.ceil(raw.length * 0.6);

  raw.forEach((lines, idx) => {
    const kept = lines.filter((l) => !repeated(l));
    // Re-join wrapped lines into flowing text; keep a break after heading-like lines.
    const heading = guessHeading(kept);
    const body = kept
      .map((l) => (l === heading ? `${l}\n` : l))
      .join(" ")
      .replace(/(\w)- (\w)/g, "$1$2")
      .replace(/ +([:;,.!?])/g, "$1") // "RuBisCO :" (bold run + punctuation) -> "RuBisCO:"
      .replace(/[ \t]+/g, " ")
      .trim();
    pages.push({ page: idx + 1, heading, text: body });
  });
  return pages;
}
