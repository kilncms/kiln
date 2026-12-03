-- One pause for every automatic note (worker/auto-notes.js pauseAll, the
-- admin page's POST /admin/cloud/notes/pause-all): while its one row is here,
-- the five-minute job sends nothing and takes no mark. The operator's Send, a
-- Try and the replies go on. No person's data.
--
-- Safe on a database with rows: it only adds a table. A service running on a
-- database this has not reached reads the notes as not paused, and the pause
-- route answers 503 not_ready. Run a second time, it changes nothing.

CREATE TABLE IF NOT EXISTS auto_notes_paused (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  at INTEGER NOT NULL
);
