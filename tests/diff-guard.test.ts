import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { verifyDiffGuard } from "../src/git/diff.js";
import {
  isSensitiveEnvFile,
  scanAddedLinesForSecrets,
} from "../src/git/secrets.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function initTempGitRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "zaarvy-git-"));
  tempDirs.push(dir);

  execFileSync("git", ["init"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "test@zaarvy.in"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "Zaarvy Test"], { cwd: dir });

  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "tests"), { recursive: true });
  writeFileSync(join(dir, "src", "app.ts"), "export const x = 1;\n", "utf8");
  writeFileSync(join(dir, "tests", "app.test.ts"), "export {};\n", "utf8");

  execFileSync("git", ["add", "-A"], { cwd: dir });
  execFileSync("git", ["commit", "-m", "initial"], { cwd: dir });

  return dir;
}

describe("secrets scanner", () => {
  it("flags sensitive .env files but allows .env.example", () => {
    expect(isSensitiveEnvFile(".env")).toBe(true);
    expect(isSensitiveEnvFile("apps/api/.env.local")).toBe(true);
    expect(isSensitiveEnvFile(".env.example")).toBe(false);
    expect(isSensitiveEnvFile(".env.template")).toBe(false);
  });

  it("detects hardcoded API keys and ignores safe placeholders", () => {
    const fakeAwsKey = ["AKIA", "IOSFODNN7REALKEY"].join("");
    const lines = new Map<string, string[]>([
      [
        "src/config.ts",
        [
          'const good = process.env.OPENAI_API_KEY ?? "";',
          'const example = "sk-example-placeholder-1234567890";',
          `const leaked = "${fakeAwsKey}";`,
        ],
      ],
    ]);

    const findings = scanAddedLinesForSecrets(lines);
    expect(findings.length).toBe(1);
    expect(findings[0]?.rule).toBe("aws-access-key");
  });
});

describe("verifyDiffGuard integration", () => {
  it("passes when edits are in allowedFiles and tests are updated", async () => {
    const repo = initTempGitRepo();
    writeFileSync(join(repo, "src", "app.ts"), "export const x = 2;\n", "utf8");
    writeFileSync(
      join(repo, "tests", "app.test.ts"),
      "export const ok = true;\n",
      "utf8"
    );

    const report = await verifyDiffGuard({
      repoRoot: repo,
      allowedFiles: ["src/app.ts", "tests/app.test.ts"],
    });

    expect(report.status).toBe("PASS");
    expect(report.violations).toEqual([]);
  });

  it("flags scope drift and secret leaks", async () => {
    const repo = initTempGitRepo();
    const fakeGhToken = [
      "ghp",
      "1234567890abcdefghijklmnopqrstuvwxyz1234",
    ].join("_");
    writeFileSync(
      join(repo, "src", "app.ts"),
      `export const key = "${fakeGhToken}";\n`,
      "utf8"
    );
    writeFileSync(join(repo, "README.md"), "# Out of scope\n", "utf8");

    const report = await verifyDiffGuard({
      repoRoot: repo,
      allowedFiles: ["src/app.ts"],
    });

    expect(report.status).toBe("FAIL");
    expect(report.violations.some((v) => v.type === "scope-drift")).toBe(true);
    expect(report.violations.some((v) => v.type === "secret-leak")).toBe(true);
    expect(report.violations.some((v) => v.type === "missing-tests")).toBe(true);
  });
});
