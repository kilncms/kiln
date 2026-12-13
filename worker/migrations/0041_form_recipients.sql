-- Forms, stage 2 (worker/forms.js): up to five more addresses a form's entries are emailed to, besides the site's owner.
-- Each gets a link to confirm first and nothing until it is confirmed; every email to it has a stop link.
--   confirm_hash  sha256 of the confirm link's token while it waits; NULL once confirmed or stopped
--   asked_at      when the newest confirm link was sent (it works for 7 days)
--   email         compared without case, so the unique key and the lookups agree
--   stop_token    the stop link's token, in every email to the address; a stopped row stays, and goes with its form
--   reasked_at    when the owner had Kiln ask a stopped address once more (30 days after the stop at the soonest)
-- form_stops: an address that pressed Stop, for every form of the account's sites, kept after its form goes: only a
--   sha256 of the address in lower case, never the address. reasked_at: the owner's once-more ask, claimed here before
--   it is sent, once per account and address, ever. When the person confirms again the stop is lifted: the row goes,
--   or, once a once-more ask was made, stays with stopped_at empty, so a later stop is final. Removed with the account.
-- form_entries.copies: how many of those addresses an entry was emailed to (emailed and not_emailed are the owner's copy).
-- forms.owner_stop: the token of the stop link in the owner's own entry email (/f/off/<token>), made the first time an
--   entry is emailed; pressing Stop there switches the form's notify_owner off.
-- Safe on a database with rows: two new tables, and two columns (one starts at 0, one empty).
CREATE TABLE IF NOT EXISTS form_recipients (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id      TEXT NOT NULL,
  site_id      TEXT NOT NULL,
  email        TEXT NOT NULL COLLATE NOCASE,
  confirm_hash TEXT,
  asked_at     INTEGER NOT NULL,
  confirmed_at INTEGER,
  stopped_at   INTEGER,
  reasked_at   INTEGER,
  stop_token   TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  UNIQUE (form_id, email)
);
CREATE INDEX IF NOT EXISTS form_recipients_site ON form_recipients(site_id);
CREATE TABLE IF NOT EXISTS form_stops (
  account_id  TEXT NOT NULL,
  email_hash  TEXT NOT NULL,
  stopped_at  INTEGER,
  reasked_at  INTEGER,
  PRIMARY KEY (account_id, email_hash)
);
CREATE INDEX IF NOT EXISTS form_recipients_confirm ON form_recipients(confirm_hash);
ALTER TABLE form_entries ADD COLUMN copies INTEGER NOT NULL DEFAULT 0;
ALTER TABLE forms ADD COLUMN owner_stop TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS forms_owner_stop ON forms(owner_stop);
