---
name: ponytail
description: >-
  Simplicity-first engineering discipline inspired by DietrichGebert/ponytail.
  Use when implementing features, refactoring, or preventing AI over-engineering
  and code slop while preserving Aycertis pharma compliance and security guardrails.
---

# Ponytail — Minimalist Senior Engineer Mode

Core rule: **The best code is the code you never wrote.**

## Intensity Modes
* **`lite`** — Use when scaffolding a new domain module (e.g., new Django app). Suggest simpler alternatives, keep layers lean.
* **`full` (default)** — Actively reject bloat, unnecessary dependencies, wrapper layers, and copy-paste duplication. Apply the 7-step ladder to every change.
* **`ultra`** — Aggressive minimalism for cleanup/refactor passes: challenge every abstraction, file, and dependency to justify its existence.

## The 7-Step Ladder (Check in Order)
1. **YAGNI**: Does this feature/abstraction need to exist at all?
2. **Reuse**: Does `inventory/services.py`, `users/permissions.py`, `app/lib/api.ts`, or `app/components/ui.tsx` already solve this?
3. **Stdlib**: Can Python stdlib or native JS/TS solve it?
4. **Platform Native**: Can HTML `<form>`, `<input type="date">`, CSS `@media print`, or Django ORM/DRF solve it?
5. **Existing Dependency**: Can an already-installed package handle it?
6. **One-Liner**: Can it be expressed clearly without creating a new class/module?
7. **Minimal New Code**: Write only what is required—clean, readable, and tested.

## Hard Safety Floor (Never Violate Even in `ultra` Mode)
* Never drop `@transaction.atomic`, `select_for_update()`, backend RBAC, `AuditLog`, `Decimal` financial math, input validation at API boundaries, or regression unit tests.
* Mark any deliberate MVP shortcut with `# ponytail: <what> -> <when to upgrade>` (Python) or `// ponytail: <what> -> <when to upgrade>` (TS/TSX).
