import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { runDoctorCli } from "./cli/doctor.js";
import { parseInitArgs, runInit } from "./cli/init.js";
import { verifyDiffGuard } from "./git/diff.js";
import { resolveRepoRoot } from "./git/repo.js";
import { createZaarvyServer } from "./server.js";

async function runCliCheck(args: string[]): Promise<void> {
  const strictSecrets = !args.includes("--no-secrets");
  const repoRoot = await resolveRepoRoot();
  const report = await verifyDiffGuard({
    repoRoot,
    strictSecrets,
  });

  console.log(JSON.stringify(report, null, 2));
  if (report.status === "FAIL") {
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.includes("--version") || args.includes("-v")) {
    console.log("0.2.0");
    return;
  }

  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      [
        "zaarvy-mcp — Local Skill, Diff-Guard & Context Router",
        "",
        "Usage:",
        "  zaarvy-mcp                        Start MCP server over stdio",
        "  zaarvy-mcp init [flags]           Auto-configure AI IDEs, .zaarvy/, and pre-commit hook",
        "    --yes, -y                       Accept defaults without prompting",
        "    --hook                          Install Git pre-commit hook",
        "    --local                         Write project-local .cursor/mcp.json, .mcp.json, opencode.json",
        "    --dry-run                       Preview changes without writing files",
        "  zaarvy-mcp check [--no-secrets]   Run deterministic diff & secret guard on working tree",
        "  zaarvy-mcp doctor                 Check Node, Git, Remi backend, skills, and wired AI clients",
        "  zaarvy-mcp --version, -v          Show version",
        "  zaarvy-mcp --help, -h             Show this help message",
      ].join("\n")
    );
    return;
  }

  if (args[0] === "init") {
    const options = parseInitArgs(args.slice(1));
    await runInit(options);
    return;
  }

  if (args[0] === "check") {
    await runCliCheck(args.slice(1));
    return;
  }

  if (args[0] === "doctor") {
    await runDoctorCli();
    return;
  }

  const server = createZaarvyServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("zaarvy-mcp fatal error:", err);
  process.exit(1);
});
