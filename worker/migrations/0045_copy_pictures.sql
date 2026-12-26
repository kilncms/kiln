-- Copies (worker/bring.js): which small pictures came for a finished copy, the old page and the new one of those that
-- came out most different, as JSON: { "0:old": "/menu/", "0:new": "/menu/" }, the place in the order and the side, and
-- the page's path. The pictures themselves stay in KV for 30 days. NULL for a copy without any, and for one from before
-- this, whose pictures are found by their keys.
ALTER TABLE conversions ADD COLUMN pictures TEXT;
