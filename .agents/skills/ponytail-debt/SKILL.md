---
name: ponytail-debt
description: >-
  Harvest and report all deliberate `# ponytail:` and `// ponytail:` shortcut
  comments across the repository into a prioritized technical debt ledger so
  MVP shortcuts never become permanent blind spots.
---

# Ponytail Debt — Shortcut Ledger Harvester

## Procedure
1. Search the repository for `ponytail:` comments (excluding `.agents/`, `node_modules/`, `venv/`, `.git/`):
   ```bash
   grep -rn "ponytail:" aycertis_backend/ users/ inventory/ billing/ hr/ aycertis-frontend/app/ 2>/dev/null || true
   ```
2. Group results into a Markdown table with columns: **File & Line**, **Current Shortcut**, **Upgrade Trigger**, and **Suggested Phase / Priority**.
3. Flag any shortcut whose upgrade trigger has already been met (e.g., before production launch or multi-tenant rollout).
