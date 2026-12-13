---
name: github-repo-hygiene
description: Audit .gitignore, scan for leaked secrets, verify TypeScript + Next.js build, and draft a clean commit summary.
triggers: git hygiene, security check, check secrets, pre-push, repo audit
autonomy_tier: TIER_1_AUTO
version: 1
---

# GitHub Repo Hygiene & Secret Audit

## Procedure
1. Run `run_powershell` with `git status --short --ignored` to verify `.env.local`, `.rias-data/`, `node_modules/`, and `.next/` are ignored (`!!`) and never tracked.
2. Check `.env.example` via `read_workspace_file` to ensure zero real API keys, passwords, or MongoDB credentials exist in the template.
3. Run `npx tsc --noEmit` via `run_powershell` to confirm clean TypeScript compilation.
4. Report exact findings and propose a concise conventional commit message if changes are ready.

## Verification Checklist
- Zero secrets in tracked/untracked candidate files.
- `npx tsc --noEmit` exits with code `0`.
