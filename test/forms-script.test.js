/**
 * Kiln's form script (src/features.js) on a visitor's page, run here against
 * a stand-in page with a clock the test moves: a check frame that cannot
 * answer is found out in a moment and the form goes the plain way (review
 * finding 4), and every press of Send carries a name of its own, the same in
 * the plain post that follows a lost answer (finding 8).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const SOURCE = readFileSync(new URL('../src/features.js', import.meta.url), 'utf8');
const SITE = 'https://club.example', FORMS = 'https://forms.example', ID = 'clubformclubform0001';
const settle = () => new Promise(r => setImmediate(r));

function page({ fetchAnswer, editing = false, look = null } = {}) {
  let clock = 0;
  const timers = [], hearers = [], frames = [], posts = [];
  const el = (tag) => {
    const n = { tagName: String(tag).toUpperCase(), style: {}, attrs: {}, on: {}, children: [], gone: false,
      setAttribute(k, v) { n.attrs[k] = String(v); }, getAttribute: (k) => (k in n.attrs ? n.attrs[k] : null), removeAttribute(k) { delete n.attrs[k]; },
      addEventListener(type, fn) { (n.on[type] = n.on[type] || []).push(fn); }, appendChild(c) { n.children.push(c); return c; }, remove() { n.gone = true; },
      querySelector: () => null, querySelectorAll: () => [], contentWindow: {}, replaceWith(other) { n.gone = true; n.became = other; }, focus() {} };
    return n;
  };
  const form = el('form');
  form.attrs = { 'data-kiln-form': ID, action: `${FORMS}/f/${ID}` };
  form.values = [['name', 'Grace'], ['email', 'grace@visitor.example']];
  form.plain = [];   // each plain submit: the hidden inputs the form held then
  form.querySelector = (sel) => (sel === 'input[name="_kiln_send"]' ? form.children.find(c => c.name === '_kiln_send') || null : null);
  const fire = (type, e = {}) => (form.on[type] || []).forEach(fn => fn({ defaultPrevented: false, preventDefault() {}, ...e }));
  class FormData {
    constructor(f) { this.map = new Map([...f.values, ...f.children.filter(c => c.name).map(c => [c.name, c.value])]); }
    set(k, v) { this.map.set(k, v); }
  }
  function HTMLFormElement() {}
  HTMLFormElement.prototype.submit = function submit() { this.plain.push(Object.fromEntries(this.children.filter(c => c.name).map(c => [c.name, c.value]))); };
  const document = { readyState: 'complete', head: el('head'), body: el('body'), addEventListener() {}, getElementById: () => null, querySelector: () => null,
    querySelectorAll: (sel) => (sel === 'form.kiln-form[data-kiln-form]' ? [form] : []),
    createTextNode: (text) => ({ text }),
    createElement: (tag) => { const n = el(tag); if (tag === 'iframe') frames.push(n); return n; } };
  const window = {
    document, location: { origin: SITE, pathname: '/contact', href: `${SITE}/contact`, assign() {} }, URL, Date: { now: () => clock }, Intl, Math, Array, Uint8Array, Promise, String, Object, JSON, console,
    encodeURIComponent, crypto: webcrypto, FormData, HTMLFormElement, postMessage() {},
    setTimeout: (fn, ms) => { timers.push({ at: clock + ms, fn }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].off = true; },
    addEventListener: (type, fn) => { if (type === 'message') hearers.push(fn); },
    removeEventListener: (type, fn) => { const i = hearers.indexOf(fn); if (i !== -1) hearers.splice(i, 1); },
    fetch: async (url, init) => { posts.push({ url, body: Object.fromEntries(init.body.map) }); return fetchAnswer(); },
  };
  window.window = window;
  // A page whose styles can be read (`look.fields`: the form's fields, each with the style the browser worked out), with the site's own sheet in its head.
  if (look) {
    document.head.children.push({ id: 'site-css' });
    document.head.insertBefore = (n) => { document.head.children.unshift(n); return n; };
    window.getComputedStyle = (n) => n.cs;
    form.querySelectorAll = (sel) => (sel.startsWith('input:not(') ? look.fields : []);
  }
  // An editing session, as the editor leaves it in the browser (src/features.js editingSession).
  if (editing) Object.assign(window, { localStorage: { getItem: (k) => (k === 'kiln_admin' ? '{"v":1}' : null) }, sessionStorage: { getItem: () => null } });
  vm.runInNewContext(SOURCE, window);
  return {
    form, frames, posts, head: document.head,
    focus: () => fire('focusin'),
    press: async () => { fire('submit'); await settle(); },
    /** The clock moves on, and every wait that has run out by then ends. */
    async wait(ms) { clock += ms; for (const t of timers) if (!t.off && !t.ran && t.at <= clock) { t.ran = true; t.fn(); } await settle(); },
    /** The newest frame says something to the page. */
    async says(data, from = FORMS) { const f = frames[frames.length - 1]; [...hearers].forEach(fn => fn({ origin: from, source: f.contentWindow, data: { kiln: 'form-check', form: ID, ...data } })); await settle(); },
    loaded: () => { const f = frames[frames.length - 1]; (f.on.load || []).forEach(fn => fn()); },
  };
}
const sentOk = () => ({ ok: true, json: async () => ({ ok: true, message: 'Thank you.' }) });

test('finding 4: a frame that loads and says nothing is given up in a moment, and Send goes the plain way at once', async () => {
  const p = page({ fetchAnswer: sentOk });
  p.focus();
  assert.equal(p.frames.length, 1);
  assert.equal(p.frames[0].src, `${FORMS}/f/${ID}/check?o=${encodeURIComponent(SITE)}`);
  p.loaded();              // a page nobody may frame, or a blocker's empty one: it loads, and has nothing to say
  await p.wait(400);
  assert.equal(p.frames[0].gone, true, 'the frame is taken away');
  await p.press();
  assert.equal(p.form.plain.length, 1, 'sent the plain way with no wait at all');
  assert.equal(p.posts.length, 0);
  // The page remembers: the next press makes no second frame and waits for nothing.
  p.focus();
  await p.press();
  assert.equal(p.frames.length, 1);
  assert.equal(p.form.plain.length, 2);
});

test('finding 4: a frame that never arrives costs 5 seconds, not 20, and a check that failed is not started again at Send', async () => {
  const p = page({ fetchAnswer: sentOk });
  await p.press();          // Send with no check started before it
  assert.equal(p.frames.length, 1);
  await p.wait(4900);
  assert.equal(p.form.plain.length, 0, 'still waiting');
  await p.wait(100);
  assert.equal(p.form.plain.length, 1, 'the plain way after 5 seconds');
  assert.equal(p.frames.length, 1, 'no second frame, no second wait');
});

test('finding 4: a frame that opened says so, has 12 seconds for its token, and its own no ends the wait at once', async () => {
  const slow = page({ fetchAnswer: sentOk });
  slow.focus();
  await slow.says({ ready: true });
  slow.loaded();
  await slow.wait(5000);
  await slow.press();
  assert.equal(slow.form.plain.length, 0, 'a frame that said it is there is not given up at 5 seconds');
  await slow.wait(7000);
  assert.equal(slow.form.plain.length, 1, 'no token in 12 seconds: the plain way');
  const no = page({ fetchAnswer: sentOk });
  no.focus();
  await no.says({ ready: true });
  await no.says({ error: 'check' });   // Turnstile failed, or wants a press nobody can give a hidden frame
  await no.press();
  assert.equal(no.form.plain.length, 1);
  // Words from anywhere else are not the frame's.
  const other = page({ fetchAnswer: sentOk });
  other.focus();
  await other.says({ token: 'stolen' }, 'https://evil.example');
  await other.says({ ready: true });
  await other.says({ token: 'tok' });
  await other.press();
  assert.equal(other.posts[0].body['cf-turnstile-response'], 'tok');
});

test('finding 8: every press has a name of its own, and the plain post after a lost answer carries the same one', async () => {
  const ok = page({ fetchAnswer: sentOk });
  ok.focus();
  await ok.says({ ready: true });
  await ok.says({ token: 'tok' });
  await ok.press();
  assert.equal(ok.posts.length, 1);
  assert.equal(ok.posts[0].url, `${FORMS}/f/${ID}`);
  assert.match(ok.posts[0].body._kiln_send, /^[a-f0-9]{32}$/);
  assert.equal(ok.posts[0].body._kiln_page, `${SITE}/contact`);
  assert.equal(ok.form.plain.length, 0);
  assert.equal(ok.form.became?.attrs.role, 'status', 'the thank-you message takes the form’s place');
  // The service kept the entry, and its answer never arrived.
  const lost = page({ fetchAnswer: async () => { throw new TypeError('network'); } });
  lost.focus();
  await lost.says({ ready: true });
  await lost.says({ token: 'tok' });
  await lost.press();
  assert.equal(lost.posts.length, 1);
  assert.deepEqual(lost.form.plain, [{ _kiln_send: lost.posts[0].body._kiln_send }], 'the same name goes with the plain post');
  // An answer that cannot be read is the same case.
  const unread = page({ fetchAnswer: async () => ({ ok: true, json: async () => { throw new SyntaxError('not JSON'); } }) });
  unread.focus();
  await unread.says({ ready: true });
  await unread.says({ token: 'tok' });
  await unread.press();
  assert.deepEqual(unread.form.plain, [{ _kiln_send: unread.posts[0].body._kiln_send }]);
  // Two presses, two names.
  const a = page({ fetchAnswer: sentOk }), b = page({ fetchAnswer: sentOk });
  for (const p of [a, b]) { p.focus(); await p.says({ ready: true }); await p.says({ token: 'tok' }); await p.press(); }
  assert.notEqual(a.posts[0].body._kiln_send, b.posts[0].body._kiln_send);
});

test('while the owner is editing, coming into a form does not load the check frame; a visitor’s first touch still does', async () => {
  const editing = page({ fetchAnswer: sentOk, editing: true });
  editing.focus();
  assert.equal(editing.frames.length, 0);
  const visitor = page({ fetchAnswer: sentOk });
  visitor.focus();
  assert.equal(visitor.frames.length, 1);
});

test('a Kiln form gets a plain look under the site’s own styles; a field the site’s stylesheet strips bare gets its box back, and only such a field', () => {
  const none = { borderTopStyle: 'none', borderRightStyle: 'none', borderBottomStyle: 'none', borderLeftStyle: 'none', borderTopWidth: '0px', borderRightWidth: '0px', borderBottomWidth: '0px', borderLeftWidth: '0px', boxShadow: 'none', backgroundImage: 'none' };
  const body = { cs: { ...none, backgroundColor: 'rgb(255, 255, 255)' }, parentElement: null };
  const wrap = { cs: { ...none, backgroundColor: 'rgba(0, 0, 0, 0)' }, parentElement: body };
  const field = (id, cs = {}, more = {}) => ({ tagName: 'INPUT', id, name: id, cs: { ...none, backgroundColor: 'rgb(255, 255, 255)', ...cs }, parentElement: wrap, ...more });
  const fields = [
    field('kf-clubfo-name'),                                                             // stripped bare: white on white, no edge
    field('kf-clubfo-email', { borderBottomStyle: 'solid', borderBottomWidth: '1px' }),   // the site's own line under it
    field('kf-clubfo-phone', { backgroundColor: 'rgb(240, 240, 240)' }),                 // the site's own fill
    field('kf-clubfo-date', { boxShadow: 'rgb(0, 0, 0) 0px 0px 0px 1px' }),              // the site's own shadow
    field('kf-clubfo-message', { backgroundColor: 'rgba(0, 0, 0, 0)' }),                 // bare and see-through
    field('kf-clubfo-topic', { outlineStyle: 'solid', outlineWidth: '2px' }),            // the site's own outline is its edge (second review)
    field('kf-clubfo-city', { outlineStyle: 'auto', outlineWidth: '1px' }),              // the ring a browser draws round the field in use is not
    field('kf-clubfo-hp', {}, { name: '_kiln_hp' }),                                     // the field no person sees is left alone
    { tagName: 'BUTTON', id: '', name: '', cs: { ...none, backgroundColor: 'rgba(0, 0, 0, 0)' }, parentElement: wrap },
  ];
  const p = page({ fetchAnswer: sentOk, look: { fields } });
  const sheets = p.head.children.filter(n => n.id === 'site-css' || String(n.id).startsWith('kiln-form'));
  assert.deepEqual(sheets.map(n => n.id), ['kiln-form-css', 'site-css', 'kiln-form-bare-css'], 'the look before the site’s own sheet, the boxes given back after it');
  const look = sheets[0].textContent.split('\n');
  assert.deepEqual([look[0], look.at(-1)], ['@layer kiln-form{', '}'], 'the look is in a layer of its own, the first one the page names: a rule of the site’s wins, in a layer or in none');
  assert.ok(look.length > 3 && look.slice(1, -1).every(r => r.startsWith(':where(form.kiln-form) :where(')), 'every rule of the look counts for nothing');
  assert.deepEqual(sheets[2].textContent.split('\n').map(r => r.split('{')[0]), ['#kf-clubfo-name', '#kf-clubfo-message', '#kf-clubfo-city', `form.kiln-form[data-kiln-form="${ID}"] button`]);
  assert.match(sheets[2].textContent, /border:1px solid rgba\(127,127,127,\.65\);border-radius:6px;min-height:44px/);
  // Where the styles cannot be read, the form has its look and nothing else is done.
  const plain = page({ fetchAnswer: sentOk });
  assert.deepEqual(plain.head.children.filter(n => String(n.id).startsWith('kiln-form')).map(n => n.id), ['kiln-form-css']);
});
