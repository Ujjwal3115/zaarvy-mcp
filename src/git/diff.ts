import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { isSensitiveEnvFile, scanAddedLinesForSecrets } from "./secrets.js";

const execFileAsync = promisify(execFile);

export interface Violation {
  type:
    | "scope-drift"
    | "secret-leak"
    | "env-file"
    | "missing-tests"
    | "not-a-git-repo";
  severity: "FAIL" | "WARN";
  file?: string;
  message: string;
}

export interface DiffGuardReport {
  status: "PASS" | "WARN" | "FAIL";
  repo_root: string;
  changed_files: string[];
  insertions: number;
  deletions: number;
  violations: Violation[];
  next_actions: string[];
}

export interface VerifyDiffGuardOptions {
  repoRoot: string;
  allowedFiles?: string[];
  strictSecrets?: boolean;
}

async function runGit(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout;
}

/**
 * Parses `git status --porcelain` output into normalized relative file paths and untracked paths.
 */
export function parseGitStatus(statusOutput: string): {
  changedFiles: string[];
  untrackedFiles: string[];
} {
  const files = new Set<string>();
  const untracked = new Set<string>();
  for (const rawLine of statusOutput.split(/\r?\n/)) {
    if (!rawLine || rawLine.length < 4) continue;
    const statusCode = rawLine.slice(0, 2);
    let pathPart = rawLine.slice(3).trim();
    if (pathPart.includes(" -> ")) {
      pathPart = pathPart.split(" -> ").pop()!.trim();
    }
    pathPart = pathPart.replace(/^"|"$/g, "").replace(/\\/g, "/");
    if (pathPart) {
      files.add(pathPart);
      if (statusCode === "??") {
        untracked.add(pathPart);
      }
    }
  }
  return {
    changedFiles: Array.from(files).sort(),
    untrackedFiles: Array.from(untracked).sort(),
  };
}

/**
 * Parses `git status --porcelain` output into normalized relative file paths.
 */
export function parseGitStatusPaths(statusOutput: string): string[] {
  return parseGitStatus(statusOutput).changedFiles;
}

/**
 * Parses unified git diff output into added lines per file and insertion/deletion counts.
 */
export function parseUnifiedDiff(diffOutput: string): {
  addedLinesByFile: Map<string, string[]>;
  insertions: number;
  deletions: number;
} {
  const addedLinesByFile = new Map<string, string[]>();
  let currentFile = "";
  let insertions = 0;
  let deletions = 0;

  for (const line of diffOutput.split(/\r?\n/)) {
    if (line.startsWith("+++ b/")) {
      currentFile = line.slice(6).replace(/\\/g, "/");
      if (!addedLinesByFile.has(currentFile)) {
        addedLinesByFile.set(currentFile, []);
      }
      continue;
    }
    if (line.startsWith("+++ ") || line.startsWith("--- ")) {
      continue;
    }
    if (line.startsWith("+") && currentFile) {
      insertions += 1;
      addedLinesByFile.get(currentFile)!.push(line.slice(1));
    } else if (line.startsWith("-") && currentFile) {
      deletions += 1;
    }
  }

  return { addedLinesByFile, insertions, deletions };
}

function isSourceFile(file: string): boolean {
  if (isTestFile(file)) return false;
  return (
    file.endsWith(".ts") ||
    file.endsWith(".tsx") ||
    file.endsWith(".js") ||
    file.endsWith(".jsx") ||
    file.endsWith(".py")
  );
}

function isTestFile(file: string): boolean {
  const lower = file.toLowerCase();
  return (
    lower.includes(".test.") ||
    lower.includes(".spec.") ||
    lower.startsWith("tests/") ||
    lower.includes("/tests/") ||
    /test_[^/]+\.py$/.test(lower) ||
    /_test\.py$/.test(lower)
  );
}

/**
 * Runs deterministic diff, scope, secret, and test-coverage checks on a Git repo.
 */
export async function verifyDiffGuard(
  options: VerifyDiffGuardOptions
): Promise<DiffGuardReport> {
  const { repoRoot, allowedFiles = [], strictSecrets = true } = options;

  if (!existsSync(join(repoRoot, ".git"))) {
    return {
      status: "WARN",
      repo_root: repoRoot,
      changed_files: [],
      insertions: 0,
      deletions: 0,
      violations: [
        {
          type: "not-a-git-repo",
          severity: "WARN",
          message: `Directory is not a Git repository: ${repoRoot}`,
        },
      ],
      next_actions: ["Initialize Git (`git init`) or run inside a Git repository."],
    };
  }

  let statusOut = "";
  let unstagedDiff = "";
  let stagedDiff = "";
  try {
    [statusOut, unstagedDiff, stagedDiff] = await Promise.all([
      runGit(["status", "--porcelain", "-uall"], repoRoot),
      runGit(["diff", "--unified=0"], repoRoot),
      runGit(["diff", "--cached", "--unified=0"], repoRoot),
    ]);
  } catch {
    return {
      status: "WARN",
      repo_root: repoRoot,
      changed_files: [],
      insertions: 0,
      deletions: 0,
      violations: [
        {
          type: "not-a-git-repo",
          severity: "WARN",
          message: `Directory is not a Git repository: ${repoRoot}`,
        },
      ],
      next_actions: ["Initialize Git (`git init`) or run inside a Git repository."],
    };
  }

  const { changedFiles, untrackedFiles } = parseGitStatus(statusOut);
  const combinedDiff = `${unstagedDiff}\n${stagedDiff}`;
  const { addedLinesByFile, insertions, deletions } =
    parseUnifiedDiff(combinedDiff);

  // Also scan untracked new text files (< 512 KB) because `git diff` skips them.
  if (strictSecrets) {
    for (const relPath of untrackedFiles) {
      const fullPath = join(repoRoot, relPath);
      if (!existsSync(fullPath)) continue;
      try {
        const stats = statSync(fullPath);
        if (!stats.isFile() || stats.size > 512 * 1024) continue;
        const buf = readFileSync(fullPath);
        if (buf.includes(0)) continue; // skip binary files
        addedLinesByFile.set(relPath, buf.toString("utf8").split(/\r?\n/));
      } catch {
        // Ignore unreadable untracked files
      }
    }
  }

  const violations: Violation[] = [];
  const nextActions: string[] = [];

  // 1. Scope drift check
  const normalizedAllowed = new Set(
    allowedFiles.map((f) => f.replace(/\\/g, "/").replace(/^\.\//, ""))
  );
  if (normalizedAllowed.size > 0) {
    for (const file of changedFiles) {
      if (!normalizedAllowed.has(file)) {
        violations.push({
          type: "scope-drift",
          severity: "FAIL",
          file,
          message: `Out-of-scope file modified/created: ${file}`,
        });
      }
    }
  }

  // 2. Secret & .env checks
  if (strictSecrets) {
    for (const file of changedFiles) {
      if (isSensitiveEnvFile(file)) {
        violations.push({
          type: "env-file",
          severity: "FAIL",
          file,
          message: `Sensitive environment file modified/untracked: ${file}`,
        });
      }
    }

    const secretFindings = scanAddedLinesForSecrets(addedLinesByFile);
    for (const finding of secretFindings) {
      violations.push({
        type: "secret-leak",
        severity: "FAIL",
        file: finding.file,
        message: `Potential ${finding.rule} detected in ${finding.file} (${finding.snippet})`,
      });
    }
  }

  // 3. Test-before-done heuristic
  const touchedSource = changedFiles.some(isSourceFile);
  const touchedTests = changedFiles.some(isTestFile);
  if (touchedSource && !touchedTests) {
    violations.push({
      type: "missing-tests",
      severity: "WARN",
      message:
        "Source files were modified without accompanying test file changes (test-before-done).",
    });
  }

  const hasFail = violations.some((v) => v.severity === "FAIL");
  const hasWarn = violations.some((v) => v.severity === "WARN");
  const status: DiffGuardReport["status"] = hasFail
    ? "FAIL"
    : hasWarn
      ? "WARN"
      : "PASS";

  if (violations.some((v) => v.type === "scope-drift")) {
    nextActions.push(
      "Revert out-of-scope edits or confirm they are intentionally part of the task."
    );
  }
  if (
    violations.some((v) => v.type === "secret-leak" || v.type === "env-file")
  ) {
    nextActions.push(
      "Remove hardcoded secrets / .env changes and load credentials from environment variables."
    );
  }
  if (violations.some((v) => v.type === "missing-tests")) {
    nextActions.push(
      "Add or update unit tests (vitest/jest/pytest) and run the test suite before finishing."
    );
  }

  return {
    status,
    repo_root: repoRoot,
    changed_files: changedFiles,
    insertions,
    deletions,
    violations,
    next_actions: nextActions,
  };
}
