---
name: ponytail-review
description: >-
  Strict senior-engineer diff and codebase review hunting for AI slop, bloat,
  duplication, dead code, security/RBAC gaps, data-integrity risks, and missing
  regression tests. Use before committing or merging changes.
---

# Ponytail Review — Pre-Commit & PR Audit

Review the current `git diff` (or target files) strictly through two lenses: **Minimalism (Delete-First)** and **Pharma ERP Safety**.

## Review Procedure
1. Inspect `git status` and `git diff` (staged + unstaged).
2. Produce a concise report with these exact sections:
   * **Delete List**: Dead code, unused imports, redundant wrappers, leftover template files, or comment-slop that should be deleted.
   * **Reuse & Simplification**: Duplicated logic or UI that should reuse `app/lib/api.ts`, `app/components/ui.tsx`, or `<app>/services.py`.
   * **Security & RBAC Check**: Any view missing explicit permission classes, any secret/token leak, any client-trusted totals/roles/dates.
   * **Data Integrity & Concurrency Check**: Multi-table writes missing `@transaction.atomic` / `select_for_update()`, missing `AuditLog`, or math not using `Decimal`.
   * **Regression Test Coverage**: Every new endpoint, service branch, or bug fix must have a unit test and pass `./scripts/verify.sh`.
3. Only approve when the diff is minimal, clean, and `./scripts/verify.sh` passes with 0 failures.
