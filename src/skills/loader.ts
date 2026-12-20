import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SkillDefinition, SkillSource } from "./types.js";

/**
 * Parses simple YAML frontmatter + markdown body without external YAML dependencies.
 */
export function parseSkillMarkdown(
  raw: string,
  filePath: string,
  source: SkillSource
): SkillDefinition {
  const normalized = raw.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);

  const fallbackName = basename(filePath, ".md");
  if (!match) {
    return {
      name: fallbackName,
      description: "",
      globs: [],
      keywords: [],
      alwaysApply: false,
      rulesMarkdown: normalized.trim(),
      source,
      filePath,
    };
  }

  const frontmatter = match[1] ?? "";
  const body = (match[2] ?? "").trim();

  let name = fallbackName;
  let description = "";
  let alwaysApply = false;
  const globs: string[] = [];
  const keywords: string[] = [];

  let activeList: "globs" | "keywords" | null = null;

  for (const rawLine of frontmatter.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    if (line.startsWith("- ") && activeList) {
      const value = stripQuotes(line.slice(2).trim());
      if (value) {
        if (activeList === "globs") globs.push(value);
        else keywords.push(value.toLowerCase());
      }
      continue;
    }

    activeList = null;
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim();
    const val = line.slice(colonIdx + 1).trim();

    if (key === "name" && val) {
      name = stripQuotes(val);
    } else if (key === "description" && val) {
      description = stripQuotes(val);
    } else if (key === "always_apply") {
      alwaysApply = val === "true";
    } else if (key === "globs") {
      if (val.startsWith("[") && val.endsWith("]")) {
        globs.push(...parseInlineArray(val));
      } else {
        activeList = "globs";
      }
    } else if (key === "keywords") {
      if (val.startsWith("[") && val.endsWith("]")) {
        keywords.push(...parseInlineArray(val).map((k) => k.toLowerCase()));
      } else {
        activeList = "keywords";
      }
    }
  }

  return {
    name,
    description,
    globs,
    keywords,
    alwaysApply,
    rulesMarkdown: body,
    source,
    filePath,
  };
}

function stripQuotes(val: string): string {
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    return val.slice(1, -1);
  }
  return val;
}

function parseInlineArray(val: string): string[] {
  return val
    .slice(1, -1)
    .split(",")
    .map((item) => stripQuotes(item.trim()))
    .filter(Boolean);
}

/**
 * Resolves the bundled skills directory relative to the compiled or source entrypoint.
 */
export function resolveBundledSkillsDir(): string {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(currentDir, "skills"),
    resolve(currentDir, "../skills"),
    resolve(currentDir, "../../skills"),
  ];
  for (const candidate of candidates) {
    if (
      existsSync(candidate) &&
      readdirSync(candidate).some((file) => file.endsWith(".md"))
    ) {
      return candidate;
    }
  }
  return candidates[0]!;
}

function loadSkillsFromDir(dir: string, source: SkillSource): SkillDefinition[] {
  if (!existsSync(dir)) return [];

  const entries = readdirSync(dir, { withFileTypes: true });
  const skills: SkillDefinition[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const fullPath = join(dir, entry.name);
    const raw = readFileSync(fullPath, "utf8");
    skills.push(parseSkillMarkdown(raw, fullPath, source));
  }

  return skills;
}

/**
 * Loads all active skills with precedence: repo > user > bundled.
 */
export function loadAllSkills(repoRoot: string): SkillDefinition[] {
  const byName = new Map<string, SkillDefinition>();

  const layers: Array<{ dir: string; source: SkillSource }> = [
    { dir: resolveBundledSkillsDir(), source: "bundled" },
    { dir: join(homedir(), ".zaarvy", "skills"), source: "user" },
    { dir: join(repoRoot, ".zaarvy", "skills"), source: "repo" },
  ];

  for (const layer of layers) {
    for (const skill of loadSkillsFromDir(layer.dir, layer.source)) {
      byName.set(skill.name, skill);
    }
  }

  return Array.from(byName.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}
