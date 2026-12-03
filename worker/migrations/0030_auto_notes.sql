-- The automatic notes (worker/auto-notes.js): Kiln writes to each customer by
-- itself, at the moment their stage calls for it, once, in the operator's
-- name. Nothing here is written while AUTO_NOTES is off (worker/engage.js).
--
--   accounts          the stop link's token (an unguessable word bound to the
--                     account, made the first time a note goes), when the
--                     person stopped the notes from it (and who stopped
--                     them: the person, or the operator when asked), a
--                     pause the operator set, and when the operator last
--                     pressed Resume (an answer before it no longer pauses
--                     the notes). All go with the account's row.
--   auto_notes        the operator's setting for each note: on or off, and
--                     their own words (empty: Kiln's). No person's data.
--   auto_notes_since  the moment the notes first ran, one row: the people who
--                     signed up before it are not greeted as if new.
--
-- What each note sent is a `wrote` line on the person's card (0028) with
-- via 'auto' and the note's key as its send_key; the marks that hold each
-- note once and the caps are rows of `gates` (0029), ids only. The by-hand
-- delete removes the marks of an account with its log (worker/runbook.js).
--
-- Apply this before the service that reads it. A service running on a
-- database this has not reached sends no note. Run a second time by hand, it
-- stops at its first line and changes nothing.

ALTER TABLE accounts ADD COLUMN notes_token TEXT;
ALTER TABLE accounts ADD COLUMN notes_stopped_at INTEGER;
ALTER TABLE accounts ADD COLUMN notes_paused_until INTEGER;
ALTER TABLE accounts ADD COLUMN notes_stopped_by TEXT;   -- 'person' (the link) or 'operator' (the admin page, when the person asked)
ALTER TABLE accounts ADD COLUMN notes_resumed_at INTEGER;   -- the operator's Resume: the pause after an answer before it is lifted
CREATE UNIQUE INDEX IF NOT EXISTS accounts_notes_token ON accounts (notes_token) WHERE notes_token IS NOT NULL;

-- One row for a note the operator changed: state 'on' or 'off', and their
-- subject and text, both empty for Kiln's own words.
CREATE TABLE IF NOT EXISTS auto_notes (
  key TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  subject TEXT,
  text TEXT,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS auto_notes_since (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  at INTEGER NOT NULL
);
