// Copies the pdf.js worker into /public so the browser can load it without bundler tricks.
import { copyFileSync, cpSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
try {
  const src = require.resolve("pdfjs-dist/build/pdf.worker.min.mjs");
  const dest = path.join(process.cwd(), "public", "pdf.worker.min.mjs");
  if (!existsSync(path.dirname(dest))) mkdirSync(path.dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  // Standard font data lets pdf.js render PDFs that use non-embedded base-14 fonts.
  const fonts = path.join(path.dirname(require.resolve("pdfjs-dist/package.json")), "standard_fonts");
  cpSync(fonts, path.join(process.cwd(), "public", "pdfjs", "standard_fonts"), { recursive: true });
  console.log("Copied pdf.js worker and standard fonts to public/");
} catch {
  console.warn("pdfjs-dist not installed yet; skipping worker copy");
}
