-- The customer card and log (worker/customer-card.js): what the operator
-- keeps about a person in order to write to them well. The log is one dated
-- line for each note the operator made, each time the operator wrote to the
-- person or the person answered, a call, what the person said they came for
-- or left for, and what they asked for (with when the operator told them
-- about it, once that is so). The card is the few facts the operator reads first: what
-- they came for, why they left, and the next step with its day. Written only
-- while the service's CUSTOMER_CARD setting is "on".
--
-- Both are about the person, not a site: kept with the account and removed
-- with it. A site's removal leaves them. An account is deleted by hand today:
-- its lines and card go with `DELETE FROM customer_log WHERE account_id = ?`
-- and `DELETE FROM customer_card WHERE account_id = ?`. When the person was
-- last in contact is not kept: it is the newest wrote, replied or call line.
-- Apply this before the service that writes it. A service running on a
-- database this has not reached works as before and keeps no card.
CREATE TABLE IF NOT EXISTS customer_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  site_id TEXT,              -- the site a line is about, when it is about one
  at INTEGER NOT NULL,       -- ms
  kind TEXT NOT NULL,        -- note | wrote | replied | call | came_for | left_reason | asked
  text TEXT,                 -- at most 2,000 characters (a note the operator wrote: all of it, 5,202 at most); shown as text only, everywhere
  "by" TEXT NOT NULL,        -- operator | person | kiln
  via TEXT,                  -- wrote: 'kiln' (sent from Kiln) or 'mail' (the operator's own mail)
  send_key TEXT,             -- wrote via kiln: the compose dialog's id, so one press sends once
  told_at INTEGER            -- asked: when the operator wrote to the person about what they asked for (ms); empty until then
);
CREATE INDEX IF NOT EXISTS customer_log_account_at ON customer_log (account_id, at);
CREATE UNIQUE INDEX IF NOT EXISTS customer_log_send_key ON customer_log (send_key) WHERE send_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS customer_card (
  account_id TEXT PRIMARY KEY,
  came_for TEXT,             -- their words, at most 280
  left_reason TEXT,          -- price | missing_feature | too_hard_to_set_up | not_now | chose_other | got_what_i_needed | no_answer | other
  left_note TEXT,            -- at most 280
  next_step TEXT,            -- at most 120
  next_step_on TEXT,         -- a day, YYYY-MM-DD, in the operator's time zone
  updated_at INTEGER
);
