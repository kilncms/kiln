/**
 * An invited editor's new page and the site's sitemap.
 *
 * The service lets an editor write no .xml file. The one exception is held
 * here: the commit that adds a page may add that page's entry to the sitemap
 * there is, and nothing else. The commit is judged when it is made and again
 * when the branch is moved to it, and every refusal is asked for both ways.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { REPO, editorEnv, withFetch, call, b64, jsonRes, githubWrites } from './worker-harness.js';
import { withPageInSitemap } from '../src/sitemap.js';
import { refusedSitemap } from '../src/editor/new-from-site.js';

const h = (n) => String(n).padStart(40, '0');
const blobSha = (text) => createHash('sha1').update(text).digest('hex');
const HEAD = h(1), NEXT = h(2);
const page = (title, head = '') => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${head}</head><body><h1 data-cms="t">${title}</h1></body></html>`;
const MAP = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://s.example/</loc><lastmod>2025-01-01</lastmod></url>\n  <url><loc>https://s.example/about.html</loc><lastmod>2025-01-01</lastmod></url>\n</urlset>\n`;
const SITE = { 'index.html': page('Home'), 'about.html': page('About'), 'feed.xml': '<rss></rss>', 'sitemap.xml': MAP };
const withEntry = (rel, map = MAP, site = SITE) => withPageInSitemap(map, rel, { files: new Set(Object.keys(site)) });

/** GitHub with a commit HEAD that holds `was`, and NEXT on top of it that holds `is`. `sizes` and `modes` by path. */
function github(was, is, { modes = {} } = {}) {
  const of = { [HEAD]: { files: was }, [NEXT]: { files: is, parent: HEAD } };
  const blobs = new Map([was, is].flatMap(f => Object.values(f)).map(t => [blobSha(t), t]));
  return async (url, init) => {
    if (init.method !== 'GET') return jsonRes({ sha: h(9) }, 201);
    const path = url.slice(`https://api.github.com/repos/${REPO}`.length);
    let m;
    if (/^\/git\/ref\/heads\/main$/.test(path)) return jsonRes({ object: { sha: HEAD, type: 'commit' } });
    if ((m = /^\/git\/commits\/(\w{40})$/.exec(path)) && of[m[1]]) return jsonRes({ sha: m[1], tree: { sha: `tree${m[1]}` }, parents: of[m[1]].parent ? [{ sha: HEAD }] : [], author: { name: 'Sam (via Kiln)', email: 'kiln-editor@users.noreply.github.com' }, message: 'x' });
    if ((m = /^\/git\/trees\/tree(\w{40})\?recursive=1$/.exec(path)) && of[m[1]]) return jsonRes({ tree: Object.entries(of[m[1]].files).map(([p, t]) => ({ path: p, mode: modes[p] || '100644', type: 'blob', sha: blobSha(t), size: Buffer.byteLength(t) })), truncated: false });
    if ((m = /^\/git\/blobs\/(\w{40})$/.exec(path)) && blobs.has(m[1])) return jsonRes({ content: b64(blobs.get(m[1])), encoding: 'base64' });
    if (path.startsWith('/compare/')) return jsonRes({ status: 'identical', ahead_by: 0, behind_by: 0 });
  };
}
const editor = (more = {}) => editorEnv({ features: ['newpost'], ...more });

/** The site as it was and as the commit leaves it, sent both ways: [status when made, status when it goes live], and the answers. */
async function ask(is, { was = SITE, env = editor(), modes } = {}) {
  return withFetch(github(was, { ...was, ...is }, { modes }), async (calls) => {
    const made = await call(env, 'POST', `/gh/repos/${REPO}/git/commits`, { body: { message: 'x', tree: `tree${NEXT}`, parents: [HEAD] } });
    const live = await call(env, 'PATCH', `/gh/repos/${REPO}/git/refs/heads/main`, { body: { sha: NEXT } });
    return { is: [made.status, live.status], made: made.json, live: live.json, writes: githubWrites(calls).length };
  });
}
const NEW = page('New');

test('an editor who may add pages gets the new page into the sitemap, also outside their folder', async () => {
  const r = await ask({ 'new.html': NEW, 'sitemap.xml': withEntry('new.html') });
  assert.deepEqual(r.is, [201, 201], JSON.stringify([r.made, r.live]));
  const inBlog = await ask({ 'blog/a.html': NEW, 'sitemap.xml': withEntry('blog/a.html') }, { env: editor({ paths: ['blog'] }) });
  assert.deepEqual(inBlog.is, [201, 201], JSON.stringify(inBlog.live));
  const was = Object.fromEntries(Object.entries(SITE).map(([p, t]) => [`site/${p}`, t]));
  const folder = await ask({ 'site/new.html': NEW, 'site/sitemap.xml': withEntry('new.html') }, { was });
  assert.deepEqual(folder.is, [201, 201], 'a site kept in a folder of its repository');
});

test('nothing else comes in with it', async () => {
  const good = withEntry('new.html');
  const refused = async (is, why, more) => {
    const r = await ask(is, more);
    assert.deepEqual(r.is, [403, 403], `${why}: ${JSON.stringify(r.live)}`);
    assert.equal(r.writes, 0, why);
    return r;
  };
  await refused({ 'sitemap.xml': good }, 'an entry and no page');
  await refused({ 'about.html': page('About us'), 'sitemap.xml': good }, 'a page that was there before');
  await refused({ 'new.html': NEW, 'sitemap.xml': good.replace('s.example/new', 'evil.example/new') }, 'another address');
  await refused({ 'new.html': NEW, 'sitemap.xml': withEntry('other.html') }, 'another page');
  await refused({ 'new.html': NEW, 'sitemap.xml': good.replace('about.html', 'gone.html') }, 'another entry changed');
  await refused({ 'new.html': NEW, 'sitemap.xml': good.replace('</urlset>', '<x:script xmlns:x="http://www.w3.org/1999/xhtml">alert(1)</x:script></urlset>') }, 'markup');
  await refused({ 'new.html': NEW, 'sitemap.xml': '<svg/>' }, 'another file altogether');
  await refused({ 'new.html': NEW, 'feed.xml': '<rss>new</rss>' }, 'another .xml file');
  await refused({ 'new.html': NEW, 'blog-sitemap.xml': good }, 'a sitemap that was not there');
  await refused({ 'new.html': NEW, 'sitemap.xml': good }, 'a link in place of the file', { modes: { 'sitemap.xml': '120000' } });
  await refused({ 'new.html': page('New', '<meta name="robots" content="noindex">'), 'sitemap.xml': good }, 'a page that says it is hidden');
  await refused({ 'members/new.html': NEW, 'sitemap.xml': withEntry('members/new.html') }, 'a page for members');
  await refused({ 'new.html': NEW, 'sitemap.xml': good }, 'a page outside their folder', { env: editor({ paths: ['blog'] }) });
  const tool = await ask({ 'new.html': NEW, 'sitemap.xml': good }, { env: editorEnv({ features: ['images'] }) });
  assert.equal(tool.is[1], 403, 'without the New page tool');
  const parts = await ask({ 'new.html': NEW, 'sitemap.xml': good }, { env: editor({ keys: ['about.t'] }) });
  assert.equal(parts.is[1], 403, 'an editor of some parts of a page');
});

test('a tree may name the sitemap, and one file sent by itself may not', async () => {
  await withFetch(github(SITE, SITE), async () => {
    const env = editor({ paths: ['blog'] });
    const tree = (e) => call(env, 'POST', `/gh/repos/${REPO}/git/trees`, { body: { base_tree: `tree${HEAD}`, tree: [{ mode: '100644', type: 'blob', content: 'x', ...e }] } });
    assert.equal((await tree({ path: 'sitemap.xml' })).status, 201);
    const other = await tree({ path: 'feed.xml' });
    assert.deepEqual([other.status, other.json.path], [403, 'feed.xml']);
    for (const e of [{ path: 'sitemap.xml', mode: '120000' }, { path: 'sitemap.xml', sha: null, content: undefined }, { path: '.github/sitemap.xml' }, { path: '../sitemap.xml' }]) assert.equal((await tree(e)).status, 403, JSON.stringify(e));
    const put = await call(editor(), 'PUT', `/gh/repos/${REPO}/contents/sitemap.xml`, { body: { message: 'x', content: b64(withEntry('new.html')), branch: 'main', sha: blobSha(MAP) } });
    assert.ok([403, 415].includes(put.status), String(put.status));
  });
});

test('a service from before this: the refusal is known, with and without the file named', () => {
  const err = (status, data) => Object.assign(new Error('x'), { status, data });
  assert.ok(refusedSitemap(err(403, { error: 'outside your editing scope' })) && refusedSitemap(err(415, { error: 'x', path: 'sitemap.xml' })));
  assert.ok(!refusedSitemap(err(403, { error: 'outside your editing scope', path: 'new.html' })) && !refusedSitemap(err(403, { error: 'blocked: editors cannot add scripts' })) && !refusedSitemap(err(500, {})));
});
