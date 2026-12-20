<p align="center">
  <img src="./assets/zaarvy-mcp-banner.jpg" alt="zaarvy-mcp — Local-First MCP Server for AI Coding Agent Guardrails, Git Diff Secret Scanning, and Project Memory" width="100%" />
</p>

<h1 align="center">zaarvy-mcp</h1>

<p align="center">
  <strong>The portable seatbelt, dynamic rulebook, and project memory for every AI coding agent.</strong><br />
  Intent-based skill guardrails, deterministic <code>git diff</code> &amp; secret checks, and optional <code>zaarvy-remi</code> memory for <strong>Antigravity, Claude Code, Cursor, OpenCode, Windsurf, Gemini CLI, and Python</strong>.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/zaarvy-mcp"><img src="https://img.shields.io/npm/v/zaarvy-mcp?color=D0D02D&label=npm" alt="npm version" /></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D22.0.0-brightgreen" alt="Node.js >= 22.0.0" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License" /></a>
  <a href="https://zaarvy.in/packages/mcp"><img src="https://img.shields.io/badge/ecosystem-zaarvy.in-black" alt="Zaarvy Ecosystem" /></a>
</p>

---

## Why `zaarvy-mcp`?

AI coding agents are fast, but without guardrails they burn context tokens and ship avoidable mistakes:

| Challenge | Before | With `zaarvy-mcp` |
| :--- | :--- | :--- |
| **Static Rule Bloat** | Dumping 500+ lines of `CLAUDE.md` / `.cursorrules` every turn | **`get_task_guardrails`** injects only skills matching your task and file globs |
| **Unverified Edits & Leaks** | Agents edit out-of-scope files or leak API keys in new files | **`verify_diff_guard`** deterministically checks scope, secrets (including untracked files), and tests |
| **Vendor-Locked Memory** | Architectural decisions stay trapped in one IDE or need Docker | **Optional `zaarvy-remi`** (local SQLite FTS5 or your Supabase) + zero-config `git log` fallback |
| **Manual IDE Setup** | Hand-editing MCP JSON configs across multiple AI tools | **`npx -y zaarvy-mcp init`** auto-detects and wires your AI IDEs in 5 seconds |

---

## Quickstart

### 1. One-Command Auto Setup (Recommended)

Auto-detects **Antigravity, Cursor, Claude Code, OpenCode, Windsurf, and Gemini CLI**, safely merges only the `"zaarvy"` key into existing config JSON (with Windows `npx.cmd` and OpenCode `mcp.servers` support), and initializes `.zaarvy/skills/`:

```bash
npx -y zaarvy-mcp init
```

Common flags:
- `npx -y zaarvy-mcp init --dry-run` — Preview all planned changes without writing files
- `npx -y zaarvy-mcp init --yes --hook` — Non-interactive setup + Git `pre-commit` hook
- `npx -y zaarvy-mcp init --local` — Write project-local `.cursor/mcp.json`, `.mcp.json`, and `opencode.json`

### 2. Standalone CLI & CI Gate (`check` & `doctor`)

Run the deterministic diff & secret guard directly in your terminal, Git `pre-commit` hook, or CI pipeline (exits `1` on `FAIL` for secret leaks or `.env` edits):

```bash
npx -y zaarvy-mcp check
npx -y zaarvy-mcp doctor
```

### 3. Manual MCP Client Config (Optional)

```json
{
  "mcpServers": {
    "zaarvy": {
      "command": "npx",
      "args": ["-y", "zaarvy-mcp"]
    }
  }
}
```

### 4. Python MCP Client (`mcp` SDK)

```python
import asyncio
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def main():
    server = StdioServerParameters(command="npx", args=["-y", "zaarvy-mcp"])
    async with stdio_client(server) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            result = await session.call_tool(
                "get_task_guardrails",
                {"task_summary": "Add FastAPI auth endpoint", "planned_files": ["app/api/auth.py"]},
            )
            print(result)

asyncio.run(main())
```

---

## MCP Primitives

### Tools (6)
- **`get_task_guardrails(task_summary, planned_files)`** — Matches file globs (`picomatch`) and word-boundary keywords against bundled skills (`diff-scope-lock`, `env-guard`, `schema-migration-check`, `test-before-done`, `error-boundary-craft`) plus `~/.zaarvy/skills/*.md` and `.zaarvy/skills/*.md`.
- **`verify_diff_guard(allowed_files?, strict_secrets?)`** — Inspects `git status`, `git diff`, and untracked new files for scope drift, hardcoded secrets/`.env` leaks, and missing test updates (`vitest`/`jest`/`pytest`).
- **`recall_project_context(query, limit?)`** — Queries optional `zaarvy-remi` memory (**Supabase** → **Local SQLite** via `node:sqlite` + FTS5 → zero-config **`git log`** fallback).
- **`remember_decision(title, content, tags?)`** — Saves architectural decisions and bug fixes to your configured Supabase project or local SQLite (`.zaarvy/remi.db` / `~/.remi/remi.db`).
- **`estimate_context_cost(files, max_tokens?)`** — Estimates token and line counts before reading large files and recommends targeted line ranges.
- **`scaffold_zaarvy_skill(skill_name, trigger_patterns, rules_markdown, ...)`** — Writes a reusable Markdown skill into `.zaarvy/skills/`.

### Resources (2) & Prompt (1)
- **`zaarvy://skills/index`** — Live catalog of all active skills (`repo > user > bundled` precedence)
- **`zaarvy://repo/blast-radius`** — Current uncommitted diff summary and warnings
- **`/zaarvy-safe-fix`** — Pre-wired workflow prompt (`get_task_guardrails` → minimal edit → `verify_diff_guard`)

---

## Privacy, Security & Config Safety

- **100% Local Execution:** `get_task_guardrails`, `verify_diff_guard`, `estimate_context_cost`, `scaffold_zaarvy_skill`, and `zaarvy-mcp check` run completely locally.
- **Zero Zaarvy Telemetry:** No source code, git diffs, secrets, or usage metrics are ever sent to Zaarvy servers. Outbound requests occur *only* if you configure your own Supabase project for `zaarvy-remi`.
- **Safe Config Merging & Rollback:** `zaarvy-mcp init` merges only the `"zaarvy"` key into existing client JSON (skipping malformed JSON). Use `--dry-run` to preview first, and remove the `"zaarvy"` key (or `.git/hooks/pre-commit` line) at any time to uninstall.

---

## Documentation & Ecosystem

- **Full Technical Documentation:** [DOCS.md](./DOCS.md)
- **Website & Package Page:** [zaarvy.in/packages/mcp](https://zaarvy.in/packages/mcp)
- **Sibling Package (`zaarvy-remi`):** [zaarvy.in/packages/remi](https://zaarvy.in/packages/remi) — Local-first SQLite FTS5 memory & work graph CLI
- **GitHub:** [github.com/Ujjwal3115/zaarvy-mcp](https://github.com/Ujjwal3115/zaarvy-mcp)
- **npm:** [npmjs.com/package/zaarvy-mcp](https://www.npmjs.com/package/zaarvy-mcp)

Built by **Zaarvy Technologies** ([zaarvy.in](https://zaarvy.in)) and maintained by **Ujjwal** ([@Ujjwal3115](https://github.com/Ujjwal3115)).

---

## License

MIT — Copyright © 2026 [Zaarvy Technologies](https://zaarvy.in)
