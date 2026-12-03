-- What a customer is asked, and what Kiln records by itself. One file for all
-- of it, so the pieces that write these can be built side by side. Each piece
-- has its own setting (worker/engage.js), "off" until the privacy page says
-- what it keeps, and every column and row here is empty until its piece is on.
--
--   accounts     what a new person answered once, before their first site
--                (FIRST_QUESTIONS), an address they gave and have not
--                confirmed yet (ADDRESS_CONFIRM), and the page of Kiln's they
--                landed on with the site that sent them (CAME_FROM_PAGES).
--                All of it goes with the account's row.
--   sites        how many changes were published and when the first was
--                (EDITOR_DAYS). Gone with the site's row.
--   editor_days  one row for each day a site's editor was opened, and
--                nothing else (EDITOR_DAYS). Kept 400 days. A site's rows go
--                when the site is removed.
--   gates        marks and counts for the caps on what a person can send in
--                a day, and for telling the operator of a thing once. Ids,
--                days and hashes only; each row goes after its day.
--   conversions  whether the operator started a copy (OPERATOR_COPY).
--   customer_card  why the operator leaves an account off "Write to these
--                people today", and the person's other account. These two
--                belong to the card (0028) and its setting, CUSTOMER_CARD;
--                they go with the card.
--
-- The operator's log about a person (0028) is not changed, and takes more
-- values: `kind` also wants_setup and wants_days (what the person asked the
-- operator for), and `via` also 'screen' and 'stripe' on a left_reason line
-- (said on the dashboard, or to Stripe on cancelling).
--
-- An account is deleted by hand today, after its sites are removed. The days
-- of a site it still has go with `DELETE FROM editor_days WHERE site_id IN
-- (SELECT id FROM sites WHERE account_id = ?)`, and the days of sites that
-- are gone with `DELETE FROM editor_days WHERE site_id NOT IN (SELECT id FROM
-- sites)`.
-- Apply this before the service that writes it. A service running on a
-- database this has not reached works as before and keeps none of this. Run a
-- second time by hand, it stops at its first line and changes nothing.

-- What a new person said, once, before their first site.
-- Where their site is now: github | files | builder | ai | builder_or_ai | none
ALTER TABLE accounts ADD COLUMN site_now TEXT;
-- Who will edit it: me | few | someone_else
ALTER TABLE accounts ADD COLUMN editors TEXT;
-- How they heard of Kiln: their words, at most 200 characters
ALTER TABLE accounts ADD COLUMN heard TEXT;
-- When they pressed Continue or Skip (ms)
ALTER TABLE accounts ADD COLUMN welcomed_at INTEGER;

-- An address given and not confirmed yet, and when it was given (ms).
ALTER TABLE accounts ADD COLUMN email_pending TEXT;
ALTER TABLE accounts ADD COLUMN email_pending_at INTEGER;
-- When `email` was confirmed by its own link (ms). Empty for an address
-- GitHub gave, or one typed before this.
ALTER TABLE accounts ADD COLUMN email_confirmed_at INTEGER;

-- Where they landed: host and path of one of Kiln's own pages, no query, at
-- most 200 characters. Who sent them: a host name only, at most 100.
ALTER TABLE accounts ADD COLUMN landing_page TEXT;
ALTER TABLE accounts ADD COLUMN referrer TEXT;

-- A site's publishes (empty reads as 0) and when the first was (ms).
ALTER TABLE sites ADD COLUMN publishes INTEGER;
ALTER TABLE sites ADD COLUMN first_publish INTEGER;

-- The days a site's editor was opened.
CREATE TABLE IF NOT EXISTS editor_days (
  site_id TEXT NOT NULL,
  day TEXT NOT NULL,          -- YYYY-MM-DD in OPERATOR_TIMEZONE
  at INTEGER NOT NULL,        -- ms: the first time that day
  PRIMARY KEY (site_id, day)
);

-- Marks and counts that have to hold when requests arrive at the same moment
-- (worker/gates.js): how many emails with a link an account asked for today,
-- how many asks it sent, and that the operator was told of a thing once. A
-- key is a word, then ids, days and hashes: never an address or a name. `n`
-- is how many were taken in the window that ends at `until` (ms). Rows go a
-- day after their window ended.
CREATE TABLE IF NOT EXISTS gates (
  key TEXT PRIMARY KEY,
  n INTEGER NOT NULL,
  until INTEGER NOT NULL
);

-- 1 when the operator started this try at copying a site in.
ALTER TABLE conversions ADD COLUMN by_operator INTEGER;

-- An account the operator leaves off the list: mine | same_person. Empty for
-- everybody else. With same_person, the id of the account the person stays
-- on the list with.
ALTER TABLE customer_card ADD COLUMN off_list TEXT;
ALTER TABLE customer_card ADD COLUMN same_as TEXT;

-- The publishes there already were: each site's `published` lines of the
-- activity record (0022), counted, with the moment of the first. A site with
-- a last publish (0020) and no such line has one publish, at that moment.
UPDATE sites SET
  publishes = (SELECT COUNT(*) FROM activity WHERE activity.site_id = sites.id AND activity.kind = 'published'),
  first_publish = (SELECT MIN(activity.at) FROM activity WHERE activity.site_id = sites.id AND activity.kind = 'published')
WHERE id IN (SELECT site_id FROM activity WHERE kind = 'published' AND site_id IS NOT NULL);
UPDATE sites SET publishes = 1, first_publish = last_publish WHERE publishes IS NULL AND last_publish IS NOT NULL;
