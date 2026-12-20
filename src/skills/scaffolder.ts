import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface ScaffoldSkillInput {
  repoRoot: string;
  skillName: string;
  description?: string;
  triggerPatterns: string[];
  keywords?: string[];
  rulesMarkdown: string;
}

const KEBAB_CASE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Creates a reusable Markdown skill inside <repoRoot>/.zaarvy/skills/.
 */
export function scaffoldZaarvySkill(input: ScaffoldSkillInput): {
  filePath: string;
  skillName: string;
} {
  if (!KEBAB_CASE_RE.test(input.skillName)) {
    throw new Error(
      `Invalid skill_name "${input.skillName}". Must be kebab-case (e.g. "api-rate-limit").`
    );
  }

  const skillsDir = join(input.repoRoot, ".zaarvy", "skills");
  mkdirSync(skillsDir, { recursive: true });

  const filePath = join(skillsDir, `${input.skillName}.md`);
  const globsYaml =
    input.triggerPatterns.length > 0
      ? input.triggerPatterns.map((g) => `  - "${g}"`).join("\n")
      : '  - "**/*"';

  const keywords = input.keywords ?? [];
  const keywordsYaml =
    keywords.length > 0
      ? `keywords:\n${keywords.map((k) => `  - "${k}"`).join("\n")}\n`
      : "";

  const content = [
    "---",
    `name: ${input.skillName}`,
    `description: ${input.description ?? `Project guardrail for ${input.skillName}`}`,
    "globs:",
    globsYaml,
    ...(keywordsYaml ? [keywordsYaml.trimEnd()] : []),
    "---",
    input.rulesMarkdown.trim(),
    "",
  ].join("\n");

  writeFileSync(filePath, content, "utf8");

  return { filePath, skillName: input.skillName };
}
