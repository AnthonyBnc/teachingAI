// Minimal PPTX text extractor. A .pptx file is a zip of OOXML documents; we read the
// slide order from presentation.xml, then pull the title, body paragraphs and speaker
// notes of each slide. Visual layout and images are not reproduced: the viewer renders
// extracted text with its own slide template. A production system would swap this for
// a server-side converter (e.g. LibreOffice -> images) behind the same interface.
import JSZip from "jszip";
import type { Slide } from "@/lib/types";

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

    slides.push({ index: slides.length, title: title || `Slide ${i + 1}`, bullets, notes, isTitleSlide: isTitleSlide || i === 0 });
    onProgress?.(i + 1, slidePaths.length);
  }
  if (!slides.length) throw new Error("No slides with text were found in this presentation.");
  return slides;
}
