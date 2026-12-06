-- The box on kilncms.com, "Email me how Kiln works" (worker/prospects.js):
-- someone who has no account leaves an address and is sent ONE email. A row
-- is the address (lower-cased), the site's address if they gave one, when
-- they asked and whether the email went. The connection's address is never
-- kept. Rows older than 90 days are removed by the five-minute job.
--
-- Safe on a database with rows: it only adds a table and its indexes. A
-- service running on a database this has not reached answers the box 503
-- and sends nothing. Run a second time, it changes nothing.

CREATE TABLE IF NOT EXISTS prospects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  site TEXT,
  at INTEGER NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS prospects_at ON prospects (at);
CREATE INDEX IF NOT EXISTS prospects_email ON prospects (email);
