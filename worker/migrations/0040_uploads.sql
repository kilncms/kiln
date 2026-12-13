-- Files from my computer (worker/files-in.js), behind the FILES_UPLOAD switch: one row for each site started
-- from a folder or a .zip on the person's computer. `ukey` is the random text the browser made for that upload,
-- so a start sent twice answers the same site. `state` is 'waiting' until the files are in, then 'done'.
-- `tries` counts the sends of the files that reached GitHub. No file and no name of a file is kept here.
CREATE TABLE IF NOT EXISTS uploads (
  site_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  ukey TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT 'main',
  state TEXT NOT NULL DEFAULT 'waiting',
  tries INTEGER NOT NULL DEFAULT 0,
  files INTEGER,
  bytes INTEGER,
  commit_sha TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uploads_key ON uploads (account_id, ukey);
