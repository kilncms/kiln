/**
 * "Address" in Page settings: the last part of the page's address, and the
 * button that changes it (move-page.js does the work). What goes along and
 * what does not is said in the dialog, before anything is done.
 */
import { plainAddress } from './page-address.js';
import { addressParts, staysWhere, askedMove, movePage } from './move-page.js';
import { WAITS } from '../github.js';
import { withLast } from '../place.js';
import { askFirst } from './own-dialogs.js';

/** On a phone the button goes under the box, and both are as tall as a finger needs. */
export const ADDRESS_CSS = `
.kiln-ps-addr-row{display:flex;gap:8px;align-items:center;margin-top:4px}
.kiln-ps-addr-in{flex:1;min-width:0;display:flex;align-items:center;border:1.5px solid #e5e7eb;border-radius:10px;padding:0 12px;background:#fff;color:#6b7280;font-size:14px}
.kiln-ps-addr-in:focus-within{border-color:#6366f1}
.kiln-ps-addr-in span{flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#kiln-modal .kiln-ps-addr-in input#kiln-ps-addr{flex:1;min-width:0;width:auto;border:0;margin:0;padding:10px 0;background:none;box-shadow:none;outline:none;border-radius:0}
#kiln-modal .kiln-ps-addr-row .kiln-btn-ghost{flex:none;min-height:44px;color:#1c1c28;border:1.5px solid #e5e7eb;background:#f9fafb;border-radius:10px}
#kiln-modal .kiln-ps-addr-row .kiln-btn-ghost:disabled{color:#6b7280;opacity:1;cursor:default}
@media (max-width:640px){.kiln-ps-addr-row{flex-direction:column;align-items:stretch}.kiln-ps-addr-in{min-height:44px}#kiln-modal #kiln-ps-del{min-height:44px}}
`;

const said = (href) => { try { return decodeURI(href); } catch { return href; } };

/** The row, or '' for a page whose address stays (the home page and the like). `rel` is the page's file from the top of the site. */
export function addressRow(rel, escapeHtml) {
  if (staysWhere(rel)) return '';
  const { before, last, after } = addressParts(rel);
  return `<div class="kiln-ps-address"><label for="kiln-ps-addr">Address</label>
      <div class="kiln-ps-addr-row"><span class="kiln-ps-addr-in"><span>${escapeHtml(said(before))}</span><input type="text" id="kiln-ps-addr" value="${escapeHtml(last)}" maxlength="80" autocomplete="off" autocapitalize="off" spellcheck="false">${after ? `<span>${escapeHtml(after)}</span>` : ''}</span>
      <button class="kiln-btn-ghost" id="kiln-ps-move" disabled>Change address…</button></div>
      <p class="kiln-np-step" id="kiln-ps-move-said" role="status"></p></div>`;
}

/** The question. `service`: 'can', 'old' (one from before this) or '' (a site with none, where nobody leaves anything on a page). */
export function moveCopy({ from, to, service, many }) {
  return { title: 'Change this page’s address?',
    body: [`${from} becomes ${to}. The site’s links to it follow, and the old address leads to the new one.`,
      service === 'can' ? 'Comments, suggestions, scheduled changes and who may edit the page go along. Text somebody else has typed here and not published does not.'
        : service === 'old' ? 'Comments, suggestions, scheduled changes and who may edit the page stay behind, because this site’s Kiln service is an older version. So does text somebody else has typed here and not published.'
          : 'Text somebody else has typed here and not published does not go along.',
      ...(many ? ['This site has more than 100 pages. A link on one of the others gets there through the old address.'] : [])],
    cancel: 'Keep the address', go: 'Change address', risky: false };
}
export const WAITING = 'This page has changes that are not published. Publish or undo them first.';
export const DRAFT = 'This page has a saved draft. Publish or delete it first.';

/** Everything people left on the page, to its new address. True once all of it is there. `ask(body)` asks the service: { ok, data }. */
export async function carryAll(ask, { repo, branch, from, to }, wait = (ms) => new Promise(r => setTimeout(r, ms))) {
  let next = { part: 'people' }, tries = 0;
  for (let i = 0; next && i < 200; i++) {
    const r = await ask({ repo, branch, from, to, ...next }).catch(() => ({ ok: false }));
    if (r.ok) { next = r.data.next; tries = 0; continue; }
    if (++tries > 3) return false;
    await wait(1000 * tries);   // GitHub can answer for a moment as if the page were not there yet
  }
  return !next;
}

/** Does this answer show the page? Some hosts answer every address with the home page. */
export function showsPage(html, text) {
  const title = (h) => /<title[^>]*>([\s\S]*?)<\/title>/i.exec(h)?.[1].replace(/\s+/g, ' ').trim() || '';
  return html.trim() === text.trim() || (!!title(text) && title(html) === title(text) && !/<meta name="kiln-moved"/.test(html));
}

/**
 * Make the row work. `deps`: { gh, repo, branch, root, path, modal, escapeHtml, stopped, notDone, sending, takes, ask,
 * waiting() (are there changes that are not published), draft() (a saved draft, or null), done({ path, text, href, sha }) }.
 */
export function wireAddress(m, deps) {
  const input = m.querySelector('#kiln-ps-addr'), go = m.querySelector('#kiln-ps-move'), status = m.querySelector('#kiln-ps-move-said');
  if (!input) return;
  const root = String(deps.root || '').replace(/^\/+|\/+$/g, ''), rel = deps.path.slice(root ? root.length + 1 : 0), { last, before, after } = addressParts(rel);
  const sync = () => { const p = plainAddress(input.value); go.disabled = !p || p === last; status.textContent = ''; };
  input.addEventListener('input', sync);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!go.disabled) go.click(); } });
  go.onclick = async () => {
    if (deps.waiting()) { status.textContent = WAITING; return; }
    const at = { gh: deps.gh, repo: deps.repo, branch: deps.branch, root: deps.root, path: deps.path };
    const hold = (on) => { go.disabled = on; input.disabled = on; };
    hold(true);
    status.textContent = 'Looking at the site…';
    let look, heads, service;
    try {
      let draft;
      [look, draft, heads, service] = await Promise.all([askedMove({ ...at, last: input.value }), deps.draft(),
        fetch(location.pathname, { method: 'HEAD', cache: 'no-store' }).then(r => r.headers, () => null),
        deps.ask ? deps.ask({ repo: deps.repo, ask: true }).then(r => (r.ok ? 'can' : [404, 405].includes(r.status) ? 'old' : 'silent'), () => 'silent') : '']);
      if (service === 'silent') look = { why: 'The Kiln service did not answer, so nothing was changed. Please try again in a minute.' };
      if (draft) look = { why: DRAFT };
    } catch (err) { status.textContent = deps.stopped(err) || deps.notDone('The site could not be read.', err); hold(false); return; }
    hold(false);
    status.textContent = look.why || '';
    if (look.why || !m.isConnected) return;
    const from = said(before + encodeURIComponent(last) + after), to = said(look.href);
    if (!await askFirst(deps.modal, moveCopy({ from, to, service, many: look.many }))) return;
    if (deps.waiting()) { status.textContent = WAITING; return; }
    hold(true);
    status.textContent = 'Changing the address…';
    try {
      const url = new URL(location.href), place = `/${rel}`.replace(/(?:\/index)?\.html?$/i, ''), here = decodeURIComponent(url.pathname).replace(/(?:\/index\.html?|\.html?|\/)$/i, '');
      const top = here.endsWith(place) ? here.slice(0, -place.length).replace(/^\/+/, '') : '';
      const next = plainAddress(input.value);
      const { made, along } = await deps.sending(async () => {
        const made = await movePage({ ...at, to: look.to, hosts: [url.host], top, host: url.hostname, heads, onWait: () => { status.textContent = WAITS; } });
        return { made, along: service !== 'can' || await carryAll(deps.ask, { repo: deps.repo, branch: deps.branch, from: deps.path, to: made.path }) };
      });
      const href = withLast(url.pathname, last, next) || made.href;
      deps.done({ path: made.path, text: made.text, href, sha: made.commit.sha });
      if (m.isConnected) m._kilnClose();
      madePanel(deps, { from, to, href, made, along });
    } catch (err) {
      console.error('[kiln] change address', err);
      hold(false);
      status.textContent = err.unsure || deps.stopped(err, 'changed') || deps.notDone('The address was not changed.', err);
    }
  };
}

/** What was done, and the way to the page once the site shows it. */
function madePanel(deps, { from, to, href, made, along }) {
  const pages = made.pages ? ` Links were changed on ${made.pages} page${made.pages === 1 ? '' : 's'}.` : '';
  const m = deps.modal(`<h3>The address is changed</h3>
    <p class="kiln-dim">${deps.escapeHtml(`This page is at ${to} now, and ${from} leads there.${pages}`)}</p>
    ${along ? '' : '<p class="kiln-np-step" id="kiln-mv-along" role="status">Its comments, suggestions, scheduled changes or editors did not go along yet.</p>'}
    <p class="kiln-np-step" id="kiln-mv-status" role="status">Saved ✓ The site is rebuilding, ${deps.takes}.</p>
    <div class="kiln-modal-actions">
      ${along ? '' : '<button class="kiln-btn-ghost" id="kiln-mv-again">Try again</button>'}
      <button class="kiln-btn-publish" id="kiln-mv-open" disabled>Open it →</button>
    </div>`, { over: true });
  m.classList.add('kiln-ask');
  const open = m.querySelector('#kiln-mv-open'), again = m.querySelector('#kiln-mv-again'), line = m.querySelector('#kiln-mv-along');
  open.onclick = () => { location.assign(href); };
  if (again) again.onclick = async () => {
    again.disabled = true;
    line.textContent = 'Moving them…';
    if (await carryAll(deps.ask, { repo: deps.repo, branch: deps.branch, from: deps.path, to: made.path })) { line.textContent = 'They are on the page now ✓'; again.remove(); }
    else { line.textContent = 'That did not work. The Kiln service did not take it.'; again.disabled = false; }
  };
  const poll = async () => {
    if (!m.isConnected) return;
    try {
      const r = await fetch(`${href}?kilncb=${Date.now()}`, { cache: 'no-store' });
      if (r.ok && showsPage(await r.text(), made.text)) { m.querySelector('#kiln-mv-status').textContent = 'Live ✓'; open.disabled = false; open.focus(); return; }
    } catch { /* not there yet */ }
    setTimeout(poll, 4000);
  };
  poll();
}
