/**
 * "Notice on every page": the panel where the owner writes the line, sees the
 * bar as it will look, and puts it on every page or takes it off.
 *
 * Owner only, and only where the pages are HTML files. The demo shows it all
 * and publishes nothing. What is written is src/site-notice.js, how it is
 * saved is notice-save.js; main.js hands its seams in (initNotice), as for
 * the Theme panel.
 */
import { NOTICE_COLORS, NOTICE_MAX, contrast, isOver, noticeHtml, noticeLink, noticeText, readNotice, todayHere, withNotice } from '../site-notice.js';
import { NOTICE_MARK, indexHtml } from '../engine.js';
import { WAITS } from '../github.js';
import { hrefOf } from './new-from-site.js';
import { saveNoticeEverywhere } from './notice-save.js';
import { ALL_MAX } from './every-page.js';
import { fullAddress } from './link-dialog.js';
import { notDone } from './plain-failure.js';
import { demoSays } from './tryout.js';
import { drawnByReact } from './react-page.js';

let deps = null;
export function initNotice(d) {
  if (deps) return;
  deps = d;
  // Pressed by its owner, the bar on the page opens the panel. For everybody else its link is a link.
  document.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || deps.busy() || !(e.target instanceof Element) || !e.target.closest(`body > [${NOTICE_MARK}]`) || !offersNotice({ mode: d.mode, cfg: d.cfg, page: d.state.page })) return;
    e.preventDefault();
    e.stopPropagation();
    openNoticePanel();
  }, true);
}

/** Is it offered to this person on this page? */
export const offersNotice = ({ mode, cfg, page }) => !!cfg.sandbox || (mode === 'admin' && !!page?.path && !cfg.adapter && !drawnByReact(cfg));

/** The place this site's addresses begin: '' or, for a site in a folder of its host, '/shop'. */
export function siteBase(pathname, rel) {
  const at = hrefOf(rel), path = String(pathname);
  for (const end of [at, at.replace(/\.html?$/i, ''), at.replace(/\/$/, '')]) if (end && path.endsWith(end)) return path.slice(0, path.length - end.length).replace(/\/+$/, '');
  return '';
}

/** The link as it was typed, as every page can use it (site-notice.js noticeLink): "example.com" and "pat@example.com" are what they look like. */
export const typedLink = (typed, base = '') => noticeLink(fullAddress(String(typed ?? '').trim()), base);

// ─── The site's own color ────────────────────────────────────────────────────

/** Any color CSS knows as #rrggbb, or '' for none, or one that lets through what is behind it. */
function asHex(color) {
  const v = String(color || '').trim();
  if (!v || !CSS.supports('color', v)) return '';
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = v;
  g.fillRect(0, 0, 1, 1);
  const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
  return a < 255 ? '' : `#${[r, gr, b].map(x => x.toString(16).padStart(2, '0')).join('')}`;
}
const isColorful = (hex) => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return Math.max(...c) - Math.min(...c) > 40; };
const NAMES = ['accent', 'primary', 'brand', 'accent-color', 'primary-color', 'brand-color', 'color-accent', 'color-primary', 'color-brand', 'brand-primary', 'theme-color'];

/** The color the site draws attention with: a named one of its stylesheet, a button's, or a link's. '' when none can be told. */
function siteColor(chrome) {
  const root = getComputedStyle(document.documentElement);
  const own = (el) => !el.closest(chrome) && el.getClientRects().length > 0;
  const buttons = [...document.querySelectorAll('a, button, input[type="submit"]')].filter(own).slice(0, 200);
  const links = [...document.querySelectorAll('main a[href], article a[href]')].filter(own).slice(0, 20);
  for (const find of [
    () => NAMES.map(n => asHex(root.getPropertyValue(`--${n}`))),
    () => buttons.map(b => asHex(getComputedStyle(b).backgroundColor)),
    () => [asHex(document.querySelector('meta[name="theme-color"]')?.content)],
    () => links.map(a => asHex(getComputedStyle(a).color)),
  ]) { const hit = find().find(h => h && isColorful(h)); if (hit) return hit; }
  return '';
}

// ─── The words ───────────────────────────────────────────────────────────────

const pagesOf = (n) => `${n} ${n === 1 ? 'page' : 'pages'}`;
export function noticeStep(step) {
  if (step.step === 'reading') return `Reading the site’s pages… ${step.done} of ${step.of}`;
  if (step.step === 'waiting') return WAITS;
  if (step.step === 'committing') return `Saving ${pagesOf(step.pages)} as one change…`;
  return 'Finding the site’s pages…';
}
/** What is said once it is saved, of the pages it is not on. */
export function noticeRest({ of, looked, left, err }, off = false) {
  return [
    err ? `The connection failed after the first ${looked} of ${of} pages. Press the button again for the others.` : '',
    of > looked && !err ? (off ? `This site has more than ${ALL_MAX} pages, and the notice was taken off the first ${looked}. Where another page still shows it, open this there.`
      : `This site has more than ${ALL_MAX} pages, so the notice is on the first ${looked}, the home page among them.`) : '',
    left ? `${pagesOf(left)} could not be changed safely and ${left === 1 ? 'was' : 'were'} left as ${left === 1 ? 'it is' : 'they are'}.` : '',
  ].filter(Boolean).join(' ');
}
const WHY = {
  words: 'Write what the notice says first.',
  link: 'That link does not lead anywhere. Use a web address, an email address, a phone number or a page of this site, such as /contact.html.',
  over: 'That last day is over, so nobody would see the notice. Pick a later day, or none.',
  many: 'Nothing was saved. This site has too many files for this.',
  none: 'Nothing was saved. None of this site’s files is a page Kiln can put a notice on.',
};
const EXAMPLE = 'Closed December 24 to January 2';

// ─── The panel ───────────────────────────────────────────────────────────────

let known;   // the notice as this tab last saved it (null: taken off); undefined: as the page's file has it

export function openNoticePanel() {
  const { state, cfg, modal, escapeHtml, chrome } = deps;
  const now = known !== undefined ? known : readNotice(state.page?.text);
  const site = siteColor(chrome);
  const colors = [...NOTICE_COLORS, ...(site ? [{ name: 'The site’s color', color: site }] : [])];
  if (now?.color && !colors.some(c => c.color === now.color)) colors.push({ name: 'As it is now', color: now.color });
  const picked = now?.color || NOTICE_COLORS[0].color;
  const m = modal(`
    <h3>Notice on every page</h3>
    <label>What it says <span id="kiln-nt-count"></span>
      <input type="text" id="kiln-nt-text" maxlength="${NOTICE_MAX}" value="${escapeHtml(now?.text || '')}" placeholder="${EXAMPLE}"></label>
    <label>Link (optional)
      <input type="text" id="kiln-nt-link" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false" value="${escapeHtml(now?.href || '')}" placeholder="/contact.html"></label>
    <label>Last day it shows (optional)
      <input type="date" id="kiln-nt-until" min="${todayHere()}" value="${escapeHtml(now?.until || '')}"></label>
    <fieldset class="kiln-nt-colors"><legend>Color</legend>
      ${colors.map((c) => `<label><input type="radio" name="kiln-nt-color" value="${c.color}"${c.color === picked ? ' checked' : ''}><i style="background:${c.color}"></i>${escapeHtml(c.name)}</label>`).join('')}
    </fieldset>
    <div class="kiln-nt-see" role="group" aria-label="How it will look"></div>
    <p class="kiln-np-step" id="kiln-nt-status" role="status"></p>
    <div class="kiln-modal-actions kiln-nt-acts">
      ${now ? '<button type="button" class="kiln-btn-ghost" id="kiln-nt-off">Take it off</button>' : ''}
      <button type="button" class="kiln-btn-ghost" data-close>Cancel</button>
      <button type="button" class="kiln-btn-publish" id="kiln-nt-go">Publish</button>
    </div>`);
  const $ = (id) => m.querySelector(`#kiln-nt-${id}`);
  const status = $('status'), see = m.querySelector('.kiln-nt-see');
  see.style.fontFamily = getComputedStyle(document.body).fontFamily;
  see.addEventListener('click', (e) => e.preventDefault());   // the link of the picture of it leads nowhere
  const root = String(cfg.root || '').replace(/^\/+|\/+$/g, '');
  const base = cfg.sandbox || !state.page?.path ? '' : siteBase(location.pathname, state.page.path.slice(root ? root.length + 1 : 0));
  const typed = () => ({ text: noticeText($('text').value), href: typedLink($('link').value, base), until: $('until').value, color: m.querySelector('[name="kiln-nt-color"]:checked')?.value });
  const draw = () => {
    const n = typed(), said = [...n.text].length;
    see.innerHTML = noticeHtml({ ...n, text: n.text || EXAMPLE, href: n.href || '' }).replace(` ${NOTICE_MARK}`, '');
    see.classList.toggle('kiln-nt-none', !n.text);
    see.querySelector('a')?.setAttribute('tabindex', '-1');
    $('count').textContent = said > NOTICE_MAX - 40 ? `${said} of ${NOTICE_MAX}` : '';
  };
  m.addEventListener('input', () => { status.textContent = ''; draw(); });
  draw();

  const wrong = (why, field) => { status.textContent = WHY[why]; $(field).focus(); };
  $('go').onclick = () => {
    const n = typed();
    if (!n.text) return wrong('words', 'text');
    if (n.href === null) return wrong('link', 'link');
    if (isOver(n)) return wrong('over', 'until');
    if (cfg.sandbox) { status.textContent = demoSays('notice'); return; }
    save(m, n);
  };
  if ($('off')) $('off').onclick = () => save(m, null);
}

async function save(m, notice) {
  const { state, cfg, whileSending, journalAdd, djb2, stopped, typedIn } = deps;
  const status = m.querySelector('#kiln-nt-status'), buttons = [...m.querySelectorAll('#kiln-nt-go, #kiln-nt-off')];
  if (buttons.some(b => b.disabled)) return;
  buttons.forEach(b => { b.disabled = true; });
  const again = () => buttons.forEach(b => { b.disabled = false; });
  try {
    const done = await whileSending(() => saveNoticeEverywhere({ gh: state.gh, repo: cfg.repo, branch: cfg.branch || 'main', root: cfg.root || '', here: state.page.path, notice,
      onStep: (s) => { status.textContent = noticeStep(s); } }));
    const { changed, same, commit } = done, rest = noticeRest(done, !notice);
    if (done.tooMany) { status.textContent = WHY.many; return again(); }
    // Stopped half way: what is written stays, and the same press goes on with the rest.
    if (done.err) { console.error('[kiln] notice', done.err); status.textContent = rest; return again(); }
    if (!commit && !same) { status.textContent = [WHY.none, rest].filter(Boolean).join(' '); return again(); }
    known = notice;
    if (!commit) { status.textContent = [notice ? 'Every page already has this notice, so nothing was saved.' : 'No page has the notice any more.', rest].filter(Boolean).join(' '); return again(); }
    const mine = changed.find(c => c.path === state.page.path);
    // The editor goes on from the file as it is now, when the notice is all that changed in it.
    if (mine && withNotice(state.page.text, notice ? noticeHtml(notice) : '') === mine.text) { state.page = { ...state.page, text: mine.text }; state.fields = indexHtml(mine.text); }
    if (mine) journalAdd({ type: 'compare', target: location.pathname, expect: djb2(mine.text), desc: notice ? 'The notice' : 'Taking the notice off', sha: commit.sha });
    const what = notice ? `The notice is on ${pagesOf(changed.length + same)}` : `The notice is off ${pagesOf(changed.length)}`;
    status.textContent = `Published ✓ ${what} as soon as the site has rebuilt, usually in under a minute. You can close this. ${rest}`.trim();
    m.querySelector('.kiln-nt-acts').innerHTML = '<button type="button" class="kiln-btn-publish" data-close>Done</button>';
    m.querySelector('.kiln-nt-acts [data-close]').onclick = () => m._kilnClose();
    if (mine) watch(m, status, mine.text, `${what}. ${rest}`.trim());
  } catch (err) {
    console.error('[kiln] notice', err);
    status.textContent = stopped(err, 'saved', typedIn(m, true)) || notDone('The notice was not saved.', err);
    again();
  }
}

/** Says when the page that is open has it. */
function watch(m, status, text, live) {
  const started = Date.now(), want = deps.djb2(text);
  const ask = async () => {
    if (!m.isConnected) return;
    try {
      const res = await fetch(`${location.pathname}?kilncb=${Date.now()}`, { cache: 'no-store' });
      if (res.ok && deps.djb2(await res.text()) === want) {
        status.textContent = `Live ✓ ${live}`;
        const b = m.querySelector('.kiln-nt-acts button');
        b.textContent = 'Reload to see it';
        b.onclick = () => location.replace(location.pathname + location.search);   // from the top: a plain reload keeps the page where it was, with the bar just out of sight
        return;
      }
    } catch { /* asked again */ }
    if (Date.now() - started < 5 * 60 * 1000) setTimeout(ask, 5000);
  };
  ask();
}

export const NOTICE_CSS = `
#kiln-nt-count{float:right;color:#6b7280;font-size:12px}
.kiln-nt-colors{border:0;margin:0 0 12px;padding:0;display:flex;flex-wrap:wrap;gap:8px;min-width:0}
.kiln-nt-colors legend{font-size:13px;color:#4b5563;padding:0;margin-bottom:6px}
.kiln-modal-body .kiln-nt-colors label{position:relative;display:inline-flex;align-items:center;gap:8px;margin:0;min-height:44px;box-sizing:border-box;padding:6px 14px 6px 8px;border:1.5px solid #d1d5db;border-radius:10px;color:#1f2937;font-weight:600;cursor:pointer}
.kiln-nt-colors input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer}
.kiln-nt-colors i{width:26px;height:26px;border-radius:7px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.18)}
.kiln-nt-colors label:has(:checked){border-color:var(--kiln-accent);background:#eef2ff;color:#3730a3}
.kiln-nt-colors label:has(:focus-visible){outline:3px solid var(--kiln-accent);outline-offset:1px}
.kiln-nt-see{isolation:isolate;border-radius:8px;overflow:hidden;margin:4px 0 10px;box-shadow:0 0 0 1px #e5e7eb}
.kiln-nt-none>*{opacity:.55}
.kiln-nt-acts{flex-wrap:wrap}
#kiln-nt-off{margin-right:auto}
@media(hover:none){.kiln-nt-acts button{min-height:44px}.kiln-modal-body #kiln-nt-until{min-height:44px}}
`;
