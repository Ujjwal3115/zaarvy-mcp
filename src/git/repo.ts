import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Resolves the Git repository root, falling back to cwd if not inside a Git repo.
 */
export async function resolveRepoRoot(cwd: string = process.cwd()): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["rev-parse", "--show-toplevel"],
      { cwd }
    );
    const root = stdout.trim();
    return root || cwd;
  } catch {
    return cwd;
  }
}
