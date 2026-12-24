---
name: migrate
description: Write, review and apply a Supabase migration safely. Use for any schema, RLS policy, database function or cron change, and whenever asked to "run the migration" or "apply the SQL".
---

# Migrate

The hosted project holds real people's financial data and has no automatic backups on the free plan.

## Write

- New file: `supabase/migrations/NNN_short_name.sql`, using the next free number. Never edit a released migration.
- Start with a comment saying what it does and why. Make it safe to run twice (`IF NOT EXISTS`, `CREATE OR REPLACE`,
  `DROP POLICY IF EXISTS`).
- Every new table gets RLS with both `USING` and `WITH CHECK`.
- Every `SECURITY DEFINER` function sets `search_path`, checks `auth.uid()` and has
  `REVOKE ALL ... FROM PUBLIC, anon` before its `GRANT`.
- Never hardcode a project URL or secret: self-hosters run these files too.
- Update the schema section in `AGENTS.md` and the types in `src/types/`.

## Review

Show the maintainer the full SQL, what it changes, whether it touches existing rows and how to undo it. **Applying to a
hosted project needs a clear yes for that specific file, every time.** An earlier approval doesn't carry over.

## Apply

One-time setup: `npm i -g supabase`, `supabase login`, `supabase link --project-ref <your-project-ref>`.

```bash
supabase migration list --remote          # 1. every older file must show a remote version
supabase db push --remote --dry-run       # 2. must list only the new file
supabase db push --remote                 # 3. apply, after the yes
```

If step 1 shows older files with no remote version, **stop**: `db push` would run them again. Check that their changes
really exist, then ask before recording them with `supabase migration repair --status applied --remote <versions>`.

## Check

Confirm the result with a read-only query, for example that the policy, column or function is there:

```bash
supabase db query --remote --read-only "select ..."
```

Then test the feature signed in, not only in demo mode, which never reaches the database.
