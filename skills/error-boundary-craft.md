---
name: error-boundary-craft
description: Enforces explicit error handling, typed failures, and safe API boundaries.
globs:
  - "**/api/**"
  - "**/routes/**"
  - "**/controllers/**"
  - "**/handlers/**"
  - "**/services/**"
keywords:
  - error
  - exception
  - catch
  - api
  - route
  - handler
  - boundary
  - try
---
- Never swallow errors with empty `catch` blocks or bare `except: pass`.
- Validate external inputs at boundaries (e.g., `zod` in TS, `pydantic` in Python) before processing.
- Return structured, safe error messages without leaking stack traces or internal secrets to callers.
