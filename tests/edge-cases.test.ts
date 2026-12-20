import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { collectDoctorReport } from "../src/cli/doctor.js";
import { verifyDiffGuard } from "../src/git/diff.js";
import {
  recallProjectContext,
  rememberDecision,
} from "../src/memory/remi-bridge.js";
import { loadAllSkills } from "../src/skills/loader.js";
import { matchGuardrails } from "../src/skills/matcher.js";
import { estimateContextCost } from "../src/tools/context-cost.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

describe("edge cases & v0.2.0 features", () => {
  it("does not trigger schema-migration-check on src/index.ts", () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-kw-"));
    tempDirs.push(repo);
    const skills = loadAllSkills(repo);

    const res = matchGuardrails(skills, "Edit src/index.ts CLI help", [
      "src/index.ts",
    ]);
    const names = res.matchedSkills.map((s) => s.name);
    expect(names).not.toContain("schema-migration-check");
    expect(names).toContain("diff-scope-lock");
    expect(names).toContain("test-before-done");
  });

  it("scans untracked new files for leaked secrets", async () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-untracked-"));
    tempDirs.push(repo);

    execFileSync("git", ["init"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "test@zaarvy.in"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "Zaarvy Test"], { cwd: repo });
    writeFileSync(join(repo, "README.md"), "# Init\n", "utf8");
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["commit", "-m", "init"], { cwd: repo });

    // Create an untracked file with a secret
    const fakeStripeKey = ["sk", "live", "1234567890abcdef1234"].join("_");
    mkdirSync(join(repo, "src"), { recursive: true });
    writeFileSync(
      join(repo, "src", "leak.ts"),
      `export const k = "${fakeStripeKey}";\n`,
      "utf8"
    );

    const report = await verifyDiffGuard({
      repoRoot: repo,
      allowedFiles: ["src\\leak.ts"], // Windows backslash normalization test too
    });

    expect(report.status).toBe("FAIL");
    expect(report.violations.some((v) => v.type === "secret-leak")).toBe(true);
    expect(report.violations.some((v) => v.type === "scope-drift")).toBe(false);
  });

  it("handles non-Git directories gracefully without crashing", async () => {
    const nonGit = mkdtempSync(join(tmpdir(), "zaarvy-nongit-"));
    tempDirs.push(nonGit);

    const report = await verifyDiffGuard({ repoRoot: nonGit });
    expect(report.status).toBe("WARN");
    expect(report.violations[0]?.type).toBe("not-a-git-repo");
  });

  it("sanitizes FTS5 special characters and supports rememberDecision -> recallProjectContext", async () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-remi-rw-"));
    tempDirs.push(repo);

    const fakeHome = mkdtempSync(join(tmpdir(), "zaarvy-nohome-"));
    tempDirs.push(fakeHome);

    // Save decision (auto-creates .zaarvy/remi.db)
    const saved = await rememberDecision(
      repo,
      {
        title: "Rate Limit Strategy",
        content: "Use token-bucket + Redis for /api/v1/auth endpoints",
        tags: ["auth", "redis"],
      },
      fetch,
      fakeHome
    );
    expect(saved.backend).toBe("sqlite");
    expect(saved.status).toBe("saved");

    // Also test FTS5 virtual table with special-character query
    const ftsDbPath = join(repo, ".zaarvy", "fts-test.db");
    const db = new DatabaseSync(ftsDbPath);
    db.exec(`
      CREATE VIRTUAL TABLE memories_fts USING fts5(title, content);
      INSERT INTO memories_fts (title, content) VALUES ('Auth', 'token-bucket rate limiter');
    `);
    db.close();

    const recalled = await recallProjectContext(repo, "token-bucket", 5);
    expect(recalled.backend).toBe("sqlite");
    expect(recalled.entries[0]?.title).toBe("Rate Limit Strategy");
  });

  it("supports native zaarvy-remi projects + work_logs + work_logs_fts schema", async () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-remi-native-"));
    tempDirs.push(repo);
    mkdirSync(join(repo, ".zaarvy"), { recursive: true });

    const dbPath = join(repo, ".zaarvy", "remi.db");
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      CREATE TABLE work_logs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        action_summary TEXT NOT NULL,
        tags TEXT,
        source TEXT DEFAULT 'manual',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE VIRTUAL TABLE work_logs_fts USING fts5(log_id UNINDEXED, action_summary, tags, project_name);
      CREATE TRIGGER work_logs_ai AFTER INSERT ON work_logs BEGIN
        INSERT INTO work_logs_fts(log_id, action_summary, tags, project_name)
        VALUES (new.id, new.action_summary, new.tags, (SELECT name FROM projects WHERE id = new.project_id));
      END;
    `);
    db.close();

    const fakeHome = mkdtempSync(join(tmpdir(), "zaarvy-nohome-"));
    tempDirs.push(fakeHome);

    await rememberDecision(
      repo,
      {
        title: "JWT Fix",
        content: "Verify Supabase JWT audience before DB query",
        tags: ["auth", "supabase"],
      },
      fetch,
      fakeHome
    );

    const recalled = await recallProjectContext(repo, "Supabase", 5, fetch, fakeHome);
    expect(recalled.backend).toBe("sqlite");
    expect(recalled.entries[0]?.content).toContain("JWT Fix");
  });

  it("estimates context cost and flags over-budget or binary/missing files", () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-cost-"));
    tempDirs.push(repo);

    writeFileSync(join(repo, "small.ts"), "export const a = 1;\n", "utf8");
    writeFileSync(join(repo, "big.ts"), "x".repeat(20000), "utf8");
    writeFileSync(join(repo, "bin.dat"), Buffer.from([0, 1, 2, 3]));

    const report = estimateContextCost(
      repo,
      ["small.ts", "big.ts", "bin.dat", "missing.ts"],
      1000
    );

    expect(report.files[0]?.over_budget).toBe(false);
    expect(report.files[1]?.over_budget).toBe(true);
    expect(report.files[1]?.estimated_tokens).toBe(5000);
    expect(report.files[2]?.is_binary).toBe(true);
    expect(report.files[3]?.exists).toBe(false);
  });

  it("collects doctor report", async () => {
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-doc-repo-"));
    const home = mkdtempSync(join(tmpdir(), "zaarvy-doc-home-"));
    tempDirs.push(repo, home);

    const report = await collectDoctorReport(repo, home);
    expect(report.node_ok).toBe(true);
    expect(report.skills_loaded).toBeGreaterThanOrEqual(5);
    expect(report.remi_backend).toBe("git-log-fallback");
  });
});
