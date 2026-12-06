-- Two accounts of one person made into one (worker/joins.js joinAccounts).
-- The kept account takes the other's sites, ways to sign in, billing
-- reference, card and log, activity, notes marks and stop; the joined
-- account's row is then deleted. One row here for each join, written in the
-- same step: who was joined into whom, when, by whom (person | operator), and
-- the joined row as it was (its stop link's token included, so a stop link in
-- an older note still stops the notes). Undo is by hand from this row.
--
-- Deleting an account by hand deletes its rows here too, both directions
-- (worker/runbook.js).
--
-- Safe on a database with rows: it only adds a table. A service running on a
-- database this has not reached offers no join and works as before. Run a
-- second time, it changes nothing.

CREATE TABLE IF NOT EXISTS account_joins (
  from_id  TEXT PRIMARY KEY,      -- the joined account, gone after the join
  into_id  TEXT NOT NULL,         -- the kept account
  from_row TEXT NOT NULL,         -- JSON of the joined row as it was
  at       INTEGER NOT NULL,      -- ms
  "by"     TEXT NOT NULL          -- person | operator
);
CREATE INDEX IF NOT EXISTS account_joins_into ON account_joins (into_id);
