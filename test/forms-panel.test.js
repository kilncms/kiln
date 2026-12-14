/**
 * The editor's "Add a form" (src/editor/forms-panel.js): the three starting
 * points, field names made from labels, what is sent to /editor/forms, the
 * page's HTML the same as the dashboard's (worker/forms.js formHtml), a
 * changed form replacing only its own <form> in the page's file
 * (engine.js replaceKilnForm), the visitor's script loaded for a page with a
 * Kiln form, and the form script taking a token only from its own frame.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FORM_TEMPLATES, fromTemplate, fieldNames, formForService, formProblem, formHtml, formSection } from '../src/editor/forms-panel.js';
import { formHtml as serviceHtml, cleanForm } from '../worker/forms.js';
import { replaceKilnForm } from '../src/engine.js';

const ID = 'abcdefghij0123456789', ACTION = `https://forms.example/f/${ID}`;

test('the three starting points: Contact, Sign-up and Booking request, each a form the service takes', () => {
  assert.deepEqual(Object.values(FORM_TEMPLATES).map(t => [t.title, t.fields.map(f => `${f.label}:${f.type}`).join(', ')]), [
    ['Contact', 'Name:text, Email:email, Phone:tel, Message:textarea'],
    ['Sign-up', 'Name:text, Email:email, Send me news:checkbox'],
    ['Booking request', 'Name:text, Email:email, Phone:tel, Preferred date:date, Message:textarea'],
  ]);
  for (const k of Object.keys(FORM_TEMPLATES)) {
    const sent = formForService(fromTemplate(k));
    assert.equal(cleanForm(sent, 'https://club.example').ok, true, k);
  }
  const a = fromTemplate('contact');
  a.fields[0].label = 'Changed';
  assert.equal(FORM_TEMPLATES.contact.fields[0].label, 'Name', 'editing a copy leaves the template as it was');
});

test('field names: made from labels, each its own, never a name Kiln keeps for itself; a field that has one keeps it', () => {
  assert.deepEqual(fieldNames([{ label: 'Your name' }, { label: 'Your name' }, { label: 'Café & Bar!' }, { label: '' }, { label: '_kiln hp' }, { name: 'msg', label: 'Message' }]).map(f => f.name),
    ['your_name', 'your_name_2', 'cafe_bar', 'field', 'kiln_hp', 'msg']);
  assert.deepEqual(fieldNames([{ name: '_kiln_hp', label: 'X' }, { name: 'a b', label: 'A b' }]).map(f => f.name), ['x', 'a_b']);
});

test('what is sent: dropdown choices one on each line, labels trimmed, an id only when a form is changed; what is missing is said first', () => {
  const m = { name: '  ', thanks: ' Thanks! ', fields: [{ label: ' Topic ', type: 'select', options: 'Booking\n\n Other \n', required: true }, { label: 'When', type: 'date' }] };
  assert.deepEqual(formForService(m), { name: 'Form', thanks: 'Thanks!', fields: [
    { name: 'topic', label: 'Topic', type: 'select', required: true, options: ['Booking', 'Other'] }, { name: 'when', label: 'When', type: 'date', required: false }] });
  assert.equal(formForService({ ...m, id: ID }).id, ID);
  assert.equal(formProblem(m), '');
  assert.equal(formProblem({ fields: [] }), 'A form needs at least one field.');
  assert.equal(formProblem({ fields: [{ label: ' ', type: 'text' }] }), 'Every field needs a label.');
  assert.equal(formProblem({ fields: [{ label: 'Topic', type: 'select', options: '\n ' }] }), '“Topic” needs its choices, one on each line.');
});

test('the page’s HTML is the dashboard’s, with the owner’s button text', () => {
  for (const k of Object.keys(FORM_TEMPLATES)) {
    const t = fromTemplate(k), form = { id: ID, fields: formForService(t).fields, button: t.button };
    assert.equal(formHtml(form, ACTION), serviceHtml(form, ACTION), k);
  }
  const dd = { id: ID, fields: [{ name: 'topic', label: 'A "quoted" <topic>', type: 'select', options: ['<b>', 'Other'], required: true }], button: '<Go>' };
  assert.equal(formHtml(dd, ACTION), serviceHtml(dd, ACTION));
  const html = formSection(formHtml(dd, ACTION));
  assert.match(html, /^\n<section class="kiln-added kiln-form-section"[^>]*><div[^>]*>\n<form action="https:\/\/forms\.example\/f\/abcdefghij0123456789" method="post" class="kiln-form" data-kiln-form="abcdefghij0123456789">/);
  assert.match(html, /name="_kiln_hp"/);
});

test('a changed form replaces its own <form> in the page’s file and nothing else', () => {
  const other = '<form action="https://forms.example/f/zzzzzzzzzzzzzzzzzzzz" class="kiln-form" data-kiln-form="zzzzzzzzzzzzzzzzzzzz"><input name="a"></form>';
  const page = `<!doctype html><html><body><main><h1>Hi</h1>\n<section><form action="${ACTION}" class="kiln-form" data-kiln-form="${ID}"><p><input name="old"></p><p><button>Send</button></p></form></section>\n${other}</main></body></html>`;
  const out = replaceKilnForm(page, ID, '<form data-kiln-form="new">NEW</form>');
  assert.equal(out, page.replace(/<form action="https:\/\/forms\.example\/f\/abcdefghij0123456789"[\s\S]*?<\/form>/, '<form data-kiln-form="new">NEW</form>'));
  assert.ok(out.includes(other), 'the other form is untouched');
  assert.equal(replaceKilnForm(page, 'nosuchformnosuchform', 'x'), null);
});

test('the visitor’s side: a page with a Kiln form loads the form script, which takes a token only from its own frame and sends as JSON', () => {
  const shim = readFileSync(new URL('../src/kiln.js', import.meta.url), 'utf8');
  assert.match(shim, /form\.kiln-form\[data-kiln-form\]'\)\) return;/);
  const feats = readFileSync(new URL('../src/features.js', import.meta.url), 'utf8');
  assert.match(feats, /'\/check\?o=' \+ encodeURIComponent\(location\.origin\)/);
  assert.match(feats, /if \(e\.origin !== svc\.origin \|\| e\.source !== f\.contentWindow\) return;/);
  assert.match(feats, /headers: \{ Accept: 'application\/json' \}/);
  assert.match(feats, /btn\.textContent = t/);
  assert.match(feats, /label\('Sending…', true\)/);
  assert.match(feats, /HTMLFormElement\.prototype\.submit\.call\(form\)/, 'on any failure the plain post goes');
  assert.doesNotMatch(feats, /postMessage\([^)]*['"]\*['"]/);
  assert.match(feats, /if \(\/\^https:\\\/\\\/\/\.test\(away\)\) \{ location\.assign\(away\); return; \}/, "the owner's own thank-you page: the script goes there");
  const built = readFileSync(new URL('../dist/kiln-features.js', import.meta.url), 'utf8');
  assert.match(built, /\/check\?o=/, 'dist holds the form script');
  assert.match(built, /location\.assign\(/, 'dist holds the thank-you page step');
});

// The editor's own side of the forms review (main.js runs only in a browser; scripts/ui-check.mjs tries it there).
const MAIN = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
const PALETTE = readFileSync(new URL('../src/editor/palette.js', import.meta.url), 'utf8');
const fn = (name) => { const a = MAIN.indexOf(`function ${name}(`); assert.notEqual(a, -1, name); return MAIN.slice(a, MAIN.indexOf('\n}\n', a)); };

test('finding 3: with forms off the editor asks nothing about forms, waits on nothing and reads as it always did', () => {
  // The switch reaches the editor in the service's /auth/session answer, and nowhere else.
  assert.match(MAIN, /state\.formsOn = !!stored\?\.session && user\.forms === true;/);
  assert.equal(MAIN.match(/state\.formsOn = /g).length, 1);
  // Add a section opens at once: it asks nothing and waits on nothing.
  const add = fn('addSectionFlow');
  assert.doesNotMatch(add, /editorForms|ask\(|await |\.then\(/);
  assert.match(add, /\$\{state\.formsOn && mode === 'admin' && !cfg\.sandbox \? `<label class="kiln-role"><input type="radio" name="kiln-add-kind" value="form">/);
  // The site's forms are asked for only where forms are on.
  assert.match(fn('editorForms'), /if \(!state\.formsOn \|\| [^)]*\) return null;/);
  // Every request about forms (the list, the check, the save at Publish) has a time limit.
  const asks = MAIN.match(/ask\('\/editor\/forms'[^;]*;/g);
  assert.equal(asks.length, 3);
  for (const a of asks) assert.ok(MAIN.slice(0, MAIN.indexOf(a)).endsWith('within('), a);
  // The words, where forms are off, are the words from before forms.
  assert.ok(MAIN.includes("＋ ${state.formsOn ? 'Add a section' : 'Add a gallery or events'}</button>"));
  assert.ok(MAIN.includes("title=\"${state.formsOn ? 'Add a section: a gallery, an events list or a form' : 'Add a gallery or events section'}\""));
  assert.ok(PALETTE.includes("{ id: 'kiln-addsection', label: 'Add a gallery or events', withForms: 'Add a section: a gallery, events or a form' }"));
  assert.match(PALETTE, /a\.withForms && deps\.formsOn && deps\.formsOn\(\) \? a\.withForms : a\.label/);
  assert.match(MAIN, /initPalette\(\{ state, cfg, mode, formsOn: \(\) => state\.formsOn,/);
});

test('finding 9: where forms are off a form on the page is left alone; a removed form is called that', () => {
  const handlers = MAIN.slice(MAIN.indexOf('// While the owner edits, a Kiln form on the page opens its panel when pressed'), MAIN.indexOf("/** Whether the site's own stylesheet"));
  assert.equal(handlers.match(/\|\| !state\.formsOn \|\|/g).length, 2, 'the press and the send, both');
  assert.match(fn('formPanel'), /it was removed in the dashboard, or it was made for another site/);
  assert.doesNotMatch(MAIN, /This form belongs to another site/);
  assert.match(fn('openFormPanel'), /if \(!got\) \{ setStatus\('Kiln could not read this site’s forms just now\./);
});

test('finding 2: the editor has a form checked when it is added or changed, keeps it at Publish, and never writes one that is not kept', () => {
  const panel = fn('formPanel');
  assert.equal(panel.match(/ask\(/g).length, 1);
  assert.match(panel, /body: \{ form: body, check: true \}/);
  const settle = fn('settleForms');
  assert.match(settle, /body: \{ form: op\.form \}/);
  assert.match(settle, /delete op\.form;/);
  assert.match(settle, /setStatus\(`Not published: Kiln could not save the form\. [^`]*`, 'error'\);\s*return false;/);
  // Publish keeps the forms first and stops when one could not be kept; a form still waiting is never written to the page.
  assert.match(MAIN, /if \(state\.pendingStructural\.some\(o => o\.form\)\) \{\s*setStatus\('Publishing: saving the form…', 'saving'\);\s*if \(!\(await settleForms\(\)\)\) return;\s*\}\s*setStatus\(ownerWords\('Publishing: saving to GitHub…'/);
  assert.match(fn('applyStructural'), /if \(s\.form\) continue;/);
  // A change to a form can be undone.
  assert.match(fn('replaceFormOnPage'), /pushUndoEntry\(\{ steps: \[\{ formSwap: \{ was: el, now, op, prev \} \}\] \}\);/);
  assert.match(fn('applyUndoStep'), /if \(s\.formSwap\) \{/);
});
