-- Bring your own host, S3b: the unfinished move (own-moved.js unfinishedMoves). For a site we keep that was paid at
-- the Kiln Cloud price and whose move to the person's own host is waiting: when the service first saw it waiting (the
-- clock of the reminders on day 3 and day 10, the notice on day 14 and the temporary address coming down on day 21),
-- and when its temporary address came down for it. Both stay empty for every site not in a move.
ALTER TABLE sites ADD COLUMN move_waiting_at INTEGER;
ALTER TABLE sites ADD COLUMN move_parked_at INTEGER;
