# Aycertis Engineering Rules (Ponytail + Pharma ERP Guardrails)

These rules govern all AI-assisted and human development in this repository (`Django 5.2 + DRF + SimpleJWT + MySQL 8.4` backend, `React 19 + React Router v7 + Tailwind v4` frontend).

---

## 1. The Simplicity Ladder (Ponytail Philosophy)

*The best code is the code you never wrote.* Before creating files, adding packages, or introducing abstractions, climb this ladder in order and stop at the first rung that cleanly solves the problem:

1. **YAGNI**: Does this need to exist right now? Don't build speculative frameworks, flags, or future-proofing for hypothetical needs.
2. **Reuse this codebase**: Check existing helpers (`inventory/services.py`, `users/permissions.py`, `app/lib/api.ts`, `app/components/ui.tsx`) before writing anything new.
3. **Standard library**: Prefer Python stdlib (`decimal`, `datetime`, `pathlib`, `os`) and JS/TS built-ins over helper libraries.
4. **Native platform**: Prefer native HTML inputs, `<form>` validation, CSS `@media print`, and Django ORM/DRF built-ins over heavyweight wrappers.
5. **Installed dependencies**: Use Django, DRF, `django-filter`, `SimpleJWT`, React Router, and Tailwind before adding a new package.
6. **Minimum viable code**: Write the shortest, clearest implementation that works without sacrificing readability or safety.

### Anti-Slop Rules
* **No comment slop**: Never write comments that restate what code obviously does. Only write brief comments explaining *why* a non-obvious constraint or domain rule exists.
* **No dead code**: Delete unused imports, starter files, commented-out blocks, and unreachable branches immediately.
* **No `any` sprawl**: Add/update types in `aycertis-frontend/app/lib/api.ts` rather than scattering untyped objects.
* **No raw `fetch()` in routes/components**: Always use `apiFetch()` from `app/lib/api.ts` (handles JWT auth, single-flight token refresh, and DRF error parsing).
* **No `alert()` / `confirm()` / `window.location.reload()`**: Use shared UI modals (`Modal`, `ConfirmDialog`) and state refetching.
* **Track deliberate shortcuts**: Whenever an intentional MVP tradeoff is made, mark it with `# ponytail: <shortcut> -> <upgrade trigger>` (Python) or `// ponytail: ...` (TS/TSX) so `.agents/skills/ponytail-debt` can harvest it.

---

## 2. Non-Negotiable Pharma ERP Guardrails (Never Simplify Away)

Minimalism **never** excuses cutting corners on regulatory compliance, financial accuracy, or security:

1. **Secrets & Config**: Never hardcode passwords, API keys, or `SECRET_KEY`. Load from environment variables / `.env` (gitignored); document keys in `.env.example`.
2. **Backend RBAC on Every Endpoint**: Every ViewSet/APIView must enforce explicit permission classes from `users/permissions.py`. UI role checks are UX only, never security.
3. **Atomic Domain Mutations**: All multi-table stock, order, invoice, receipt, leave, and payroll mutations must live in `<app>/services.py` wrapped in `@transaction.atomic` with `select_for_update()` where concurrent stock/balance races exist.
4. **Immutable Ledgers & Audit Trail**: `InventoryTransaction` and `AuditLog` are append-only (read-only ViewSets). Every state-changing business action must write an `AuditLog` entry via `inventory.services.log_audit()`.
5. **Server-Authoritative Math & Validation**: Never trust client-supplied `total_amount`, tax totals, leave `days_count`, or `net_salary`. Always compute and validate server-side (`Decimal` with `ROUND_HALF_UP`).
6. **Pharma Safety Rules**: Never sell expired batches, QC-quarantined/recalled batches, or invoice B2B buyers with expired Drug Licenses.
7. **Mandatory Regression Tests**: Every new feature or bug fix **must** add/update unit tests (`users/tests.py`, `inventory/tests.py`, `billing/tests.py`, `hr/tests.py`) and pass `inventory.integrity.check_data_integrity()`.

---

## 3. Definition of Done (Run Before Every Commit)

Run `./scripts/verify.sh` (or the individual checks) and ensure **zero errors**:
1. `./venv/bin/python manage.py check`
2. `./venv/bin/python manage.py test users inventory billing hr`
3. `./venv/bin/python manage.py seed_demo_data --verify-only` (when DB is running)
4. `cd aycertis-frontend && npm run typecheck && npm run build`
