import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

let counter = 0;
export function uid(prefix = "id"): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=["'(\p{Lu}0-9])/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function lowerFirst(s: string): string {
  if (!s) return s;
  // Keep acronyms and chemical formulas (e.g. "ATP", "RuBisCO", "CO2") intact.
  if (/^[A-Z][A-Z0-9]/.test(s) || /^[A-Z][a-z]+[A-Z]/.test(s)) return s;
  return s[0].toLowerCase() + s.slice(1);
}

export function ensurePeriod(s: string): string {
  const t = s.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

export function formatClock(ms: number): string {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
