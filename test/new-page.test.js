/**
 * "New post or page" (src/editor/new-page.js, and where main.js uses it).
 *
 * A tester made a page on a site whose starting page had neither Kiln's two
 * script lines nor a line naming its character set: the new page had no Kiln
 * button and showed "L'Ã©tÃ©" for "L'été". And a post could not be made at
 * all, with a message about a data-cms-list container.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readyPage, kilnFilesOn, missingWords, noPostList, CHARSET_TAG, KILN_FILES } from '../src/editor/new-page.js';
import { notDone, said } from '../src/editor/plain-failure.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const main = readFileSync(path.join(ROOT, 'src', 'editor', 'main.js'), 'utf8');

const CONFIG = '<script src="/assets/kiln-config.js"></script>';
const EDITOR = '<script src="/assets/kiln.js" defer></script>';

// The starting page of the tester's site, in short: no character set, no Kiln.
const BARE = `<!doctype html>
<html lang="en">
<head>
  <title>{{title}} — Kiln E2e</title>
  <link rel="stylesheet" href="/assets/site.css">
</head>
<body>
  <main><h1 data-cms="page_title">Title</h1><p data-cms="page_body">Start writing here.</p></main>
</body>
</html>
`;

test('a starting page with neither gets its character set first in the head and Kiln before </body>', () => {
  const out = readyPage(BARE);
  assert.deepEqual(out.added, ['charset', 'config', 'editor']);
  assert.equal(out.html, `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>{{title}} — Kiln E2e</title>
  <link rel="stylesheet" href="/assets/site.css">
</head>
<body>
  <main><h1 data-cms="page_title">Title</h1><p data-cms="page_body">Start writing here.</p></main>
${CONFIG}
${EDITOR}
</body>
</html>
`);
  // the settings come before the editor that reads them
  assert.ok(out.html.indexOf(CONFIG) < out.html.indexOf(EDITOR));
});

test('a page that has them already is returned exactly as it is', () => {
  const once = readyPage(BARE).html;
  assert.deepEqual(readyPage(once), { html: once, added: [] });
  const old = '<html><head><meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1"><title>t</title></head><body><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js?v=3" defer></script></body></html>';
  assert.deepEqual(readyPage(old), { html: old, added: [] });
  // a byte order mark at the top says the character set
  const bom = '﻿<html><head><title>t</title></head><body>' + CONFIG + EDITOR + '</body></html>';
  assert.deepEqual(readyPage(bom), { html: bom, added: [] });
});

test('only what is missing is added, and nothing else on the page moves', () => {
  const noCharset = `<html>\n<head>\n\t<title>t</title>\n</head>\n<body>\n\t<p>Hi</p>\n\t${CONFIG}\n\t${EDITOR}\n</body>\n</html>`;
  const a = readyPage(noCharset);
  assert.deepEqual(a.added, ['charset']);
  assert.equal(a.html, noCharset.replace('<head>\n\t<title>', `<head>\n\t${CHARSET_TAG}\n\t<title>`));

  const noKiln = `<html><head><meta charset="utf-8"><title>t</title></head>\n<body>\n  <p>Hi</p>\n  </body></html>`;
  const b = readyPage(noKiln);
  assert.deepEqual(b.added, ['config', 'editor']);
  assert.equal(b.html, noKiln.replace('  </body>', `  ${CONFIG}\n  ${EDITOR}\n  </body>`));

  // the editor is there and its settings are not: they go in front of it, on a line of their own
  const noConfig = `<html><head><meta charset="utf-8"></head><body>\n  <p>Hi</p>\n  ${EDITOR}\n</body></html>`;
  const c = readyPage(noConfig);
  assert.deepEqual(c.added, ['config']);
  assert.equal(c.html, noConfig.replace(`  ${EDITOR}`, `  ${CONFIG}\n  ${EDITOR}`));
});

test('a page with everything on one line, with no head, or with no body still comes out working', () => {
  const line = readyPage('<html><head><title>t</title></head><body><p>x</p></body></html>').html;
  assert.equal(line, `<html><head>${CHARSET_TAG}<title>t</title></head><body><p>x</p>${CONFIG}\n${EDITOR}\n</body></html>`);

  const noHead = readyPage('<!doctype html>\n<html>\n<body><p>x</p></body>\n</html>');
  assert.deepEqual(noHead.added, ['charset', 'config', 'editor']);
  assert.match(noHead.html, /^<!doctype html>\n<html>\n<meta charset="utf-8">\n<body>/);

  const scrap = readyPage('<h1>Hi</h1>');
  assert.equal(scrap.html, `${CHARSET_TAG}\n<h1>Hi</h1>\n${CONFIG}\n${EDITOR}\n`);
  assert.deepEqual(readyPage(scrap.html).added, []);

  const noBody = readyPage('<html><head><meta charset="utf-8"></head><p>x</p>\n</html>').html;
  assert.equal(noBody, `<html><head><meta charset="utf-8"></head><p>x</p>\n${CONFIG}\n${EDITOR}\n</html>`);
  assert.deepEqual(readyPage('').added, ['charset', 'config', 'editor']);
});

test('what is inside a comment does not count as being there', () => {
  const page = `<html><head><!-- <meta charset="utf-8"> --><title>t</title></head><body><!-- ${EDITOR} --></body></html>`;
  assert.deepEqual(readyPage(page).added, ['charset', 'config', 'editor']);
});

test('Kiln is loaded from where this site\'s pages load it', () => {
  // read off the page that is open: an address written from where that page is becomes one from the top of the site
  assert.deepEqual(kilnFilesOn(['/assets/site.js', '../assets/kiln-config.js', '../assets/kiln.js?v=2'], 'https://a.example/blog/post.html'),
    { config: '/assets/kiln-config.js', editor: '/assets/kiln.js?v=2' });
  assert.deepEqual(kilnFilesOn(['/kiln/kiln-config.js', 'https://cdn.example/kiln.js'], 'https://a.example/'),
    { config: '/kiln/kiln-config.js', editor: 'https://cdn.example/kiln.js' });
  assert.deepEqual(kilnFilesOn([null, '', '/assets/site.js'], 'https://a.example/'), { config: null, editor: null });

  const out = readyPage(BARE, { config: '/kiln/kiln-config.js', editor: '/kiln/kiln.js' });
  assert.match(out.html, /<script src="\/kiln\/kiln-config\.js"><\/script>\n<script src="\/kiln\/kiln\.js" defer><\/script>\n<\/body>/);
  // a site whose pages load no settings file is not given one; the editor is always loaded
  const bare = readyPage(BARE, kilnFilesOn([], 'https://a.example/'));
  assert.deepEqual(bare.added, ['charset', 'editor']);
  assert.ok(bare.html.includes(`<script src="${KILN_FILES.editor}" defer></script>`));
  // a page that sets Kiln up in a script of its own is not given the settings file on top
  const inline = '<html><head><meta charset="utf-8"></head><body><script>window.KILN_CONFIG = { repo: "a/b" };</script></body></html>';
  assert.deepEqual(readyPage(inline).added, ['editor']);
});

test('a missing file is told in plain words, with what the owner can do', () => {
  for (const what of ['page', 'post', 'card', 'blog']) {
    const s = notDone('Nothing was created.', said(missingWords(what)));
    assert.match(s, /^Nothing was created\. This site has no /);
    assert.doesNotMatch(s, /—|\btemplates?\b|container|see the docs|attribute|\brepo\b/i, what);
    assert.match(s, /\.$/);
  }
  assert.match(missingWords('page'), /_templates\/page\.html/);
  assert.match(missingWords('page'), /Whoever set up the site can add it/);
  assert.match(missingWords('post'), /_templates\/post\.html/);
  assert.match(missingWords('post'), /choose Page above/);
  assert.match(missingWords('card'), /_templates\/post-card\.html/);
  assert.match(missingWords('blog'), /blog\/index\.html/);
});

test('a blog page with no list for posts: what is missing, and what can be done today', () => {
  const withBlocks = noPostList({ blocks: true });
  assert.match(withBlocks, /^Kiln does not know which part of the blog page is the list of posts/);
  assert.match(withBlocks, /What you can do today: choose Page above/);
  assert.match(withBlocks, /"\+ Add block"/);
  assert.match(withBlocks, /link button/);
  const without = noPostList();
  assert.doesNotMatch(without, /Add block/);
  assert.match(without, /link to it from the blog page yourself/);
  // the one thing to pass on to whoever set the site up comes last
  for (const s of [withBlocks, without]) {
    assert.match(s, /whoever set up the site marks that list in blog\/index\.html with data-cms-list="post_list"\.$/);
    assert.doesNotMatch(s, /—|container|needs a/);
  }
});

test('main.js: every page it makes goes through readyPage, and a missing file or list is told in these words', () => {
  const make = main.slice(main.indexOf('function newContent()'), main.indexOf('function menuEditor()'));
  assert.match(main, /import \{ readyPage, kilnFilesOn, missingWords, noPostList \} from '\.\/new-page\.js';/);
  assert.match(make, /kilnFilesOn\(\[\.\.\.document\.scripts\]\.map\(s => s\.getAttribute\('src'\)\), location\.href\)/);
  // the post and the page alike, after the title and any draft are in
  assert.equal((make.match(/ready\(await aiDraft\(/g) || []).length, 2);
  assert.match(make, /need\('_templates\/post\.html', 'post'\)/);
  assert.match(make, /need\('_templates\/post-card\.html', 'card'\)/);
  assert.match(make, /need\('blog\/index\.html', 'blog'\)/);
  assert.match(make, /need\('_templates\/page\.html', 'page'\)/);
  assert.match(make, /said\(noPostList\(/);
  assert.doesNotMatch(make, /see the docs|needs a data-cms-list/);
});

test('main.js: a site with templates is made from them as before; one without, from its own pages', () => {
  const make = main.slice(main.indexOf('function newContent()'), main.indexOf('/** Today, as this site'));
  const own = main.slice(main.indexOf('function ownPagesForm('), main.indexOf('function newIsMade('));
  const done = main.slice(main.indexOf('function newIsMade('), main.indexOf('function menuEditor()'));
  // the choice is made once, by whether the site has templates, before anything is read or written
  assert.match(own, /s\.templates \? null : offers\(/);
  assert.ok(make.indexOf('await own.chosen(kind)') < make.indexOf('commitFresh('));
  assert.ok(make.indexOf('if (chosen) {') < make.indexOf("if (kind === 'post') {"));
  assert.match(make, /chosen \? null : await getFile\(state\.gh, cfg\.repo, filePath, branch\)/, 'the look at the address a templated site has stays');
  // the fields are out of sight until the site is known to have none
  assert.match(make, /<div id="kiln-np-own" hidden>/);
  assert.ok(own.indexOf('if (s.templates') < own.indexOf("at('own').hidden = false"));
  // the page goes through readyPage like every other, and the draft fills only the new text
  assert.match(make, /origin: location\.origin, ready,/);
  assert.match(make, /draft: \(html, keys\) => aiDraft\(html, \[keys\.body\]\)/);
  // the menu is offered to someone who may change it on every page
  assert.match(own, /hasFeature\('menu'\) && pageInScope\(''\)/);
  // what the two kinds do is said once it is known which site this is; before that, only that we are looking
  assert.match(make, /id="kiln-np-postsays">\$\{cfg\.sandbox \? NEW_POST_SAYS : '&nbsp;'\}/);
  assert.match(make, /id="kiln-np-wait" role="status"\$\{cfg\.sandbox \? ' hidden' : ''\}>Looking at your site…/);
  assert.match(own, /if \(s\.templates\) \{ tell\(NEW_POST_SAYS, NEW_PAGE_SAYS\); return; \}/);
  assert.match(main, /NEW_POST_SAYS = 'Appears in the journal automatically\.'/, 'a site with templates reads what it always read');
  // only pages this person may change are offered, and the same rule goes with the save
  assert.match(own, /mine: canChange/);
  assert.match(make, /starts: chosen\.compare, list: chosen\.list, seen: chosen\.seen, mine: canChange/);
  // where the link is, is said from what was written; an answer that never came is told as that
  assert.match(done, /const inMenu = menuWords\(made\.menu\)/);
  assert.doesNotMatch(done, /on every page/);
  assert.match(make, /err\.unsure \|\| stopped\(err, 'created'/);
  assert.match(done, /err\.unsure \|\| stopped\(err\)/);
  // Undo takes files away, which the service allows the owner alone
  assert.match(done, /const canUndo = mode !== 'editor'/);
  // an Undo that did not happen leaves the way to the page as it was; one that did leaves no button to a page that is gone
  assert.equal(done.split('open.disabled = shut').length - 1, 2);
  assert.match(done, /undo\.remove\(\); open\.remove\(\);/);
  assert.doesNotMatch(own + done, /Kiln (?:cannot|does|makes|will)/);
});

/** ownPagesForm itself, over a form of plain objects, on a site whose members area is guarded. */
async function pageForm({ templates, folders = false }) {
  const els = {}, el = (id) => (els[id] ||= { id, value: '', hidden: id === 'whowrap', textContent: '', innerHTML: '', on: [], addEventListener(_, f) { this.on.push(f); }, querySelector: () => ({ textContent: '' }) });
  const kinds = ['post', 'page'].map(value => ({ value, checked: value === 'page', on: [], addEventListener(_, f) { this.on.push(f); } }));
  const form = { querySelector: (q) => (q.startsWith('#kiln-np-') ? el(q.slice(9)) : kinds.find(k => k.checked)), querySelectorAll: () => kinds };
  const given = {
    cfg: { root: '', repo: 'a/b' }, state: { gh: {}, fields: { fields: new Map() }, page: null }, mode: 'owner', hasFeature: () => false, pageInScope: () => true, canChange: () => true, siteMenuHrefs: () => [], menuTick: () => () => {},
    lookAtSite: async () => ({ templates, pages: [], files: new Map() }), offers: async () => ({ starts: [], list: null }), guardedNow: async () => true, inMembersArea: () => false, inFolders: () => folders, lineLabel: () => '', escapeHtml: String, location: { pathname: '/' },
    NEW_POST_SAYS: 'Appears in the journal automatically.', NEW_PAGE_SAYS: /NEW_PAGE_SAYS = '([^']+)'/.exec(main)[1],
  };
  const own = main.slice(main.indexOf('function ownPagesForm('), main.indexOf('/** A new page or post is saved: when it is live'));
  new Function(...Object.keys(given), `${own}\nreturn ownPagesForm;`)(...Object.values(given))(form);
  await new Promise(r => setTimeout(r, 10));
  const pick = (who) => { el('who').value = who; el('who').on.forEach(f => f()); return el('pagesays').textContent; };
  return { shown: !el('whowrap').hidden, pick, kind: (value) => { kinds.forEach(k => { k.checked = k.value === value; }); kinds[0].on.forEach(f => f()); return el('pagesays').textContent; } };
}
test('New page, for members only: what stands beside Page says where it goes and nothing about the menu, and changes back', async () => {
  for (const [site, plain, members] of [
    [{ templates: true }, 'A standalone page (e.g. /services.html). Add it to the menu afterwards.', 'A page only members can open, such as /members/services.html.'],
    [{ templates: false }, 'A page of its own, such as /services.html.', 'A page only members can open, such as /members/services.html.'],
    [{ templates: false, folders: true }, 'A page of its own, such as /services/.', 'A page only members can open, such as /members/services/.'],
  ]) {
    const f = await pageForm(site);
    assert.equal(f.shown, true);
    assert.equal(f.pick(''), plain); assert.equal(f.pick('members'), members);
    assert.equal(f.kind('post'), plain, 'a post is for everyone'); assert.equal(f.kind('page'), members); assert.equal(f.pick(''), plain);
  }
});
