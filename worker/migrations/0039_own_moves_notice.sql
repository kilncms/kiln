-- Bring your own host, S3b review fixes (own-moved.js unfinishedMoves): when the day-14 notice of an unfinished move went
-- out as a service mail (the temporary address comes down only 7 days or more after it), and when the job last looked at
-- a waiting site it could not act on, so such a site goes to the back of the line and never holds up the others.
ALTER TABLE sites ADD COLUMN move_notice_at INTEGER;
ALTER TABLE sites ADD COLUMN move_tried_at INTEGER;
