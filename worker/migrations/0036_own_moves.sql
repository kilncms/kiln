-- Bring your own host, the move (worker/own-move.js): a paid site we keep moves its files into the person's own
-- GitHub repository, and their own host publishes it from there. One row per site, written only while
-- OWN_HOST_MOVE is on for its account. The site's own row (sites) changes once, at the last step, in one statement;
-- until then this row is where the move stands, so a move that stops leaves the site as it was.
--
--   step          github | repo | install | copying | host | checking | done
--   stop          the last refusal's code (not_empty, not_installed, not_yours, copy_stopped, not_this_one, ...),
--                 shown until a step goes on
--   repo, repo_id the person's repository, as GitHub spells it, and GitHub's number for it
--   branch        the branch their host publishes from (the repository's default branch)
--   checked_head  the commit their repository had when it was found empty (NULL: no commit at all)
--   source_sha    the commit of the kept repository the copy is made from
--   files_done/all how far the copy is
--   first_commit  the commit the first file made, in a repository with no commit at all
--   copy_commit   the commit that holds the whole copy
--   host_origin   the address their host shows for the site
--   seen_at       when that address first showed this site
--   done_at       when the site's row changed (the 7-day overlap and the redirect count from it)
CREATE TABLE IF NOT EXISTS own_moves (
  site_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  step TEXT NOT NULL,
  stop TEXT,
  repo TEXT,
  repo_id INTEGER,
  branch TEXT,
  checked_head TEXT,
  source_sha TEXT,
  files_done INTEGER NOT NULL DEFAULT 0,
  files_all INTEGER NOT NULL DEFAULT 0,
  first_commit TEXT,
  copy_commit TEXT,
  host_origin TEXT,
  seen_at INTEGER,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  done_at INTEGER
);
CREATE INDEX IF NOT EXISTS own_moves_done ON own_moves (done_at);
