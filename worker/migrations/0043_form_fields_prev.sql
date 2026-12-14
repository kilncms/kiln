-- Forms (worker/forms.js): the field lists a form had before the one it has now, as JSON: up to five, newest first,
-- each with the time it stopped being the form's own ([{ "until": ms, "fields": [...] }]); NULL until the list first
-- changes. A page published with one of those lists carries its mark (a hidden `_kiln_v` in the form's HTML), and an
-- entry sent from such a page is judged by that list's required fields for 30 days after the list was replaced: a
-- visitor is not refused for a field their page does not have, and cannot skip one it has. After the 30 days, and
-- for a list no longer among the five, the entry is judged by the list as it is now.
ALTER TABLE forms ADD COLUMN fields_prev TEXT;
