/**
 * "New post or page" on a site with no `_templates/` folder: the site's own
 * pages are what a new one is made from.
 *
 *   lookAtSite  one look at the branch: its files, which of them are pages,
 *               and whether it has templates (then nothing here is used)
 *   offers      what the box offers: a few pages to start from, with one
 *               picked, and the page a new post can be listed on
 *   createNew   makes the page (page-from-page.js), puts a post on its list
 *               (post-list.js), adds the menu link when asked, all as ONE
 *               commit built on the commit it was all read at
 *   takeBack    Undo: another ordinary commit that takes the new files away
 *               and puts the changed ones back, byte for byte, while they
 *               are still as we left them
 *
 * A file that exists is never written over: the address is looked for in the
 * very tree the commit is built on, and the branch is moved without force, so
 * a page made by somebody else in between makes us read everything again.
 * When GitHub's last answer is lost, the branch is looked at before anybody is
 * told that nothing was made.
 *
 * Pure of the page: what it needs is handed in, so it is tested in node
 * (test/new-from-site.test.js).
 */
import { getFile, branchHead, commitFilesOn, HeadMoved } from '../github.js';
import { isSitemapPath } from '../sitemap.js';
import { applyEdits, indexHtml } from '../engine.js';
import { said } from './plain-failure.js';
import { menuLinks, rewriteMenu, placeForNew } from './menu-links.js';
import { menuInner, MENU_PAGES_MAX } from './menu-save.js';
import { pageFrom, markMenu, readTitle, suits, oneLine } from './page-from-page.js';
import { membersArea } from '../members-area.js';
import { newDetails } from './new-words.js';
import { addPost, readList, listAddress, ownCard, placeOf, linkTo } from './post-list.js';
import { FORWARDS_FILE, forwardedByKiln, smallPages, withoutForward, withoutFromSitemap } from './forwarding.js';
import { sitemapChanges } from './site-map.js';

/** No more pages than this are offered to start from; each is read to see whether it suits. */
export const STARTS_MAX = 6;
const TRIES = 3;
const PAGE_BYTES = 2 * 1024 * 1024;   // a page larger than this is not one to start from (worker/prepare.js has the same limit)

const TEMPLATES = /^_templates\/(?:page|post|post-card)\.html$/;
const NOT_PAGES = /^(?:404|500|kiln|members-login|google[0-9a-f]{8,}|bingsiteauth|yandex_\w+|offline|_\w.*)\.html?$/i;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'functions', 'assets', 'members', 'wp-content', 'wp-includes', 'wp-json', 'wp-admin', 'feed', 'cdn-cgi']);

/** Is this file (its path from the top of the site) a page of the site a person would know? */
export function isOwnPage(rel, size = 1) {
  const segs = String(rel).split('/');
  const file = segs.pop();
  return /\.html?$/i.test(file) && !NOT_PAGES.test(file) && size > 0 && size <= PAGE_BYTES && !segs.some(s => s.startsWith('.') || s.startsWith('_') || SKIP_DIRS.has(s));
}

/** The address of a page's file: 'about/index.html' is /about/, 'about.html' is /about.html. */
export function hrefOf(rel) {
  return '/' + String(rel).replace(/(^|\/)index\.html?$/i, '$1').split('/').map(encodeURIComponent).join('/');
}

/** Said to an invited person whose title gives an address that was given up: only the owner may change where addresses lead. */
export const leadsOn = (href) => `${href} belonged to a page that was deleted or moved, and leads to another page now, so please pick another title`;

export async function lookAtSite({ gh, repo, branch, root = '' }) {
  const head = await branchHead(gh, repo, branch);
  const tree = await gh.request('GET', `/repos/${repo}/git/trees/${head.tree}?recursive=1`);
  const files = new Map();
  for (const e of tree.tree || []) if (e.type === 'blob' && e.path.startsWith(root)) files.set(e.path.slice(root.length), Number(e.size) || 0);
  // The small pages an address leads on by (forwarding.js forwardingPage) are none of the site's pages.
  const moved = await smallPages(files, async (rel) => (await fileOrNull(gh, repo, root + rel, head.sha))?.text);
  const pages = [...files].filter(([rel, size]) => isOwnPage(rel, size || 1) && !moved.includes(rel)).map(([rel]) => rel);
  return { head, files, pages, moved, whole: !tree.truncated, templates: [...files.keys()].some(f => TEMPLATES.test(f)) };
}

/** Do this site's pages sit in folders of their own (/about/), or are they files (/about.html)? */
export function inFolders(pages) {
  const inside = pages.filter(p => /\/index\.html?$/i.test(p)).length;
  const flat = pages.filter(p => !/(?:^|\/)index\.html?$/i.test(p)).length;
  return inside > flat;
}

/** Is something at this address already? Looked for without regard to capitals, in both ways an address can be a file, and among the site's own redirects. */
export function isTaken(files, rel, redirects = '') {
  const place = rel.replace(/\/index\.html$/, '').replace(/\.html$/, '').toLowerCase();
  const at = new Set([`${place}.html`, `${place}.htm`, `${place}/index.html`, `${place}/index.htm`, place]);
  for (const f of files.keys()) { const low = f.toLowerCase(); if (at.has(low) || low === `functions/${place}.js` || low.startsWith(`functions/${place}/`)) return true; }
  // Names the site's own workings use.
  if (['functions', 'assets', 'kiln', 'cdn-cgi'].includes(place)) return true;
  return String(redirects).split('\n').some(line => {
    const from = line.trim().split(/\s+/)[0] || '';
    return !from.startsWith('#') && from.toLowerCase().replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.html$/, '') === place && from.replace(/\//g, '') !== '';
  });
}

const dated = (rel) => /(?:^|\/)(?:19|20)\d\d\/\d{1,2}\//.test(rel);
const isHome = (rel) => /^index\.html?$/i.test(rel);

/** The pages to look at as a start, best guess first. `menu` and `posts` are pages (their files) the site's menu and its list of posts lead to. */
export function startPages({ pages, menu = [], posts = [], here = '', kind = 'page' }) {
  const real = new Set(pages);
  const lists = pages.filter(listAddress);
  const inList = (rel) => dated(rel) || lists.some(l => rel !== l && rel.startsWith(`${l.replace(/(?:\/index)?\.html?$/i, '')}/`));
  const plain = pages.filter(p => !isHome(p) && !listAddress(p));
  const byDepth = (a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : 1);
  const own = plain.filter(p => !inList(p) && !posts.includes(p)).sort(byDepth);
  const written = [...posts, ...plain.filter(p => inList(p) && !posts.includes(p)).sort((a, b) => (a < b ? 1 : -1))];
  const pagesFirst = [...(own.includes(here) ? [here] : []), ...menu.filter(p => own.includes(p)), ...own];
  const order = kind === 'post' ? [...written.slice(0, 4), ...pagesFirst] : [...pagesFirst, ...written.slice(0, 2)];
  const out = [...new Set(order)].filter(p => real.has(p)).slice(0, STARTS_MAX);
  if (out.length < 3) out.push(...pages.filter(isHome).slice(0, 1));
  return out.length ? out : pages.slice(0, 1);
}

/** A place ('blog/hello') as the page's file, when the site has it. */
const fileAt = (pages) => { const by = new Map(pages.map(p => [placeOf(hrefOf(p), 'index.html'), p])); return (place) => by.get(place); };

/** The other pages whose sections "Add a section" offers, best known first (blocks.js): the home page, those in the menu, the rest. */
export function pagesBeside({ pages, here = '', menuHrefs = [], max = 5 }) {
  const at = fileAt(pages);
  const menu = menuHrefs.map(h => at(placeOf(h, here || 'index.html'))).filter(Boolean);
  return [...new Set([...pages.filter(isHome), ...menu, ...startPages({ pages, menu, here })])].filter(p => p !== here).slice(0, max);
}

/** A file at one commit: { text, sha, bom }, or null when it is not there or cannot be read as text. */
const fileOrNull = (gh, repo, path, sha) => getFile(gh, repo, path, sha).catch(err => { if (err.status === 404 || err.code === 'NOT_UTF8') return null; throw err; });

/** Reads files at one commit, each once: read(rel) is the text or null, read.file(rel) the whole of it. */
function reader({ gh, repo, root, sha }) {
  const kept = new Map();
  const file = (rel) => {
    if (!kept.has(rel)) kept.set(rel, fileOrNull(gh, repo, root + rel, sha));
    return kept.get(rel);
  };
  return Object.assign(async (rel) => (await file(rel))?.text ?? null, { file });
}

const PROBE = 'one line about it';
/** Tried with a post that is not there: does this list take one, and does the card show the line about it? { line } or null. */
function takesPost(html, rel, places) {
  const out = addPost(html, rel, places, { title: 'A new post', target: 'a-new-post.html', href: '/a-new-post.html', date: 'January 1, 2026', line: PROBE });
  return out ? { line: out.includes(PROBE) } : null;
}

/** What the box calls the one line: it says where the line is shown. */
export function lineLabel(kind, onList) {
  return kind === 'post' && onList ? 'One line about it, for the blog page and search results (optional)' : 'One line about it, for search results (optional)';
}

/**
 * What the box offers for a new page or post: { starts, list, compare, seen }.
 *   starts   [{ rel, href, label, picked }], one of them picked
 *   list     for a post: { rel, href, label, line } of the page it can be
 *            listed on (`line`: its cards show the line about the post), or
 *            null when we make a new one
 *   compare  the pages read to tell what the site's pages share
 *   seen     the site's pages as they were now, for createNew
 *
 * `mine(path)` says whether this person may change a file. Only such pages
 * are offered: the service refuses a page made from any other.
 */
export async function offers({ gh, repo, root = '', site, kind = 'page', menuHrefs = [], here = '', mine = () => true }) {
  const read = reader({ gh, repo, root, sha: site.head.sha });
  const at = fileAt(site.pages);
  const places = new Set(site.pages.map(p => placeOf(hrefOf(p), 'index.html')));
  const own = site.pages.filter(p => mine(root + p));
  let list = null, posts = [];
  if (kind === 'post') {
    for (const rel of own.filter(listAddress).sort((a, b) => a.length - b.length).slice(0, 4)) {
      const html = await read(rel);
      const got = html && readList(html, rel, places);
      if (!got) continue;
      posts = got.posts.map(at).filter(Boolean);
      const takes = takesPost(html, rel, places);
      if (!takes) continue;
      list = { rel, href: hrefOf(rel), text: html, line: takes.line };
      break;
    }
  }
  const menu = menuHrefs.map(h => at(placeOf(h, here || 'index.html'))).filter(Boolean);
  const wanted = startPages({ pages: own, menu, posts, here, kind });
  // Somebody who may change few pages: others of the site still tell which parts are the site's.
  const beside = own.length < site.pages.length ? startPages({ pages: site.pages, menu, posts, here, kind }).filter(p => !wanted.includes(p)).slice(0, Math.max(0, STARTS_MAX - wanted.length)) : [];
  const texts = new Map();
  await Promise.all([...wanted, ...beside].map(async rel => { const t = await read(rel); if (t) texts.set(rel, t); }));
  const titleIn = (html) => oneLine(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(Number(n)); } catch { return m; } }).replace(/&(amp|quot|lt|gt|nbsp|#39|ndash|mdash|rsquo);/g, (m, e) => ({ amp: '&', quot: '"', lt: '<', gt: '>', nbsp: ' ', '#39': "'", ndash: '–', mdash: '—', rsquo: '’' }[e]));
  const titles = [...texts.values(), ...(list ? [list.text] : [])].map(titleIn);
  const label = (rel, html) => (isHome(rel) ? 'Home page' : readTitle(titleIn(html), titles).own || hrefOf(rel));
  const starts = wanted.filter(rel => texts.has(rel)).map((rel, i) => {
    const others = [...texts].filter(([r]) => r !== rel).map(([, t]) => t);
    const fit = suits(texts.get(rel), others);
    // The home page only when nothing else will do.
    return { rel, href: hrefOf(rel), label: label(rel, texts.get(rel)), fit, score: fit - (isHome(rel) ? 6 : 0) + (kind === 'post' && posts.includes(rel) ? 2 : 0), i };
  }).filter(s => s.fit > -10);
  const best = [...starts].sort((a, b) => b.score - a.score || a.i - b.i)[0];
  return {
    starts: starts.map(({ rel, href, label: l }) => ({ rel, href, label: l, picked: rel === best?.rel })),
    list: list ? { rel: list.rel, href: list.href, label: label(list.rel, list.text), line: list.line } : null,
    compare: [...texts.keys()],
    seen: site.pages,
  };
}

/** The file a new page or post is written to. A post goes in the folder of the page that lists it, a page in `top`. */
export function newFile({ kind, slug, folders, list, top = '' }) {
  const dir = kind === 'post' && list ? `${list.replace(/(?:\/index)?\.html?$/i, '')}/` : top;
  return folders ? `${dir}${slug}/index.html` : `${dir}${slug}.html`;
}

/** The folder a new page goes in: the top of the site, or for somebody who may not write there the first folder on the way to `start` where they may. */
function topFor(start, can) {
  const segs = start.split('/').slice(0, -1);
  return ['', ...segs.map((s, i) => `${segs.slice(0, i + 1).join('/')}/`)].find(dir => can(`${dir}new/index.html`)) ?? '';
}

/** The first address free for a list of posts: /blog/, and when a page of the site is there already, one of the others. */
export function listFile({ files, folders, redirects, top = '' }) {
  const names = ['blog', 'posts', 'journal', 'news', 'our-blog'];
  const file = (n) => (folders ? `${top}${n}/index.html` : `${top}${n}.html`);
  return file(names.find(n => !isTaken(files, file(n), redirects)) || `blog-${files.size}`);
}

export const LIST_TITLE = 'Blog';
const MADE_FROM = 'Made from ';
const BOM = '\ufeff';

/** The page's menu with one more link after its last ordinary one (menu-links.js placeForNew), as the page's own links are written. The page itself when it has no such menu or the link is in it. */
export function withMenuLink(html, rel, menuKey, { label, target, href }) {
  const inner = menuInner(html, menuKey);
  if (inner === null) return html;
  const links = menuLinks(inner);
  if (links.some(l => placeOf(l.href, rel) === placeOf(href, 'index.html'))) return html;
  const rows = links.map((l, i) => ({ ...l, from: i }));
  rows.splice(placeForNew(inner), 0, { label, href: linkTo(inner, rel, target, href), from: null });
  const next = rewriteMenu(inner, links, rows);
  return next === inner ? html : applyEdits(html, [{ key: menuKey, html: next }]).html;
}

/** Does this page's menu lead to that address? */
function hasMenuLink(html, rel, menuKey, href) {
  const inner = menuInner(html, menuKey);
  return inner !== null && menuLinks(inner).some(l => placeOf(l.href, rel) === placeOf(href, 'index.html'));
}

/** Which pages have the link, in words, from createNew's `menu`; '' when no page but the new one leads there. */
export function menuWords(menu) {
  if (!menu || !menu.linked) return '';
  return menu.on >= menu.of ? 'in the menu on every page' : `in the menu on ${menu.on} of the site’s ${menu.of} pages`;
}

const later = (ms) => new Promise(done => { setTimeout(done, ms); });
/**
 * The move of the branch failed. Was it made all the same, and only the answer
 * lost? `isThere(sha)` looks at the files of a commit that is not ours: true,
 * false, or null when they do not tell. Answers true or false, or null when it
 * cannot be known: we could not look either.
 */
export async function wasMade({ gh, repo, branch, head, err, isThere, wait }) {
  if (!err.commit || (err.status && err.status < 500)) return false;
  let looked = false, still = 0;   // `still`: how often the branch was seen where it was
  for (const ms of [0, 1000, 2500]) {
    if (ms) await wait(ms);
    try {
      const now = await branchHead(gh, repo, branch);
      if (now.sha === err.commit.sha) return true;
      if (now.sha !== head.sha) return await isThere(now.sha);
      looked = true;
      if (++still === 2) return false;
    } catch { looked = false; }
  }
  return looked ? false : null;
}

/** Switched off or taken away since the box was filled: a page for members only would not be where members can open it. */
export function stillForMembers(files) {
  if (membersArea([...files.keys()].map(path => ({ path }))).state !== 'on') throw said('This site’s members area has been switched off, so please choose Everyone or switch it on first');
}

/**
 * The tick "Add it to the menu" while the answer to "Who can open it" changes. The menu is on the public pages, so a
 * page for members only starts without a link there, which would show everybody its title; the person may tick it all
 * the same. Everyone again: the tick is as it was. Answers a function that is told whether it is for members only now.
 */
export function menuTick(box) {
  let members = false, before = true;
  return (now) => {
    if (now === members) return;
    members = now;
    if (now) { before = box.checked; box.checked = false; } else box.checked = before;
  };
}

/**
 * Make it. Answers { href, listHref, newList, menuPages, menu, commit, made },
 * where `made` is what takeBack needs and `menu` says which pages have the
 * link now: { on, of, linked }, `linked` counting the pages that were there
 * before. Throws what a request threw, or an error whose words are for the
 * person (said); nothing is written then. An error with `unsure` (a sentence)
 * is one where we could not find out whether it was.
 *
 *   start      the page it is made from (its path from the top of the site)
 *   starts     the pages that tell which parts are the site's (offers' `compare`)
 *   list       the page a post goes on, or null to make one
 *   seen       the site's pages when the box was filled: a blog page made by
 *              somebody else since then is used, not a second one beside it
 *   mine       may this person change that file?
 *   menuKey    the menu that is given a link to the new page, or null
 *   ready      readyPage with this site's Kiln files (new-page.js)
 *   draft      async (html, keys) => html: the AI draft, when one was asked for
 *   notForText whether the site draws a paragraph of a class in capitals, or hides it until a script shows it (looks.js)
 *   owner      the site's owner: may take an address back that leads elsewhere since its page was deleted
 *   members    a page for members only: it goes in the folder members/, which the site guards
 *   sitemap    the site's sitemap gets the page too (site-map.js): { make }, or null to leave it alone
 */
export async function createNew({ gh, repo, branch, root = '', kind, title, line = '', slug, date = '', start, starts = [], list = null, seen = null, mine = () => true, menuKey = null, origin = '', ready = (h) => h, draft = async (h) => h, notForText, members = false, owner = false, sitemap = null, onStep = () => {}, wait = later }) {
  let words = null;   // the page's words are drafted once, however many tries the commit takes
  let before = seen && new Set(seen);
  for (let t = 1; ; t++) {
    onStep({ step: 'reading' });
    const site = await lookAtSite({ gh, repo, branch, root });
    if (!site.whole) throw said('This site has too many files for us to be sure the address is free');
    if (members) stillForMembers(site.files);
    before = before || new Set(site.pages);
    const read = reader({ gh, repo, root, sha: site.head.sha });
    const rules = site.files.has(FORWARDS_FILE) ? await read(FORWARDS_FILE) || '' : '';
    let redirects = rules;
    const folders = inFolders(site.pages);
    const places = new Set(site.pages.map(p => placeOf(hrefOf(p), 'index.html')));
    let on = list;   // the page that lists the post, when there is one
    if (kind === 'post' && !on) {
      for (const p of site.pages.filter(x => listAddress(x) && !before.has(x) && mine(root + x))) {
        const html = await read(p);
        if (html && readList(html, p, places)?.kind === 'ours' && takesPost(html, p, places)) { on = p; break; }
      }
    }
    const top = members && kind === 'page' ? 'members/' : topFor(start, (p) => mine(root + p));
    const listRel = kind !== 'post' ? null : on || listFile({ files: site.files, folders, redirects, top });
    const rel = newFile({ kind, slug, folders, list: listRel, top });
    const href = hrefOf(rel);
    // The address of a page that was deleted and leads on (forwarding.js): a page there takes it back, when the site's owner makes it.
    if (forwardedByKiln(rules, rel) && !isTaken(site.files, rel, withoutForward(rules, rel))) {
      if (!owner) throw said(leadsOn(href));
      redirects = withoutForward(rules, rel);
    }
    if (isTaken(site.files, rel, redirects) || rel === listRel) throw said(`${href} is already a page on this site, so please pick another title`);
    const outside = [rel, listRel].find(p => p && !mine(root + p));
    if (outside) throw said(`${hrefOf(outside)} is outside the pages you can change, so please ask the site’s owner`);

    const source = await read(start);
    if (source === null) throw said('The page to start from is not there any more, so please pick another');
    const others = (await Promise.all(starts.filter(s => s !== start && site.files.has(s)).map(read))).filter(Boolean);
    const from = { source, others, from: start, fromHref: hrefOf(start), origin, notForText };
    const cannot = () => said('We could not tell that page’s own words from its header and footer, so please pick another page to start from');

    // Made again on every try: the address may be another one now, and the page names it.
    const page = pageFrom({ ...from, to: rel, href, title, description: line, kind, date });
    if (!page) throw cannot();
    let made = page.html;
    if (words === null) {
      made = await draft(made, page.keys);
      const body = indexHtml(made).fields.get(page.keys.body)?.inner;
      words = body && made !== page.html ? made.slice(body.start, body.end) : '';
    } else if (words) made = applyEdits(made, [{ key: page.keys.body, html: words }]).html;

    const files = new Map([[rel, { after: ready(made) }]]);
    const change = async (p, after) => { const f = await read.file(p); files.set(p, { before: f.text, sha: f.sha, bom: !!f.bom, after }); };
    if (redirects !== rules) await change(FORWARDS_FILE, redirects);
    if (kind === 'post') {
      const target = rel;
      if (on) {
        const had = await read(on);
        const after = had && addPost(had, on, places, { title, target, href, date, line });
        if (!after) throw said('We could not tell where on the blog page a new post goes, so please choose a new blog page for it');
        await change(on, after);
      } else {
        const blog = pageFrom({ ...from, to: listRel, href: hrefOf(listRel), title: LIST_TITLE, kind: 'page', list: () => `${ownCard({ title, href: linkTo(source, listRel, target, href), date, line })}\n` });
        if (!blog) throw cannot();
        files.set(listRel, { after: ready(blog.html) });
      }
    }

    // The menu's link: to the page, or, for a post, to the blog page made with it.
    let menuPages = 0, menu = null;
    if (menuKey && (kind === 'page' || !list)) {
      const link = kind === 'page' ? { label: title, target: rel, href } : { label: LIST_TITLE, target: listRel, href: hrefOf(listRel) };
      const own = new Set(site.pages);
      // One change writes so many pages and no more. The home page and the one this was made from come first, then the site's other pages.
      const rank = (f) => (isHome(f) ? 0 : f === start || f === listRel ? 1 : own.has(f) ? 2 : 3);
      const carry = [...site.files.keys()].filter(f => /\.html$/.test(f)).sort((a, b) => rank(a) - rank(b)).slice(0, MENU_PAGES_MAX);
      const samples = [];
      let linked = 0;
      for (const [i, p] of carry.entries()) {
        onStep({ step: 'menu', done: i + 1, of: carry.length });
        const text = files.get(p)?.after ?? await read(p);
        if (!text) continue;
        if (samples.length < 3 && menuInner(text, menuKey) !== null) samples.push(text);
        const after = withMenuLink(text, p, menuKey, link);
        if (after !== text) { if (files.has(p)) files.get(p).after = after; else await change(p, after); menuPages++; }
        if (own.has(p) && hasMenuLink(after, p, menuKey, link.href)) linked++;
      }
      const added = [...files].filter(([, f]) => f.before === undefined);
      let self = 0;
      for (const [p, f] of added) {
        f.after = withMenuLink(markMenu(f.after, menuKey, samples), p, menuKey, link);
        if (hasMenuLink(f.after, p, menuKey, link.href)) self++;
      }
      menu = { on: linked + self, of: site.pages.length + added.length, linked };
    }

    onStep({ step: 'committing' });
    const details = newDetails({ pages: [...files].filter(([, f]) => f.before === undefined).map(([p]) => root + p), list: kind === 'post' && on ? root + on : '', menu: menuPages ? (kind === 'page' ? title : LIST_TITLE) : '' });
    const message = `New ${kind}: ${title} (via Kiln)\n\n${details}\n\n${MADE_FROM}${root}${start}`;
    if (sitemap) {
      const add = [...files].filter(([p, f]) => f.before === undefined && /\.html$/.test(p)).map(([p, f]) => ({ rel: p, html: f.after }));
      for (const c of await sitemapChanges({ files: site.files, file: read.file, add, make: sitemap.make, editor: !owner })) files.set(c.rel, { before: c.before, sha: c.sha, bom: c.bom, after: c.after, lists: add.map(p => p.rel) });
    }
    const whole = (f) => (f.bom ? BOM : '') + f.after;
    const done = (commit) => ({ href, listHref: kind === 'post' ? hrefOf(listRel) : '', newList: kind === 'post' && !on, menuPages, menu, commit, details, made: [...files].map(([p, f]) => ({ path: root + p, ...f })) });
    try {
      return done(await commitFilesOn(gh, repo, branch, site.head, [...files].map(([p, f]) => ({ path: root + p, text: whole(f) })), message));
    } catch (err) {
      if (err instanceof HeadMoved) { if (t >= TRIES) throw err; continue; }
      // A service from before this lets an invited editor write no sitemap: the page is made without it.
      if (sitemap && refusedSitemap(err)) { sitemap = null; t--; continue; }
      // The address was free when this was read, so a page that is there now and reads like ours is ours.
      const isThere = async (sha) => { const f = await fileOrNull(gh, repo, root + rel, sha); return !f ? false : f.text === files.get(rel).after || null; };
      const there = await wasMade({ gh, repo, branch, head: site.head, err, isThere, wait });
      if (there) return done(err.commit);
      if (there === null) err.unsure = `We could not tell whether ${href} was created, because the site did not answer. Please open that address in a minute, before you try again.`;
      throw err;
    }
  }
}

/** Did the service refuse a change for the sitemap in it? One from before this says only "outside your editing scope", without the file, so that may be it. */
export const refusedSitemap = (err) => !!err && ([403, 413, 415].includes(err.status) && isSitemapPath(err.data?.path)
  || err.status === 403 && !err.data?.path && /outside your editing scope/.test(`${err.data?.error || ''} ${err.message || ''}`));

/**
 * Undo: take away what createNew wrote. Every file must still be as it left
 * it: when somebody has changed one since, nothing is written and the answer
 * is { ok: false }. A page that was changed gets the version it had, the same
 * bytes and not a copy of its text.
 */
export async function takeBack({ gh, repo, branch, made, title, kind, details = '', wait = later }) {
  for (let t = 1; ; t++) {
    const head = await branchHead(gh, repo, branch);
    const maps = [];   // a sitemap that was changed since keeps that, and loses what this added to it
    for (const f of made) {
      const now = await fileOrNull(gh, repo, f.path, head.sha);
      if (f.lists && f.before !== undefined && (!now || now.text !== f.after)) {
        const text = now && f.lists.reduce((t, rel) => withoutFromSitemap(t, rel), now.text);
        maps.push(f, ...(now && text !== now.text ? [{ path: f.path, text: (now.bom ? BOM : '') + text }] : []));
        continue;
      }
      if (!now || now.text !== f.after || !!now.bom !== !!f.bom) return { ok: false };
    }
    const back = [...maps.filter(f => !f.lists), ...made.filter(f => !maps.includes(f)).map(f => (f.before === undefined ? { path: f.path, gone: true } : { path: f.path, sha: f.sha }))];
    try {
      const commit = await commitFilesOn(gh, repo, branch, head, back, `Undo "New ${kind}: ${title}" (via Kiln)${details ? `\n\n${details}` : ''}`);
      return { ok: true, commit };
    } catch (err) {
      if (err instanceof HeadMoved) { if (t >= TRIES) throw err; continue; }
      const own = made.find(f => f.before === undefined);
      const undone = await wasMade({ gh, repo, branch, head, err, wait, isThere: async (sha) => !(await fileOrNull(gh, repo, own.path, sha)) });
      if (undone) return { ok: true, commit: err.commit };
      if (undone === null) err.unsure = 'We could not tell whether it was undone, because the site did not answer. Please reload the page in a minute to see.';
      throw err;
    }
  }
}
