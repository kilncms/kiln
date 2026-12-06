-- After the move (worker/own-moved.js): a site that moved to its own host keeps its temporary address on Kiln's
-- hosting for 7 days as it was, then that address sends visitors to the new one for 30 days, then it comes down.
--   redirect_at  when the temporary address started sending visitors to the address the move verified
--   down_at      when the temporary address came down and its hosting row went (nothing more is done for the site)
--   tried_at     when the job last acted on the row, gone through or not: the rows tried longest ago go first, so a
--                row that keeps failing goes to the back of the line and never holds up the others
ALTER TABLE own_moves ADD COLUMN redirect_at INTEGER;
ALTER TABLE own_moves ADD COLUMN down_at INTEGER;
ALTER TABLE own_moves ADD COLUMN tried_at INTEGER;
