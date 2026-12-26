import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { hasGrant, offersMakeEditable, offersNewPage, offersMenu, helpUrl, EDITOR_DEFAULT_FEATURES } from '../src/editor/grants.js';

const editor = (over = {}) => ({ mode: 'editor', sandbox: false, features: null, scopeMode: null, pageInScope: true, ...over });

test('grants: the owner and the demo have every tool; an editor has what was granted', () => {
  assert.equal(hasGrant({ mode: 'admin' }, 'makeeditable'), true);
  assert.equal(hasGrant({ mode: 'editor', sandbox: true }, 'theme'), true);
  assert.equal(hasGrant(editor(), 'history'), true, 'a default tool');
  assert.equal(hasGrant(editor(), 'makeeditable'), false, 'not a default tool');
  assert.equal(hasGrant(editor({ features: ['makeeditable'] }), 'makeeditable'), true);
  assert.equal(hasGrant(editor({ features: ['makeeditable'] }), 'history'), false, 'a chosen list replaces the defaults');
  assert.equal(hasGrant(editor({ features: [] }), 'draft'), false, 'an empty list is a choice: nothing');
  assert.deepEqual(EDITOR_DEFAULT_FEATURES, ['pagesettings', 'history', 'draft']);
});

test('grants: "Make things editable" is offered to an invited editor who was granted it', () => {
  assert.equal(offersMakeEditable(editor({ features: ['makeeditable', 'history'] })), true);
  assert.equal(offersMakeEditable(editor()), false, 'not granted: not offered');
  assert.equal(offersMakeEditable(editor({ features: ['history', 'blocks'] })), false);
  assert.equal(offersMakeEditable({ mode: 'admin', sandbox: false }), true);
  assert.equal(offersMakeEditable({ mode: 'editor', sandbox: true }), true);
});

test('grants: granted, but not on a page outside their folders, and not for a seat that cannot publish', () => {
  const granted = { features: ['makeeditable'] };
  assert.equal(offersMakeEditable(editor({ ...granted, pageInScope: false })), false, 'a read-only page');
  assert.equal(offersMakeEditable(editor({ ...granted, scopeMode: 'suggest' })), false, 'a suggestion carries text edits only');
  assert.equal(offersMakeEditable(editor({ ...granted, scopeMode: 'review' })), false, 'a review seat only comments');
});

test('grants: both menus draw the two tools from the grant, not from being the owner', () => {
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  for (const id of ['kiln-addsection', 'kiln-makeblock']) {
    const lines = main.split('\n').filter(l => l.includes(`<button id="${id}"`));
    assert.equal(lines.length, 2, `${id} is drawn in the pencil menu and in the top bar`);
    for (const l of lines) {
      assert.ok(l.includes('canMakeEditable() ?'), `${id} follows the grant`);
      assert.ok(!new RegExp(`mode === 'admin' \\|\\| cfg\\.sandbox \\? '<button id="${id}"`).test(l), `${id} is not owner-only`);
    }
  }
  // the grant the People form offers, the one the menu checks and the one the worker stores are the same word
  assert.ok(main.includes("{ v: 'makeeditable', label: 'Make things editable'"));
  assert.ok(main.includes("'kiln-makeblock': 'makeeditable', 'kiln-addsection': 'makeeditable'"));
  const worker = readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8');
  assert.match(worker, /GRANTABLE_FEATURES = \[[^\]]*'makeeditable'/);
});

test('help: the menu opens the guide for whoever is signed in, in a new tab', () => {
  assert.equal(helpUrl({ mode: 'admin', sandbox: false }), 'https://kilncms.com/owners');
  assert.equal(helpUrl({ mode: 'editor', sandbox: false, role: 'editor' }), 'https://kilncms.com/editors');
  assert.equal(helpUrl({ mode: 'editor', sandbox: false, role: null }), 'https://kilncms.com/editors');
  assert.equal(helpUrl({ mode: 'editor', sandbox: false, role: 'member' }), 'https://kilncms.com/members');
  assert.equal(helpUrl({ mode: 'editor', sandbox: true }), 'https://kilncms.com/editors', 'a visitor trying the demo is editing');
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  assert.equal(main.split('\n').filter(l => l.includes('<button id="kiln-help"')).length, 2, 'in the pencil menu and in the top bar');
  assert.ok(main.includes("window.open(helpLink(), '_blank', 'noopener')"), 'a new tab that cannot reach back into the editor');
  const palette = readFileSync(new URL('../src/editor/palette.js', import.meta.url), 'utf8');
  for (const id of ['kiln-help', 'kiln-makeblock', 'kiln-addsection']) assert.ok(palette.includes(`{ id: '${id}'`), `${id} can be found from Search`);
});

test('Search & jump finds what the menu under the pencil holds', () => {
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  const palette = readFileSync(new URL('../src/editor/palette.js', import.meta.url), 'utf8');
  const site = main.slice(main.indexOf('<div id="kiln-fab-menu"'), main.indexOf('<button id="kiln-fab"'));
  for (const id of ['kiln-suggestions', 'kiln-mysuggestions', 'kiln-comments', 'kiln-invite']) {
    assert.ok(site.includes(`<button id="${id}"`), `${id} is in the menu`);
    assert.ok(palette.includes(`{ id: '${id}'`), `${id} can be found from Search`);
  }
});

// ─── Tools that could only refuse ────────────────────────────────────────────

test('New post or page and Site menu are not offered to an editor the service would refuse', () => {
  const who = (scope, over = {}) => ({ mode: 'editor', sandbox: false, granted: true, scope, ...over });
  const cases = [
    // scope, a new page, the menu
    [{ paths: [''], keys: [] }, true, true],
    [{ paths: [], keys: [] }, true, true],
    [undefined, true, true],
    [{ paths: ['about.html'], keys: [] }, false, false],
    [{ paths: ['about/index.html', 'visit.html'] }, false, false],
    [{ paths: ['blog'] }, true, false],
    [{ paths: ['about.html', 'blog/'] }, true, false],
    [{ paths: [''], keys: ['hero_'] }, false, false],
    [{ paths: [''], mode: 'suggest' }, false, false],
    [{ paths: [''], mode: 'review' }, false, false],
  ];
  for (const [scope, page, menu] of cases) {
    assert.equal(offersNewPage(who(scope)), page, 'new page: ' + JSON.stringify(scope));
    assert.equal(offersMenu(who(scope)), menu, 'menu: ' + JSON.stringify(scope));
  }
  assert.equal(offersNewPage(who({ paths: [''] }, { granted: false })), false);
  assert.equal(offersMenu(who({ paths: [''] }, { granted: false })), false);
  for (const over of [{ mode: 'admin' }, { sandbox: true }]) assert.deepEqual([offersNewPage(who(null, { granted: false, ...over })), offersMenu(who(null, { granted: false, ...over }))], [true, true]);
});

test('the menu itself leaves them out: applyFeatureGating, run for an editor kept to one page and for one with a folder', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  const src = main.slice(main.indexOf('function applyFeatureGating()'), main.indexOf('/** A group of the menu with none of its items'));
  const shown = (scope) => {
    const els = Object.fromEntries(['kiln-newpost', 'kiln-menu', 'kiln-history'].map(id => [id, { style: {}, dataset: {} }]));
    const args = { cfg: {}, mode: 'editor', state: { page: { path: 'about.html' }, scope }, document: { getElementById: (id) => els[id] || null }, hideEmptyGroups() {}, isSuggestMode: () => scope.mode === 'suggest', offersNewPage, offersMenu,
      hasFeature: (f) => hasGrant({ mode: 'editor', features: scope.features }, f), fetchScheduled: async () => {} };
    new Function(...Object.keys(args), `${src}\napplyFeatureGating();`)(...Object.values(args));
    return Object.keys(els).filter(id => els[id].style.display !== 'none');
  };
  const features = ['newpost', 'menu', 'history'];
  assert.deepEqual(shown({ features, paths: ['about.html'] }), ['kiln-history']);
  assert.deepEqual(shown({ features, paths: ['blog'] }), ['kiln-newpost', 'kiln-history']);
  assert.deepEqual(shown({ features, paths: [''] }), ['kiln-newpost', 'kiln-menu', 'kiln-history']);
});
