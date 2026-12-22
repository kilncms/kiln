/**
 * "+ Add section" with the site's own sections (src/editor/own-sections.js,
 * blocks.js). On a site with no `_blocks/` folder, so on every copied one, it
 * opened a page about files and folders and offered nothing.
 *
 * Every copy here is put into a page as Publish puts it there, and shown to
 * the check the service holds an invited editor's save to.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'parse5';
import { readSections, sectionAt, nthLike, wearable, copyOf, offered, pageNames, EACH_PAGE } from '../src/editor/own-sections.js';
import { pagesBeside, isOwnPage } from '../src/editor/new-from-site.js';
import { offersSections } from '../src/editor/grants.js';
import { demoSays } from '../src/editor/tryout.js';
import { notDone } from '../src/editor/plain-failure.js';
import { indexHtml, insertAfterNthTag, removeKilnSection } from '../src/engine.js';
import { checkDocumentWrite } from '../worker/sanitize-guard.js';
import { checkSectionWrite } from '../worker/section-scope.js';
import { wordpress, squarespace, byHand, onePage } from './new-page-sites.js';

const KILN = '<script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script>';
const pageOf = (main, head = '<link rel="stylesheet" href="/site.css">') => `<!doctype html><html><head><title>Mill</title>${head}</head><body><header><nav data-cms-menu="main"><a href="/">Home</a></nav></header><main>${main}</main><footer><p>1 River Road</p></footer>${KILN}</body></html>`;
const titles = (html) => readSections(html).filter(s => s.copy).map(s => s.title);
const all = (html, pred, out = []) => { const go = (n) => { if (n.tagName && pred(n)) out.push(n); for (const c of n.childNodes || []) go(c); }; go(parse(html)); return out; };
const idsOf = (html) => all(html, n => n.attrs.some(a => a.name === 'id')).map(n => n.attrs.find(a => a.name === 'id').value);
const keysOf = (html) => [...indexHtml(html).fields.keys()];
/** A copy of a section of `there` behind the section `behind` of `here`, as Publish writes it. */
function put({ here, there = here, from = 'index.html', to = from, pick, behind }) {
  const s = readSections(there).find(x => x.title === pick), after = readSections(here).find(x => x.title === behind);
  assert.ok(s?.copy, `${pick} is offered`); assert.ok(after, `${behind} is a place`);
  const made = copyOf(s, { there, here, from, to, taken: keysOf(here) });
  const out = insertAfterNthTag(here, after.last.tag, after.last.nth, '\n' + made.html + '\n');
  assert.ok(out, 'it has a place in the page');
  return { made, out };
}

test('own sections: every section of a copied site can be put on every other page, and an invited editor may save it', () => {
  let copies = 0;
  for (const files of [wordpress(), squarespace(), byHand(), onePage()]) {
    const pages = Object.entries(files).filter(([p]) => p.endsWith('.html') && isOwnPage(p, 1));
    for (const [from, there] of pages) for (const [to, here] of pages) {
      const places = readSections(here);
      for (const s of readSections(there).filter(x => x.copy)) {
        const made = copyOf(s, { there, here, from, to, taken: keysOf(here) });
        const at = places[places.length - 1].last;
        const out = insertAfterNthTag(here, at.tag, at.nth, '\n' + made.html + '\n');
        const refused = checkDocumentWrite(here, out);
        assert.ok(!refused || refused.ok, `${s.title}, ${from} to ${to}: ${JSON.stringify(refused)}`);
        const ids = idsOf(out), had = idsOf(here);
        assert.equal(ids.length - new Set(ids).size, had.length - new Set(had).size, `${s.title}: no id twice that was there once`);
        const index = indexHtml(out);
        assert.deepEqual(index.warnings, indexHtml(here).warnings, `${s.title}: no key twice`);
        assert.ok(made.keys.length && made.keys.every(k => index.fields.has(k)), `${s.title}: its words can be edited`);
        copies++;
      }
    }
  }
  assert.ok(copies > 30, `${copies} copies tried`);
});

test('own sections: forms, frames, menus and a title by itself are not offered', () => {
  const html = pageOf('<section><h2>Tours</h2><p>On Fridays at ten.</p></section>'
    + '<section><h2>Write to us</h2><form action="/x"><input name="a"></form></section>'
    + '<section><h2>Where we are</h2><iframe src="https://maps.example"></iframe></section>'
    + '<div class="topnav"><a href="/">Home</a> <a href="/b">Boats</a> <a href="/p">Prices</a></div>');
  assert.deepEqual(titles(html), ['Tours']);
  assert.deepEqual(titles(pageOf('<header class="entry-header"><h1>About us</h1></header><p>We bake twelve kinds of bread, and all of it is gone by noon.</p>')).length, 1);
  assert.deepEqual(titles(onePage()['index.html']).some(t => /contact/i.test(t)), false, 'the section with the contact form');
  assert.deepEqual(titles(pageOf('')), [], 'an empty page has nothing to copy');
});

test('own sections: a copy acts nowhere twice: no scripts, no handlers, ids of its own, pictures by their address', () => {
  const there = pageOf('<section class="band" id="tours" onclick="go()"><svg viewBox="0 0 9 9"><defs><linearGradient id="g"></linearGradient></defs><rect fill="url(#g)"></rect></svg><h2 id="t" data-cms="tours_title">Tours</h2><p aria-describedby="t">On Fridays. <a href="#tours">Up</a></p><img src="img/mill.jpg" alt="Mill"><script>go()</script><style>p{color:red}</style></section>');
  const { made, out } = put({ here: there, there, pick: 'Tours', behind: 'Tours' });
  assert.doesNotMatch(made.html, /<script|<style|onclick/);
  assert.match(made.html, /class="band kiln-added"/);
  assert.match(made.html, /id="tours-2"[\s\S]*id="g-2"[\s\S]*url\(#g-2\)[\s\S]*id="t-2"[\s\S]*aria-describedby="t-2"[\s\S]*href="#tours-2"/);
  assert.match(made.html, /data-cms="tours_title_2"/, 'a key of its own');
  assert.ok(out.includes(there.slice(there.indexOf('<section'), there.indexOf('</section>'))), 'the section it came from is as it was');
  // from a page in a folder to one that is not
  const far = put({ here: pageOf('<section><h2>Bread</h2><p>Every day of the week.</p></section>'), there, from: 'about/index.html', to: 'index.html', pick: 'Tours', behind: 'Bread' });
  assert.match(far.made.html, /src="about\/img\/mill\.jpg"/);
});

test('own sections: a button of the copy opens and moves the copy, not the section it was made from', () => {
  const there = pageOf('<section class="band"><h2>Questions</h2><div id="faq"><button data-bs-toggle="collapse" data-bs-target="#one" aria-controls="one">When?</button><div id="one" data-bs-parent="#faq"><p>On Monday.</p></div></div>'
    + '<div id="slides"><button data-target="#slides" data-slide="next">Next</button><button data-tab="one">One</button><a data-name="one" data-both="#one, #faq">x</a></div></section>');
  const made = put({ here: there, there, pick: 'Questions', behind: 'Questions' }).made.html;
  for (const said of ['data-bs-target="#one-2"', 'aria-controls="one-2"', 'id="one-2"', 'data-bs-parent="#faq-2"', 'data-target="#slides-2"', 'data-tab="one-2"', 'data-both="#one-2, #faq-2"', 'data-name="one"']) assert.ok(made.includes(said), `${said} in ${made}`);
});

test('own sections: what waits for a script to come into view is there without it', () => {
  const html = pageOf('<section class="photo"><h2 style="opacity:0">The wheel room</h2><img class="lazyload" src="data:image/svg+xml,%3Csvg/%3E" data-src="/pic/wheel.jpg" alt="The wheel"><p>It has turned for a hundred years.</p></section>');
  const { made } = put({ here: html, pick: 'The wheel room', behind: 'The wheel room' });
  assert.match(made.html, /src="\/pic\/wheel\.jpg"/);
  assert.doesNotMatch(made.html, /opacity:\s*0|data:image\/svg/);
});

test('own sections: the place is found again when something above it was added or taken out before Publish', () => {
  const html = pageOf('<section><h2>One</h2><p>First words here.</p></section><section><h2>Two</h2><p>Second words here.</p></section>');
  const two = readSections(html).find(s => s.title === 'Two');
  const at = { ...two.last, like: two.like };
  assert.deepEqual(nthLike(html, at), { tag: 'section', nth: 1 });
  assert.equal(nthLike(html.replace('<main>', '<main><section><p>New</p></section>'), at).nth, 2, 'one more above it');
  assert.equal(nthLike(html.replace(/<section><h2>One[\s\S]*?<\/section>/, ''), at).nth, 0, 'one fewer above it');
});

test('own sections: a section of another page is offered only where it would look the same', () => {
  const there = pageOf('<section><h2>Tours</h2><p>On Fridays at ten.</p></section>', '<link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/tours.css">');
  const here = pageOf('<p>x</p>');
  assert.equal(wearable(readSections(there), there, here).length, 0, 'its page has a stylesheet this one has not');
  assert.equal(wearable(readSections(there), there, there.replace('Mill', 'Other')).length, 1);
});

test('own sections: the same section on several pages is offered once, and a page is called by its name', () => {
  const html = pageOf('<section><h2>Tours</h2><p>On Fridays at ten.</p></section><section><h2>Bread</h2><p>Every day of the week.</p></section>');
  const seen = new Set();
  assert.equal(offered(readSections(html), seen).length, 2);
  assert.equal(offered(readSections(html), seen).length, 0);
  assert.equal(offered(readSections(html), new Set(), 1).length, 1);
  const named = (rel, title) => ({ rel, text: `<title>${title}</title>` });
  assert.deepEqual(pageNames([named('index.html', 'Mill'), named('visit.html', 'Visit | Mill'), named('story.html', 'Our story | Mill')], '<title>Shop | Mill</title>'), ['the home page', 'Visit', 'Our story']);
  assert.deepEqual(pagesBeside({ pages: ['a.html', 'index.html', 'about/index.html', 'visit.html'], here: 'visit.html', menuHrefs: ['/about/', '/visit.html'] }).slice(0, 2), ['index.html', 'about/index.html']);
});

test('own sections: one added to a page can be taken out again after it was published', () => {
  const html = pageOf('<section><h2>Tours</h2><p>On Fridays at ten.</p></section>');
  const { made, out } = put({ here: html, pick: 'Tours', behind: 'Tours' });
  const back = removeKilnSection(out, made.keys[0]);
  assert.equal(back.replace(/\s+/g, ''), html.replace(/\s+/g, ''));
  // the site's own section is no "added" one: its key does not take it out
  assert.equal(removeKilnSection('<main><section><h2 data-cms="t">Hi</h2></section></main>', 't'), null);
});

test('own sections: sections side by side can be taken as one', () => {
  const html = pageOf('<div class="two"><div><h2>Story</h2><p>Two sisters bought a wheel.</p></div><aside><h2>In short</h2><p>Founded 1904, two stones.</p></aside></div>');
  const row = sectionAt(html, { tag: 'div', nth: 0 });
  assert.equal(html.slice(row.start, row.end).startsWith('<div class="two">'), true);
  assert.equal(row.copy, true);
});

// ─── Who is offered it ───────────────────────────────────────────────────────

test('+ Add section: shown only to somebody whose save the service takes', () => {
  const who = (over = {}) => ({ mode: 'editor', sandbox: false, granted: true, scope: { mode: null, paths: [], keys: [] }, pageInScope: true, pageFile: 'index.html', ...over });
  assert.equal(offersSections(who()), true);
  assert.equal(offersSections(who({ mode: 'admin', granted: false })), true);
  assert.equal(offersSections(who({ granted: false })), false);
  assert.equal(offersSections(who({ pageInScope: false })), false);
  assert.equal(offersSections(who({ mode: 'admin', pageFile: '' })), false, 'a page with no file of its own');
  assert.equal(offersSections(who({ scope: { mode: 'suggest' } })), false);
  assert.equal(offersSections(who({ scope: { mode: 'review' } })), false);
  assert.equal(offersSections(who({ scope: { keys: ['hero_'] } })), false);
  // and that last one is what the service says to it
  const html = pageOf('<section><h2 data-cms="hero_title">Tours</h2><p>On Fridays at ten.</p></section>');
  const { out } = put({ here: html, pick: 'Tours', behind: 'Tours' });
  assert.ok(checkSectionWrite(html, out, ['hero_']), 'refused for an editor kept to parts of a page');
});

// ─── The dialog ──────────────────────────────────────────────────────────────

const blocksJs = readFileSync(new URL('../src/editor/blocks.js', import.meta.url), 'utf8');
/** openPicker itself, over a dialog that only keeps what is put into it. */
async function picker({ blocks = [], pages = [], html, sandbox = false }) {
  const src = blocksJs.slice(blocksJs.indexOf('async function openPicker('), blocksJs.indexOf('/** Calls `draw` for an element'));
  const said = [], list = { children: [], appendChild(x) { this.children.push(x.textContent); } }, wait = { textContent: '', hidden: false };
  const m = { isConnected: true, querySelector: (q) => (q === '#kiln-blk-list' ? list : q === '#kiln-blk-wait' ? wait : { classList: { add() {} } }) };
  const show = (l, title, sections) => l.children.push(title, ...sections.map(s => s.title));
  const args = {
    deps: { cfg: { sandbox }, state: { page: { path: 'index.html' } }, escapeHtml: String, modal: (h) => { said.push(h); return m; }, stopped: () => '' },
    document: { createElement: () => ({}) }, places: [], ownPage: () => ({ text: html, sections: readSections(html) }), relOf: (p) => p,
    loadBlocks: async () => { if (blocks instanceof Error) throw blocks; return blocks; }, loadOtherPages: async () => pages,
    renderBlockList: (_, l, b) => l.children.push(...b.map(x => x.title)), renderOwn: (_, l, title, s) => show(l, title, s),
    offered, EACH_PAGE, demoSays, notDone, console: { error() {} },
  };
  await new Function(...Object.keys(args), `${src}\nreturn openPicker;`)(...Object.values(args))(null);
  return { said: said.join(''), list: list.children, wait };
}
const TWO = pageOf('<section><h2>Tours</h2><p>On Fridays at ten.</p></section><section><h2>Bread</h2><p>Every day of the week.</p></section>');
const VISIT = { name: 'Visit', sections: readSections(pageOf('<section><h2>Find us</h2><p>Follow the river road.</p></section><section><h2>Bread</h2><p>Every day of the week.</p></section>')) };

test('+ Add section: a site with no library offers this page’s sections, then those of the others, each once', async () => {
  const p = await picker({ html: TWO, pages: [VISIT] });
  assert.deepEqual(p.list, ['On this page', 'Tours', 'Bread', 'On Visit', 'Find us']);
  assert.equal(p.wait.hidden, true);
  assert.match(p.said, /<h3>Add a section<\/h3>/);
  assert.doesNotMatch(p.said + p.list.join(' '), /_blocks|KILN_PROMPT|HTML|library|repositor|example block/i);
});

test('+ Add section: a library comes first, and one that cannot be read hides nothing else', async () => {
  assert.deepEqual((await picker({ html: TWO, blocks: [{ title: 'Feature cards' }] })).list, ['Ready-made sections', 'Feature cards', 'On this page', 'Tours', 'Bread']);
  const p = await picker({ html: TWO, blocks: new Error('offline') });
  assert.deepEqual(p.list, ['On this page', 'Tours', 'Bread']);
  assert.match(p.wait.textContent, /could not be read/);
});

test('own sections: a slider that fades keeps one slide up in the copy, and what waits to fade in is there from the start', () => {
  const slick = (n, i) => `<div class="slide" style="width: 800px; position: relative; left: ${-800 * i}px; top: 0px; z-index: ${i ? 998 : 999}; opacity: ${i ? 0 : 1};"><p>Review ${n} says that it was a very good stay</p></div>`;
  const swiper = (n, i) => `<div class="slide" style="opacity: ${i ? 0 : 1}; transform: translate3d(${-1200 * i}px, 0px, 0px);"><p>Story ${n} says that it was a very good stay</p></div>`;
  const fades = (n, i) => `<div class="slide" style="opacity: ${i ? 0 : 1}; transform: translateY(${i ? 20 : 0}px);"><p>Card ${n} says that it was a very good stay</p></div>`;
  for (const [make, left] of [[slick, 2], [swiper, 2], [fades, 0]]) {
    const here = pageOf(`<h1>Mill</h1><section><h2>Guests</h2><div class="stage">${['one', 'two', 'three'].map(make).join('')}</div></section><section><h2>Hours</h2><p>Open from nine until five</p></section>`);
    const { made } = put({ here, pick: 'Guests', behind: 'Hours' });
    assert.equal((made.html.match(/opacity: 0/g) || []).length, left, make.name);
  }
});
