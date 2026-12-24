---
name: wrap
description: End-of-session close-out for Pencekeep (check CI, run the full gate, commit, bump the version, tag, push, publish a GitHub release). Use when asked to "wrap up", "finish the session", "push my work", or "release".
---

# Wrap

The only place that pushes. `main` is the deploy branch of a public repository, so a push to it goes to production.

**The rule:** push only if CI on `main` is green (or the push fixes it) and the full `verify` gate passes locally.

1. **Take stock.** `git status --short` and `git log --oneline origin/main..HEAD`. Report both before changing anything.
2. **Check CI.** `gh run list --branch main --limit 5`. If it is red, read `gh run view <id> --log-failed` and fix that
   first.
3. **Verify.** Run the `verify` skill, every step.
4. **Commit what is left**, one commit per topic, in the `phase` skill's format. Look at `git diff --cached --stat`
   first. Nothing from `private/`, no `.env.local`, and no description of an unpatched security issue.
5. **Version**, decided from the unpushed commits:

   | Commits contain | Bump |
   |---|---|
   | Only fixes, dependency updates or polish | patch |
   | Any new user-visible feature | minor |
   | Something self-hosters must act on (a required migration, a renamed variable) | major |
   | Only docs, tests or tooling | none, and no tag |

   Bump `package.json` in its own commit (`chore: bump version to X.Y.Z`) and update the README badge. Then
   `git tag -a vX.Y.Z -m "vX.Y.Z - <summary>"`.
6. **Push.** Show the exact commits and tag and ask first, unless just told to push. Never `--force` or `--no-verify`.
   Apply any migration the code needs before deploying that code (`migrate` skill).
7. **Confirm CI** on the pushed commit: `gh run watch <id> --exit-status`. If it goes red, fix forward with a new patch
   version. Never move or delete a pushed tag.
8. **Release.** `gh release create vX.Y.Z --title "vX.Y.Z: <summary>" --notes-file <file> --latest`. Short **Added /
   Changed / Fixed** bullets in user language, then **Self-hosters**: migrations to run and settings to change. No AI
   attribution.
9. **Summarise** what shipped, what was deferred, and what the maintainer must still do.
