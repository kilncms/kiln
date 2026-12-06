-- Anonymous usage from copies of Kiln that people install and run themselves, and the
-- public npm and GitHub numbers, one line a day (worker/usage.js). Only new tables:
-- safe on a database that already has rows. (0032 and 0033 are held by work on other
-- branches.)

-- One row per install per day (UTC). The install id is random, made by the copy itself;
-- nothing here is an address, a name, a site or a repository. Rows older than 400 days go.
CREATE TABLE IF NOT EXISTS usage_pings (
  install_id TEXT NOT NULL,
  day TEXT NOT NULL,
  version TEXT NOT NULL,
  command TEXT NOT NULL,
  adapter TEXT,
  node_major INTEGER,
  os TEXT,
  sites TEXT,
  editors TEXT,
  published INTEGER,
  pings INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (install_id, day)
);
CREATE INDEX IF NOT EXISTS usage_pings_day ON usage_pings (day);

-- The public numbers: npm downloads a day for each package, and GitHub's stars, forks,
-- open issues, views and clones for the repository. One row per day and source; a day
-- read again is corrected in place.
CREATE TABLE IF NOT EXISTS public_numbers (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  n INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (day, source)
);
