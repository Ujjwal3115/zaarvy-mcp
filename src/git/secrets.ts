export interface SecretFinding {
  file: string;
  rule: string;
  snippet: string;
}

const SECRET_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: "aws-access-key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "github-token", regex: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/ },
  { name: "stripe-live-key", regex: /\bsk_live_[0-9a-zA-Z]{16,}\b/ },
  { name: "openai-or-sk-key", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/ },
  {
    name: "private-key-header",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  },
  {
    name: "jwt-or-supabase-token",
    regex: /\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\b/,
  },
  {
    name: "hardcoded-credential-assignment",
    regex:
      /\b(?:API_KEY|SECRET_KEY|ACCESS_TOKEN|PRIVATE_KEY|SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL|DB_PASSWORD)\s*[:=]\s*["']([^"'\s]{10,})["']/i,
  },
];

const SAFE_VALUE_HINTS = [
  "example",
  "placeholder",
  "changeme",
  "your_",
  "your-",
  "dummy",
  "test_",
  "xxxx",
  "<your",
  "process.env",
  "os.environ",
];

/**
 * Checks whether a file path is an actual .env file (excluding safe templates).
 */
export function isSensitiveEnvFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  const base = normalized.split("/").pop() ?? normalized;
  if (!base.startsWith(".env")) return false;
  return !(
    base.endsWith(".example") ||
    base.endsWith(".template") ||
    base.endsWith(".sample")
  );
}

/**
 * Scans newly added diff lines (`+`) for hardcoded secrets and credential patterns.
 */
export function scanAddedLinesForSecrets(
  addedLinesByFile: Map<string, string[]>
): SecretFinding[] {
  const findings: SecretFinding[] = [];

  for (const [file, lines] of addedLinesByFile.entries()) {
    for (const line of lines) {
      const lower = line.toLowerCase();
      if (SAFE_VALUE_HINTS.some((hint) => lower.includes(hint))) {
        continue;
      }

      for (const pattern of SECRET_PATTERNS) {
        if (pattern.regex.test(line)) {
          findings.push({
            file,
            rule: pattern.name,
            snippet: redactSnippet(line),
          });
          break;
        }
      }
    }
  }

  return findings;
}

function redactSnippet(line: string): string {
  const trimmed = line.trim();
  if (trimmed.length <= 24) return `${trimmed.slice(0, 8)}...[REDACTED]`;
  return `${trimmed.slice(0, 18)}...[REDACTED]`;
}
