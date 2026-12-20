import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface RemiMemoryEntry {
  id?: string;
  title?: string;
  content: string;
  tags?: string[];
  created_at?: string;
  source: "supabase" | "sqlite" | "git-log";
}

export interface RemiRecallResult {
  backend: "supabase" | "sqlite" | "git-log";
  query: string;
  entries: RemiMemoryEntry[];
  warnings?: string[];
}

export interface RemiConfig {
  supabaseUrl?: string;
  supabaseKey?: string;
  supabaseTable?: string;
  sqlitePath?: string;
}

export function loadRemiConfig(
  repoRoot: string,
  homeDir: string = homedir()
): RemiConfig {
  let fileConfig: Partial<RemiConfig> = {};
  const zaarvyConfigPath = join(repoRoot, ".zaarvy", "config.json");
  if (existsSync(zaarvyConfigPath)) {
    try {
      const raw = readFileSync(zaarvyConfigPath, "utf8");
      fileConfig = JSON.parse(raw) as Partial<RemiConfig>;
    } catch {
      // Ignore malformed config
    }
  }

  // Also read global zaarvy-remi config (~/.remi/config.json) if present
  let globalRemiConfig: {
    dbType?: string;
    supabaseUrl?: string;
    supabaseKey?: string;
  } = {};
  const remiConfigPath = join(homeDir, ".remi", "config.json");
  if (existsSync(remiConfigPath)) {
    try {
      const raw = readFileSync(remiConfigPath, "utf8");
      globalRemiConfig = JSON.parse(raw) as typeof globalRemiConfig;
    } catch {
      // Ignore malformed global config
    }
  }

  const repoDb = join(repoRoot, ".zaarvy", "remi.db");
  const globalRemiDb = join(homeDir, ".remi", "remi.db");
  const hasRepoLocalDb = existsSync(repoDb);
  const defaultSqlitePath = hasRepoLocalDb
    ? repoDb
    : existsSync(globalRemiDb)
      ? globalRemiDb
      : repoDb;

  const useGlobalSupabase =
    !hasRepoLocalDb &&
    globalRemiConfig.dbType === "supabase" &&
    globalRemiConfig.supabaseUrl &&
    globalRemiConfig.supabaseKey;

  return {
    supabaseUrl:
      process.env.ZAARVY_SUPABASE_URL ??
      process.env.SUPABASE_URL ??
      fileConfig.supabaseUrl ??
      (useGlobalSupabase ? globalRemiConfig.supabaseUrl : undefined),
    supabaseKey:
      process.env.ZAARVY_SUPABASE_KEY ??
      process.env.SUPABASE_ANON_KEY ??
      process.env.SUPABASE_SERVICE_ROLE_KEY ??
      fileConfig.supabaseKey ??
      (useGlobalSupabase ? globalRemiConfig.supabaseKey : undefined),
    supabaseTable:
      process.env.ZAARVY_SUPABASE_TABLE ??
      fileConfig.supabaseTable ??
      (useGlobalSupabase ? "work_logs" : "remi_memories"),
    sqlitePath:
      process.env.ZAARVY_REMI_DB ??
      fileConfig.sqlitePath ??
      defaultSqlitePath,
  };
}

/**
 * Queries Supabase REST API for matching project memories.
 */
export async function querySupabaseRemi(
  config: Required<Pick<RemiConfig, "supabaseUrl" | "supabaseKey" | "supabaseTable">>,
  query: string,
  limit: number,
  fetchImpl: typeof fetch = fetch
): Promise<RemiMemoryEntry[]> {
  const baseUrl = config.supabaseUrl.replace(/\/+$/, "");
  const cleanQuery = query.replace(/[*(),]/g, " ").trim();
  const isWorkLogs = config.supabaseTable === "work_logs";

  const params = new URLSearchParams({
    select: isWorkLogs
      ? "id,action_summary,tags,created_at,projects(name)"
      : "id,title,content,tags,created_at",
    limit: String(limit),
    order: "created_at.desc",
  });
  if (cleanQuery) {
    params.set(
      "or",
      isWorkLogs
        ? `(action_summary.ilike.*${cleanQuery}*,tags.ilike.*${cleanQuery}*)`
        : `(title.ilike.*${cleanQuery}*,content.ilike.*${cleanQuery}*)`
    );
  }

  const response = await fetchImpl(
    `${baseUrl}/rest/v1/${encodeURIComponent(config.supabaseTable)}?${params.toString()}`,
    {
      headers: {
        apikey: config.supabaseKey,
        Authorization: `Bearer ${config.supabaseKey}`,
        Accept: "application/json",
      },
    }
  );

  if (!response.ok) {
    throw new Error(`Supabase REST error: ${response.status} ${response.statusText}`);
  }

  const rows = (await response.json()) as Array<Record<string, unknown>>;
  return rows.map((row) => {
    const proj = row.projects as { name?: string } | undefined;
    return {
      id: row.id !== undefined ? String(row.id) : undefined,
      title:
        typeof row.title === "string"
          ? row.title
          : proj?.name
            ? String(proj.name)
            : undefined,
      content:
        typeof row.content === "string"
          ? row.content
          : typeof row.action_summary === "string"
            ? row.action_summary
            : typeof row.summary === "string"
              ? row.summary
              : JSON.stringify(row),
      tags: Array.isArray(row.tags)
        ? row.tags.map(String)
        : typeof row.tags === "string" && row.tags
          ? row.tags.split(",").map((t) => t.trim())
          : undefined,
      created_at: typeof row.created_at === "string" ? row.created_at : undefined,
      source: "supabase" as const,
    };
  });
}

/**
 * Queries a local SQLite database (.zaarvy/remi.db) using Node 22 built-in node:sqlite.
 */
export async function querySqliteRemi(
  dbPath: string,
  query: string,
  limit: number
): Promise<RemiMemoryEntry[]> {
  const sqliteModule = "node:sqlite";
  const { DatabaseSync } = (await import(
    sqliteModule
  )) as typeof import("node:sqlite");
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('table', 'view')"
      )
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name));

    const preferredTables = [
      "work_logs_fts",
      "work_logs",
      "memories_fts",
      "remi_memories_fts",
      "remi_memories",
      "memories",
    ];
    const targetTable = preferredTables.find((t) => tableNames.has(t));
    if (!targetTable) {
      return [];
    }

    const columns = db
      .prepare(`PRAGMA table_info(${targetTable})`)
      .all() as Array<{ name: string }>;
    const colNames = new Set(columns.map((c) => c.name));

    const contentCol = colNames.has("content")
      ? "content"
      : colNames.has("action_summary")
        ? "action_summary"
        : colNames.has("body")
          ? "body"
          : colNames.has("summary")
            ? "summary"
            : null;
    if (!contentCol) return [];

    const hasTitle = colNames.has("title");
    const hasProjectName = colNames.has("project_name");
    const hasCreatedAt = colNames.has("created_at");
    const isFts = targetTable.endsWith("_fts");

    const idExpr = colNames.has("id")
      ? "id"
      : colNames.has("log_id")
        ? "log_id AS id"
        : "rowid AS id";
    const titleExpr = hasTitle
      ? "title"
      : hasProjectName
        ? "project_name AS title"
        : "NULL AS title";

    const selectCols = [
      idExpr,
      titleExpr,
      `${contentCol} AS content`,
      hasCreatedAt ? "created_at" : "NULL AS created_at",
    ].join(", ");

    let rows: Array<Record<string, unknown>>;
    if (isFts && query.trim()) {
      const ftsQuery = sanitizeFtsQuery(query);
      if (ftsQuery) {
        try {
          rows = db
            .prepare(
              `SELECT ${selectCols} FROM ${targetTable} WHERE ${targetTable} MATCH ? LIMIT ?`
            )
            .all(ftsQuery, limit) as Array<Record<string, unknown>>;
        } catch {
          const like = `%${query.trim()}%`;
          rows = db
            .prepare(
              `SELECT ${selectCols} FROM ${targetTable} WHERE ${contentCol} LIKE ? LIMIT ?`
            )
            .all(like, limit) as Array<Record<string, unknown>>;
        }
      } else {
        rows = db
          .prepare(`SELECT ${selectCols} FROM ${targetTable} LIMIT ?`)
          .all(limit) as Array<Record<string, unknown>>;
      }
    } else if (query.trim()) {
      const like = `%${query.trim()}%`;
      const whereClause = hasTitle
        ? `(title LIKE ? OR ${contentCol} LIKE ?)`
        : `${contentCol} LIKE ?`;
      const params = hasTitle ? [like, like, limit] : [like, limit];
      rows = db
        .prepare(
          `SELECT ${selectCols} FROM ${targetTable} WHERE ${whereClause} ${hasCreatedAt ? "ORDER BY created_at DESC" : ""} LIMIT ?`
        )
        .all(...params) as Array<Record<string, unknown>>;
    } else {
      rows = db
        .prepare(
          `SELECT ${selectCols} FROM ${targetTable} ${hasCreatedAt ? "ORDER BY created_at DESC" : ""} LIMIT ?`
        )
        .all(limit) as Array<Record<string, unknown>>;
    }

    return rows.map((row) => ({
      id: row.id !== undefined && row.id !== null ? String(row.id) : undefined,
      title: typeof row.title === "string" ? row.title : undefined,
      content: String(row.content ?? ""),
      created_at: typeof row.created_at === "string" ? row.created_at : undefined,
      source: "sqlite" as const,
    }));
  } finally {
    db.close();
  }
}

/**
 * Falls back to searching recent Git commits when no Remi database is configured.
 */
export async function queryGitLogFallback(
  repoRoot: string,
  query: string,
  limit: number
): Promise<RemiMemoryEntry[]> {
  const args = ["log", `-n`, String(limit), "--pretty=format:%h|%cs|%s"];
  if (query.trim()) {
    args.push(`--grep=${query.trim()}`, "-i");
  }

  let stdout = "";
  try {
    ({ stdout } = await execFileAsync("git", args, { cwd: repoRoot }));
    if (!stdout.trim() && query.trim()) {
      ({ stdout } = await execFileAsync(
        "git",
        ["log", `-n`, String(limit), "--pretty=format:%h|%cs|%s"],
        { cwd: repoRoot }
      ));
    }
  } catch {
    return [];
  }

  return stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [hash, date, ...msgParts] = line.split("|");
      return {
        id: hash,
        created_at: date,
        content: msgParts.join("|"),
        source: "git-log" as const,
      };
    });
}

/**
 * Resolves project context using Supabase -> SQLite -> Git Log fallback.
 */
export async function recallProjectContext(
  repoRoot: string,
  query: string,
  limit: number = 5,
  fetchImpl: typeof fetch = fetch,
  homeDir: string = homedir()
): Promise<RemiRecallResult> {
  const config = loadRemiConfig(repoRoot, homeDir);
  const warnings: string[] = [];

  if (config.supabaseUrl && config.supabaseKey) {
    try {
      const entries = await querySupabaseRemi(
        {
          supabaseUrl: config.supabaseUrl,
          supabaseKey: config.supabaseKey,
          supabaseTable: config.supabaseTable ?? "remi_memories",
        },
        query,
        limit,
        fetchImpl
      );
      return { backend: "supabase", query, entries };
    } catch (err) {
      warnings.push(
        `Supabase query failed, falling back: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (config.sqlitePath && existsSync(config.sqlitePath)) {
    try {
      const entries = await querySqliteRemi(config.sqlitePath, query, limit);
      return {
        backend: "sqlite",
        query,
        entries,
        warnings: warnings.length > 0 ? warnings : undefined,
      };
    } catch (err) {
      warnings.push(
        `SQLite query failed, falling back: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const entries = await queryGitLogFallback(repoRoot, query, limit);
  return {
    backend: "git-log",
    query,
    entries,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

function sanitizeFtsQuery(raw: string): string {
  const tokens = raw.match(/[A-Za-z0-9_]+/g);
  if (!tokens || tokens.length === 0) return "";
  return tokens.map((t) => `"${t}"`).join(" OR ");
}

export interface RememberDecisionInput {
  title: string;
  content: string;
  tags?: string[];
}

export interface RememberDecisionResult {
  backend: "supabase" | "sqlite";
  status: "saved";
  title: string;
  target: string;
}

/**
 * Persists an architectural decision or bug fix into zaarvy-remi (Supabase or local SQLite).
 */
export async function rememberDecision(
  repoRoot: string,
  input: RememberDecisionInput,
  fetchImpl: typeof fetch = fetch,
  homeDir: string = homedir()
): Promise<RememberDecisionResult> {
  const config = loadRemiConfig(repoRoot, homeDir);

  if (config.supabaseUrl && config.supabaseKey) {
    const baseUrl = config.supabaseUrl.replace(/\/+$/, "");
    const table = config.supabaseTable ?? "remi_memories";
    const headers = {
      apikey: config.supabaseKey,
      Authorization: `Bearer ${config.supabaseKey}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    };

    let bodyPayload: Record<string, unknown>;
    if (table === "work_logs") {
      const projectName = basename(repoRoot) || "General";
      const projRes = await fetchImpl(
        `${baseUrl}/rest/v1/projects?select=id&name=eq.${encodeURIComponent(projectName)}&limit=1`,
        { headers }
      );
      let projectId: string | undefined;
      if (projRes.ok) {
        const existing = (await projRes.json()) as Array<{ id: string }>;
        projectId = existing[0]?.id;
      }
      if (!projectId) {
        projectId = randomUUID();
        await fetchImpl(`${baseUrl}/rest/v1/projects`, {
          method: "POST",
          headers,
          body: JSON.stringify({ id: projectId, name: projectName }),
        });
      }
      bodyPayload = {
        id: randomUUID(),
        project_id: projectId,
        action_summary: `${input.title}: ${input.content}`,
        tags: (input.tags ?? []).join(", "),
        source: "zaarvy-mcp",
      };
    } else {
      bodyPayload = {
        title: input.title,
        content: input.content,
        tags: input.tags ?? [],
      };
    }

    const response = await fetchImpl(
      `${baseUrl}/rest/v1/${encodeURIComponent(table)}`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(bodyPayload),
      }
    );

    if (!response.ok) {
      throw new Error(
        `Supabase insert failed: ${response.status} ${response.statusText}`
      );
    }

    return {
      backend: "supabase",
      status: "saved",
      title: input.title,
      target: `${baseUrl}/${table}`,
    };
  }

  const dbPath = config.sqlitePath ?? join(repoRoot, ".zaarvy", "remi.db");
  mkdirSync(dirname(dbPath), { recursive: true });

  const sqliteModule = "node:sqlite";
  const { DatabaseSync } = (await import(
    sqliteModule
  )) as typeof import("node:sqlite");
  const db = new DatabaseSync(dbPath);
  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name));

    if (tableNames.has("work_logs") && tableNames.has("projects")) {
      const projectName = basename(repoRoot) || "General";
      const projId = randomUUID();
      const projRow = db
        .prepare(
          "INSERT INTO projects (id, name) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET name=excluded.name RETURNING id"
        )
        .get(projId, projectName) as { id: string };

      const logId = randomUUID();
      const tagStr = (input.tags ?? []).join(", ");
      const summary = `${input.title}: ${input.content}`;
      db.prepare(
        "INSERT INTO work_logs (id, project_id, action_summary, tags, source) VALUES (?, ?, ?, ?, ?)"
      ).run(logId, projRow.id, summary, tagStr, "zaarvy-mcp");
    } else {
      db.exec(`
        CREATE TABLE IF NOT EXISTS remi_memories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT,
          content TEXT NOT NULL,
          tags TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
      `);

      db.prepare(
        "INSERT INTO remi_memories (title, content, tags) VALUES (?, ?, ?)"
      ).run(input.title, input.content, JSON.stringify(input.tags ?? []));
    }
  } finally {
    db.close();
  }

  return {
    backend: "sqlite",
    status: "saved",
    title: input.title,
    target: dbPath,
  };
}
