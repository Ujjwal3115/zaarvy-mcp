import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("MCP stdio end-to-end", () => {
  it("lists all tools, resources, and prompts and executes get_task_guardrails", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve("dist/index.js")],
      cwd: process.cwd(),
    });

    const client = new Client({
      name: "zaarvy-e2e-test",
      version: "0.1.0",
    });

    await client.connect(transport);
    try {
      const toolsRes = await client.listTools();
      const toolNames = toolsRes.tools.map((t) => t.name);
      expect(toolNames).toContain("get_task_guardrails");
      expect(toolNames).toContain("verify_diff_guard");
      expect(toolNames).toContain("recall_project_context");
      expect(toolNames).toContain("scaffold_zaarvy_skill");

      const resourcesRes = await client.listResources();
      const resourceUris = resourcesRes.resources.map((r) => r.uri);
      expect(resourceUris).toContain("zaarvy://skills/index");
      expect(resourceUris).toContain("zaarvy://repo/blast-radius");

      const promptsRes = await client.listPrompts();
      expect(promptsRes.prompts.map((p) => p.name)).toContain("zaarvy-safe-fix");

      const toolCall = await client.callTool({
        name: "get_task_guardrails",
        arguments: {
          task_summary: "Add FastAPI auth route",
          planned_files: ["app/api/auth.py"],
        },
      });

      const firstText = (toolCall.content as Array<{ type: string; text?: string }>)[0]?.text ?? "";
      const parsed = JSON.parse(firstText) as {
        matched_skills: Array<{ name: string }>;
      };
      const matchedNames = parsed.matched_skills.map((s) => s.name);
      expect(matchedNames).toContain("diff-scope-lock");
      expect(matchedNames).toContain("env-guard");
      expect(matchedNames).toContain("error-boundary-craft");
    } finally {
      await client.close();
    }
  }, 15000);
});
