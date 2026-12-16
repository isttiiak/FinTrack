-- ============================================================
-- 025 — Fix: deleting a household with history failed
--
-- Every foreign key into household_members used ON DELETE RESTRICT, which is
-- checked immediately. Deleting a household cascades to its members, so the
-- check fired while the expenses, splits, settlements and requests that the
-- same cascade was about to remove still existed. Splits are removed two
-- cascade steps down, so even a plain NO ACTION check runs too early.
--
-- A deferred check runs at commit: deleting a whole household works, and
-- removing a single member who has history is still blocked. Safe to re-run.
-- ============================================================

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conrelid::regclass AS tbl, conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint
     WHERE contype = 'f'
       AND confrelid = 'public.household_members'::regclass
       AND confdeltype = 'r'
  LOOP
    EXECUTE format(
      'ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I %s',
      c.tbl, c.conname, c.conname,
      replace(c.def, 'ON DELETE RESTRICT',
                             'ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED')
    );
  END LOOP;
END $$;
