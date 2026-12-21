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
 *               and puts the changed ones back, while they are still as we
 *               left them
 *
 * A file that exists is never written over: the address is looked for in the
 * very tree the commit is built on, and the branch is moved without force, so
 * a page made by somebody else in between makes us read everything again.
 *
 * Pure of the page: what it needs is handed in, so it is tested in node
 * (test/new-from-site.test.js).
 */
import { getFile, branchHead, commitFilesOn, HeadMoved } from '../github.js';
import { applyEdits } from '../engine.js';
import { said } from './plain-failure.js';
import { menuLinks, rewriteMenu } from './menu-links.js';
import { menuInner, MENU_PAGES_MAX } from './menu-save.js';
import { pageFrom, readTitle, suits, oneLine } from './page-from-page.js';
import { addPost, readList, listAddress, ownCard, placeOf, linkTo } from './post-list.js';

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

export async function lookAtSite({ gh, repo, branch, root = '' }) {
  const head = await branchHead(gh, repo, branch);
  const tree = await gh.request('GET', `/repos/${repo}/git/trees/${head.tree}?recursive=1`);
  const files = new Map();
  for (const e of tree.tree || []) if (e.type === 'blob' && e.path.startsWith(root)) files.set(e.path.slice(root.length), Number(e.size) || 0);
  const pages = [...files].filter(([rel, size]) => isOwnPage(rel, size || 1)).map(([rel]) => rel);
  return { head, files, pages, whole: !tree.truncated, templates: [...files.keys()].some(f => TEMPLATES.test(f)) };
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
  return out;
}

/** A place ('blog/hello') as the page's file, when the site has it. */
const fileAt = (pages) => { const by = new Map(pages.map(p => [placeOf(hrefOf(p), 'index.html'), p])); return (place) => by.get(place); };

/** Reads files at one commit, each once. A file that is not there, or that cannot be read as text, is null. */
function reader({ gh, repo, root, sha }) {
  const kept = new Map();
  return (rel) => {
    if (!kept.has(rel)) kept.set(rel, getFile(gh, repo, root + rel, sha).then(f => f.text).catch(err => { if (err.status === 404 || err.code === 'NOT_UTF8') return null; throw err; }));
    return kept.get(rel);
  };
}

/**
 * What the box offers for a new page or post: { starts, list }.
 *   starts  [{ rel, href, label, picked }], one of them picked
 *   list    for a post: { rel, href, label } of the page it can be listed on,
 *           or null when we make a new one
 */
export async function offers({ gh, repo, root = '', site, kind = 'page', menuHrefs = [], here = '' }) {
  const read = reader({ gh, repo, root, sha: site.head.sha });
  const at = fileAt(site.pages);
  const places = new Set(site.pages.map(p => placeOf(hrefOf(p), 'index.html')));
  let list = null, posts = [];
  if (kind === 'post') {
    for (const rel of site.pages.filter(listAddress).sort((a, b) => a.length - b.length).slice(0, 4)) {
      const html = await read(rel);
      const got = html && readList(html, rel, places);
      if (!got) continue;
      posts = got.posts.map(at).filter(Boolean);
      // Tried with a post that is not there: only a list that takes one is offered.
      if (!addPost(html, rel, places, { title: 'A new post', target: 'a-new-post.html', href: '/a-new-post.html', date: 'January 1, 2026' })) continue;
      list = { rel, href: hrefOf(rel), text: html };
      break;
    }
  }
  const menu = menuHrefs.map(h => at(placeOf(h, here || 'index.html'))).filter(Boolean);
  const wanted = startPages({ pages: site.pages, menu, posts, here, kind });
  const texts = new Map();
  await Promise.all(wanted.map(async rel => { const t = await read(rel); if (t) texts.set(rel, t); }));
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
    list: list ? { rel: list.rel, href: list.href, label: label(list.rel, list.text) } : null,
  };
}

/** The file a new page or post is written to. A post goes in the folder of the page that lists it. */
export function newFile({ kind, slug, folders, list }) {
  const dir = kind === 'post' && list ? `${list.replace(/(?:\/index)?\.html?$/i, '')}/` : '';
  return folders ? `${dir}${slug}/index.html` : `${dir}${slug}.html`;
}

/** The first address free for a list of posts: /blog/, and when a page of the site is there already, one of the others. */
export function listFile({ files, folders, redirects }) {
  const names = ['blog', 'posts', 'journal', 'news', 'our-blog'];
  const free = names.find(n => !isTaken(files, folders ? `${n}/index.html` : `${n}.html`, redirects)) || `blog-${files.size}`;
  return folders ? `${free}/index.html` : `${free}.html`;
}

export const LIST_TITLE = 'Blog';
const MADE_FROM = 'Made from ';

/** The page's menu with one more link at its end, as the page's own links are written. The page itself when it has no such menu or the link is in it. */
export function withMenuLink(html, rel, menuKey, { label, target, href }) {
  const inner = menuInner(html, menuKey);
  if (inner === null) return html;
  const links = menuLinks(inner);
  if (links.some(l => placeOf(l.href, rel) === placeOf(href, 'index.html'))) return html;
  const next = rewriteMenu(inner, links, [...links.map((l, i) => ({ ...l, from: i })), { label, href: linkTo(inner, rel, target, href), from: null }]);
  return next === inner ? html : applyEdits(html, [{ key: menuKey, html: next }]).html;
}

/**
 * Make it. Answers { href, listHref, menuPages, commit, made }, where `made`
 * is what takeBack needs. Throws what a request threw, or an error whose
 * words are for the person (said); nothing is written then.
 *
 *   start      the page it is made from (its path from the top of the site)
 *   list       the page a post goes on, or null to make one
 *   menuKey    the menu that is given a link to the new page, or null
 *   ready      readyPage with this site's Kiln files (new-page.js)
 *   draft      async (html, keys) => html: the AI draft, when one was asked for
 */
export async function createNew({ gh, repo, branch, root = '', kind, title, line = '', slug, date = '', start, starts = [], list = null, menuKey = null, origin = '', ready = (h) => h, draft = async (h) => h, onStep = () => {} }) {
  let written = null;   // the page's words are drafted once, however many tries the commit takes
  for (let t = 1; ; t++) {
    onStep({ step: 'reading' });
    const site = await lookAtSite({ gh, repo, branch, root });
    if (!site.whole) throw said('This site has too many files for us to be sure the address is free');
    const read = reader({ gh, repo, root, sha: site.head.sha });
    const redirects = site.files.has('_redirects') ? await read('_redirects') || '' : '';
    const folders = inFolders(site.pages);
    const places = new Set(site.pages.map(p => placeOf(hrefOf(p), 'index.html')));
    const listRel = kind !== 'post' ? null : list || listFile({ files: site.files, folders, redirects });
    const rel = newFile({ kind, slug, folders, list: listRel });
    const href = hrefOf(rel);
    if (isTaken(site.files, rel, redirects) || rel === listRel) throw said(`${href} is already a page on this site, so please pick another title`);

    const source = await read(start);
    if (source === null) throw said('The page to start from is not there any more, so please pick another');
    const others = (await Promise.all(starts.filter(s => s !== start && site.files.has(s)).map(read))).filter(Boolean);
    const from = { source, others, from: start, fromHref: hrefOf(start), origin };
    const cannot = () => said('We could not tell that page’s own words from its header and footer, so please pick another page to start from');

    const page = written || pageFrom({ ...from, to: rel, href, title, description: line, kind, date });
    if (!page) throw cannot();
    if (!written) { page.html = ready(await draft(page.html, page.keys)); written = page; }

    const files = new Map([[rel, { after: page.html }]]);
    if (kind === 'post') {
      const target = rel;
      if (list) {
        const before = await read(list);
        const after = before && addPost(before, list, places, { title, target, href, date, line });
        if (!after) throw said('We could not tell where on the blog page a new post goes, so please choose a new blog page for it');
        files.set(list, { before, after });
      } else {
        const blog = pageFrom({ ...from, to: listRel, href: hrefOf(listRel), title: LIST_TITLE, kind: 'page', list: () => `${ownCard({ title, href: linkTo(source, listRel, target, href), date, line })}\n` });
        if (!blog) throw cannot();
        files.set(listRel, { after: ready(blog.html) });
      }
    }

    // The menu's link: to the page, or, for a post, to the blog page made with it.
    let menuPages = 0;
    if (menuKey && (kind === 'page' || !list)) {
      const link = kind === 'page' ? { label: title, target: rel, href } : { label: LIST_TITLE, target: listRel, href: hrefOf(listRel) };
      const carry = [...site.files.keys()].filter(f => /\.html$/.test(f)).slice(0, MENU_PAGES_MAX);
      for (const [i, p] of carry.entries()) {
        onStep({ step: 'menu', done: i + 1, of: carry.length });
        const f = files.get(p) || { before: await read(p) };
        const text = f.after ?? f.before;
        if (!text) continue;
        const after = withMenuLink(text, p, menuKey, link);
        if (after !== text) { files.set(p, { ...f, after }); menuPages++; }
      }
      for (const p of [rel, listRel]) if (p && files.has(p) && files.get(p).before === undefined) files.get(p).after = withMenuLink(files.get(p).after, p, menuKey, link);
    }

    onStep({ step: 'committing' });
    const message = `New ${kind}: ${title} (via Kiln)\n\n${MADE_FROM}${root}${start}`;
    try {
      const commit = await commitFilesOn(gh, repo, branch, site.head, [...files].map(([p, f]) => ({ path: root + p, text: f.after })), message);
      const made = [...files].map(([p, f]) => ({ path: root + p, ...f }));
      return { href, listHref: kind === 'post' ? hrefOf(listRel) : '', menuPages, commit, made };
    } catch (err) {
      if (!(err instanceof HeadMoved) || t >= TRIES) throw err;
    }
  }
}

/**
 * Undo: take away what createNew wrote. Every file must still be as it left
 * it: when somebody has changed one since, nothing is written and the answer
 * is { ok: false }.
 */
export async function takeBack({ gh, repo, branch, made, title, kind }) {
  for (let t = 1; ; t++) {
    const head = await branchHead(gh, repo, branch);
    for (const f of made) {
      const now = await getFile(gh, repo, f.path, head.sha).then(x => x.text).catch(err => { if (err.status === 404) return null; throw err; });
      if (now !== f.after) return { ok: false };
    }
    try {
      const commit = await commitFilesOn(gh, repo, branch, head, made.map(f => (f.before === undefined ? { path: f.path, gone: true } : { path: f.path, text: f.before })), `Undo "New ${kind}: ${title}" (via Kiln)`);
      return { ok: true, commit };
    } catch (err) {
      if (!(err instanceof HeadMoved) || t >= TRIES) throw err;
    }
  }
}
