-- Forms (worker/forms.js): the field list a form had before its newest change, as JSON like `fields`; NULL until the
-- list first changes. A page published with that list carries its mark (a hidden `_kiln_v` in the form's HTML), and
-- an entry sent from such a page is judged by that list's required fields: a visitor is not refused for a field their
-- page does not have, and cannot skip one it has. Only the one list before the current one is kept.
ALTER TABLE forms ADD COLUMN fields_prev TEXT;
