export type SkillSource = "bundled" | "user" | "repo";

export interface SkillDefinition {
  name: string;
  description: string;
  globs: string[];
  keywords: string[];
  alwaysApply: boolean;
  rulesMarkdown: string;
  source: SkillSource;
  filePath: string;
}

export interface GuardrailMatchResult {
  matchedSkills: SkillDefinition[];
  allowedFiles: string[];
  checklistMarkdown: string;
}
