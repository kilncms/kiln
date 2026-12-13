-- Forms, stage 2 (worker/forms.js): up to five more addresses a form's entries are emailed to, besides the site's owner.
-- Each gets a link to confirm first and nothing until it is confirmed; every email to it has a stop link.
--   confirm_hash  sha256 of the confirm link's token while it waits; NULL once confirmed or stopped
--   asked_at      when the newest confirm link was sent (it works for 7 days)
--   stop_token    the stop link's token, in every email to the address; a stopped row stays, so the owner cannot ask again,
--                 and goes with its form
-- form_entries.copies: how many of those addresses an entry was emailed to (emailed and not_emailed are the owner's copy).
-- Safe on a database with rows: one new table, and one column that starts at 0.
CREATE TABLE IF NOT EXISTS form_recipients (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id      TEXT NOT NULL,
  site_id      TEXT NOT NULL,
  email        TEXT NOT NULL,
  confirm_hash TEXT,
  asked_at     INTEGER NOT NULL,
  confirmed_at INTEGER,
  stopped_at   INTEGER,
  stop_token   TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  UNIQUE (form_id, email)
);
CREATE INDEX IF NOT EXISTS form_recipients_site ON form_recipients(site_id);
CREATE INDEX IF NOT EXISTS form_recipients_confirm ON form_recipients(confirm_hash);
ALTER TABLE form_entries ADD COLUMN copies INTEGER NOT NULL DEFAULT 0;
