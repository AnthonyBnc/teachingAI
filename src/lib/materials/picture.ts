// A slide's picture as Gemini gets it: small, as a JPEG, read once per address. Browser only.

export interface PictureData {
  mime: "image/jpeg";
  /** base64 */
  data: string;
}

const seen = new Map<string, Promise<PictureData>>();
const base64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);

/** Draws (part of) a picture on white, at most `max` pixels on its longer side. */
export function shrink(img: ImageBitmap, max: number, crop = { x: 0, y: 0, w: img.width, h: img.height }): HTMLCanvasElement {
  const k = Math.min(1, max / Math.max(crop.w, crop.h));
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(crop.w * k));
  cv.height = Math.max(1, Math.round(crop.h * k));
  const c = cv.getContext("2d")!;
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, cv.width, cv.height);
  c.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, cv.width, cv.height);
  return cv;
}

export function pictureData(url: string, max = 768): Promise<PictureData> {
  const key = `${max}|${url}`;
  let p = seen.get(key);
  if (!p) {
    p = (async () => {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`picture: HTTP ${r.status}`);
      const img = await createImageBitmap(await r.blob());
      const data = base64(shrink(img, max).toDataURL("image/jpeg", max > 600 ? 0.8 : 0.65));
      img.close();
      return { mime: "image/jpeg", data };
    })();
    seen.set(key, p);
    p.catch(() => seen.delete(key));
  }
  return p;
}
