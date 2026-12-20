import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolveRepoRoot } from "../git/repo.js";
import { loadRemiConfig } from "../memory/remi-bridge.js";
import { loadAllSkills } from "../skills/loader.js";
import { detectClients } from "./init.js";

export interface DoctorReport {
  node_version: string;
  node_ok: boolean;
  repo_root: string;
  git_detected: boolean;
  skills_loaded: number;
  remi_backend: "supabase" | "sqlite" | "git-log-fallback";
  clients: Array<{
    name: string;
    detected: boolean;
    configured: boolean;
    config_path: string;
    error?: string;
  }>;
}

/**
 * Collects diagnostic status for Node, Git, skills, Remi memory, and wired AI clients.
 */
export async function collectDoctorReport(
  repoRootOverride?: string,
  homeDirOverride?: string
): Promise<DoctorReport> {
  const major = Number(process.versions.node.split(".")[0] ?? "0");
  const repoRoot = repoRootOverride ?? (await resolveRepoRoot());
  const homeDir = homeDirOverride ?? homedir();

  const gitDetected = existsSync(join(repoRoot, ".git"));
  const skills = loadAllSkills(repoRoot);
  const remiConfig = loadRemiConfig(repoRoot, homeDir);

  const remiBackend: DoctorReport["remi_backend"] =
    remiConfig.supabaseUrl && remiConfig.supabaseKey
      ? "supabase"
      : remiConfig.sqlitePath && existsSync(remiConfig.sqlitePath)
        ? "sqlite"
        : "git-log-fallback";

  const clients = detectClients(homeDir, repoRoot, false).map((c) => ({
    name: c.name,
    detected: c.detected,
    configured: c.alreadyConfigured,
    config_path: c.configPath,
    error: c.parseError,
  }));

  return {
    node_version: process.version,
    node_ok: major >= 22,
    repo_root: repoRoot,
    git_detected: gitDetected,
    skills_loaded: skills.length,
    remi_backend: remiBackend,
    clients,
  };
}

export async function runDoctorCli(): Promise<void> {
  const report = await collectDoctorReport();
  console.log(JSON.stringify(report, null, 2));
}
