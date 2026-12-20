---
name: schema-migration-check
description: Guardrails for SQL, Prisma, Drizzle, Supabase, and Alembic database schema changes.
globs:
  - "**/*.sql"
  - "**/migrations/**"
  - "**/prisma/**"
  - "**/drizzle/**"
  - "**/alembic/**"
  - "**/supabase/**"
keywords:
  - schema
  - migration
  - sql
  - table
  - column
  - database index
  - create index
  - database
  - sqlite
  - postgres
  - alembic
---
- Never edit an already-applied migration file; always generate a new forward migration.
- Ensure destructive changes (`DROP TABLE`, `DROP COLUMN`, `ALTER COLUMN`) are explicitly confirmed and reversible where possible.
- Add indexes for foreign keys and frequent query filters (`WHERE`, `JOIN`, `ORDER BY`).
