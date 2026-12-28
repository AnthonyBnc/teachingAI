// The lesson-prep plugin (plugins/lesson-prep, a Claude Code plugin) as rules for Gemini.
// Its SKILL.md files are read as they are, so updating the plugin folder updates the prompts.
// Only the parts that make sense here are passed on: the steps about files, folders, commands and
// Markdown templates are for Claude Code, and this app asks for JSON instead.
// Set LESSON_PLUGIN=off to leave the plugin out of the prompts.
import { readFileSync } from "node:fs";
import path from "node:path";

export type SkillName = "analyze-lesson" | "write-script" | "import-script" | "make-slides";

const ROOT = path.join(process.cwd(), "plugins", "lesson-prep", "skills");
const cache = new Map<SkillName, string>();

/** A SKILL.md without its header, its templates, and the lines that only Claude Code can follow. */
export function skillRules(text: string): string {
  return text
    .replace(/^---\n[\s\S]*?\n---\n/, "") // frontmatter
    .replace(/```[\s\S]*?```/g, "") // Markdown/JSON templates: the app's JSON format is used instead
    .replace(/`[^`\n]*CLAUDE_PLUGIN_ROOT[^`\n]*`/g, "(the app does this step itself)") // its Python scripts are ported to TypeScript
    .split("\n")
    // the request placeholder, and the Markdown field labels (the app uses JSON fields)
    .filter((l) => !/\$ARGUMENTS|field labels in English/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function skill(name: SkillName): string {
  if (process.env.LESSON_PLUGIN === "off") return "";
  if (!cache.has(name)) {
    let rules = "";
    try {
      rules = skillRules(readFileSync(path.join(ROOT, name, "SKILL.md"), "utf8"));
    } catch {
      // No plugin folder: the app's own prompt still works.
    }
    cache.set(name, rules);
  }
  return cache.get(name)!;
}

/** The skills' rules as one block for a prompt, or "" without the plugin. */
export function pluginRules(...names: SkillName[]): string {
  const parts = names.map((n) => [n, skill(n)] as const).filter(([, t]) => t);
  if (!parts.length) return "";
  return `HƯỚNG DẪN CHUYÊN MÔN (plugin lesson-prep). Làm theo các quy tắc về nội dung dưới đây: giữ đúng mục tiêu, hoạt động, thứ tự và thời lượng; không bịa số trang, trích dẫn hay mã chương trình; ghi rõ điều suy đoán; tự kiểm tra kiến thức, đáp án và phép tính. Bỏ qua mọi phần nói về tệp, thư mục, lệnh, phiên bản, trạng thái duyệt hay hỏi giáo viên: ứng dụng tự lo những việc đó. Luôn trả về đúng JSON theo mẫu ở cuối, không trả Markdown.
${parts.map(([n, t]) => `[SKILL ${n}]\n${t}\n[/SKILL]`).join("\n")}`;
}

// ------------------------------------------------- compare_source.py, for an imported script

/** Sentences of a text, as compare_source.py splits them (labels like "GV:" dropped). */
export function sourceSentences(text: string): string[] {
  return text
    .normalize("NFC")
    .split(/\n| \| |(?<=[.!?…])["”’]?\s+/)
    .map((p) =>
      p
        .replace(/^[\s\-*#•>]+/, "")
        .replace(/^(GV|HS|Giáo viên|Học sinh)\s*:\s*/i, "")
        .replace(/["“”*]/g, "")
        .split(/\s+/)
        .join(" ")
        .trim(),
    )
    .filter((p) => /[\p{L}\p{N}]/u.test(p));
}

/** Similarity of two strings, 0..1 (like difflib's ratio, from the longest common subsequence). */
function ratio(a: string, b: string): number {
  if (!a.length && !b.length) return 1;
  if (a.length * b.length > 250_000) return 0;
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const row = [0];
    for (let j = 1; j <= b.length; j++) row[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]);
    prev = row;
  }
  return (2 * prev[b.length]) / (a.length + b.length);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each sentence of the teacher's original that the script changed (with what it became) or lost. */
export function compareSource(source: string, script: string): { original: string; now: string | null }[] {
  const kept = sourceSentences(script);
  const everything = kept.join(" ").toLocaleLowerCase("vi");
  const out: { original: string; now: string | null }[] = [];
  for (const s of sourceSentences(source)) {
    const core = s.toLocaleLowerCase("vi").replace(/[\s.:;,]+$/, "");
    if (!core || new RegExp(`(?<![\\p{L}\\p{N}_])${escape(core)}(?![\\p{L}\\p{N}_])`, "u").test(everything)) continue;
    let best = "";
    let score = 0;
    for (const k of kept) {
      const r = ratio(s, k);
      if (r > score) [score, best] = [r, k];
    }
    out.push({ original: s, now: score >= 0.6 ? best : null });
  }
  return out;
}
