-- What a hosted site's last copy left out, by kind (worker/hosting.js deploySite, worker/hosted.js leftOutKept): lines of
-- its _redirects that could show one of its members pages at another address, lines of _redirects and _headers, and
-- files, that Cloudflare does not take. As JSON: { kind: { "n": how many, "lines": the first five, each { "line", "why" } } }
-- or { kind: { "whole": why } } for a settings file left out whole, and NULL when nothing was. The dashboard shows them on
-- the site's page. A database this migration has not reached keeps hosting sites as before: nobody is told.
ALTER TABLE hosting ADD COLUMN rules_out TEXT;
