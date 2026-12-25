/**
 * The check of the whole site: what a visitor, a search engine or somebody
 * who cannot see the pictures would stumble over, on any of its pages.
 *
 * Publishing a page warns about that page, when it is edited. What was wrong
 * before, or went wrong on another page (a page was deleted, a file was
 * renamed), was never said. This reads every page of the site once, as it is
 * in the repository, and lists what it finds by what it is and not by page:
 * a dead link in the menu is one line that says "on 12 pages", since that is
 * one thing to put right.
 *
 * Only what is certain is listed. A link to a file the site has, or that a
 * line of `_redirects` answers, is fine; a picture marked as decoration
 * (alt="") has been thought about; a lone "#" is a button. There is no score:
 * a site with three findings is not "92%".
 *
 * A dead link whose page was surely meant (warning-fixes.js) can be pointed at
 * it on every page in one change.
 *
 * Pure of the page but for the dialog at the end; tested in node
 * (test/site-check.test.js).
 */
import { parse } from 'parse5';
import { commitFresh, getFile } from '../github.js';
import { lookAtSite, isOwnPage } from './new-from-site.js';
import { placeOf } from './post-list.js';
import { meantPage, meantPart } from './warning-fixes.js';
import { FORWARDS_FILE } from './forwarding.js';

export const PAGES_AT_ONCE = 100;       // one press reads this many pages: the service and GitHub count what is asked in a minute
const READING = 6;
const HEAVY = 1.5 * 1024 * 1024;        // a picture this large takes seconds on a phone
const ROWS_SHOWN = 6;

const attr = (n, name) => n.attrs?.find(a => a.name === name)?.value;
const words = (n) => { let t = ''; (function walk(x) { if (x.nodeName === '#text') t += x.value; else if (x.tagName === 'img') t += ` ${attr(x, 'alt') || ''} `; for (const c of x.childNodes || []) walk(c); })(n); return t.replace(/\s+/g, ' ').trim(); };
const hides = (content) => /(?:^|[\s,])(?:noindex|none)(?:$|[\s,])/i.test(String(content || ''));

/** What a page's file holds of what is checked: { title, description, hidden, ids, links, pictures }. */
export function factsOf(html) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const f = { title: '', description: '', hidden: false, base: false, ids: new Set(), links: [], pictures: [] };
  let titled = false;
  (function walk(n, quiet, link) {
    if (n.tagName) {
      const id = attr(n, 'id');
      if (id) f.ids.add(id);
      if (n.tagName === 'template' || n.tagName === 'noscript' || n.tagName === 'svg') { if (n.tagName !== 'svg') return; }
      if (n.tagName === 'title' && !titled && n.namespaceURI?.endsWith('xhtml')) { titled = true; f.title = words(n); }
      if (n.tagName === 'base' && attr(n, 'href')) f.base = true;
      if (n.tagName === 'meta') {
        const name = String(attr(n, 'name') || '').toLowerCase();
        if (name === 'description') f.description ||= String(attr(n, 'content') || '').trim();
        if ((name === 'robots' || name === 'googlebot') && hides(attr(n, 'content'))) f.hidden = true;
      }
      quiet = quiet || attr(n, 'aria-hidden') === 'true' || attr(n, 'hidden') !== undefined || ['presentation', 'none'].includes(attr(n, 'role'));
      if (n.tagName === 'a') {
        const name = attr(n, 'name'), href = attr(n, 'href');
        if (name) f.ids.add(name);
        link = { said: words(n) || String(attr(n, 'aria-label') || attr(n, 'title') || '').trim() };
        if (href !== undefined) f.links.push({ href, said: link.said, at: n.sourceCodeLocation?.attrs?.href || n.sourceCodeLocation?.startTag?.attrs?.href || null });
      }
      if (n.tagName === 'img') {
        const alt = attr(n, 'alt'), tiny = Number(attr(n, 'width')) === 1 || Number(attr(n, 'height')) === 1;
        f.pictures.push({ src: attr(n, 'src') || '', described: quiet || tiny || (alt !== undefined && (alt.trim() !== '' || !link || !!link.said)) });
      }
    }
    for (const c of n.childNodes || []) walk(c, quiet, link);
  })(doc, false, null);
  return f;
}

/** Does this address of a rule ("/old", "/blog/*", "/shop/:id") take in the place? */
function takesIn(from, place) {
  let p = from.replace(/^\/+|\/+$/g, '').replace(/\.html?$/i, '');
  try { p = decodeURIComponent(p); } catch { /* as written */ }
  const wild = p.search(/[*:(]/);
  return wild === -1 ? p === place : place.startsWith(p.slice(0, wild)) || place === p.slice(0, wild).replace(/\/$/, '');
}
/** The addresses a function in functions/ answers: "shop/[id].js" is one step under shop, "[[all]].js" is everything there. */
function functionAnswers(file, place) {
  const steps = file.replace(/^functions\//, '').replace(/\.[a-z]+$/i, '').split('/').filter((s, i, all) => !(s === 'index' && i === all.length - 1));
  if (steps.at(-1) === '_middleware') return false;
  const want = place.split('/').filter(Boolean);
  for (let i = 0; i < steps.length; i++) {
    if (/^\[\[.*\]\]$/.test(steps[i])) return true;
    if (want[i] === undefined || (!/^\[.*\]$/.test(steps[i]) && steps[i] !== want[i])) return false;
  }
  return want.length === steps.length;
}

/** Where a host keeps its rules besides `_redirects`. */
export const HOST_RULES = ['netlify.toml', 'vercel.json', '.htaccess'];

/**
 * The addresses the site's rules answer, as they write them. Only rules that
 * lead somewhere: one that sets a header, or says "not found" itself, answers
 * nothing. `named`: the text of each of HOST_RULES the site has, by its name.
 */
export function ruledAddresses(rules = '', named = {}) {
  const out = [];
  const add = (from) => { const a = String(from || '').replace(/^https?:\/\/[^/]+/i, ''); if (a.startsWith('/')) out.push(a); };
  for (const line of String(rules).split('\n')) {
    const [from = '', , ...more] = line.trim().split(/\s+/);
    if (from && !from.startsWith('#') && !more.some(x => /^4\d\d!?$/.test(x))) add(from);
  }
  // [[redirects]] and [[edge_functions]] of a netlify.toml: `from`, or `path`
  for (const part of String(named['netlify.toml'] || '').split(/^\s*(?=\[)/m)) {
    if (!/^\[\[\s*(?:redirects|edge_functions)\s*\]\]/.test(part) || /^\s*status\s*=\s*4\d\d/m.test(part)) continue;
    add(/^\s*(?:from|path)\s*=\s*["']([^"']+)["']/m.exec(part)?.[1]);
  }
  let vercel = {};
  try { vercel = JSON.parse(named['vercel.json'] || '{}') || {}; } catch { /* not readable: it names nothing */ }
  const list = (v) => (Array.isArray(v) ? v : Array.isArray(v?.afterFiles) ? [...(v.beforeFiles || []), ...v.afterFiles, ...(v.fallback || [])] : []);
  for (const r of [...list(vercel.redirects), ...list(vercel.rewrites)]) add(r?.source);
  for (const r of list(vercel.routes)) if (r?.src && !(r.status >= 400) && (r.dest || r.status)) add(`/${String(r.src).replace(/^\^?\/?/, '').replace(/\$$/, '')}`);
  for (const line of String(named['.htaccess'] || '').split('\n')) {
    const [word = '', ...rest] = line.trim().split(/\s+/);
    if (/^RewriteRule$/i.test(word) && rest[1] !== '-') add(`/${(rest[0] || '').replace(/^\^?\/?/, '').replace(/\/?\??\$$/, '')}`);
    else if (/^Redirect(?:Match|Permanent|Temp)?$/i.test(word) && !/^(?:4\d\d|gone)$/i.test(rest[0])) add((rest.find(x => /^\^?\//.test(x)) || '').replace(/^\^/, '').replace(/\$$/, ''));
  }
  return out;
}

/**
 * Does the site answer every address, whatever it is? A program that takes them
 * all, or a rule for all of them: whether a link is dead cannot be told then.
 */
export const answersAll = (files, ruled = []) => ['kiln-no-such-page', 'kiln/no/such/page'].some(place => answers(place, files, ruled));

/** Does something answer at this place of the site? `files`: its files; `ruled`: ruledAddresses. */
export function answers(place, files, ruled = []) {
  if (['.html', '.htm', place ? '/index.html' : 'index.html', place ? '/index.htm' : 'index.htm'].some(end => files.has(place + end)) || (place && files.has(place))) return true;
  if (/^(?:cdn-cgi|\.netlify|members)(?:\/|$)/.test(place) || files.has('_worker.js')) return true;   // the host's own, and what Kiln's members area answers
  for (const f of files.keys()) if (/^functions\/.*\.[cm]?[jt]sx?$/.test(f) && functionAnswers(f, place)) return true;
  return ruled.some(from => takesIn(from, place));
}

const group = (map, key, make) => { if (!map.has(key)) map.set(key, make()); return map.get(key); };

/**
 * What is to be put right. `pages`: Map of a page's file → factsOf; `files`:
 * the site's files with their sizes; `hosts`: its own hosts. Answers a list of
 * kinds, the ones that lose a visitor first: { kind, rows: [{ pages, … }] }.
 * The pages of a row are files.
 */
export function findings({ pages, files, ruled = [], robots = '', hosts = [] }) {
  const dead = new Map(), parts = new Map(), lost = new Map(), bare = new Map(), heavy = new Map(), titles = new Map();
  const pageAt = (place) => [`${place}.html`, `${place}/index.html`, place === '' ? 'index.html' : ''].find(f => f && pages.has(f));
  const noTitle = [], noDescription = [], hidden = [];
  let short = false;   // does the site write its addresses without .html?
  for (const [rel, f] of pages) {
    if (!f.title) noTitle.push(rel); else group(titles, f.title, () => []).push(rel);
    if (f.hidden) hidden.push(rel); else if (!f.description) noDescription.push(rel);
    if (f.base) continue;   // <base href>: every address on the page is counted from there
    for (const l of f.links) {
      const [address, part = ''] = l.href.trim().split('#'), place = address ? leadsTo(address, rel, hosts) : placeOf(`/${rel}`, '');
      if (place === null) continue;
      if (address && !answers(place, files, ruled)) { const g = group(dead, place, () => ({ place, address: address.replace(/\?.*$/, ''), said: '', pages: new Set() })); g.said ||= l.said; g.pages.add(rel); continue; }
      const at = pageAt(place);
      short ||= !!place && at === `${place}.html` && !/\.html?(?:$|\?)/i.test(address);
      if (!part || !at || /^(?:top|!|\/)|[=~&]/i.test(part)) continue;
      let name = part;
      try { name = decodeURIComponent(part); } catch { /* as written */ }
      if (!pages.get(at).ids.has(name)) { const g = group(parts, `${at}#${name}`, () => ({ at, part: name, said: '', href: l.href.trim(), pages: new Set() })); g.said ||= l.said; g.pages.add(rel); }
    }
    for (const p of f.pictures) {
      const src = p.src.split(/[?#]/)[0], file = src ? pictureFile(inSitePath(src, rel, hosts), files) : null;
      if (file && file.missing) { group(lost, file.path, () => ({ src: p.src, pages: new Set() })).pages.add(rel); continue; }
      if (!p.described) group(bare, src || `${rel}?`, () => ({ src: p.src, pages: new Set() })).pages.add(rel);
      if (file && files.get(file.path) > HEAVY) group(heavy, file.path, () => ({ src: p.src, bytes: files.get(file.path), pages: new Set() })).pages.add(rel);
    }
  }
  const list = (map) => [...map.values()].map(g => ({ ...g, pages: [...g.pages] })).sort((a, b) => b.pages.length - a.pages.length);
  const names = [...files.keys()].filter(f => isOwnPage(f));
  const out = [];
  const add = (kind, rows) => { if (rows.length) out.push({ kind, rows }); };
  if (shutsOut(robots)) out.push({ kind: 'closed', rows: [{ pages: [] }] });
  add('dead', list(dead).map(d => { const m = meantPage(`/${d.place}`, names); return m ? { ...d, meant: m.tries.at(short ? 0 : -1) } : d; }));
  add('part', list(parts).map(p => ({ ...p, meant: meantPart(p.part, [...pages.get(p.at).ids]) || undefined })));
  add('lost', list(lost));
  add('hidden', hidden.length ? [{ pages: hidden }] : []);
  add('untitled', noTitle.length ? [{ pages: noTitle }] : []);
  add('twice', [...titles].filter(([, p]) => p.length > 1).map(([title, p]) => ({ title, pages: p })));
  add('undescribed', noDescription.length ? [{ pages: noDescription }] : []);
  add('bare', list(bare));
  add('heavy', list(heavy).sort((a, b) => b.bytes - a.bytes));
  return out;
}
/** An address that says how it is to be read (tel:, mailto:, data:), or that a template fills in: not one to look for here. */
const notAPlace = (a) => a === '' || /^(?!https?:)[a-z][a-z0-9+.-]*:/i.test(a) || /\{\{|<%|\$\{/.test(a);
/** The place of the site a link of the page `rel` leads to, or null when it leads elsewhere or cannot be judged. */
const leadsTo = (href, rel, hosts) => (notAPlace(String(href).trim()) ? null : placeOf(href, rel, hosts));
/** A picture's own path in the site, not cut like a page's address; null for one that is elsewhere. */
function inSitePath(src, rel, hosts) {
  if (notAPlace(src)) return null;
  let u;
  try { u = new URL(src, `https://site.invalid/${rel}`); } catch { return null; }
  if (u.host !== 'site.invalid' && !hosts.includes(u.host)) return null;
  const p = u.pathname.replace(/^\/+/, '');
  try { return decodeURIComponent(p); } catch { return p; }
}
const pictureFile = (p, files) => (p === null || p === '' || /^cdn-cgi\/|^\.netlify\//.test(p) ? null : { path: p, missing: !files.has(p) });

/** Does robots.txt keep every search engine out of the whole site? */
export function shutsOut(robots) {
  let mine = false, open = false, shut = false, named = false;
  for (const raw of String(robots || '').split(/\r?\n/)) {
    const [, field, value] = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(raw) || [];
    if (!field) continue;
    const v = value.trim(), k = field.toLowerCase();
    if (k === 'user-agent') { mine = named ? mine || v === '*' : v === '*'; named = true; continue; }
    named = false;
    if (!mine) continue;
    if (k === 'disallow' && (v === '/' || v === '/*')) shut = true;
    if (k === 'allow' && v) open = true;
  }
  return shut && !open;
}

/** The href of every link on this page that leads to the dead `place`, pointed at `to`. The rest of the file stays byte for byte. */
export function relinked(html, rel, { place, to, hosts = [] }) {
  const f = factsOf(html);
  if (f.base) return html;
  let out = html;
  for (const l of f.links.filter(x => x.at).sort((a, b) => b.at.startOffset - a.at.startOffset)) {
    const [address, part] = l.href.trim().split('#');
    if (leadsTo(address, rel, hosts) !== place) continue;
    out = `${out.slice(0, l.at.startOffset)}href="${`${to}${part ? `#${part}` : ''}`.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"${out.slice(l.at.endOffset)}`;
  }
  return out;
}

/** Point a dead address at the page that was meant, on every page that has it, as one change: { commit, before, pages, texts }. */
export async function relink({ gh, repo, branch, root = '', pages, place, to, hosts, said }) {
  const r = await commitFresh(gh, repo, branch, async ({ head, list, read }) => {
    const there = new Map(((await list()).tree || []).filter(t => t.type === 'blob').map(t => [t.path, t.sha])), files = [];
    for (const rel of pages) {
      if (!there.has(root + rel)) continue;
      const f = await read(root + rel, there.get(root + rel)), text = relinked(f.text, rel, { place, to, hosts });
      if (text !== f.text) files.push({ path: root + rel, text: (f.bom ? '\ufeff' : '') + text });
    }
    return { files, before: head.sha, message: `Links to ${said} lead to ${to} (via Kiln)` };
  });
  return { commit: r.commit, before: r.before, pages: r.files.length, texts: new Map(r.files.map(f => [f.path.slice(root.length), f.text.replace(/^\ufeff/, '')])) };
}

/**
 * Read the site, `PAGES_AT_ONCE` pages more with every call: { look(onStep) → findings, read, of, unread }.
 */
export function siteReader({ gh, repo, branch, root: at0 = '', hosts = [] }) {
  const bare = String(at0 || '').replace(/^\/+|\/+$/g, ''), root = bare ? `${bare}/` : '';
  const pages = new Map(), unread = [];
  let site = null, ruled = [], robots = '', todo = [];
  const text = (rel) => getFile(gh, repo, root + rel, site.head.sha).then(f => f.text, (err) => { if (err.status === 404 || err.code === 'NOT_UTF8') return null; throw err; });
  return {
    root,
    get read() { return pages.size + unread.length; },
    get of() { return pages.size + unread.length + todo.length; },
    get unread() { return unread; },
    async look(onStep = () => {}) {
      if (!site) {
        site = await lookAtSite({ gh, repo, branch, root });
        todo = [...site.pages].sort((a, b) => (b === 'index.html') - (a === 'index.html') || a.split('/').length - b.split('/').length || (a < b ? -1 : 1));
        const [r, b, ...more] = await Promise.all([FORWARDS_FILE, 'robots.txt', ...HOST_RULES].map(async f => (site.files.has(f) ? await text(f) || '' : '')));
        [ruled, robots] = [ruledAddresses(r, Object.fromEntries(HOST_RULES.map((f, i) => [f, more[i]]))), b];
      }
      const now = todo.slice(0, PAGES_AT_ONCE);
      let done = 0;
      onStep(done, now.length);
      for (let i = 0; i < now.length; i += READING) {
        const some = now.slice(i, i + READING);
        const got = await Promise.all(some.map(text));
        some.forEach((rel, n) => { if (got[n] === null) unread.push(rel); else pages.set(rel, factsOf(got[n])); });
        todo.splice(0, some.length);
        onStep(done += some.length, now.length);
      }
      return findings({ pages, files: site.files, ruled, robots, hosts });
    },
    /** Whether a dead link could be told on this site at all. */
    get judged() { return !site || !answersAll(site.files, ruled); },
    /** Pages that were changed since they were read: a Map of file → text. */
    changed(texts) { for (const [rel, t] of texts) if (pages.has(rel)) pages.set(rel, factsOf(t)); },
  };
}

// ─── The words ───────────────────────────────────────────────────────────────

const HEADS = {
  closed: () => 'The whole site is closed to search engines',
  dead: (n) => (n === 1 ? 'A link leads to a page that is not there' : `${n} links lead to pages that are not there`),
  part: (n) => (n === 1 ? 'A link points to a part of a page that is not there' : `${n} links point to parts of a page that are not there`),
  lost: (n) => (n === 1 ? 'A picture is missing' : `${n} pictures are missing`),
  hidden: (n, pages) => (pages === 1 ? 'A page is hidden from search engines' : `${pages} pages are hidden from search engines`),
  untitled: (n, pages) => (pages === 1 ? 'A page has no title' : `${pages} pages have no title`),
  twice: (n) => (n === 1 ? 'Pages share one title' : `${n} titles are used by more than one page`),
  undescribed: (n, pages) => (pages === 1 ? 'A page has no description for search engines' : `${pages} pages have no description for search engines`),
  bare: (n) => (n === 1 ? 'A picture has no description' : `${n} pictures have no description`),
  heavy: (n) => (n === 1 ? 'A picture is very large' : `${n} pictures are very large`),
};
/** Why it matters, or what to do: one line under the heading. */
const WHYS = {
  closed: 'The site’s robots.txt says “Disallow: /”. Google leaves such a site out.',
  hidden: 'They carry “noindex”, so Google leaves them out. That is right for a page nobody should find.',
  untitled: 'The title is the line people press in Google. Page settings has it.',
  twice: 'In Google nobody can tell them apart. Page settings has the title.',
  undescribed: 'Google then picks some words from the page. Page settings has it.',
  bare: 'People who cannot see it are told nothing. Press the picture on its page to describe it.',
  heavy: 'They take long to load on a phone.',
};
export const kindSays = ({ kind, rows }) => ({ head: HEADS[kind](rows.length, new Set(rows.flatMap(r => r.pages)).size), why: WHYS[kind] || '' });
export const pageAddress = (rel) => { const a = `/${rel}`.replace(/\/index\.html?$/i, '/'); return a === '/' ? 'the home page' : a; };
/** "on the home page", "on 12 pages: the home page, /about.html and 10 more" */
export function onPages(list) {
  const said = list.slice(0, list.length === 3 ? 3 : 2).map(pageAddress);
  if (list.length === 1) return `on ${said[0]}`;
  return `on ${list.length} pages: ${list.length > said.length ? `${said.join(', ')} and ${list.length - said.length} more` : `${said.slice(0, -1).join(', ')} and ${said.at(-1)}`}`;
}
const file = (src) => { const n = String(src).split(/[?#]/)[0].split('/').pop(); try { return decodeURIComponent(n); } catch { return n; } };
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
/** One finding in words: { what, where }. */
export function rowSays(kind, r) {
  if (kind === 'dead') return { what: `${r.address}${r.said ? `, linked as “${r.said.slice(0, 60)}”` : ''}`, where: onPages(r.pages) };
  if (kind === 'part') return { what: `#${r.part}${r.said ? `, linked as “${r.said.slice(0, 60)}”` : ''}`, where: onPages(r.pages) };
  if (kind === 'lost' || kind === 'bare') return { what: file(r.src) || 'A picture', where: onPages(r.pages) };
  if (kind === 'heavy') return { what: `${file(r.src)}, ${mb(r.bytes)}`, where: onPages(r.pages) };
  if (kind === 'twice') return { what: `“${r.title.slice(0, 80)}”`, where: onPages(r.pages) };
  return { what: '', where: '' };
}
export const ALL_GOOD = (n, judged = true) => `Nothing to put right. ${n === 1 ? 'The page was read' : `All ${n} pages were read`}: ${judged ? 'the links lead somewhere, ' : ''}the pictures are there, and search engines find every page.${judged ? '' : ` ${NOT_JUDGED}`}`;
/** A rule or a program of the site answers whatever is asked for. */
export const NOT_JUDGED = 'Its links were not checked: a rule of this site answers every address.';

/**
 * The dialog. `deps`: gh, repo, branch, root, hosts, modal, escapeHtml,
 * stopped, notDone, sending, waiting(path) (is this page's file being edited
 * here, with changes that are not published?), open(rel) (go to a page), and
 * wrote({ commit, pages }) after links were changed.
 */
export function siteCheckPanel(deps) {
  const { modal, escapeHtml: esc, stopped, notDone, sending, waiting, open, wrote } = deps;
  const m = modal(`
    <h3>Check the whole site</h3>
    <div id="kiln-sc"></div>
    <p class="kiln-np-step" id="kiln-sc-said" role="status"></p>`);
  const box = m.querySelector('#kiln-sc'), said = m.querySelector('#kiln-sc-said');
  const reader = siteReader(deps);

  const look = async () => {
    for (const b of box.querySelectorAll('button')) b.disabled = true;
    said.textContent = 'Reading the pages…';
    try {
      const found = await reader.look((n, of) => { if (of > 1) said.textContent = `Reading the pages… ${n} of ${of}`; });
      if (!m.isConnected) return;
      said.textContent = '';
      draw(found);
    } catch (err) {
      for (const b of box.querySelectorAll('button')) b.disabled = false;
      said.textContent = stopped(err) || notDone('The site could not be read to the end.', err);
      if (!box.querySelector('#kiln-sc-again')) {
        box.insertAdjacentHTML('beforeend', '<div class="kiln-modal-actions"><button type="button" class="kiln-btn-ghost" id="kiln-sc-again">Go on reading</button></div>');
        box.querySelector('#kiln-sc-again').onclick = look;
      }
    }
  };

  const draw = (found) => {
    const left = reader.of - reader.read, n = found.reduce((t, k) => t + k.rows.length, 0);
    const pageButton = (rel) => `<button type="button" class="kiln-sc-page" data-page="${esc(rel)}">${esc(pageAddress(rel))}</button>`;
    const pagesOf = (list) => `<span class="kiln-sc-pages">${list.slice(0, ROWS_SHOWN).map(pageButton).join('')}${list.length > ROWS_SHOWN
      ? `<details><summary>${list.length - ROWS_SHOWN} more</summary>${list.slice(ROWS_SHOWN).map(pageButton).join('')}</details>` : ''}</span>`;
    const row = (kind, r, i) => {
      const s = rowSays(kind, r);
      return `<li>${s.what ? `<span class="kiln-sc-what">${esc(s.what)}</span>` : ''}${r.pages.length ? pagesOf(r.pages) : ''}${kind === 'dead' && r.meant
        ? `<button type="button" class="kiln-btn-ghost kiln-sc-fix" data-row="${i}">Lead to ${esc(r.meant)} instead</button>` : ''}</li>`;
    };
    box.innerHTML = `
      ${left ? `<p class="kiln-dim">${reader.read} of ${reader.of} pages read so far.</p>` : ''}
      ${n ? found.map(k => {
        const w = kindSays(k), rows = k.rows.map((r, i) => row(k.kind, r, i));
        return `<section class="kiln-sc-kind" data-kind="${k.kind}"><h4 class="kiln-sc-head">${esc(w.head)}</h4>${w.why ? `<p class="kiln-dim">${esc(w.why)}</p>` : ''}
          <ul>${rows.slice(0, ROWS_SHOWN).join('')}</ul>${rows.length > ROWS_SHOWN ? `<details><summary>${rows.length - ROWS_SHOWN} more</summary><ul>${rows.slice(ROWS_SHOWN).join('')}</ul></details>` : ''}</section>`;
      }).join('') : `<p>${esc(left ? 'Nothing to put right on these pages.' : ALL_GOOD(reader.read - reader.unread.length, reader.judged))}</p>`}
      ${reader.judged || (!n && !left) ? '' : `<p class="kiln-dim">${esc(NOT_JUDGED)}</p>`}
      ${reader.unread.length ? `<p class="kiln-dim">Not read: ${esc(reader.unread.slice(0, 5).map(pageAddress).join(', '))}${reader.unread.length > 5 ? ` and ${reader.unread.length - 5} more` : ''}.</p>` : ''}
      ${left ? `<div class="kiln-modal-actions"><button type="button" class="kiln-btn-publish" id="kiln-sc-more">Read ${left > PAGES_AT_ONCE ? `the next ${PAGES_AT_ONCE}` : left === 1 ? 'the last page' : `the other ${left}`}</button></div>` : ''}`;
    for (const b of box.querySelectorAll('[data-page]')) b.onclick = () => open(b.dataset.page);
    const more = box.querySelector('#kiln-sc-more');
    if (more) more.onclick = look;
    const dead = found.find(k => k.kind === 'dead');
    for (const b of box.querySelectorAll('.kiln-sc-fix')) b.onclick = () => fix(dead.rows[Number(b.dataset.row)], b);
  };

  /** One dead address, pointed at the page that was meant, on every page that was read. */
  const fix = async (r, btn) => {
    if (r.pages.some(p => waiting(reader.root + p))) { said.textContent = 'You have changes on this page that are not published. Publish or discard them first.'; return; }
    btn.disabled = true;
    said.textContent = 'Changing the link…';
    try {
      const done = await sending(() => relink({ gh: deps.gh, repo: deps.repo, branch: deps.branch, root: reader.root, pages: r.pages, place: r.place, to: r.meant, hosts: deps.hosts, said: r.address }));
      const li = btn.closest('li');
      btn.remove();
      li.classList.add('kiln-sc-done');
      li.insertAdjacentHTML('beforeend', `<span class="kiln-sc-ok">${done.commit ? `Leads to ${esc(r.meant)} now, on ${done.pages === 1 ? 'one page' : `${done.pages} pages`}.` : 'Somebody has changed it already.'}</span>`);
      said.textContent = '';
      reader.changed(done.texts);
      if (done.commit) wrote({ commit: done.commit, pages: r.pages.map(p => reader.root + p) });
    } catch (err) {
      btn.disabled = false;
      said.textContent = stopped(err, 'changed') || notDone('The link was not changed.', err);
    }
  };
  look();
  return m;
}
