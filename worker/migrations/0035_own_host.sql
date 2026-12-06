-- Bring your own host (worker/own-host.js, the OWN_HOST_MOVE switch in worker/engage.js): for a site we
-- keep, the plan the person chose in the wizard, the host they said they will publish it on, and where a
-- move of its files to that host stands. Nothing else about the person.
--
--   chosen_plan  NULL, 'cloud' ($4.99, their own host) or 'hosting' ($14.99, Kiln hosts it). What was
--                chosen, not what is paid: `plan` stays the plan the subscription pays for.
--   own_host     NULL or one of: netlify, cloudflare_pages, vercel, github_pages, other_github, plain.
--   move_state   NULL, or 'waiting': paid at the $4.99 price, the move to their own host not started.
--                Later steps of the move add more values (S2).
--
-- Safe on a database with rows: it only adds three columns that start empty. A service running on a
-- database this has not reached never reads or writes them while OWN_HOST_MOVE is off, and with it on
-- answers as if nothing had been chosen.

ALTER TABLE sites ADD COLUMN chosen_plan TEXT;
ALTER TABLE sites ADD COLUMN own_host TEXT;
ALTER TABLE sites ADD COLUMN move_state TEXT;
