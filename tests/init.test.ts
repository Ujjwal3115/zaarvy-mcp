import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyClientConfig,
  detectClients,
  runInit,
} from "../src/cli/init.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("zaarvy-mcp init", () => {
  it("detects only existing client directories and preserves existing mcpServers", () => {
    const home = mkdtempSync(join(tmpdir(), "zaarvy-home-"));
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-repo-"));
    tempDirs.push(home, repo);

    // Only Cursor exists, with an existing MCP server
    const cursorDir = join(home, ".cursor");
    mkdirSync(cursorDir, { recursive: true });
    const cursorConfig = join(cursorDir, "mcp.json");
    writeFileSync(
      cursorConfig,
      JSON.stringify({ mcpServers: { other: { command: "echo" } } }, null, 2),
      "utf8"
    );

    const detected = detectClients(home, repo).filter((c) => c.detected);
    expect(detected.map((c) => c.id)).toEqual(["cursor"]);
    expect(detected[0]?.alreadyConfigured).toBe(false);

    const status = applyClientConfig(cursorConfig, false, "mcpServers", "linux");
    expect(status).toBe("configured");

    const updated = JSON.parse(readFileSync(cursorConfig, "utf8")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(updated.mcpServers.other).toEqual({ command: "echo" });
    expect(updated.mcpServers.zaarvy).toEqual({
      command: "npx",
      args: ["-y", "zaarvy-mcp"],
    });

    // Idempotent second run
    expect(
      applyClientConfig(cursorConfig, false, "mcpServers", "linux")
    ).toBe("already_configured");
  });

  it("writes OpenCode mcp.servers schema and uses npx.cmd on win32", () => {
    const home = mkdtempSync(join(tmpdir(), "zaarvy-opencode-"));
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-repo-"));
    tempDirs.push(home, repo);

    const opencodeDir = join(home, ".config", "opencode");
    mkdirSync(opencodeDir, { recursive: true });
    const opencodePath = join(opencodeDir, "opencode.json");
    writeFileSync(
      opencodePath,
      JSON.stringify({ $schema: "https://opencode.ai/config.json" }, null, 2),
      "utf8"
    );

    const status = applyClientConfig(opencodePath, false, "opencode", "win32");
    expect(status).toBe("configured");

    const updated = JSON.parse(readFileSync(opencodePath, "utf8")) as {
      mcp: { servers: { zaarvy: { type: string; command: string[] } } };
    };
    expect(updated.mcp.servers.zaarvy).toEqual({
      type: "local",
      command: ["npx.cmd", "-y", "zaarvy-mcp"],
    });
  });

  it("skips malformed JSON configs safely", () => {
    const home = mkdtempSync(join(tmpdir(), "zaarvy-badjson-"));
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-repo-"));
    tempDirs.push(home, repo);

    const geminiDir = join(home, ".gemini");
    mkdirSync(geminiDir, { recursive: true });
    const badPath = join(geminiDir, "settings.json");
    writeFileSync(badPath, "{ invalid json", "utf8");

    const detected = detectClients(home, repo).filter((c) => c.detected);
    expect(detected[0]?.parseError).toBeDefined();
    expect(applyClientConfig(badPath, false)).toBe("error");
    expect(readFileSync(badPath, "utf8")).toBe("{ invalid json");
  });

  it("supports --dry-run and --yes --hook end-to-end with Antigravity .gemini/config", async () => {
    const home = mkdtempSync(join(tmpdir(), "zaarvy-e2e-home-"));
    const repo = mkdtempSync(join(tmpdir(), "zaarvy-e2e-repo-"));
    tempDirs.push(home, repo);

    mkdirSync(join(home, ".gemini", "config"), { recursive: true });
    mkdirSync(join(repo, ".git", "hooks"), { recursive: true });

    // Dry run writes nothing
    const dryRes = await runInit({
      yes: true,
      dryRun: true,
      hook: true,
      local: false,
      homeDir: home,
      repoRoot: repo,
      platform: "win32",
    });
    expect(dryRes.configuredClients).toContain("Antigravity");
    expect(
      existsSync(join(home, ".gemini", "config", "mcp_config.json"))
    ).toBe(false);
    expect(existsSync(join(repo, ".zaarvy", "skills"))).toBe(false);
    expect(existsSync(join(repo, ".git", "hooks", "pre-commit"))).toBe(false);

    // Real run writes config, .zaarvy/skills, and pre-commit hook
    const realRes = await runInit({
      yes: true,
      dryRun: false,
      hook: true,
      local: false,
      homeDir: home,
      repoRoot: repo,
      platform: "win32",
    });
    expect(realRes.configuredClients).toContain("Antigravity");
    expect(realRes.createdSkillsDir).toBe(true);
    expect(realRes.hookStatus).toBe("installed");

    const written = JSON.parse(
      readFileSync(join(home, ".gemini", "config", "mcp_config.json"), "utf8")
    ) as { mcpServers: { zaarvy: { command: string } } };
    expect(written.mcpServers.zaarvy.command).toBe("npx.cmd");
    expect(existsSync(join(repo, ".zaarvy", "skills"))).toBe(true);
    expect(
      readFileSync(join(repo, ".git", "hooks", "pre-commit"), "utf8")
    ).toContain("npx -y zaarvy-mcp check");
  });
});
