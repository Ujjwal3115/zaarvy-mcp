import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadAllSkills, parseSkillMarkdown } from "../src/skills/loader.js";
import { matchGuardrails } from "../src/skills/matcher.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("parseSkillMarkdown", () => {
  it("parses frontmatter globs, keywords, and rules body", () => {
    const raw = [
      "---",
      "name: python-api-check",
      "description: Guardrails for FastAPI routes",
      "globs:",
      "  - 'app/**/*.py'",
      "keywords:",
      "  - fastapi",
      "  - endpoint",
      "---",
      "- Validate request bodies with Pydantic.",
    ].join("\n");

    const parsed = parseSkillMarkdown(raw, "/tmp/python-api-check.md", "repo");
    expect(parsed.name).toBe("python-api-check");
    expect(parsed.globs).toEqual(["app/**/*.py"]);
    expect(parsed.keywords).toEqual(["fastapi", "endpoint"]);
    expect(parsed.rulesMarkdown).toContain("Validate request bodies");
  });
});

describe("loadAllSkills & matchGuardrails", () => {
  it("loads bundled skills and applies repo overrides", () => {
    const repoDir = mkdtempSync(join(tmpdir(), "zaarvy-test-"));
    tempDirs.push(repoDir);

    const overrideDir = join(repoDir, ".zaarvy", "skills");
    mkdirSync(overrideDir, { recursive: true });
    writeFileSync(
      join(overrideDir, "env-guard.md"),
      [
        "---",
        "name: env-guard",
        "description: Repo custom env guard",
        "globs: [\"**/.env*\"]",
        "keywords: [\"secret\"]",
        "---",
        "- Custom repo secret rule.",
      ].join("\n"),
      "utf8"
    );

    const skills = loadAllSkills(repoDir);
    const envGuard = skills.find((s) => s.name === "env-guard");
    expect(envGuard).toBeDefined();
    expect(envGuard?.source).toBe("repo");
    expect(envGuard?.rulesMarkdown).toContain("Custom repo secret rule.");
  });

  it("matches Python migration and test skills by file glob", () => {
    const repoDir = mkdtempSync(join(tmpdir(), "zaarvy-test-"));
    tempDirs.push(repoDir);

    const skills = loadAllSkills(repoDir);
    const result = matchGuardrails(
      skills,
      "Add user table migration",
      ["alembic/versions/001_init.sql", "app/models.py"]
    );

    const names = result.matchedSkills.map((s) => s.name);
    expect(names).toContain("diff-scope-lock");
    expect(names).toContain("schema-migration-check");
    expect(names).toContain("test-before-done");
    expect(names).not.toContain("error-boundary-craft");
  });
});
