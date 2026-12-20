import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { recallProjectContext } from "../src/memory/remi-bridge.js";
import { loadAllSkills } from "../src/skills/loader.js";
import { scaffoldZaarvySkill } from "../src/skills/scaffolder.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("remi-bridge", () => {
  it("queries local .zaarvy/remi.db via node:sqlite", async () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-sqlite-"));
    tempDirs.push(repo);
    mkdirSync(join(repo, ".zaarvy"), { recursive: true });

    const dbPath = join(repo, ".zaarvy", "remi.db");
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE remi_memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT,
        content TEXT NOT NULL,
        created_at TEXT DEFAULT '2026-12-15'
      );
      INSERT INTO remi_memories (title, content)
      VALUES ('Auth Flow', 'Use Supabase JWT verification on /api/v1 routes');
    `);
    db.close();

    const result = await recallProjectContext(repo, "Supabase", 5);
    expect(result.backend).toBe("sqlite");
    expect(result.entries.length).toBe(1);
    expect(result.entries[0]?.title).toBe("Auth Flow");
  });

  it("queries Supabase REST API when configured", async () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-supa-"));
    tempDirs.push(repo);
    mkdirSync(join(repo, ".zaarvy"), { recursive: true });
    writeFileSync(
      join(repo, ".zaarvy", "config.json"),
      JSON.stringify({
        supabaseUrl: "https://example.supabase.co",
        supabaseKey: "anon-key-placeholder",
      }),
      "utf8"
    );

    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify([
          {
            id: "1",
            title: "DB Pool",
            content: "Keep max connections <= 10 on serverless",
            tags: ["postgres"],
            created_at: "2026-12-15T00:00:00Z",
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const result = await recallProjectContext(repo, "serverless", 5, mockFetch);
    expect(result.backend).toBe("supabase");
    expect(result.entries[0]?.title).toBe("DB Pool");
  });

  it("falls back to git log when no Remi DB is present", async () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-gitlog-"));
    tempDirs.push(repo);

    execFileSync("git", ["init"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "test@zaarvy.in"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "Zaarvy Test"], { cwd: repo });
    writeFileSync(join(repo, "README.md"), "# Test\n", "utf8");
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["commit", "-m", "Add rate limiter middleware"], {
      cwd: repo,
    });

    const fakeHome = mkdtempSync(join(tmpdir(), "zaarvy-nohome-"));
    tempDirs.push(fakeHome);

    const result = await recallProjectContext(repo, "rate limiter", 5, fetch, fakeHome);
    expect(result.backend).toBe("git-log");
    expect(result.entries[0]?.content).toContain("Add rate limiter middleware");
  });
});

describe("scaffoldZaarvySkill", () => {
  it("creates a kebab-case skill in .zaarvy/skills that loadAllSkills picks up", () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-scaffold-"));
    tempDirs.push(repo);

    const created = scaffoldZaarvySkill({
      repoRoot: repo,
      skillName: "python-pydantic-check",
      triggerPatterns: ["app/**/*.py"],
      keywords: ["pydantic", "schema"],
      rulesMarkdown: "- Always use BaseModel v2 config.",
    });

    expect(created.filePath).toContain("python-pydantic-check.md");
    const loaded = loadAllSkills(repo);
    const skill = loaded.find((s) => s.name === "python-pydantic-check");
    expect(skill).toBeDefined();
    expect(skill?.source).toBe("repo");
    expect(skill?.globs).toEqual(["app/**/*.py"]);
  });
});
