/**
 * People & access after somebody was added: what the owner is told to do
 * next, and the form made ready for the next person.
 *
 * An invitation is an entry on the site's list of people. The service sends
 * no email for it (savePerson in worker/index.js), and the dialog said
 * nothing of that: the owner waited for a message that never went out, and the
 * person did not know where to sign in.
 */

/** The address people sign in at: the site's own /kiln page, or the one its config names (kiln.js isEntryPage). */
export function signInAddress(origin, entry) {
  return new URL(typeof entry === 'string' && entry ? entry : '/kiln', origin).href;
}

/** What is said above that address, once somebody was added. */
export function addedWords({ name, email }) {
  return `${name || email} was added. We do not email people you add, so send them this address. They sign in there as ${email}.`;
}

/**
 * The form as it was before the last person: nothing they were given is
 * carried over to the next. The ticks in the lists of pages and parts go too:
 * a page still ticked beside an empty box read as a limit, and the next
 * person had the whole site. Editor or Member stays as it was chosen.
 */
export function clearPerson(m) {
  const at = (id) => m.querySelector('#kiln-p-' + id);
  for (const id of ['email', 'name', 'paths', 'keys']) at(id).value = '';
  at('suggest').checked = false;
  at('never').checked = false;
  at('days').value = at('days').defaultValue;
  at('days').disabled = false;
  for (const c of m.querySelectorAll('.kiln-p-feat')) c.checked = c.defaultChecked;
  for (const c of at('pages').querySelectorAll('input')) c.checked = false;
  // The parts listed are those of the pages that person had: closed, and read again when it is opened.
  at('keylist').style.display = 'none';
  at('keypick').setAttribute('aria-expanded', 'false');
  delete m.dataset.mode;
}

/**
 * The seat a person gets. "Reviewer preset" makes one that can only comment, and holds while no other tool is
 * ticked: a tool ticked afterwards makes an editor again, as the form shows. Taking Comments off does not.
 */
export function seatOf({ preset = '', suggest = false, features = [] } = {}) {
  if (suggest) return { mode: 'suggest' };
  return preset === 'review' && features.every(f => f === 'comments') ? { mode: 'review' } : {};
}
