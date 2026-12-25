/**
 * Newer words are never replaced silently: the fingerprint (`rev`) that comes
 * with a field and goes back with an edit, and the words a suggestion
 * remembers for the moment it is approved.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REPO, SESSION, githubWrites } from './worker-harness.js';
import { PAGE, oldToken, world } from './assistant-world.js';
import { wordsUnder } from '../src/engine.js';
import { clashRows, CLASH_COLUMNS, CLASH_LINE, CLASH_USE } from '../src/editor/changed-since.js';
import { ownDialogCopy } from '../src/editor/own-dialogs.js';

const old = oldToken();
const REV = /^[0-9a-z]{1,16}-[0-9a-z]{1,16}$/;
const start = async (fn, more = {}) => { const w = world({ kv: { ...old.kv, ...more } }); return w.run((calls) => fn(w, calls)); };

test('wordsUnder reads what an edit would replace', () => {
  const at = (...edits) => wordsUnder(PAGE, edits);
  assert.deepEqual(at({ key: 'hero.title', html: 'x' }, { key: 'hero.cta', attr: 'href', value: 'x' }, { key: 'hero.cta', attr: 'title', value: 'x' }), ['Fresh bread', '/order', '']);
  assert.deepEqual(at({ key: 'gone', html: 'x' }, { key: 'gone', attr: 'href', value: 'x' }, { key: 'hero.img', html: 'x' }), [null, null, null]);
  assert.deepEqual(wordsUnder('<a data-cms="a" href="/?a=1&amp;b=2">x</a>', [{ key: 'a', attr: 'href', value: '' }]), ['/?a=1&b=2'], 'an attribute as a browser reads it');
});

test('each field comes with a short fingerprint of its words', () => start(async (w) => {
  const a = await w.fields(old);
  assert.equal(a['hero.title'].value, 'Fresh bread');
  for (const f of Object.values(a)) assert.match(f.rev, REV);
  assert.deepEqual(await w.fields(old), a, 'the same words, the same fingerprint');
  w.becomes('index.html', '>Fresh bread<', '>\r\n  Fresh   bread <');
  assert.equal((await w.fields(old))['hero.title'].rev, a['hero.title'].rev, 'spaces and line ends are not words');
  w.becomes('index.html', 'Closed on Mondays', 'Closed on Tuesdays');
  w.becomes('index.html', 'src="/a.jpg"', 'src="/b.jpg"');
  const b = await w.fields(old);
  assert.deepEqual(Object.keys(a).filter(k => a[k].rev !== b[k].rev).sort(), ['foot', 'hero.img'], 'a picture’s address counts too');
}));

test('an edit that goes back with the fingerprint is written while the words are the same', () => start(async (w) => {
  const f = await w.fields(old);
  w.becomes('index.html', 'Closed on Mondays', 'Closed on Tuesdays');   // somebody else’s words elsewhere on the page
  const r = await w.edit(old, { path: '/', edits: [{ key: 'hero.title', html: 'Warm bread', rev: f['hero.title'].rev }, { key: 'hero.img', attr: 'src', value: '/c.jpg', rev: f['hero.img'].rev }] });
  assert.equal(r.status, 200);
  const now = await w.fields(old);
  assert.deepEqual(r.json.revs, { 'hero.title': now['hero.title'].rev, 'hero.img': now['hero.img'].rev }, 'and the answer has the new ones');
  assert.match(w.pages.get('index.html'), /Closed on Tuesdays/);
}));

test('words that changed since they were read are not replaced, and nothing of the call is written', () => start(async (w, calls) => {
  const f = await w.fields(old);
  w.becomes('index.html', 'Fresh bread', 'Rye today');
  const r = await w.edit(old, { path: '/', edits: [{ key: 'foot', html: 'Open', rev: f.foot.rev }, { key: 'hero.title', html: 'Warm bread', rev: f['hero.title'].rev }] });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'changed');
  assert.match(r.json.error, /hero\.title.*\.$/);
  const now = await w.fields(old);
  assert.deepEqual(r.json.changed, [{ key: 'hero.title', current: 'Rye today', rev: now['hero.title'].rev }]);
  assert.equal(githubWrites(calls).length, 0);
  assert.match(w.pages.get('index.html'), /Rye today/);
  assert.match(w.pages.get('index.html'), /Closed on Mondays/);
  // With the new fingerprint it goes through.
  assert.equal((await w.edit(old, { path: '/', edits: [{ key: 'hero.title', html: 'Warm bread', rev: r.json.changed[0].rev }] })).status, 200);
}));

test('an address, a part that is gone, and a change in the last moment', () => start(async (w, calls) => {
  const f = await w.fields(old);
  // Only the address of the link changed: its words may be edited, its address may not.
  w.becomes('index.html', '/order', '/shop');
  assert.equal((await w.edit(old, { path: '/', edits: [{ key: 'hero.cta', html: 'Buy', rev: f['hero.cta'].rev }] })).status, 200);
  const link = await w.edit(old, { path: '/', edits: [{ key: 'hero.cta', attr: 'href', value: '/buy', rev: f['hero.cta'].rev }] });
  assert.equal(link.status, 409);
  assert.deepEqual([link.json.changed[0].attr, link.json.changed[0].current], ['href', '/shop']);
  // The part is gone.
  w.becomes('index.html', '<p data-cms="foot">Closed on Mondays</p>', '');
  const gone = await w.edit(old, { path: '/', edits: [{ key: 'foot', html: 'Open', rev: f.foot.rev }] });
  assert.equal(gone.status, 409);
  assert.deepEqual(gone.json.changed, [{ key: 'foot', current: null, rev: null }]);
  // Somebody publishes between this call’s reading and its writing.
  const writes = w.commits.length;
  w.beforePut = () => w.becomes('index.html', 'Fresh bread', 'Rye today');
  const late = await w.edit(old, { path: '/', edits: [{ key: 'hero.title', html: 'Warm bread', rev: f['hero.title'].rev }] });
  assert.equal(late.status, 409);
  assert.equal(late.json.code, 'changed');
  assert.equal(w.commits.length, writes);
  assert.ok(githubWrites(calls).length > writes, 'the write was tried and refused');
  assert.match(w.pages.get('index.html'), /Rye today/);
}));

test('an edit sent twice is no conflict, one without a fingerprint works as before, and a made-up one is refused', () => start(async (w) => {
  const f = await w.fields(old);
  const body = { path: '/', edits: [{ key: 'hero.title', html: 'Warm bread', rev: f['hero.title'].rev }] };
  assert.equal((await w.edit(old, body)).status, 200);
  const again = await w.edit(old, body);
  assert.equal(again.status, 200, 'the page says what the edit wants: the first answer was lost on the way');
  assert.equal(again.json.unchanged, true);
  w.becomes('index.html', 'Warm bread', 'Rye today');
  assert.equal((await w.edit(old, { path: '/', edits: [{ key: 'hero.title', html: 'White bread' }] })).status, 200);
  for (const rev of ['', null, 7, 'x', '../..']) assert.equal((await w.edit(old, { path: '/', edits: [{ key: 'foot', html: 'Open', rev }] })).status, 400, JSON.stringify(rev));
  assert.match(w.pages.get('index.html'), /Closed on Mondays/);
}));

test('a suggestion over newer words is not made either', () => start(async (w) => {
  const t = await w.token();
  const f = await w.fields(t);
  w.becomes('index.html', 'Fresh bread', 'Rye today');
  const r = await w.edit(t, { path: '/', edits: [{ key: 'hero.title', html: 'Warm bread', rev: f['hero.title'].rev }] });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'changed');
  assert.equal(w.stored().length, 0);
}));

// ─── approving after the words changed ───────────────────────────────────────

const suggest = async (w) => (await w.edit(await w.token(), { path: '/', edits: [{ key: 'hero.title', html: 'Warm bread' }, { key: 'foot', html: 'Open daily' }] })).json.id;

test('approving asks the owner when the words have changed since, and publishes when they say so', () => start(async (w) => {
  const id = await suggest(w);
  w.becomes('index.html', 'Fresh bread', 'Rye today');
  const r = await w.decide(id, { approve: true, seen: null });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'changed');
  assert.deepEqual(r.json.changed, [{ key: 'hero.title', was: 'Fresh bread', now: 'Rye today', suggested: 'Warm bread' }]);
  assert.equal(w.commits.length, 0);
  assert.equal(w.stored()[0].v.status, 'open');
  // The words change once more before the owner answers: that is a new question.
  w.becomes('index.html', 'Rye today', 'No bread today');
  const second = await w.decide(id, { approve: true, seen: r.json.seen });
  assert.equal(second.status, 409);
  assert.equal(second.json.changed[0].now, 'No bread today');
  // Asking again without an answer is asked again.
  assert.equal((await w.decide(id, { approve: true, seen: null })).status, 409);
  const yes = await w.decide(id, { approve: true, seen: second.json.seen });
  assert.equal(yes.status, 200);
  assert.match(w.pages.get('index.html'), /Warm bread/);
  assert.match(w.pages.get('index.html'), /Open daily/);
}));

test('a change elsewhere on the page, and words that already say it, are nothing to ask about', () => start(async (w) => {
  const id = await suggest(w);
  w.becomes('index.html', 'Baked every morning.', 'Baked twice a day.');
  w.becomes('index.html', 'Closed on Mondays', 'Open daily');
  assert.equal((await w.decide(id, { approve: true, seen: null })).status, 200);
  assert.match(w.pages.get('index.html'), /Baked twice a day/);
}));

test('it can be declined when the words changed', () => start(async (w) => {
  const id = await suggest(w);
  w.becomes('index.html', 'Fresh bread', 'Rye today');
  assert.equal((await w.decide(id, { approve: false })).status, 200);
  assert.match(w.pages.get('index.html'), /Rye today/);
}));

test('an editor from before this says "The page changed. Try again.": trying again publishes', () => start(async (w) => {
  const id = await suggest(w);
  w.becomes('index.html', 'Fresh bread', 'Rye today');
  assert.equal((await w.decide(id, { approve: true })).status, 409);
  w.becomes('index.html', 'Rye today', 'No bread today');
  assert.equal((await w.decide(id, { approve: true })).status, 409, 'not over words changed since the first try');
  assert.equal((await w.decide(id, { approve: true, seen: null })).status, 409, 'and an editor that can ask still asks');
  assert.equal((await w.decide(id, { approve: true })).status, 200);
  assert.match(w.pages.get('index.html'), /Warm bread/);
}));

test('a suggestion from before this has no memory and is approved as it was', async () => {
  const id = 'e'.repeat(12);
  const kept = { id, page: 'index.html', by: 'Sam', email: 'sam@example.com', ts: 1, note: '', edits: [{ key: 'hero.title', html: 'Warm bread' }], branch: null, baseSha: null, status: 'open', decided: null, commit: null };
  await start(async (w) => {
    w.becomes('index.html', 'Fresh bread', 'Rye today');
    assert.equal((await w.decide(id, { approve: true, seen: null })).status, 200);
    assert.equal(w.commits[0].author.name, 'Sam (via Kiln)');
    assert.equal(w.env.KILN.expires.has(`sug:${REPO}:${id}`), false, 'a person’s suggestion stays, as before');
  }, { [`sug:${REPO}:${id}`]: kept });
});

// ─── an invited person who may only suggest ──────────────────────────────────

const SAM = { [`esess:${SESSION}`]: { repo: REPO, name: 'Sam', role: 'editor', email: 'sam@example.com', paths: [''], keys: [], features: null, mode: 'suggest' } };
const send = (w, edits) => w.ask('POST', '/suggestions', { repo: REPO, path: 'index.html', edits }, { 'X-Kiln-Session': SESSION });

test('a person’s suggestion remembers the page’s words as the service reads them', () => start(async (w) => {
  const r = await send(w, [{ key: 'hero.title', html: 'Warm bread', was: 'Fresh bread', more: 'x' }, { key: 'hero.cta', attr: 'href', value: '/buy' }]);
  assert.equal(r.status, 200);
  assert.deepEqual(w.stored()[0].v.edits, [{ key: 'hero.title', html: 'Warm bread', was: 'Fresh bread' }, { key: 'hero.cta', attr: 'href', value: '/buy', was: '/order' }]);
  assert.equal(w.stored()[0].v.email, 'sam@example.com');
  w.becomes('index.html', 'Fresh bread', 'Rye today');
  assert.equal((await w.decide(r.json.suggestion.id, { approve: true, seen: null })).status, 409);
}, SAM));

test('someone who wrote over a page opened long ago: the words they had before them are the ones remembered', () => start(async (w) => {
  w.becomes('index.html', 'Fresh bread', 'Rye today');   // published after Sam opened the page, before Sam sent
  const r = await send(w, [{ key: 'hero.title', html: 'Warm bread', was: 'Fresh bread' }]);
  const d = await w.decide(r.json.suggestion.id, { approve: true, seen: null });
  assert.equal(d.status, 409);
  assert.deepEqual(d.json.changed[0], { key: 'hero.title', was: 'Fresh bread', now: 'Rye today', suggested: 'Warm bread' });
}, SAM));

test('when GitHub cannot be read the suggestion is taken all the same', () => start(async (w) => {
  w.down = true;
  const r = await send(w, [{ key: 'hero.title', html: 'Warm bread', was: 'Fresh bread' }, { key: 'foot', html: 'Open' }]);
  assert.equal(r.status, 200);
  assert.deepEqual(w.stored()[0].v.edits, [{ key: 'hero.title', html: 'Warm bread', was: 'Fresh bread' }, { key: 'foot', html: 'Open' }]);
}, SAM));

test('very long words are remembered by their fingerprint', async () => {
  const long = 'bread '.repeat(5000);
  await start(async (w) => {
    w.becomes('index.html', 'Fresh bread', long);
    const r = await send(w, [{ key: 'hero.title', html: 'Warm bread' }]);
    const [e] = w.stored()[0].v.edits;
    assert.equal('was' in e, false);
    assert.ok(e.wasRev);
    w.becomes('index.html', long, `${long} rolls`);
    const d = await w.decide(r.json.suggestion.id, { approve: true, seen: null });
    assert.equal(d.status, 409);
    assert.equal('was' in d.json.changed[0], false);
  }, SAM);
});

// ─── the review dialog ───────────────────────────────────────────────────────

test('the review dialog shows the three words side by side', () => {
  const opts = { name: (k) => k.toUpperCase(), textOf: (h) => String(h).replace(/<[^>]*>/g, '') };
  assert.deepEqual(CLASH_COLUMNS, ['Section', 'When suggested', 'Now', 'Suggested']);
  assert.deepEqual(clashRows([{ key: 'a', was: '<b>One</b>', now: 'Two', suggested: 'Three' }], opts), [['A', 'One', 'Two', 'Three']]);
  assert.deepEqual(clashRows([{ key: 'a', attr: 'href', was: '/a', now: '', suggested: '/c' }], opts), [['A (href)', '/a', '(nothing)', '/c']]);
  assert.deepEqual(clashRows([{ key: 'a', now: null, suggested: 'c' }], opts), [['A', '(too long to show here)', '(no longer on the page)', 'c']]);
  assert.deepEqual(clashRows([{ key: 'a', was: 'One', now: '<b>One</b>', suggested: '<i>One</i>' }], opts), [['A', 'One', '<b>One</b>', '<i>One</i>']], 'a difference that is only in the formatting is shown as it is written');
  assert.deepEqual(clashRows(null, opts), []);
});

test('the editor asks, shows the three, and sends back what the owner was shown', () => {
  const suggest = readFileSync(new URL('../src/editor/suggest.js', import.meta.url), 'utf8');
  assert.match(suggest, /if \(e2\.status === 409 && e2\.data\?\.code === 'changed'\) \{\n\s+showClash\(e2\.data\);/);
  assert.match(suggest, /\.\.\.\(approve && \{ seen \}\)/, 'every approval says what was seen, also when it is nothing: that is how the service knows an editor that can ask');
  assert.match(suggest, /seen = data\.seen \|\| null;/);
  assert.match(suggest, /approveBtn\.textContent = CLASH_USE;/);
  assert.match(suggest, /wordsUnder\(state\.page\.text, edits\)/);
  assert.match(suggest, /`Suggested by \$\{sug\.by \|\| 'someone'\}`/);
  assert.equal(CLASH_USE, 'Use the suggestion');
  assert.doesNotMatch(CLASH_LINE, /[—–]/);
  const clash = suggest.slice(suggest.indexOf('const showClash'), suggest.indexOf('let loaded = false;'));
  assert.ok(clash.length > 0);
  assert.doesNotMatch(clash, /innerHTML/, 'other people’s words never go in as markup');
  // Nobody reads the note on an assistant’s suggestion, so the question does not say so.
  const d = ownDialogCopy('decline', { assistant: true });
  assert.doesNotMatch(`${d.body} ${d.input.label}`, /person|them/);
  assert.match(ownDialogCopy('decline').body, /The person who suggested it sees/);
});

test('a script that has just published and edits on is not told that somebody else was there, when GitHub still answers with the older file', () => start(async (w) => {
  const f = await w.fields(old), before = w.pages.get('index.html');
  const one = await w.edit(old, { path: '/', edits: [{ key: 'hero.title', html: 'Warm bread', rev: f['hero.title'].rev }] });
  w.behind = { path: 'index.html', text: before, times: 1 };
  const two = await w.edit(old, { path: '/', edits: [{ key: 'hero.title', html: 'Hot bread', rev: one.json.revs['hero.title'] }] });
  assert.equal(two.status, 200, JSON.stringify(two.json));
  assert.match(w.pages.get('index.html'), />Hot bread</);
}));
