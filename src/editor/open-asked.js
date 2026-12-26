/**
 * An address that opens the editor at what waits for the owner:
 * /kiln?to=<page>?kiln-open=suggestions, or =comments, as the email that says
 * something waits has it (worker/waiting-notices.js). src/kiln.js signs the
 * person in and goes on to that page; here the panel opens once the editor
 * has started, and the word leaves the address, so a reload opens nothing.
 *
 * To a visitor the address is the plain page: this file is only loaded for a
 * person who is signed in, and what a panel shows is the service's to give.
 */
const WORD = 'kiln-open';
const PANELS = ['suggestions', 'comments'];

/** The panel an address asks for, or null. */
export function askedPanel(search) {
  const v = new URLSearchParams(search || '').get(WORD);
  return PANELS.includes(v) ? v : null;
}

/** The same query without that word. Everything else in it stays as it was written. */
export function withoutAsked(search) {
  const rest = String(search || '').replace(/^\?/, '').split('&').filter(p => p && p.split('=')[0] !== WORD).join('&');
  return rest ? `?${rest}` : '';
}

/**
 * Open what the address asks for. `panels`: { suggestions, comments }, each
 * the function that opens it, or null where this person has no such panel.
 * `busy()`: something else is open already (words put back into a panel), and
 * that stays. Answers what was opened.
 */
export function openAsked(panels, { busy = () => false, loc = location, hist = history } = {}) {
  const asked = askedPanel(loc.search);
  if (!asked) return null;
  try { hist.replaceState(hist.state, '', loc.pathname + withoutAsked(loc.search) + loc.hash); } catch { /* the address keeps the word: a reload opens the panel once more */ }
  if (!panels[asked] || busy()) return null;
  panels[asked]();
  return asked;
}
