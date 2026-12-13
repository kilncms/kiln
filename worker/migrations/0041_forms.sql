-- Forms (worker/forms.js): a form on a customer's site that sends its entries
-- to Kiln, which emails each one to the site's owner and keeps it 90 days for
-- the dashboard (view, download as CSV, delete).
--
-- `forms`: one row per form. The id is random and is part of the address the
-- page's <form action> names, so it is never reused. `fields` is the list the
-- owner set (name, label, type, required, options), as JSON: an entry keeps
-- those names only. A form belongs to its site, and through the site to the
-- account that owns the site now, so it has no account of its own.
--
-- `form_entries`: one row per entry, the values by field name as JSON, the
-- page it was sent from (host and path only, never a query string) and when it
-- is removed (`expires_at`, 90 days on). The connection's address is never
-- kept. The five-minute job removes rows past `expires_at`, and the forms and
-- entries of a site no longer on Kiln.
--
-- `emailed` is 1 once the entry's email to the owner went. `not_emailed` says
-- why it did not: 'off' (the owner switched email off), 'no_address',
-- 'unconfirmed' (Kiln has not confirmed the account's address), 'site_day',
-- 'account_day', 'service_hour' (a limit), 'not_counted' or 'send_failed'.
--
-- Safe on a database with rows: it only adds two tables and their indexes. A
-- service running on a database this has not reached answers a form 503 and
-- keeps nothing. Run a second time, it changes nothing.

CREATE TABLE IF NOT EXISTS forms (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  name TEXT NOT NULL,
  fields TEXT NOT NULL,
  thanks TEXT,
  redirect TEXT,
  notify_owner INTEGER NOT NULL DEFAULT 1,
  off INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS forms_site ON forms (site_id);

CREATE TABLE IF NOT EXISTS form_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  data TEXT NOT NULL,
  page TEXT,
  emailed INTEGER NOT NULL DEFAULT 0,
  not_emailed TEXT
);
CREATE INDEX IF NOT EXISTS form_entries_form ON form_entries (form_id, id);
CREATE INDEX IF NOT EXISTS form_entries_site ON form_entries (site_id);
CREATE INDEX IF NOT EXISTS form_entries_expires ON form_entries (expires_at);
