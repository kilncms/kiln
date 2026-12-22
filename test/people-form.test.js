/**
 * People & access: what the owner is told once somebody was added, and the
 * form made ready for the next person (src/editor/people-form.js). The add
 * button's own handler is run, over a small stand-in for the form.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seatOf, signInAddress, addedWords, clearPerson } from '../src/editor/people-form.js';
import { missingPerson, PEOPLE_WORDS } from '../src/editor/first-edits.js';

const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');

function form(values) {
  const box = (value, checked, def) => ({ value, checked, defaultChecked: def });
  const feats = [box('history', false, true), box('draft', true, true), box('menu', true, false), box('theme', true, false)];
  const pages = [box('about.html', true, false), box('visit.html', false, false)];
  const els = {
    '#kiln-p-pages': { querySelectorAll: () => pages }, '#kiln-p-keylist': { style: { display: '' } }, '#kiln-p-keypick': { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
    '#kiln-p-days': { value: '30', defaultValue: '90', disabled: true }, 'input[name="kiln-p-role"]:checked': { value: 'editor' },
    '#kiln-p-suggest': { checked: true }, '#kiln-p-never': { checked: true }, '#kiln-gstatus': {}, '#kiln-p-said': {}, '#kiln-p-add': {},
  };
  for (const [k, v] of Object.entries(values)) els['#kiln-p-' + k] = { value: v, focus() {} };
  const adr = { focus() {}, select() { this.selected = true; } }, copy = { textContent: 'Copy' };
  els['#kiln-p-added'] = { hidden: true, scrollIntoView() {}, set innerHTML(h) { this.html = h; adr.value = /value="([^"]*)"/.exec(h)[1]; }, querySelector: (q) => (q === 'input' ? adr : copy) };
  return { els, feats, pages, copy, adr, dataset: { mode: 'review' }, querySelector: (q) => els[q], querySelectorAll: (q) => (q === '.kiln-p-feat:checked' ? feats.filter(f => f.checked) : feats) };
}

async function add(values, { answer = { ok: true }, clipboard = [] } = {}) {
  const src = main.slice(main.indexOf("  m.querySelector('#kiln-p-add').onclick = async () => {"), main.indexOf('// ─── History (per-page restore points)')).replace(/\}\s*$/, '');
  const m = form(values), sent = [];
  const args = { m, cfg: { repo: 'acme/site' }, missingPerson, ask: async (path, o) => { sent.push(o.body); return answer; }, clearPerson, seatOf, addedWords, signInAddress, escapeHtml: String,
    location: { origin: 'https://hill.example' }, navigator: { clipboard: { writeText: async (t) => { if (!clipboard) throw new Error('no'); clipboard.push(t); } } }, refreshPeople() { m.refreshed = true; } };
  new Function(...Object.keys(args), src)(...Object.values(args));
  await m.els['#kiln-p-add'].onclick();
  return { m, sent };
}

test('people: once somebody was added the owner has the address to send them, and a Copy button', async () => {
  const clipboard = [];
  const { m, sent } = await add({ email: 'rosa@example.com', name: 'Rosa', paths: 'about.html', keys: '' }, { clipboard });
  assert.deepEqual([sent[0].email, sent[0].features], ['rosa@example.com', ['draft', 'menu', 'theme']]);
  const box = m.els['#kiln-p-added'];
  assert.equal(box.hidden, false);
  assert.match(box.html, /Rosa was added\. We do not email people you add, so send them this address\. They sign in there as rosa@example\.com\./);
  await m.copy.onclick();
  assert.deepEqual(clipboard, ['https://hill.example/kiln']);
  assert.equal(m.copy.textContent, 'Copied');
});

test('people: nothing one person was given is carried over to the next', async () => {
  const { m } = await add({ email: 'rosa@example.com', name: 'Rosa', paths: 'about.html', keys: 'hero_' });
  assert.deepEqual(m.feats.map(f => f.checked), [true, true, false, false], 'the tools the form begins with');
  assert.deepEqual(m.pages.map(p => p.checked), [false, false], 'no page is ticked beside an empty box');
  assert.deepEqual(['email', 'name', 'paths', 'keys'].map(k => m.els['#kiln-p-' + k].value), ['', '', '', '']);
  assert.deepEqual([m.els['#kiln-p-suggest'].checked, m.els['#kiln-p-never'].checked, m.els['#kiln-p-days'].value, m.els['#kiln-p-days'].disabled], [false, false, '90', false]);
  assert.equal('mode' in m.dataset, false);
  assert.equal(m.els['#kiln-p-keylist'].style.display, 'none');
});

test('people: one who was not added leaves the form as it was, with nothing to send', async () => {
  const { m } = await add({ email: 'rosa@example.com', name: 'Rosa', paths: '', keys: '' }, { answer: {} });
  assert.equal(m.els['#kiln-p-added'].hidden, true);
  assert.equal(m.els['#kiln-p-email'].value, 'rosa@example.com');
});

test('people: the sign-in address is the one the site has, and nothing asks for a Google address', () => {
  assert.equal(signInAddress('https://hill.example'), 'https://hill.example/kiln');
  assert.equal(signInAddress('https://pat.github.io', '/shop/kiln'), 'https://pat.github.io/shop/kiln');
  assert.equal(addedWords({ name: '', email: 'a@b.co' }).startsWith('a@b.co was added.'), true);
  const panel = main.slice(main.indexOf('async function invitePanel()'), main.indexOf('// ─── History (per-page restore points)'));
  assert.match(panel, /<label>Email <input type="email" id="kiln-p-email"/);
  assert.doesNotMatch(panel, /Google email|with their Google account\.<|\(blocks\)/);
  // a link by email is named only where the service says it sends them
  assert.match(PEOPLE_WORDS.signInMail, /or with a link we send to the address you add/);
  assert.doesNotMatch(PEOPLE_WORDS.signIn, /link/);
  assert.match(panel, /\(await workerHealth\(\)\)\?\.emailSignIn \? PEOPLE_WORDS\.signInMail : PEOPLE_WORDS\.signIn/);
});

test('a tool ticked after "Reviewer preset" makes an editor again; the preset alone makes a comment-only seat', () => {
  assert.deepEqual(seatOf({ preset: 'review', features: ['comments'] }), { mode: 'review' });
  assert.deepEqual(seatOf({ preset: 'review', features: ['comments', 'blocks'] }), {}, 'the form shows two tools, so the person gets two');
  assert.deepEqual(seatOf({ preset: 'review', features: [] }), { mode: 'review' }, 'never more than the form shows');
  assert.deepEqual(seatOf({ features: ['comments'] }), {});
  assert.deepEqual(seatOf({ suggest: true, preset: 'review', features: ['comments'] }), { mode: 'suggest' });
});
