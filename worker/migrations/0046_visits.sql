-- Visitor numbers for a site's owner (worker/visits.js). They are kept only for a site whose owner switched them on:
-- sites.visits_on is when that was, NULL when it is off, and visits_zone the time zone its days are counted in.
-- One row is one day of one site, and one day, site and thing (a page, the place a visit came from, a phone or a
-- computer), each with a count. Nothing in them says who a visitor was: no address, no browser, no id, no time of day.
CREATE TABLE IF NOT EXISTS visit_days (
  site_id TEXT NOT NULL,
  day     TEXT NOT NULL,        -- 2026-12-26, in the site's own time zone
  visits  INTEGER NOT NULL,     -- pages opened from somewhere that is not this site
  views   INTEGER NOT NULL,     -- pages opened
  PRIMARY KEY (site_id, day)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS visit_parts (
  site_id TEXT NOT NULL,
  day     TEXT NOT NULL,
  kind    TEXT NOT NULL,        -- 'page' | 'from' | 'on'
  name    TEXT NOT NULL,        -- a page's address | the other site's host, or the name an owner gave a link | 'phone', 'computer'
  n       INTEGER NOT NULL,
  PRIMARY KEY (site_id, day, kind, name)
) WITHOUT ROWID;

ALTER TABLE sites ADD COLUMN visits_on INTEGER;
ALTER TABLE sites ADD COLUMN visits_zone TEXT;
