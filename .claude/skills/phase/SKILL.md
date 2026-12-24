---
name: phase
description: Take one item from docs/ROADMAP.md end to end (scope, build, verify, commit). Use when asked to "do 1.2", "start on roadmap item X", "implement phase N", or to work through the backlog.
---

# Phase

Implements one item from `docs/ROADMAP.md` as a complete, shippable unit. The argument is its number, such as `1.2`.

1. **Scope.** Read that item and the files it names, not the whole codebase. Say in two or three lines what will change
   and what "done" means.
2. **Check the assumption.** A roadmap note is a lead, not a fact. If the code shows it is wrong or already fixed, say
   so and stop.
3. **Build** on a branch, following the Working Rules in `AGENTS.md` and the conventions of the file being edited. For a
   bug, write the failing test first. Database changes follow the `migrate` skill.
4. **Verify** with the `verify` skill. Don't commit on a red gate.
5. **Commit** each self-contained change as it completes:

   ```
   <type>: <imperative summary, lowercase, no trailing period>

   <why, and anything non-obvious about how; wrap at 72>
   ```

   Types: `feat` `fix` `perf` `refactor` `chore` `docs` `style` `test`. No AI-attribution trailer. Check `git status`
   first so nothing unrelated is swept in. Don't push: that is the `wrap` skill's job.
6. **Close the loop.** Tick the item in `docs/ROADMAP.md`. Add a row to the Decisions Log in `docs/HISTORY.md` if a
   decision was made (not for routine fixes). Report what shipped, what was left out and why, and what only a human can
   do, such as applying a migration or setting a secret.
