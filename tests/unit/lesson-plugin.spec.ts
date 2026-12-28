import { expect, test } from "@playwright/test";
import { compareSource, pluginRules, skill, skillRules } from "../../src/lib/prep/plugin";

test("the plugin's skills reach the prompts, without what only Claude Code can do", () => {
  const rules = pluginRules("write-script");
  expect(rules).toContain("Do not invent textbook page numbers");
  expect(rules).toContain("Facts, worked answers and calculations are correct");
  expect(rules).not.toContain("$ARGUMENTS");
  expect(rules).not.toContain("CLAUDE_PLUGIN_ROOT");
  expect(rules).not.toContain("```");
  expect(skill("analyze-lesson")).toContain("Never present a guess as if the document said it");
});

test("frontmatter and templates are dropped", () => {
  expect(skillRules("---\nname: x\n---\nRule one.\n```md\n# t\n```\nRun `python3 \"${CLAUDE_PLUGIN_ROOT}/scripts/a.py\"` now.\nRequest: $ARGUMENTS")).toBe("Rule one.\n\nRun (the app does this step itself) now.");
});

test("compare_source: lines changed or lost from the teacher's script", () => {
  const diff = compareSource("GV: Các em hãy đếm số vịt nhé. HS: Ba con vịt.\nCô khen cả lớp.", "Các em hãy đếm số con vịt nhé.\nBa con vịt");
  expect(diff).toEqual([
    { original: "Các em hãy đếm số vịt nhé.", now: "Các em hãy đếm số con vịt nhé." },
    { original: "Cô khen cả lớp.", now: null },
  ]);
});

test("LESSON_PLUGIN=off leaves the plugin out", () => {
  process.env.LESSON_PLUGIN = "off";
  expect(pluginRules("write-script")).toBe("");
  delete process.env.LESSON_PLUGIN;
});
