// Minimal PPTX text extractor. A .pptx file is a zip of OOXML documents; we read the
// slide order from presentation.xml, then pull the title, body paragraphs and speaker
// notes of each slide, and its main picture. The layout is not reproduced: the viewer renders
// what was extracted with its own slide template. A production system would swap this for
// a server-side converter (e.g. LibreOffice -> images) behind the same interface.
import JSZip from "jszip";
import type { Slide } from "@/lib/types";
import { shrink } from "./picture";

const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function parseXml(xml: string): Document {
  return new DOMParser().parseFromString(xml, "application/xml");
}

function paragraphsOf(el: Element): string[] {
  const out: string[] = [];
  for (const p of Array.from(el.getElementsByTagNameNS(A_NS, "p"))) {
    const text = Array.from(p.getElementsByTagNameNS(A_NS, "t"))
      .map((t) => t.textContent ?? "")
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (text) out.push(text);
  }
  return out;
}

function placeholderType(sp: Element): string | null {
  const ph = sp.getElementsByTagNameNS(P_NS, "ph")[0];
  if (!ph) return null;
  return ph.getAttribute("type") ?? "body";
}

function resolvePath(base: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/");
  parts.pop();
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

async function relsFor(zip: JSZip, partPath: string): Promise<Map<string, { target: string; type: string }>> {
  const dir = partPath.split("/").slice(0, -1).join("/");
  const name = partPath.split("/").pop();
  const relFile = zip.file(`${dir}/_rels/${name}.rels`);
  const map = new Map<string, { target: string; type: string }>();
  if (!relFile) return map;
  const doc = parseXml(await relFile.async("string"));
  for (const rel of Array.from(doc.getElementsByTagName("Relationship"))) {
    map.set(rel.getAttribute("Id") ?? "", {
      target: resolvePath(partPath, rel.getAttribute("Target") ?? ""),
      type: rel.getAttribute("Type") ?? "",
    });
  }
  return map;
}

interface Pic {
  path: string;
  alt: string;
  /** Share of the slide it covers (1 = all of it). */
  area: number;
  /** Cropped away on each side, as shares of the picture. */
  crop: { l: number; t: number; r: number; b: number };
}

/** The pictures placed on a slide, with their size inside any groups. */
function picturesOf(doc: Document, rels: Map<string, { target: string; type: string }>, size: { w: number; h: number }): Pic[] {
  const num = (el: Element | undefined, name: string) => Number(el?.getAttribute(name)) || 0;
  return Array.from(doc.getElementsByTagNameNS(P_NS, "pic")).flatMap((el) => {
    const blip = el.getElementsByTagNameNS(A_NS, "blip")[0];
    const path = rels.get(blip?.getAttributeNS(R_NS, "embed") ?? "")?.target ?? "";
    if (!/\.(png|jpe?g|gif|webp|bmp)$/i.test(path)) return [];
    const ext = el.getElementsByTagNameNS(A_NS, "xfrm")[0]?.getElementsByTagNameNS(A_NS, "ext")[0];
    let w = num(ext, "cx");
    let h = num(ext, "cy");
    for (let g = el.parentElement; g; g = g.parentElement) {
      if (g.localName !== "grpSp") continue;
      const x = Array.from(g.children).find((c) => c.localName === "grpSpPr")?.getElementsByTagNameNS(A_NS, "xfrm")[0];
      const [outer, inner] = ["ext", "chExt"].map((n) => x?.getElementsByTagNameNS(A_NS, n)[0]);
      w *= num(outer, "cx") / (num(inner, "cx") || 1) || 1;
      h *= num(outer, "cy") / (num(inner, "cy") || 1) || 1;
    }
    const src = el.getElementsByTagNameNS(A_NS, "srcRect")[0];
    const side = (n: string) => Math.min(0.95, Math.max(0, num(src, n) / 100_000));
    // A picture without a size of its own sits in the layout's placeholder: a normal, visible one.
    return [{ path, alt: el.getElementsByTagNameNS(P_NS, "cNvPr")[0]?.getAttribute("descr") ?? "", area: w && h ? (w * h) / (size.w * size.h) : 0.25, crop: { l: side("l"), t: side("t"), r: side("r"), b: side("b") } }];
  });
}

/** The picture a slide is about: not a logo or a background, nor one repeated through the deck. */
export function mainPicture(pics: Pic[], hasText: boolean, uses: Map<string, number>, slides: number): Pic | undefined {
  return pics.filter((p) => p.area >= 0.05 && !(hasText && p.area > 0.9) && !((uses.get(p.path) ?? 0) > 2 && uses.get(p.path)! > slides / 3)).sort((a, b) => b.area - a.area)[0];
}

/** The picture as the slide showed it (cropped), at an address this page can use. */
async function openPicture(zip: JSZip, pic: Pic): Promise<string | null> {
  try {
    const file = zip.file(pic.path);
    if (!file) return null;
    const img = await createImageBitmap(await file.async("blob"));
    const { l, t, r, b } = pic.crop;
    const crop = { x: img.width * l, y: img.height * t, w: img.width * Math.max(0.02, 1 - l - r), h: img.height * Math.max(0.02, 1 - t - b) };
    const cv = shrink(img, 1400, crop);
    img.close();
    const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, "image/jpeg", 0.88));
    return blob && URL.createObjectURL(blob);
  } catch {
    return null; // a format the browser can't read
  }
}

/** Frees the pictures of a deck that is no longer used. */
export function closePictures(slides: Slide[]) {
  for (const s of slides) if (s.visual?.image?.startsWith("blob:")) URL.revokeObjectURL(s.visual.image);
}

export async function parsePptx(data: ArrayBuffer, onProgress?: (done: number, total: number) => void): Promise<Slide[]> {
  const zip = await JSZip.loadAsync(data);
  const presPath = "ppt/presentation.xml";
  const presFile = zip.file(presPath);
  if (!presFile) throw new Error("This file does not look like a PowerPoint presentation (missing ppt/presentation.xml).");

  const pres = parseXml(await presFile.async("string"));
  const rels = await relsFor(zip, presPath);
  const slidePaths = Array.from(pres.getElementsByTagNameNS(P_NS, "sldId"))
    .map((el) => rels.get(el.getAttributeNS(R_NS, "id") ?? el.getAttribute("r:id") ?? "")?.target)
    .filter((p): p is string => Boolean(p));

  const sz = pres.getElementsByTagNameNS(P_NS, "sldSz")[0];
  const size = { w: Number(sz?.getAttribute("cx")) || 12_192_000, h: Number(sz?.getAttribute("cy")) || 6_858_000 };
  const pics: Pic[][] = [];
  const slides: Slide[] = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const path = slidePaths[i];
    const file = zip.file(path);
    if (!file) continue;
    const doc = parseXml(await file.async("string"));
    let title = "";
    let isTitleSlide = false;
    const bullets: string[] = [];
    for (const sp of Array.from(doc.getElementsByTagNameNS(P_NS, "sp"))) {
      const type = placeholderType(sp);
      const paras = paragraphsOf(sp);
      if (!paras.length) continue;
      if (type === "title" || type === "ctrTitle") {
        title = paras.join(" ");
        if (type === "ctrTitle") isTitleSlide = true;
      } else if (type === "subTitle") {
        isTitleSlide = true;
        bullets.push(...paras);
      } else {
        bullets.push(...paras);
      }
    }
    if (!title && bullets.length) title = bullets.shift() ?? "";

    // Speaker notes live in a separate part linked from the slide's relationships.
    let notes = "";
    const slideRels = await relsFor(zip, path);
    for (const rel of slideRels.values()) {
      if (rel.type.endsWith("/notesSlide")) {
        const nf = zip.file(rel.target);
        if (nf) {
          const nd = parseXml(await nf.async("string"));
          for (const sp of Array.from(nd.getElementsByTagNameNS(P_NS, "sp"))) {
            if (placeholderType(sp) === "body") notes = paragraphsOf(sp).join(" ");
          }
        }
      }
    }

    pics.push(picturesOf(doc, slideRels, size));
    slides.push({ index: slides.length, title: title || `Slide ${i + 1}`, bullets, notes, isTitleSlide: isTitleSlide || i === 0 });
    onProgress?.(i + 1, slidePaths.length);
  }
  const uses = new Map<string, number>();
  for (const list of pics) for (const path of new Set(list.map((p) => p.path))) uses.set(path, (uses.get(path) ?? 0) + 1);
  for (const [i, s] of slides.entries()) {
    const pic = mainPicture(pics[i], s.bullets.length > 0, uses, slides.length);
    const image = pic && (await openPicture(zip, pic));
    if (image) s.visual = { image, ...(pic.alt ? { query: pic.alt.slice(0, 200) } : {}) };
  }
  if (!slides.length) throw new Error("No slides with text were found in this presentation.");
  return slides;
}
