import picomatch from "picomatch";
import type { GuardrailMatchResult, SkillDefinition } from "./types.js";

/**
 * Matches task summary and planned file paths against loaded skills.
 */
export function matchGuardrails(
  skills: SkillDefinition[],
  taskSummary: string,
  plannedFiles: string[]
): GuardrailMatchResult {
  const normalizedSummary = taskSummary.toLowerCase();
  const normalizedFiles = plannedFiles.map((f) =>
    f.replace(/\\/g, "/").replace(/^\.\//, "")
  );

  const matched: SkillDefinition[] = [];

  for (const skill of skills) {
    if (skill.alwaysApply) {
      matched.push(skill);
      continue;
    }

    const globMatched =
      skill.globs.length > 0 &&
      normalizedFiles.length > 0 &&
      skill.globs.some((pattern) => {
        const isMatch = picomatch(pattern, { dot: true });
        return normalizedFiles.some((file) => isMatch(file));
      });

    const keywordMatched =
      skill.keywords.length > 0 &&
      skill.keywords.some((kw) => {
        const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(`\\b${escaped}\\b`, "i");
        return re.test(normalizedSummary);
      });

    if (globMatched || keywordMatched) {
      matched.push(skill);
    }
  }

  const checklistSections = matched.map(
    (s) =>
      `### ${s.name} (${s.source})\n${s.description ? `_${s.description}_\n\n` : ""}${s.rulesMarkdown}`
  );

  const checklistMarkdown =
    matched.length > 0
      ? checklistSections.join("\n\n---\n\n")
      : "No specific skill guardrails matched. Follow minimal, clean diff practices.";

  return {
    matchedSkills: matched,
    allowedFiles: normalizedFiles,
    checklistMarkdown,
  };
}
