---
name: verify
description: Run Pencekeep's build gate (install, typecheck, build, lint, tests, audit, E2E). Use after any code change, before any commit, and whenever asked to "check it builds", "verify", or "make sure nothing broke".
---

# Verify

The gate every code change passes before it is committed. It mirrors `.github/workflows/ci.yml`; if that file gains or
loses a step, update this list in the same commit.

```bash
pnpm install --frozen-lockfile   # lockfile matches package.json
pnpm exec tsc -b                 # typecheck
pnpm build                       # production build
pnpm lint                        # eslint, zero warnings allowed
pnpm test                        # vitest
pnpm audit --ignore-unfixable    # dependency advisories
pnpm test:e2e                    # Playwright in demo mode; needs no Supabase
```

- After the install, the typecheck, lint, tests and audit are independent and can run at the same time. Run the build
  after the typecheck, and E2E after the build.
- E2E needs a browser once per machine: `pnpm exec playwright install chromium`. If it isn't installed, say E2E was
  skipped and rely on CI for it.
- **Audit failures** are usually new advisories in transitive tooling. Raise the floor in `package.json` →
  `pnpm.overrides`, run `pnpm install`, and run the gate again. A registry timeout is not a finding: retry.
- A test that times out only while other jobs run may be load. Run its file alone before deciding.

## When the change is visible

A green gate doesn't prove a feature works. Start the app (`pnpm dev`, http://localhost:5173) and look. **Try demo** on
the landing page needs no account and never writes to Supabase; a reload resets it.

## Reporting

Say what passed, what failed (with the output) and what was skipped. Never call a skipped step verified.
