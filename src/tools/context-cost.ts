import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

export interface FileContextEstimate {
  file: string;
  exists: boolean;
  is_binary: boolean;
  bytes: number;
  lines: number;
  estimated_tokens: number;
  over_budget: boolean;
  recommendation: string;
}

export interface ContextCostReport {
  max_tokens_per_file: number;
  total_estimated_tokens: number;
  files: FileContextEstimate[];
}

/**
 * Estimates token cost before reading files so agents follow Context-Diet practices.
 */
export function estimateContextCost(
  repoRoot: string,
  files: string[],
  maxTokens: number = 4000
): ContextCostReport {
  let totalTokens = 0;
  const estimates: FileContextEstimate[] = [];

  for (const relPath of files) {
    const normalized = relPath.replace(/\\/g, "/");
    const absPath = resolve(repoRoot, normalized);

    if (!existsSync(absPath)) {
      estimates.push({
        file: normalized,
        exists: false,
        is_binary: false,
        bytes: 0,
        lines: 0,
        estimated_tokens: 0,
        over_budget: false,
        recommendation: "File not found.",
      });
      continue;
    }

    const stats = statSync(absPath);
    if (!stats.isFile()) {
      estimates.push({
        file: normalized,
        exists: false,
        is_binary: false,
        bytes: 0,
        lines: 0,
        estimated_tokens: 0,
        over_budget: false,
        recommendation: "Path is not a regular file.",
      });
      continue;
    }

    const buf = readFileSync(absPath);
    const isBinary = buf.includes(0);
    if (isBinary) {
      estimates.push({
        file: normalized,
        exists: true,
        is_binary: true,
        bytes: stats.size,
        lines: 0,
        estimated_tokens: 0,
        over_budget: true,
        recommendation: "Binary file — do not load into LLM context.",
      });
      continue;
    }

    const text = buf.toString("utf8");
    const lines = text.split(/\r?\n/).length;
    const estimatedTokens = Math.ceil(text.length / 4);
    const overBudget = estimatedTokens > maxTokens;
    totalTokens += estimatedTokens;

    estimates.push({
      file: normalized,
      exists: true,
      is_binary: false,
      bytes: stats.size,
      lines,
      estimated_tokens: estimatedTokens,
      over_budget: overBudget,
      recommendation: overBudget
        ? `Exceeds ${maxTokens} token budget (~${estimatedTokens} tokens, ${lines} lines). Search with rg/grep first and read targeted 100-150 line ranges.`
        : "Safe to read within token budget.",
    });
  }

  return {
    max_tokens_per_file: maxTokens,
    total_estimated_tokens: totalTokens,
    files: estimates,
  };
}
