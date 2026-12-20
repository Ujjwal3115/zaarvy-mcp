import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { resolveRepoRoot } from "../git/repo.js";

export type ClientFormat = "mcpServers" | "opencode";

export interface ClientTarget {
  id: string;
  name: string;
  configPath: string;
  format: ClientFormat;
  detected: boolean;
  alreadyConfigured: boolean;
  parseError?: string;
}

export interface InitOptions {
  yes: boolean;
  dryRun: boolean;
  hook: boolean;
  local: boolean;
  homeDir?: string;
  repoRoot?: string;
  platform?: NodeJS.Platform;
}

export interface InitResult {
  configuredClients: string[];
  skippedClients: Array<{ name: string; reason: string }>;
  createdSkillsDir: boolean;
  hookStatus: "installed" | "already_installed" | "skipped" | "no_git_dir";
  dryRun: boolean;
}

export function getNpxCommand(platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? "npx.cmd" : "npx";
}

export function buildMcpServersEntry(platform: NodeJS.Platform = process.platform) {
  return {
    command: getNpxCommand(platform),
    args: ["-y", "zaarvy-mcp"],
  };
}

export function buildOpenCodeEntry(platform: NodeJS.Platform = process.platform) {
  return {
    type: "local",
    command: [getNpxCommand(platform), "-y", "zaarvy-mcp"],
  };
}

function hasZaarvyEntry(
  parsed: Record<string, unknown>,
  format: ClientFormat
): boolean {
  if (format === "opencode") {
    const mcp = parsed.mcp as Record<string, unknown> | undefined;
    const servers = mcp?.servers as Record<string, unknown> | undefined;
    return Boolean((servers && "zaarvy" in servers) || (mcp && "zaarvy" in mcp));
  }
  const servers = parsed.mcpServers as Record<string, unknown> | undefined;
  return Boolean(servers && "zaarvy" in servers);
}

/**
 * Detects supported MCP client config files and checks whether zaarvy-mcp is already configured.
 */
export function detectClients(
  homeDir: string,
  repoRoot: string,
  localOnly: boolean = false
): ClientTarget[] {
  const specs: Array<{
    id: string;
    name: string;
    configPath: string;
    format: ClientFormat;
    detectDir?: string;
  }> = localOnly
    ? [
        {
          id: "cursor-local",
          name: "Cursor (Project)",
          configPath: join(repoRoot, ".cursor", "mcp.json"),
          format: "mcpServers",
        },
        {
          id: "claude-local",
          name: "Claude Code (Project)",
          configPath: join(repoRoot, ".mcp.json"),
          format: "mcpServers",
        },
        {
          id: "opencode-local",
          name: "OpenCode (Project)",
          configPath: join(repoRoot, "opencode.json"),
          format: "opencode",
        },
      ]
    : [
        {
          id: "antigravity",
          name: "Antigravity",
          configPath: join(homeDir, ".gemini", "config", "mcp_config.json"),
          format: "mcpServers",
        },
        {
          id: "cursor",
          name: "Cursor",
          configPath: join(homeDir, ".cursor", "mcp.json"),
          format: "mcpServers",
        },
        {
          id: "claude",
          name: "Claude Code",
          configPath: join(homeDir, ".claude.json"),
          format: "mcpServers",
          detectDir: join(homeDir, ".claude"),
        },
        {
          id: "windsurf",
          name: "Windsurf",
          configPath: join(homeDir, ".codeium", "windsurf", "mcp_config.json"),
          format: "mcpServers",
        },
        {
          id: "gemini-cli",
          name: "Gemini CLI",
          configPath: join(homeDir, ".gemini", "settings.json"),
          format: "mcpServers",
        },
        {
          id: "opencode",
          name: "OpenCode",
          configPath: join(homeDir, ".config", "opencode", "opencode.json"),
          format: "opencode",
        },
      ];

  return specs.map((spec) => {
    const fileExists = existsSync(spec.configPath);
    const dirToCheck = spec.detectDir ?? dirname(spec.configPath);
    const parentExists = existsSync(dirToCheck);
    const detected = localOnly ? true : fileExists || parentExists;

    let alreadyConfigured = false;
    let parseError: string | undefined;

    if (fileExists) {
      try {
        const raw = readFileSync(spec.configPath, "utf8").trim();
        const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        alreadyConfigured = hasZaarvyEntry(parsed, spec.format);
      } catch (err) {
        parseError =
          err instanceof Error ? err.message : "Invalid JSON syntax";
      }
    }

    return {
      id: spec.id,
      name: spec.name,
      configPath: spec.configPath,
      format: spec.format,
      detected,
      alreadyConfigured,
      parseError,
    };
  });
}

/**
 * Safely merges zaarvy into a client JSON config file without removing existing entries.
 */
export function applyClientConfig(
  configPath: string,
  dryRun: boolean,
  format: ClientFormat = "mcpServers",
  platform: NodeJS.Platform = process.platform
): "configured" | "already_configured" | "error" {
  let parsed: Record<string, unknown> = {};
  if (existsSync(configPath)) {
    try {
      const raw = readFileSync(configPath, "utf8").trim();
      parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      return "error";
    }
  }

  if (hasZaarvyEntry(parsed, format)) {
    return "already_configured";
  }

  let updated: Record<string, unknown>;
  if (format === "opencode") {
    const existingMcp =
      parsed.mcp && typeof parsed.mcp === "object"
        ? (parsed.mcp as Record<string, unknown>)
        : {};
    const existingServers =
      existingMcp.servers && typeof existingMcp.servers === "object"
        ? (existingMcp.servers as Record<string, unknown>)
        : {};

    updated = {
      ...parsed,
      mcp: {
        ...existingMcp,
        servers: {
          ...existingServers,
          zaarvy: buildOpenCodeEntry(platform),
        },
      },
    };
  } else {
    const existingServers =
      parsed.mcpServers && typeof parsed.mcpServers === "object"
        ? (parsed.mcpServers as Record<string, unknown>)
        : {};

    updated = {
      ...parsed,
      mcpServers: {
        ...existingServers,
        zaarvy: buildMcpServersEntry(platform),
      },
    };
  }

  if (!dryRun) {
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(configPath, `${JSON.stringify(updated, null, 2)}\n`, "utf8");
  }

  return "configured";
}

/**
 * Ensures <repoRoot>/.zaarvy/skills/ exists.
 */
export function ensureRepoSkillsDir(
  repoRoot: string,
  dryRun: boolean
): boolean {
  const skillsDir = join(repoRoot, ".zaarvy", "skills");
  if (existsSync(skillsDir)) {
    return false;
  }
  if (!dryRun) {
    mkdirSync(skillsDir, { recursive: true });
  }
  return true;
}

/**
 * Installs or appends `npx -y zaarvy-mcp check` to .git/hooks/pre-commit.
 */
export function installPreCommitHook(
  repoRoot: string,
  dryRun: boolean
): "installed" | "already_installed" | "no_git_dir" {
  const gitDir = join(repoRoot, ".git");
  if (!existsSync(gitDir)) {
    return "no_git_dir";
  }

  const hooksDir = join(gitDir, "hooks");
  const hookPath = join(hooksDir, "pre-commit");
  const checkCmd = "npx -y zaarvy-mcp check";

  if (existsSync(hookPath)) {
    const existing = readFileSync(hookPath, "utf8");
    if (existing.includes("zaarvy-mcp check")) {
      return "already_installed";
    }
    if (!dryRun) {
      const separator = existing.endsWith("\n") ? "" : "\n";
      writeFileSync(hookPath, `${existing}${separator}${checkCmd}\n`, "utf8");
      tryChmod755(hookPath);
    }
    return "installed";
  }

  if (!dryRun) {
    mkdirSync(hooksDir, { recursive: true });
    writeFileSync(hookPath, `#!/bin/sh\n${checkCmd}\n`, "utf8");
    tryChmod755(hookPath);
  }
  return "installed";
}

function tryChmod755(path: string): void {
  try {
    chmodSync(path, 0o755);
  } catch {
    // Windows filesystems may ignore POSIX mode bits
  }
}

export function parseInitArgs(args: string[]): InitOptions {
  return {
    yes: args.includes("--yes") || args.includes("-y"),
    dryRun: args.includes("--dry-run"),
    hook: args.includes("--hook"),
    local: args.includes("--local"),
  };
}

async function askYesNo(
  rl: ReturnType<typeof createInterface>,
  question: string,
  defaultYes: boolean = true
): Promise<boolean> {
  const hint = defaultYes ? "[Y/n]" : "[y/N]";
  const answer = (await rl.question(`${question} ${hint} `)).trim().toLowerCase();
  if (!answer) return defaultYes;
  return answer === "y" || answer === "yes";
}

/**
 * Runs the `zaarvy-mcp init` setup flow.
 */
export async function runInit(options: InitOptions): Promise<InitResult> {
  const homeDir = options.homeDir ?? homedir();
  const repoRoot = options.repoRoot ?? (await resolveRepoRoot());
  const platform = options.platform ?? process.platform;
  const targets = detectClients(homeDir, repoRoot, options.local);
  const detectedTargets = targets.filter((t) => t.detected);

  const configuredClients: string[] = [];
  const skippedClients: Array<{ name: string; reason: string }> = [];

  const interactive = !options.yes && Boolean(process.stdin.isTTY);
  const rl = interactive
    ? createInterface({ input: process.stdin, output: process.stdout })
    : null;

  try {
    console.log(
      options.dryRun
        ? "zaarvy-mcp init (dry-run — no files will be modified)\n"
        : "zaarvy-mcp init — Zero-Friction Setup\n"
    );

    if (detectedTargets.length === 0) {
      console.log("No supported AI client config directories detected.");
      console.log(
        "Tip: Run `npx zaarvy-mcp init --local` to create project-level .cursor/mcp.json, .mcp.json, and opencode.json."
      );
    }

    for (const target of detectedTargets) {
      if (target.parseError) {
        skippedClients.push({
          name: target.name,
          reason: `Malformed JSON (${target.parseError})`,
        });
        console.log(
          `  [skip] ${target.name} (${target.configPath}): invalid JSON (${target.parseError})`
        );
        continue;
      }

      if (target.alreadyConfigured) {
        skippedClients.push({
          name: target.name,
          reason: "Already configured",
        });
        console.log(`  [ok]   ${target.name}: already configured`);
        continue;
      }

      const shouldConfigure = rl
        ? await askYesNo(rl, `Configure ${target.name} (${target.configPath})?`, true)
        : true;

      if (!shouldConfigure) {
        skippedClients.push({ name: target.name, reason: "Declined by user" });
        continue;
      }

      const status = applyClientConfig(
        target.configPath,
        options.dryRun,
        target.format,
        platform
      );
      if (status === "configured") {
        configuredClients.push(target.name);
        console.log(
          `  [${options.dryRun ? "plan" : "done"}] ${target.name} -> ${target.configPath}`
        );
      } else if (status === "error") {
        skippedClients.push({ name: target.name, reason: "Write/parse error" });
      }
    }

    const shouldCreateSkills = rl
      ? await askYesNo(rl, `Initialize .zaarvy/skills/ in ${repoRoot}?`, true)
      : true;
    const createdSkillsDir = shouldCreateSkills
      ? ensureRepoSkillsDir(repoRoot, options.dryRun)
      : false;

    if (createdSkillsDir) {
      console.log(
        `  [${options.dryRun ? "plan" : "done"}] Created ${join(repoRoot, ".zaarvy", "skills")}`
      );
    }

    let wantHook = options.hook;
    if (!wantHook && rl && existsSync(join(repoRoot, ".git"))) {
      wantHook = await askYesNo(
        rl,
        "Install Git pre-commit hook (`npx -y zaarvy-mcp check`)?",
        false
      );
    }

    const hookStatus = wantHook
      ? installPreCommitHook(repoRoot, options.dryRun)
      : "skipped";

    if (hookStatus === "installed") {
      console.log(
        `  [${options.dryRun ? "plan" : "done"}] Installed pre-commit hook in .git/hooks/pre-commit`
      );
    } else if (hookStatus === "already_installed") {
      console.log("  [ok]   Git pre-commit hook already contains zaarvy-mcp check");
    }

    if (configuredClients.length > 0 && !options.dryRun) {
      console.log(
        "\nDone! Restart your AI IDE/CLI to activate zaarvy-mcp."
      );
    }

    return {
      configuredClients,
      skippedClients,
      createdSkillsDir,
      hookStatus,
      dryRun: options.dryRun,
    };
  } finally {
    rl?.close();
  }
}
