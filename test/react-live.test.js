/** Is a change on an app's site yet, and what is said while it is not (src/editor/react-live.js, react-page.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { plainScript, countWords, readAppPage, scriptsNamedIn, readScripts, lookLive, scriptsNow, ownHosting, savedStands, appStanding, appSays, NO_WORD_MS, SLOW_MS, firstWords, keepSaved, standsAt } from '../src/editor/react-live.js';
import { drawnByReact, drawnWords, reactHas, rootsDone, reactReady } from '../src/editor/react-page.js';
import { lockReason, sourceLabel, isBody, buildStanding, skipSentence } from '../src/editor/source-fields.js';
import { readDraft, draftRecord } from '../src/editor/saved-edits.js';
import { parseSourceRef } from '../src/adapters/pointer.js';

const SITE = 'https://bakery.example/';
const BUILT = fileURLToPath(new URL('./fixtures/react-app/built/', import.meta.url));
const H1 = 'src/kiln/pages/Home.json#/h1';
const LEAD = 'src/kiln/pages/Home.json#/p';
const ABOUT = 'src/kiln/pages/About.json#/p';
const LEAD_WORDS = 'Baked before sunrise, gone by noon. It’s "just" flour, water & salt.';

test('words are found however a build wrote them', () => {
  const words = 'It’s "just" flour';
  for (const js of [`a="It’s \\"just\\" flour"`, `a='It’s "just" flour'`, 'a=`It\\u2019s "just" flour`', `a=JSON.parse('{"p":"It\\u2019s \\\\"just\\\\" flour"}')`, `a="It\\u{2019}s \\x22just\\x22 flour"`]) assert.equal(countWords(plainScript(js), words), 1, js);
  assert.equal(countWords(plainScript('a="Yes please",b="yes",c="Yes"'), 'Yes'), 1);
  assert.equal(countWords(plainScript('a="one\\ntwo"'), 'one\ntwo'), 1);
  assert.equal(countWords(plainScript('a=""'), ''), 0);
});

test('words a Next.js page has in its data and does not show yet, such as an answer that is shut', () => {
  const at = 'src/kiln/components/Faq.json#/faqs', here = 'https://bakery.example/faq';
  const row = JSON.stringify(['$', '$L5', null, { value: 'a', children: [
    ['$', '$L6', null, { className: 'text-left', 'data-kiln-inside': `${at}/0/q`, children: 'Do you deliver?' }],
    ['$', '$L7', null, { 'data-kiln-inside': `${at}/0/a`, children: 'Only on "good" Saturdays, <br> at $5.' }],
    ['$', '$L7', null, { 'data-kiln-inside': `${at}/1/a`, children: '$$5 a loaf.' }],
    ['$', '$L7', null, { 'data-kiln-inside': `${at}/2/a`, children: '$L9' }],
    ['$', 'p', null, { 'data-kiln-pieces': 'src/kiln/components/Faq.json#/p?at=0,2', children: ['Ring ', ['$', 'b', null, { children: 'us' }], ' today'] }],
    ['$', 'p', null, { 'data-kiln-source': 'src/kiln/components/Faq.json#/late', children: 2024 }],
    ['$', '$L7', null, { 'data-kiln-inside': `${at}/3/a`, children: '$1f' }],
  ] }]);
  const long = `We’re closed on Mondays.\n7:T3,no `.repeat(40).trim();     // a line in it that looks like a row
  const cut = row.indexOf('Saturdays') + 4, push = (s) => `<script>self.__next_f.push(${JSON.stringify([1, s]).replace(/</g, '\\u003c')})</script>`;
  const { parts } = readAppPage(`<h3><button data-kiln-inside="${at}/0/q">Do you deliver?<svg><title>Open</title></svg></button></h3><div hidden data-kiln-inside="${at}/0/a"></div>
    <script>(self.__next_f=self.__next_f||[]).push([0])</script>${push(`5:I["x"]\n1f:T${new TextEncoder().encode(long).length.toString(16)},${long.slice(0, 700)}`)}${push(`${long.slice(700)}6:${row.slice(0, cut)}`)}${push(row.slice(cut) + '\n')}<script>self.__next_f.push(not json)</script>`, here);
  assert.deepEqual([...parts], [
    [`${at}/0/q`, ['Do you deliver?']], [`${at}/0/a`, ['Only on "good" Saturdays, <br> at $5.']], [`${at}/1/a`, ['$5 a loaf.']],
    ['src/kiln/components/Faq.json#/p/0', ['Ring ']], ['src/kiln/components/Faq.json#/p/1', [' today']], ['src/kiln/components/Faq.json#/late', ['2024']], [`${at}/3/a`, [long]],
  ], 'what the page shows is asked first, and what only stands for something else is left out');
  assert.deepEqual([...readAppPage(`<div hidden data-kiln-inside="${at}/0/a"></div>`, here).parts], [], 'a shut answer with no data says nothing, rather than that its words are gone');
});

test('a shut answer is live when a new script has its words', async () => {
  const ref = 'src/kiln/components/Faq.json#/faqs/0/a', html = (n) => `<div data-kiln-inside="${ref}"></div><script src="/assets/index-${n}.js"></script>`;
  const js = { a1b2c3d4: 'x={a:"Only on Saturdays."}', e5f6a7b8: 'x={a:"Every day."}' };
  const look = (n) => lookLive({ edits: [{ ref, value: 'Every day.', was: 'Only on Saturdays.', page: SITE }], here: SITE, getPage: async () => html(n), getScript: async (u) => js[/-(\w+)\.js/.exec(u)[1]] ?? null, before: new Map([[`${SITE}assets/index-a1b2c3d4.js`, js.a1b2c3d4]]) });
  assert.equal(await look('a1b2c3d4'), false);
  assert.equal(await look('e5f6a7b8'), true);
});

test('scripts named in scripts, from the folder they are in', () => {
  const at = `${SITE}app/assets/index-a1b2c3d4.js`;
  assert.deepEqual(scriptsNamedIn('m.f=["assets/About-x1y2z3w4.js","assets/a.css"];import("./Map-11223344.js");"https://cdn.example/x.js"', at), [`${SITE}app/assets/About-x1y2z3w4.js`, `${SITE}app/assets/Map-11223344.js`]);
});

/** The fixture's own build as a site; `change(name, text)` makes the next one. */
function site() {
  const files = new Map(readdirSync(`${BUILT}assets`).map(n => [`/uicheck-react/assets/${n}`, readFileSync(`${BUILT}assets/${n}`, 'utf8')]));
  const html = { app: readFileSync(`${BUILT}index.html`, 'utf8'), served: readFileSync(`${BUILT}served.html`, 'utf8') };
  const s = {
    asked: [],
    getPage: async (a) => (new URL(a).pathname.endsWith('/served') ? html.served : html.app),
    getScript: async (a) => { s.asked.push(a); return files.get(new URL(a).pathname) ?? '<!doctype html>'; },
    before: async () => readScripts(readAppPage(html.app, `${SITE}uicheck-react/`).scripts, s.getScript),
    build(from, to) {
      for (const [name, text] of [...files]) {
        if (!text.includes(from)) continue;
        const next = name.replace(/-[\w-]{8}\.js$/, `-${Math.random().toString(36).slice(2, 10).padEnd(8, 'x')}.js`);
        files.delete(name); files.set(next, text.replaceAll(from, to));
        const was = name.split('/').pop(), is = next.split('/').pop();
        html.app = html.app.replaceAll(was, is); html.served = html.served.replaceAll(was, is).replaceAll(from, to);
        if (!name.includes('/index-')) s.build(was, is);
      }
    },
  };
  return s;
}
const here = `${SITE}uicheck-react/`;

test('words changed back from the same tab: live when the site has them, told by the scripts of the publish before', async () => {
  const s = site(), first = await s.before(), at = '/uicheck-react/';
  const was = 'Bread worth getting up for', mine = 'Bread at six';
  const look = (value, before, old) => lookLive({ edits: [{ ref: H1, value, was: old, page: at }], here, getPage: s.getPage, getScript: s.getScript, before });
  s.build(was, mine);
  assert.equal(await look(mine, first, was), true);
  const now = await scriptsNow(here, { getPage: s.getPage, getScript: s.getScript });
  assert.equal(await look(was, now, mine), false, 'not built yet');
  s.build(mine, was);
  assert.equal(await look(was, now, mine), true);
  assert.equal(await look(was, first, mine), false, 'the scripts this tab was loaded with say nothing about it');
  assert.equal(await scriptsNow(here, { getPage: async () => null, getScript: s.getScript }), null);
});

test('an app drawn in the browser: live once the page names a script that holds the new words', async () => {
  const s = site();
  const before = await s.before();
  const edits = [{ ref: H1, value: 'Bread at six', was: 'Bread worth getting up for', page: '/uicheck-react/' }];
  const look = () => lookLive({ edits, here, getPage: s.getPage, getScript: s.getScript, before });
  assert.equal(await look(), false);
  s.build('One oven, two bakers', 'One oven');            // somebody else's change went live
  assert.equal(await look(), false);
  s.build('Bread worth getting up for', 'Bread at six');
  assert.equal(await look(), true);
});

test('words in a part of the app that is loaded later, and words the app had elsewhere already', async () => {
  const s = site();
  const before = await s.before();
  assert.ok([...before.keys()].some(k => /About-/.test(k)));
  const edits = [{ ref: ABOUT, value: 'Home', was: 'We started in a garage in 2014 and never moved out.', page: '/uicheck-react/about' }];
  const look = () => lookLive({ edits, here, getPage: s.getPage, getScript: s.getScript, before });
  assert.equal(await look(), false);
  s.build('We started in a garage in 2014 and never moved out.', 'Home');
  assert.equal(await look(), true);
});

test('a page drawn on a server says it in its HTML, and a new script alone is not enough', async () => {
  const s = site();
  const before = await s.before();
  const edits = [{ ref: LEAD, value: 'Baked at four.', was: LEAD_WORDS, page: '/uicheck-react/served' }];
  const look = () => lookLive({ edits, here, getPage: s.getPage, getScript: s.getScript, before });
  assert.equal(readAppPage(await s.getPage(`${here}served`), here).parts.get(LEAD)[0], LEAD_WORDS);
  const week = readAppPage('<p data-kiln-pieces="src/kiln/components/Parts.json#/p?at=1,3"><b data-kiln-source="src/kiln/components/Parts.json#/b">Now:</b> Open <!-- -->6<!-- --> days a week</p>', here).parts;
  assert.deepEqual(week.get('src/kiln/components/Parts.json#/p/1'), [' Open ', '6', ' days a week'], 'words beside a tag and a number: the element’s own texts');
  assert.deepEqual(week.get('src/kiln/components/Parts.json#/b'), ['Now:']);
  assert.equal(week.has('src/kiln/components/Parts.json#/p'), false);
  s.build('One oven, two bakers', 'One oven');
  assert.equal(await look(), false);
  assert.equal(await lookLive({ edits: [{ ...edits[0], value: LEAD_WORDS }], here, getPage: s.getPage, getScript: s.getScript, before }), true);
});

test('words taken away are live when they are gone; a page that does not answer is not live', async () => {
  const s = site();
  const before = await s.before();
  const edits = [{ ref: H1, value: '', was: 'Bread worth getting up for' }];
  const look = () => lookLive({ edits, here, getPage: s.getPage, getScript: s.getScript, before });
  assert.equal(await look(), false);
  s.build('"Bread worth getting up for"', '""');
  s.build('`Bread worth getting up for`', '``');
  assert.equal(await look(), true);
  assert.equal(await lookLive({ edits, here, getPage: async () => null, getScript: s.getScript, before }), false);
});

test('somebody published other words there since: nothing left to wait for', async () => {
  const s = site();
  const before = await s.before();
  const look = (e) => lookLive({ edits: [e], here, getPage: s.getPage, getScript: s.getScript, before });
  s.build('Bread worth getting up for', 'Bread at noon');
  assert.equal(await look({ ref: H1, value: 'Bread at six', was: 'Bread worth getting up for' }), 'over');
  assert.equal(await look({ ref: H1, value: 'Bread at six', was: 'Bread worth getting up for', page: '/uicheck-react/served' }), 'over');
  const rec = { files: [{ refs: [{ ref: H1, was: 'a', value: 'b' }, { ref: LEAD, was: 'c', value: 'd' }] }] };
  const says = (o) => savedStands(rec, (ref) => o[ref]);
  assert.equal(says({}), null);
  assert.equal(says({ [H1]: 'b' }), 'live');
  assert.equal(says({ [H1]: 'a', [LEAD]: 'd' }), 'waiting');
  assert.equal(says({ [LEAD]: 'x' }), 'over');
});

test('what is said while it is not on the site', () => {
  assert.equal(ownHosting('little-oven.lovable.app'), 'Lovable');
  assert.equal(ownHosting('little-oven.bolt.host'), 'Bolt');
  assert.equal(ownHosting('lovable.app.example.com'), null);
  assert.equal(appStanding({ elapsed: 0 }), 'building');
  assert.equal(appStanding({ elapsed: NO_WORD_MS }), 'press');
  assert.equal(appStanding({ elapsed: NO_WORD_MS, signal: 'building' }), 'building');
  assert.equal(appStanding({ elapsed: SLOW_MS, signal: 'building' }), 'slow');
  assert.equal(appStanding({ elapsed: SLOW_MS, signal: 'published' }), 'unseen');
  assert.equal(appStanding({ maker: 'Lovable' }), 'press');
  // Only the site's settings say Lovable: a host taken since has half a minute to speak, and is believed.
  assert.deepEqual([5000, 30000].map(elapsed => appStanding({ hint: 'Lovable', elapsed })), ['building', 'press']);
  assert.equal(appStanding({ hint: 'Lovable', elapsed: 30000, signal: 'building' }), 'building');
  assert.equal(appStanding({ maker: 'Lovable', live: true }), 'live');
  assert.equal(appStanding({ signal: 'failed' }), 'failed');
  assert.equal(appSays('press', { maker: 'Lovable', owner: true }), 'Saved. Press Publish in Lovable to put it on your site.');
  assert.match(appSays('press', { owner: false }), /ask the site’s owner to press Publish/);
  const rec = { sha: 'a', files: [], at: Date.now() - 24 * 3600 * 1000 };
  assert.equal(buildStanding(rec), 'gone');
  assert.equal(buildStanding(rec, Date.now(), 7 * 24 * 3600 * 1000), 'late');
});

const el = (props, fiber = {}) => ({ __reactFiber$x1: fiber, __reactProps$x1: props });
test('what React says an element shows, and when it is done with the page', async () => {
  assert.equal(drawnWords(el({ children: 'Hello' })), 'Hello');
  assert.equal(drawnWords(el({ children: 0 })), '0');
  assert.equal(drawnWords(el({})), '');
  assert.equal(drawnWords(el({ children: ['a', 'b'] })), undefined);
  assert.equal(drawnWords(el({ dangerouslySetInnerHTML: { __html: 'x' } })), undefined);
  assert.equal(drawnWords({}), null);
  assert.ok(reactHas(el({})) && !reactHas({}));
  const root = { stateNode: { current: { child: null, memoizedState: { isDehydrated: true } } } };
  const doc = { documentElement: {}, body: { children: [{}, { __reactContainer$x1: root }] }, querySelectorAll: () => [el({})] };
  assert.equal(rootsDone({ documentElement: {}, body: { children: [] } }), null);
  assert.equal(rootsDone(doc), false);
  let t = 0;
  const wait = async (ms) => { t += ms; if (t > 500) root.stateNode.current = { child: {}, memoizedState: { isDehydrated: false } }; };
  assert.equal(await reactReady({ doc, attr: 'data-kiln-source', now: () => t, wait }), 'ready');
  assert.equal(await reactReady({ doc: { documentElement: {}, body: { children: [] }, querySelectorAll: () => [] }, attr: 'x', now: () => t, wait, limit: 400 }), 'late');
  assert.ok(drawnByReact({ mode: 'source', adapter: 'react' }) && !drawnByReact({ mode: 'source', adapter: 'astro' }) && !drawnByReact({ adapter: 'react' }));
});

test('the editor\'s rules for a words file', () => {
  const caps = (adapters) => ({ source: true, adapters });
  const p = (r) => parseSourceRef(r);
  assert.equal(lockReason({ parsed: p(H1), adapter: 'react', caps: caps(['astro', 'react']) }), null);
  assert.match(lockReason({ parsed: p(H1), adapter: 'react', caps: caps(['astro']) }), /needs to update Kiln/);
  assert.match(lockReason({ parsed: p('package.json#/name'), adapter: 'react', caps: caps(['react']) }), /never changes/);
  assert.match(lockReason({ parsed: p(H1), adapter: 'react', caps: caps(['react']), seat: 'suggest' }), /suggestion/);
  assert.equal(isBody(p('src/kiln/components/Card.json#/body')), false);
  assert.equal(isBody(p('src/content/posts/a.md#/body')), true);
  assert.equal(sourceLabel(p('src/kiln/components/Questions.json#/questions/0/q')), 'Questions 1 q · Questions');
  for (const [at, says] of [['h1', 'Heading'], ['h2_3', 'Heading'], ['h1/0', 'Heading'], ['p_2', 'Text'], ['button', 'Button'], ['navLink', 'Link'], ['features/0/title', 'Features 1 title']]) {
    assert.equal(sourceLabel(p(`src/kiln/components/Hero.json#/${at}`)), `${says} · Hero`, at);
  }
  assert.equal(sourceLabel(p('src/content/site/home.md#/frontmatter/p')), 'P · Home', 'only an app\'s words files are named by tags');
  assert.match(skipSentence('too long'), /too long/);
});

test('an edit keeps what the words were and where it was made', () => {
  const kept = readDraft(JSON.parse(JSON.stringify(draftRecord(new Map(), new Map([[H1, { value: 'New', was: 'Old', page: '/about' }]])))));
  assert.deepEqual(kept.source[H1], { value: 'New', was: 'Old', page: '/about' });
});

test('the words a reference is known by: never the nothing of a panel that is shut', () => {
  assert.equal(firstWords(['']), undefined);
  assert.equal(firstWords(['', '']), undefined);
  assert.equal(firstWords(['', 'Poppy seed and plain.']), 'Poppy seed and plain.');
  assert.equal(firstWords(['Rolls', 'Loaves']), 'Rolls');
  assert.equal(firstWords([]), undefined);
});

test('a text published before its element was seen: the published words, until the app draws others', () => {
  const saved = new Map();
  const one = (was, value) => [{ file: 'a.json', refs: [{ ref: 'a.json#/p', was, value }] }];
  keepSaved(saved, one('One oven.', 'Two ovens.'));
  assert.equal(standsAt(saved.get('a.json#/p'), 'One oven.'), 'Two ovens.', 'the page still draws the words from before');
  assert.equal(standsAt(saved.get('a.json#/p'), 'Two ovens.'), 'Two ovens.');
  assert.equal(standsAt(saved.get('a.json#/p'), 'No oven.'), 'No oven.', 'somebody has changed it since');
  keepSaved(saved, one('Two ovens.', 'Three ovens.'));
  assert.equal(standsAt(saved.get('a.json#/p'), 'One oven.'), 'Three ovens.', 'published twice, built not once');
  assert.equal(standsAt(saved.get('a.json#/p'), 'Two ovens.'), 'Three ovens.', 'published twice, built once');
  assert.equal(standsAt(undefined, 'One oven.'), 'One oven.');
  keepSaved(saved, [{ file: 'b.json' }]);
  assert.equal(saved.size, 1);
});
