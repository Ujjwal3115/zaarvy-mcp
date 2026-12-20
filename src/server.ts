import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { verifyDiffGuard } from "./git/diff.js";
import { resolveRepoRoot } from "./git/repo.js";
import {
  recallProjectContext,
  rememberDecision,
} from "./memory/remi-bridge.js";
import { loadAllSkills } from "./skills/loader.js";
import { matchGuardrails } from "./skills/matcher.js";
import { scaffoldZaarvySkill } from "./skills/scaffolder.js";
import { estimateContextCost } from "./tools/context-cost.js";

export function createZaarvyServer(): McpServer {
  const server = new McpServer({
    name: "zaarvy-mcp",
    version: "0.2.0",
  });

  server.tool(
    "get_task_guardrails",
    "Dynamically fetches only the relevant execution rules (skills) for the task and target files before editing.",
    {
      task_summary: z
        .string()
        .min(1)
        .describe("Short description of what you are about to do."),
      planned_files: z
        .array(z.string())
        .default([])
        .describe("Relative file paths you intend to read or modify."),
    },
    async ({ task_summary, planned_files }) => {
      const repoRoot = await resolveRepoRoot();
      const skills = loadAllSkills(repoRoot);
      const result = matchGuardrails(skills, task_summary, planned_files);

      const payload = {
        repo_root: repoRoot,
        matched_skills: result.matchedSkills.map((s) => ({
          name: s.name,
          source: s.source,
          description: s.description,
        })),
        allowed_files: result.allowedFiles,
        checklist: result.checklistMarkdown,
      };

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "verify_diff_guard",
    "Runs deterministic git status and diff checks before finishing: flags out-of-scope file edits, hardcoded secrets/.env leaks, and missing test updates.",
    {
      allowed_files: z
        .array(z.string())
        .optional()
        .describe(
          "Relative file paths originally in scope for this task. If omitted, scope-drift check is skipped."
        ),
      strict_secrets: z
        .boolean()
        .default(true)
        .describe("Scan newly added diff lines (+) for API keys, tokens, and .env leaks."),
    },
    async ({ allowed_files, strict_secrets }) => {
      const repoRoot = await resolveRepoRoot();
      const report = await verifyDiffGuard({
        repoRoot,
        allowedFiles: allowed_files,
        strictSecrets: strict_secrets,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(report, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "recall_project_context",
    "Retrieves compact architectural decisions, past bug fixes, and recent repo activity from zaarvy-remi (Supabase or SQLite) with git log fallback.",
    {
      query: z
        .string()
        .describe("Keywords, module name, or error message to search."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(25)
        .default(5)
        .describe("Maximum number of entries to return."),
    },
    async ({ query, limit }) => {
      const repoRoot = await resolveRepoRoot();
      const result = await recallProjectContext(repoRoot, query, limit);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "scaffold_zaarvy_skill",
    "Creates a new reusable Markdown guardrail skill inside .zaarvy/skills/ from a learned lesson or repeated mistake.",
    {
      skill_name: z
        .string()
        .min(1)
        .describe("Kebab-case skill name (e.g. 'api-rate-limit')."),
      trigger_patterns: z
        .array(z.string())
        .default(["**/*"])
        .describe("File globs that trigger this skill (e.g. ['src/api/**', '*.py'])."),
      keywords: z
        .array(z.string())
        .optional()
        .describe("Optional task summary keywords that trigger this skill."),
      description: z
        .string()
        .optional()
        .describe("Short one-line description of what this skill enforces."),
      rules_markdown: z
        .string()
        .min(1)
        .describe("Markdown bullet list of rules for this skill."),
    },
    async ({
      skill_name,
      trigger_patterns,
      keywords,
      description,
      rules_markdown,
    }) => {
      const repoRoot = await resolveRepoRoot();
      const created = scaffoldZaarvySkill({
        repoRoot,
        skillName: skill_name,
        triggerPatterns: trigger_patterns,
        keywords,
        description,
        rulesMarkdown: rules_markdown,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                status: "created",
                skill_name: created.skillName,
                file_path: created.filePath,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    "remember_decision",
    "Saves an architectural decision, bug fix, or project lesson into zaarvy-remi (Supabase or local .zaarvy/remi.db).",
    {
      title: z
        .string()
        .min(1)
        .describe("Short title for the decision or fix."),
      content: z
        .string()
        .min(1)
        .describe("Concise explanation of the decision, root cause, or convention."),
      tags: z
        .array(z.string())
        .optional()
        .describe("Optional tags (e.g. ['auth', 'supabase'])."),
    },
    async ({ title, content, tags }) => {
      const repoRoot = await resolveRepoRoot();
      const saved = await rememberDecision(repoRoot, { title, content, tags });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(saved, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "estimate_context_cost",
    "Estimates token cost and line counts before reading large files, recommending targeted line ranges when files exceed budget.",
    {
      files: z
        .array(z.string())
        .min(1)
        .describe("Relative file paths to inspect before reading."),
      max_tokens: z
        .number()
        .int()
        .min(200)
        .max(50000)
        .default(4000)
        .describe("Token budget per file (default 4000)."),
    },
    async ({ files, max_tokens }) => {
      const repoRoot = await resolveRepoRoot();
      const report = estimateContextCost(repoRoot, files, max_tokens);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(report, null, 2),
          },
        ],
      };
    }
  );

  server.resource(
    "skills-index",
    "zaarvy://skills/index",
    {
      description:
        "Catalog of all active built-in, user, and repo-local Zaarvy skills with their trigger globs and keywords.",
      mimeType: "application/json",
    },
    async (uri) => {
      const repoRoot = await resolveRepoRoot();
      const skills = loadAllSkills(repoRoot).map((s) => ({
        name: s.name,
        source: s.source,
        description: s.description,
        globs: s.globs,
        keywords: s.keywords,
        always_apply: s.alwaysApply,
      }));

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify({ repo_root: repoRoot, skills }, null, 2),
          },
        ],
      };
    }
  );

  server.resource(
    "repo-blast-radius",
    "zaarvy://repo/blast-radius",
    {
      description:
        "Current uncommitted git diff summary, changed files, insertion/deletion counts, and secret/test warnings.",
      mimeType: "application/json",
    },
    async (uri) => {
      const repoRoot = await resolveRepoRoot();
      const report = await verifyDiffGuard({ repoRoot, strictSecrets: true });

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(report, null, 2),
          },
        ],
      };
    }
  );

  server.prompt(
    "zaarvy-safe-fix",
    "Pre-wired safe editing workflow: load task guardrails first, make minimal edits, and verify scope before finishing.",
    {
      task: z.string().describe("What needs to be fixed or implemented."),
      files: z
        .string()
        .optional()
        .describe("Comma-separated list of target file paths (optional)."),
    },
    ({ task, files }) => {
      const fileList = files
        ? files
            .split(",")
            .map((f) => f.trim())
            .filter(Boolean)
        : [];

      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Task: ${task}`,
                fileList.length > 0
                  ? `Planned files: ${fileList.join(", ")}`
                  : "Planned files: determine minimal target files first.",
                "",
                "Follow this workflow:",
                "1. Call `get_task_guardrails` with the task summary and planned files.",
                "2. Apply only the minimal edits required, respecting every returned guardrail.",
                "3. Call `verify_diff_guard` with `allowed_files` before concluding.",
                "4. Summarize the exact files changed and any checks run.",
              ].join("\n"),
            },
          },
        ],
      };
    }
  );

  return server;
}
