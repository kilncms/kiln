-- Lines of a hosted site's _redirects that its last copy left out, because they could show one of its members pages at
-- another address (worker/hosting.js pastTheGate). As JSON: { "n": how many, "lines": the first five }, and NULL when
-- none was. The dashboard shows them on the site's page. A database this migration has not reached keeps hosting sites
-- as before: nobody is told of the lines.
ALTER TABLE hosting ADD COLUMN rules_out TEXT;
