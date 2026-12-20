# `zaarvy-mcp` Documentation (`v0.2.0`)

`zaarvy-mcp` is a local-first **Model Context Protocol (MCP)** server for AI coding agents. It injects intent-based guardrails instead of static rule dumps, runs deterministic `git diff` and secret checks before an agent finishes, and optionally bridges project memory via `zaarvy-remi` (or falls back to `git log` with zero setup).

---

## 1. Requirements

- **Node.js `>= 22.0.0`** (uses built-in `node:sqlite` and `fetch` — zero native C++ `node-gyp` compilation, zero Docker).
- **Git** (optional for `get_task_guardrails`, required for `verify_diff_guard` and `zaarvy-mcp check`).
- **Transport:** MCP `stdio` (`StdioServerTransport`), compatible with Antigravity, Claude Code, Cursor, OpenCode, Windsurf, Gemini CLI, and Python (`mcp` SDK `stdio_client`).
- **Supported Ecosystems:** JavaScript/TypeScript (`vitest`/`jest`, Prisma, Drizzle) and Python (`pytest`, FastAPI, `alembic/`).

---

## 2. Installation & Setup

### Recommended: 5-Second Auto Setup
```bash
npx -y zaarvy-mcp init
```

**Flags:**
- `--yes` / `-y`: Accept defaults without prompting
- `--hook`: Install `.git/hooks/pre-commit` running `npx -y zaarvy-mcp check`
- `--local`: Write project-local `.cursor/mcp.json`, `.mcp.json`, and `opencode.json`
- `--dry-run`: Preview all changes without writing any files

### Global Install (Optional)
```bash
npm install -g zaarvy-mcp
zaarvy-mcp --version
zaarvy-mcp doctor
```

---

## 3. Supported AI Clients & Config Paths

| Client | Global Config Path | Project-Local Path (`--local`) | Schema Format |
| :--- | :--- | :--- | :--- |
| **Antigravity** | `~/.gemini/config/mcp_config.json` | — | `mcpServers` |
| **Cursor** | `~/.cursor/mcp.json` | `.cursor/mcp.json` | `mcpServers` |
| **Claude Code** | `~/.claude.json` | `.mcp.json` | `mcpServers` |
| **OpenCode** | `~/.config/opencode/opencode.json` | `opencode.json` | `mcp.servers` (`type: "local"`) |
| **Windsurf** | `~/.codeium/windsurf/mcp_config.json` | — | `mcpServers` |
| **Gemini CLI** | `~/.gemini/settings.json` | — | `mcpServers` |

*(On Windows, `zaarvy-mcp init` automatically uses `npx.cmd` so GUI apps spawn cleanly.)*

> **Config Safety & Rollback:**
> - **Non-destructive JSON merge:** `zaarvy-mcp init` parses existing config files and merges *only* the `"zaarvy"` key into `mcpServers` (or `mcp.servers` for OpenCode). Existing servers and settings are preserved, and malformed JSON files are skipped without overwriting. *(Note: it does not create `.bak` files—run `npx -y zaarvy-mcp init --dry-run` first to preview every file change without writing.)*
> - **Git hook behavior:** Passing `--hook` (or accepting the prompt) creates `.git/hooks/pre-commit` or appends `npx -y zaarvy-mcp check` to an existing hook.
> - **How to undo / uninstall:**
>   1. Remove the `"zaarvy"` entry under `mcpServers` (or `mcp.servers` in OpenCode) from your client's config JSON.
>   2. Remove the `npx -y zaarvy-mcp check` line from `.git/hooks/pre-commit` (or delete `.git/hooks/pre-commit` if Zaarvy created it).
>   3. Optionally delete `.zaarvy/` from your repository.

### Python MCP Client (`mcp` SDK)
```python
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

server = StdioServerParameters(command="npx", args=["-y", "zaarvy-mcp"])
```

---

## 4. Auto-Run Workflow (Recommended)

Add this snippet to your AI client's global instructions (`~/.gemini/GEMINI.md`, `~/.claude/CLAUDE.md`, or `.cursorrules`) so your agent invokes guardrails automatically:

```markdown
## Zaarvy Guardrails (Auto-Run)
- Before editing code, always call `get_task_guardrails` with the task summary and planned files.
- Before finishing any code change, always call `verify_diff_guard` with `allowed_files` and fix any `FAIL` violations.
- When debugging or making architectural changes, check `recall_project_context` first and save key decisions with `remember_decision`.
```

---

## 5. MCP Primitives Reference

### Tools (6)
1. **`get_task_guardrails(task_summary, planned_files)`** — Matches file globs (`picomatch`) and word-boundary keywords against bundled + `~/.zaarvy/skills/` + `.zaarvy/skills/` and returns only the relevant skill checklist and `allowed_files`.
2. **`verify_diff_guard(allowed_files?, strict_secrets?)`** — Inspects `git status`, `git diff`, and untracked new files for scope drift, leaked secrets/`.env` edits, and missing test updates. Returns `{ status: "PASS" | "WARN" | "FAIL", changed_files, insertions, deletions, violations, next_actions }`.
3. **`recall_project_context(query, limit?)`** — Queries optional `zaarvy-remi` memory (Supabase -> Local SQLite -> `git log` fallback).
4. **`remember_decision(title, content, tags?)`** — Saves architectural decisions or bug fixes to Supabase or local SQLite (`work_logs` if using `zaarvy-remi`, or `remi_memories`).
5. **`estimate_context_cost(files, max_tokens?)`** — Estimates `{ lines, bytes, estimated_tokens, over_budget, recommendation }` per file before reading large files.
6. **`scaffold_zaarvy_skill(skill_name, trigger_patterns, rules_markdown, keywords?, description?)`** — Writes a reusable skill file into `.zaarvy/skills/<skill_name>.md`.

### Resources (2) & Prompt (1)
- **`zaarvy://skills/index`** — Catalog of all active skills (`repo > user > bundled` precedence)
- **`zaarvy://repo/blast-radius`** — Current uncommitted diff summary and warnings
- **`/zaarvy-safe-fix`** — Pre-wired safe editing workflow prompt (`get_task_guardrails` -> minimal edit -> `verify_diff_guard`)

---

## 6. Custom Skills

`zaarvy-mcp` ships with 5 bundled skills (`diff-scope-lock`, `env-guard`, `schema-migration-check`, `test-before-done`, `error-boundary-craft`) and loads custom Markdown skills from:
1. `.zaarvy/skills/*.md` (repo-local, highest priority)
2. `~/.zaarvy/skills/*.md` (user-global)
3. Bundled skills (default)

Use `scaffold_zaarvy_skill` or create `.zaarvy/skills/<name>.md` directly with `trigger_patterns` and `keywords` frontmatter.

---

## 7. Optional `zaarvy-remi` Memory Integration

`zaarvy-remi` is **completely optional**—`recall_project_context` works out of the box with a zero-config `git log` fallback even if you never install `zaarvy-remi` or create a database. When configured, `zaarvy-mcp` resolves your memory backend in this exact precedence order:

1. **Supabase (Cloud, if configured):**
   - Environment variables: `ZAARVY_SUPABASE_URL` / `SUPABASE_URL` + `ZAARVY_SUPABASE_KEY` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` (table via `ZAARVY_SUPABASE_TABLE`, default `remi_memories`)
   - Repo config: `.zaarvy/config.json` (`supabaseUrl`, `supabaseKey`, `supabaseTable`)
   - Global `zaarvy-remi` config: `~/.remi/config.json` (`dbType: "supabase"`, used when repo-local `.zaarvy/remi.db` does not exist; defaults table to `work_logs` + `projects`)
2. **Local SQLite (`node:sqlite` + FTS5):**
   - `ZAARVY_REMI_DB` environment variable
   - `.zaarvy/config.json` (`sqlitePath`)
   - Repo-local `.zaarvy/remi.db` (if present)
   - Global `zaarvy-remi` DB `~/.remi/remi.db` (`projects`, `work_logs`, `work_logs_fts`, if present)
   - Default fallback path `.zaarvy/remi.db` (auto-initialized on `remember_decision`)
3. **Zero-Config `git log` Fallback:**
   - `git log --grep` runs automatically whenever neither Supabase nor an existing SQLite database is present (or if a query fails).

---

## 8. Security, Telemetry & Data Boundary

- **100% Local Execution:** `get_task_guardrails`, `verify_diff_guard` (diff inspection, scope checks, and secret scanning), `estimate_context_cost`, `scaffold_zaarvy_skill`, and `zaarvy-mcp check` run completely locally on your machine.
- **Zero Zaarvy Telemetry:** No source code, git diffs, file contents, detected secrets, or usage metrics are ever sent to Zaarvy servers.
- **Your Own Supabase Only:** The only outbound network request occurs if *you* configure Supabase credentials (`ZAARVY_SUPABASE_URL`, `.zaarvy/config.json`, or `~/.remi/config.json`), in which case `recall_project_context` and `remember_decision` communicate directly with *your own* Supabase project over REST.

---

## 9. CLI Command Reference

- `zaarvy-mcp` — Start MCP server over `stdio`
- `zaarvy-mcp init [--yes] [--hook] [--local] [--dry-run]` — Auto-configure AI IDEs, `.zaarvy/skills/`, and pre-commit hook
- `zaarvy-mcp check [--no-secrets]` — Run `verify_diff_guard` in terminal/CI (exits `1` on `FAIL`)
- `zaarvy-mcp doctor` — Print diagnostics for Node, Git, Remi backend, skills, and wired AI clients
- `zaarvy-mcp --version` / `-v` — Print package version
- `zaarvy-mcp --help` / `-h` — Print CLI usage
