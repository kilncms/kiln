/**
 * When the words on the page changed after a suggestion was made.
 *
 * Approving it would put the suggested words over newer ones that whoever
 * suggested them never saw. The service answers 409 with the three (what the
 * words were, what they are, what is suggested), the review dialog shows them
 * side by side, and the owner chooses. Pure, and tested in node.
 */

export const CLASH_COLUMNS = ['Section', 'When suggested', 'Now', 'Suggested'];
/** Said above the three, in the line that says what became of pressing Approve. */
export const CLASH_LINE = 'These words changed after this was suggested. Nothing has been published.';
export const CLASH_USE = 'Use the suggestion';

/**
 * The rows of the comparison, each four texts in the order of CLASH_COLUMNS.
 *   changed  the service's list: { key, attr?, was?, now, suggested }. `was` is
 *            missing when it was too long to keep, `now` null when the part is gone
 *   name     (key) → what the editor calls a part
 *   textOf   (html) → its readable text
 */
export function clashRows(changed, { name, textOf }) {
  return (changed || []).map(c => {
    const label = name(c.key) + (c.attr ? ` (${c.attr})` : '');
    const html = [c.was, c.now, c.suggested];
    let shown = c.attr ? html : html.map(h => (typeof h === 'string' ? textOf(h) : h));
    // Two of them that read the same differ in their formatting only: shown as they are written, so the difference is seen.
    if (!c.attr && (shown[0] === shown[1] || shown[1] === shown[2])) shown = html;
    return [label, ...shown.map(s => (s === undefined ? '(too long to show here)' : s === null ? '(no longer on the page)' : s === '' ? '(nothing)' : String(s)))];
  });
}
