---
name: test-before-done
description: Ensures modified logic has matching automated tests executed before completion.
globs:
  - "src/**/*.ts"
  - "src/**/*.js"
  - "app/**/*.py"
  - "**/*.py"
  - "**/*.test.*"
  - "**/*.spec.*"
  - "**/test_*.py"
keywords:
  - test
  - vitest
  - jest
  - pytest
  - feature
  - fix
  - endpoint
  - function
---
- Add or update unit/integration tests covering new behavior and edge cases.
- Run the project test suite (`npm test` / `vitest` for JS/TS, `pytest` for Python) after your final edit.
- Never report tests as passing unless you observed the full relevant run pass after the last change.
