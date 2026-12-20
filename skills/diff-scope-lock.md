---
name: diff-scope-lock
description: Prevents out-of-scope file edits and unrelated refactors during focused tasks.
globs:
  - "**/*"
keywords:
  - refactor
  - fix
  - update
  - edit
  - bug
always_apply: true
---
- Only modify files explicitly required for the requested task.
- Do not reformat, rename, or refactor unrelated code or comments.
- Keep diffs minimal and reviewable; run `verify_diff_guard` before concluding.
