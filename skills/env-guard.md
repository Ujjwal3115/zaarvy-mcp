---
name: env-guard
description: Prevents hardcoded secrets, API keys, and .env leaks in code or diffs.
globs:
  - "**/.env*"
  - "**/config/**"
  - "**/auth/**"
  - "**/*secret*"
  - "**/*token*"
  - "**/*key*"
keywords:
  - env
  - secret
  - token
  - api key
  - auth
  - credential
  - supabase
  - password
---
- Never hardcode API keys, tokens, passwords, or connection strings in source files.
- Never commit or stage `.env` or `.env.*` files containing real credentials.
- Read secrets from `process.env` (Node) or `os.environ` (Python) and validate required vars at startup.
