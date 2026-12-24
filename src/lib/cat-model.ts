// Downloading the study cat's 3D model (public/models/cat.glb, source in models-src/cat.blend).
// Fetched once per window and kept in memory; the download can start as soon as the Standard plan
// is chosen. No three.js import here, so starting the download costs nothing.
export const CAT_MODEL_URL = "/models/cat.glb";

let download: Promise<ArrayBuffer> | null = null;

/** The model's bytes (downloaded once; a failed download is retried on the next call). */
export function fetchCatModel(): Promise<ArrayBuffer> {
  download ??= fetch(CAT_MODEL_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    })
    .catch((e) => {
      download = null;
      throw e;
    });
  return download;
}

/** Starts the download in the background, if it hasn't started. */
export function prefetchCatModel() {
  fetchCatModel().catch(() => {});
}
