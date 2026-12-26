/**
 * Deleting a page together with the links that lead to it, and putting them
 * back with the page.
 *
 * A deleted page left its link in the menu of every page, and its card on the
 * page that lists the posts: a visitor who pressed one got nowhere. The
 * dialog that asks before a delete offers to take those out too, ticked, when
 * there are any. It is one change of the site: the page and its links go
 * together or not at all.
 *
 * Only what is plainly a way to the page is taken out: a link of a marked
 * menu, whole, with the list item that wraps it alone, and a post's own card
 * in the list of posts (post-list.js). A link in somebody's words is left,
 * and so is a menu's link that holds a menu of its own. Everything else on a
 * page stays byte for byte.
 *
 * Putting back (linksBack): a page nobody has changed since gets the very file
 * it had before the delete. On one that was changed since, each piece goes
 * back in between the words it stood between, when they are still there once;
 * otherwise that page stays as it is.
 *
 * Pure of the page, and tested in node (test/page-links.test.js).
 */
import { getFile, commitFilesOn, HeadMoved } from '../github.js';
import { indexHtml } from '../engine.js';
import { menuCuts } from './menu-links.js';
import { MENU_PAGES_MAX } from './menu-save.js';
import { lookAtSite, hrefOf, isOwnPage } from './new-from-site.js';
import { listAddress, placeOf, postCuts } from './post-list.js';
import { cut } from './page-from-page.js';
import { FORWARDS_FILE, withForward, withoutForward, withoutFromSitemap } from './forwarding.js';
import { sitemapFiles } from './site-map.js';

const TRIES = 3;
const AT_ONCE = 6;
/** The site's folder as the files' paths begin with it: '' or 'site/'. */
const folder = (root) => { const r = String(root || '').replace(/^\/+|\/+$/g, ''); return r ? `${r}/` : ''; };
const BOM = '\ufeff';
const whole = (f, text) => (f.bom ? BOM : '') + text;
const placeAt = (rel) => placeOf(hrefOf(rel), 'index.html');
const isHtml = (rel) => /\.html?$/i.test(rel);
const LINKS_LINE = (n) => `Its links were taken out on ${n} page${n === 1 ? '' : 's'}.`;
const FORWARD_LINE = (to) => `Its address leads to ${to} now.`;
const SITEMAP_LINE = 'It was taken out of the sitemap.';
/** Did this change, a page's delete, change more than the page: its links, its address, the sitemap? */
export const tookMore = (message) => /^(?:Its links were taken out on \d+ pages?\.|Its address leads to \S+ now\.|It was taken out of the sitemap\.)$/m.test(String(message ?? ''));

/** Where the links to the page at `place` stand on the page `rel`: { menu, list }, each a list of { start, end }. `places` are the site's pages, `hosts` the addresses the site itself is at. */
export function linksOn(html, rel, { place, places, hosts = [] }) {
  const menu = [];
  for (const f of indexHtml(html).fields.values()) {
    if (f.kind !== 'menu' || !f.inner) continue;
    for (const c of menuCuts(html.slice(f.inner.start, f.inner.end), (href) => /^\s*[^#\s]/.test(href) && placeOf(href, rel, hosts) === place)) menu.push({ start: c.start + f.inner.start, end: c.end + f.inner.start });
  }
  return { menu, list: postCuts(html, rel, places, place) };
}
const without = (html, { menu, list }) => cut(html, [...menu, ...list].map(c => ({ ...c, text: '' })));

/** The site's pages by place, and the page's own; null for the home page, which is where everything leads, and for one with another file at the same address (about.html beside about/index.html): the links go on working. */
function about(site, rel, hosts) {
  const place = placeAt(rel);
  return place && !site.pages.some(p => p !== rel && placeAt(p) === place) ? { place, hosts, places: new Set([...site.pages, rel].map(placeAt)) } : null;
}

/**
 * What the dialog may offer for the page `rel`: { menu, list }, or null when
 * nothing leads to it from there. Quick: the page's own text tells the menu,
 * and only the pages that list posts are read. Null too on a site with more
 * pages than one change may write.
 */
export async function linksOffered({ gh, repo, branch, root: at0 = '', path, text, hosts, site = null }) {
  const root = folder(at0), rel = path.slice(root.length);
  site ||= await lookAtSite({ gh, repo, branch, root });
  const at = about(site, rel, hosts);
  if (!at || !site.whole || [...site.files.keys()].filter(isHtml).length > MENU_PAGES_MAX) return null;
  const menu = linksOn(text, rel, at).menu.length > 0;
  let list = false;
  for (const p of site.pages.filter(x => x !== rel && (listAddress(x) || x === 'index.html')).slice(0, 4)) {
    const f = await readable(gh, repo, root + p, site.head.sha);
    if (f && linksOn(f.text, p, at).list.length) { list = true; break; }
  }
  return menu || list ? { menu, list } : null;
}
const readable = (gh, repo, path, sha) => getFile(gh, repo, path, sha).catch(err => { if (err.status === 404 || err.code === 'NOT_UTF8') return null; throw err; });

/**
 * Delete the page at `path`, as one change with what goes along: its links
 * (`links`), and the lines that lead its address on to `forward`, a page of
 * this site ('' for nowhere). It leaves the site's sitemap too. Answers
 * { commit, menu, list, forward }: on how many pages a link of the menu and a
 * card of the list went, and where the address leads (`notLed`: it was asked for and
 * could not be done). Null, with nothing done, where GitHub does not name every file. Throws what a request
 * threw; nothing is written then.
 */
export async function deleteWithLinks({ gh, repo, branch, root: at0 = '', path, hosts, links = true, forward = '' }) {
  const root = folder(at0), rel = path.slice(root.length);
  for (let t = 1; ; t++) {
    const site = await lookAtSite({ gh, repo, branch, root });
    // GitHub named only a part of a very large repository's files: which pages it has, and whether it has a `_redirects`,
    // is not known then. The page alone is deleted (null).
    if (!site.whole) return null;
    if (!site.files.has(rel)) throw Object.assign(new Error(`${path} is not there any more`), { status: 404 });
    const at = about(site, rel, hosts);
    const pages = at && links ? [...site.files.keys()].filter(f => isHtml(f) && f !== rel).slice(0, MENU_PAGES_MAX) : [];
    const read = [];
    for (let i = 0; i < pages.length; i += AT_ONCE) read.push(...await Promise.all(pages.slice(i, i + AT_ONCE).map(p => readable(gh, repo, root + p, site.head.sha))));
    const files = [];
    let menu = 0, list = 0;
    for (const [i, p] of pages.entries()) {
      const f = read[i];
      if (!f) continue;
      const on = linksOn(f.text, p, at), text = without(f.text, on);
      if (text === f.text) continue;
      if (on.menu.length) menu++;
      if (on.list.length) list++;
      files.push({ path: root + p, text: whole(f, text) });
    }
    const did = files.length ? [LINKS_LINE(files.length)] : [];
    // Another file at the same address answers there from now on (`at` is null then): it is not led away, and stays in the sitemap.
    const besides = async (name, change) => {
      const f = site.files.has(name) ? await readable(gh, repo, root + name, site.head.sha) : name === FORWARDS_FILE ? { text: '' } : null;
      const text = f && change(f.text);
      if (typeof text !== 'string' || text === f.text) return false;
      files.push({ path: root + name, text: whole(f, text) });
      return true;
    };
    const target = placeOf(forward, 'index.html');   // still a page of the site?
    const led = !!at && !!forward && (target === '' || at.places.has(target)) && await besides(FORWARDS_FILE, (text) => withForward(text, rel, forward));
    if (led) did.push(FORWARD_LINE(forward));
    if (at) {
      const { names } = await sitemapFiles({ files: site.files, file: (name) => readable(gh, repo, root + name, site.head.sha) });
      let out = false;
      for (const name of names) if (await besides(name, (text) => withoutFromSitemap(text, rel, site.files))) out = true;
      if (out) did.push(SITEMAP_LINE);
    }
    const message = `Delete ${path} (via Kiln)${did.length ? `\n\n${did.join('\n')}` : ''}`;
    try { return { commit: await commitFilesOn(gh, repo, branch, site.head, [{ path, gone: true }, ...files], message), menu, list, forward: led ? forward : '', notLed: !!forward && !led }; }
    catch (err) { if (!(err instanceof HeadMoved) || t >= TRIES) throw err; }   // somebody saved meanwhile: read again
  }
}

/** Each piece of `cuts` put back into `now`, a page that was changed since; null when a place for one cannot be told. */
function putBackInto(now, before, cuts) {
  const all = cuts.map(c => ({ ...c })).sort((a, b) => a.start - b.start);
  let text = now;
  for (const c of all) {
    // What stood on either side once every piece was out.
    const rest = all.filter(x => x !== c).map(x => ({ ...x, text: '' }));
    const left = cut(before.slice(0, c.start), rest.filter(x => x.end <= c.start)).slice(-60);
    const right = cut(before.slice(c.end), rest.filter(x => x.start >= c.end).map(x => ({ ...x, start: x.start - c.end, end: x.end - c.end }))).slice(0, 60);
    const at = text.indexOf(left + right);
    if (at === -1 || text.indexOf(left + right, at + 1) !== -1) return null;
    text = text.slice(0, at + left.length) + before.slice(c.start, c.end) + text.slice(at + left.length);
  }
  return text;
}

/**
 * The files that put the links back that the change `gone` (the delete of
 * `path`) took out, for a change on top of `head`: [] when it took none.
 * Null when `head` is from before the delete: GitHub answers with how things
 * were for a moment, and has to be asked again.
 */
export async function linksBack({ gh, repo, root: at0 = '', path, gone, head, hosts }) {
  const root = folder(at0);
  const c = await gh.request('GET', `/repos/${repo}/git/commits/${gone}`);
  if (!c.parents?.[0]) return [];
  if (head.sha === c.parents[0].sha) return null;
  // The lines that lead its address on would hide the page, so they go whatever else can be put back.
  const rules = await readable(gh, repo, root + FORWARDS_FILE, head.sha);
  const left0 = rules ? withoutForward(rules.text, path.slice(root.length)) : '';
  const led = rules && left0 !== rules.text ? [left0.trim() ? { path: root + FORWARDS_FILE, text: whole(rules, left0) } : { path: root + FORWARDS_FILE, gone: true }] : [];
  if (!tookMore(c.message)) return led;
  const treeOf = async (sha) => { const t = await gh.request('GET', `/repos/${repo}/git/trees/${sha}?recursive=1`); return t.truncated ? null : new Map((t.tree || []).filter(e => e.type === 'blob').map(e => [e.path, e.sha])); };
  const [was, then, now] = await Promise.all([treeOf(c.parents[0].sha), treeOf(c.tree.sha), treeOf(head.tree)]);
  if (!was || !then || !now) return led;
  const rel = path.slice(root.length), place = placeAt(rel);
  const places = new Set([...was.keys()].filter(p => p.startsWith(root) && isOwnPage(p.slice(root.length))).map(p => placeAt(p.slice(root.length))));
  const at = { place, places, hosts };
  const files = [...led];
  let left = 0;   // pages where the place of the link can no longer be told
  for (const [p, sha] of was) {
    if (p === path || p === root + FORWARDS_FILE || !then.has(p) || then.get(p) === sha || !now.has(p) || now.get(p) === sha) continue;
    if (now.get(p) === then.get(p)) { files.push({ path: p, sha }); continue; }
    if (!isHtml(p)) continue;   // the sitemap, changed since: search engines find the page by its links
    const [before, today] = await Promise.all([readable(gh, repo, p, c.parents[0].sha), readable(gh, repo, p, head.sha)]);
    if (!before || !today) { left++; continue; }
    const on = linksOn(before.text, p.slice(root.length), at);
    // Put in again by hand since: it is not given a second one.
    const there = linksOn(today.text, p.slice(root.length), at);
    const text = putBackInto(today.text, before.text, [...(there.menu.length ? [] : on.menu), ...(there.list.length ? [] : on.list)]);
    if (text === null) left++;
    else if (text !== today.text) files.push({ path: p, text: whole(today, text) });
  }
  return Object.assign(files, { left });
}
