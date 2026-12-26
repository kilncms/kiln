-- What waits for a site's owner (worker/waiting-notices.js): a suggestion from
-- an invited editor or an assistant, or a comment by somebody else, that has
-- not been answered. Written only while WAITING_NOTICES is on (worker/engage.js).
--
--   waiting_items            one row for each: the site, which one it is (its
--                            id, and for a comment the file name of its page),
--                            when it came, and when the email that named it
--                            went. No words, no name and no address: those stay
--                            where the suggestion or the comment itself is.
--                            A row goes when its item is answered, with its
--                            site, and after 180 days.
--   accounts.waiting_off_at  when the owner switched these emails off in the
--                            dashboard; empty while they are on.
--
-- That a site had such an email in the last six hours is a row of `gates`
-- (0029), `waiting:<site>`.
--
-- Apply this before the service that reads it. A service running on a
-- database this has not reached records nothing and sends none of these
-- emails. Run a second time by hand, it stops at its first line and changes
-- nothing.

ALTER TABLE accounts ADD COLUMN waiting_off_at INTEGER;

CREATE TABLE IF NOT EXISTS waiting_items (
  site_id  TEXT NOT NULL,
  item     TEXT NOT NULL,      -- 's:<suggestion id>' or 'c:<thread id>:<page, encoded>'
  first_at INTEGER NOT NULL,   -- the first thing about it no email has told
  at       INTEGER NOT NULL,   -- the newest
  told_at  INTEGER,            -- the email that named it; empty while it waits to be told
  PRIMARY KEY (site_id, item)
);
CREATE INDEX IF NOT EXISTS waiting_items_untold ON waiting_items (at) WHERE told_at IS NULL;
