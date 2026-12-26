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
import { replaceKilnForm, removeKilnForm as removeForm, kilnFormNeverClosed } from '../src/engine.js';
import { page as dom } from './tiny-dom.js';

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
  assert.match(shim, /if \(document\.querySelector\('[^']*form\.kiln-form\[data-kiln-form\]'\)\) add\('kiln-features\.js'\);/);   // run for real in loader-features.test.js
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
  assert.equal(asks.length, 2, 'the list, and the one door every other request goes through (formsPost)');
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
  assert.match(fn('openFormPanel'), /if \(!got\) \{ setStatus\('We could not read this site’s forms just now\./);
});

test('finding 2: the editor has a form checked when it is added or changed, keeps it at Publish, and never writes one that is not kept', () => {
  const panel = fn('formPanel');
  assert.equal(panel.match(/formsPost\(/g).length, 1);
  assert.doesNotMatch(panel, /\bask\(/);
  assert.match(panel, /formsPost\(\{ form: body, check: true, /);
  const settle = fn('settleForms');
  assert.match(settle, /formsPost\(\{ form: asked, /);
  assert.match(settle, /delete op\.form;/);
  assert.match(settle, /setStatus\(`Not published: we could not save the form\. [^`]*`, 'error'\);\s*return false;/);
  // Publish keeps the forms first and stops when one could not be kept; a form still waiting is never written to the page.
  assert.match(MAIN, /let formsKept = \[\];\s*if \(state\.pendingStructural\.some\(o => o\.form\)\) \{\s*setStatus\('Publishing: saving the form…', 'saving'\);\s*formsKept = await settleForms\(\);\s*if \(!formsKept\) return;\s*\}\s*setStatus\(ownerWords\('Publishing: saving to GitHub…'/);
  assert.match(fn('applyStructural'), /if \(s\.form\) continue;/);
  // A change to a form can be undone.
  assert.match(fn('replaceFormOnPage'), /pushUndoEntry\(\{ steps: \[\{ formSwap: \{ was: el, now, op, prev \} \}\] \}\);/);
  assert.match(fn('applyUndoStep'), /if \(s\.formSwap\) \{/);
});

test('the mark of a field list is the same in the editor and in the service, and the page’s form carries it', async () => {
  const panel = await import('../src/editor/forms-panel.js'), service = await import('../worker/forms.js');
  for (const k of Object.keys(FORM_TEMPLATES)) {
    const fields = formForService(fromTemplate(k)).fields;
    assert.match(panel.fieldsStamp(fields), /^[a-f0-9]{8}$/);
    assert.equal(panel.fieldsStamp(fields), service.fieldsStamp(fields), k);
    assert.ok(panel.formHtml({ id: 'abcdefghij0123456789', fields }, 'https://forms.example/f/abcdefghij0123456789').includes(`<input type="hidden" name="_kiln_v" value="${service.fieldsStamp(fields)}">`), k);
  }
});

test('a form can be removed in its panel: off the page at Publish, the service told only once that page is published, and Undo brings it back', async () => {
  const { removeKilnForm } = await import('../src/engine.js');
  const panel = await import('../src/editor/forms-panel.js');
  const id = 'abcdefghij0123456789';
  const form = panel.formHtml({ id, fields: formForService(fromTemplate('contact')).fields, button: 'Send' }, `https://forms.example/f/${id}`);
  const page = `<main><h1>Hi</h1>${panel.formSection(form)}<p>After</p></main>`;
  assert.equal(removeKilnForm(page, id), '<main><h1>Hi</h1>\n\n<p>After</p></main>', 'the section “Add a form” wrote goes with its form');
  const pasted = `<main><div class="box"><h2>Write to us</h2>\n${form}\n</div></main>`;
  assert.equal(removeKilnForm(pasted, id), '<main><div class="box"><h2>Write to us</h2>\n\n</div></main>', 'a form pasted anywhere else goes alone');
  assert.equal(removeKilnForm(page, 'zzzzzzzzzzzzzzzzzzzz'), null);
  const p = fn('formPanel');
  assert.match(p, /\$\{id \? '<button class="kiln-btn-ghost" id="kiln-form-remove" type="button" title="We keep the entries it has">Remove the form<\/button>' : ''\}/);
  assert.match(p, /<button class="kiln-btn-publish" id="kiln-form-take-off">Remove it from the page<\/button>/, 'a form the service no longer has can be taken off the page too');
  const gone = fn('removeFormFromPage');
  assert.doesNotMatch(gone, /formsPost|\bask\(/, 'the service is told nothing before Publish');
  assert.match(gone, /pushUndoEntry\(\{ steps: \[\{ formGone: \{ node, place, op, prev \} \}\] \}\);/);
  assert.match(fn('applyUndoStep'), /if \(s\.formGone\) \{/);
  assert.match(fn('applyStructural'), /s\.op === 'removeForm'\) \{ const out = removeKilnForm\(t, s\.id\);/);
  const commit = MAIN.indexOf('result = await editFile('), told = MAIN.indexOf('await formsOff(structuralOps, committed.text);');
  assert.ok(commit > 0 && told > commit, 'told after the page’s commit');
  assert.match(fn('tellFormsOff'), /formsPost\(\{ off: op\.id \}/);
  assert.match(fn('formsBack'), /formsPost\(\{ on: op\.id \}/);
});

test('the service and the page are kept together: checked as one lot, put back when the page is not published, and a form added meanwhile still waits', () => {
  const settle = fn('settleForms');
  assert.match(settle, /if \(waiting\.length > 1\) \{/);
  assert.match(settle, /check: true, \.\.\.\(!op\.form\.id \? \{ also: news - 1 \}/);
  assert.match(settle, /await unsettleForms\(done\)/);
  assert.match(MAIN, /if \(!committed\) state\.formsRollback = unsettleForms\(formsKept\)\.then\([^\n]*\n\s*if \(!committed\) \{ publishFailed\(err, opts\); return; \}/);
  assert.match(fn('undoPublish'), /const formNote = await formsBack\(rec\.structural\);/);
  const un = fn('unsettleForms');
  assert.match(un, /formsPost\(\{ unmake: op\.formId \}/);
  assert.match(un, /op\.form = asked;\s*delete op\.kept;/);
  // A form added while "saving the form…" was on screen is no part of the commit and is not dropped from the waiting list.
  assert.match(MAIN, /const structuralOps = state\.pendingStructural\.filter\(o => !o\.form\);/);
  assert.doesNotMatch(MAIN, /state\.pendingStructural\.splice\(0, structuralOps\.length\)/);
  // Two tabs: said in the panel, and written over only on the owner's own word.
  assert.match(fn('formPanel'), /if \(e\?\.data\?\.code === 'changed_elsewhere'\) \{/);
  assert.match(fn('formPanel'), /save\.textContent = 'Save mine over it';/);
  assert.match(settle, /asked\.id && op\.was != null \? \{ was: op\.was \}/);
});

test('review 3: the page’s file loses exactly what the screen lost, and the service is told only for a form the committed file no longer holds', async () => {
  const { removeKilnForm } = await import('../src/engine.js');
  const panel = await import('../src/editor/forms-panel.js');
  const id = 'abcdefghij0123456789';
  const form = panel.formHtml({ id, fields: formForService(fromTemplate('contact')).fields, button: 'Send' }, `https://forms.example/f/${id}`);
  const around = (open, close) => `<main>${open}<h2>Keep me</h2>\n${form}\n${close}</main>`;
  for (const [open, close, why] of [
    ['<div class="kiln-form-section-wide">', '</div>', 'a class that only starts the same way'],
    ['<section class="my-kiln-form-section x">', '</section>', 'a class that only ends the same way'],
    ['<div class="kiln-form-section">', '</div>', 'the class on something that is not a <section>'],
  ]) assert.equal(removeKilnForm(around(open, close), id), `<main>${open}<h2>Keep me</h2>\n\n${close}</main>`, `${why}: the form goes alone, as on screen`);
  assert.equal(removeKilnForm(`<main><section class="kiln-added  kiln-form-section"><div>\n${form}\n</div></section></main>`, id), '<main></main>', 'the section “Add a form” wrote still goes with its form');
  assert.match(fn('removeFormFromPage'), /el\.closest\('section\.kiln-form-section'\)/, 'the screen side: the same rule');
  // Whether a page's file holds a form: by its id, whole.
  assert.equal(panel.pageHasForm(around('<div>', '</div>'), id), true);
  assert.equal(panel.pageHasForm(removeKilnForm(around('<div>', '</div>'), id), id), false);
  assert.equal(panel.pageHasForm(`<form data-kiln-form="${id}x">`, id), false);
  assert.equal(panel.pageHasForm(`<form data-kiln-form='${id}'>`, id), true);
  assert.equal(panel.pageHasForm('<form data-kiln-form="">', ''), false);
  const twice = removeKilnForm(`<main>${form}${form}</main>`, id);
  assert.equal(panel.pageHasForm(twice, id), true, 'on the page twice: one copy stays, so the form is not closed');
  // The commit is on record first; the service is told only after a real change, and only for a form the file lost.
  assert.match(MAIN, /if \(result && !result\.unchanged\) committed = result;\n\s*if \(committed\) await formsOff\(structuralOps, committed\.text\);/);
  assert.match(fn('formsOff'), /o\.tell && !o\.told && !pageHasForm\(text, o\.id\)/);
});

test('review 1: a form that is switched off says so when it is pressed and after a publish, and offers to take entries again', async () => {
  const panel = await import('../src/editor/forms-panel.js');
  const A = 'abcdefghij0123456789', B = 'bbbbbbbbbbbbbbbbbbbb';
  const text = `<form data-kiln-form="${A}"></form><p>x</p><form data-kiln-form='${B}'></form><form data-kiln-form="${B}"></form>`;
  assert.deepEqual(panel.offFormsOn(text, [{ id: A, off: false }, { id: B, off: true }]), [B]);
  assert.deepEqual(panel.offFormsOn(text, [{ id: 'cccccccccccccccccccc', off: true }]), [], 'a form of the site that is not on this page');
  assert.deepEqual(panel.offFormsOn('<p>No form</p>', [{ id: B, off: true }]), []);
  const p = fn('formPanel');
  assert.match(p, /if \(known\?\.off && !anyway\) \{ formOffDialog\(el, known\); return; \}/);
  assert.ok(p.indexOf('formOffDialog(el, known)') < p.indexOf("<h3>${id ? 'Change this form'"), 'said before the panel that would let it be changed as if it took entries');
  const d = fn('formOffDialog');
  assert.match(d, /<h3>This form is switched off<\/h3>/);
  assert.match(d, /<button class="kiln-btn-publish" id="kiln-form-on" type="button">Take entries again<\/button>/);
  assert.match(d, /formsPost\(\{ on: known\.id \}/);
  assert.match(d, /Object\.assign\(known, \{ off: false/, 'the editor’s own list knows it is open again');
  assert.match(d, /d\.querySelector\('h3'\)\.textContent = 'This form takes entries again';/, 'said in the dialog itself, whatever the status line is busy with');
  assert.match(d, /removeFormFromPage\(el, \{ known: true \}\)/);
  const after = fn('sayFormsOff');
  assert.match(after, /if \(!state\.formsOn \|\| /, 'with forms off nothing is asked');
  assert.match(after, /formsBroughtBack\(before, text, got\.list\)/);
  assert.match(MAIN, /if \(committed\) sayFormsOff\(committed\.text, textBefore\)/);
});

test('review 5: putting a form back does not depend on the editor’s own copy, is not skipped by “Nothing changed”, and is asked all at once', () => {
  assert.match(fn('settleForms'), /before: asked\.id \? j\.replaced \|\| /, 'what the service says it replaced');
  const un = fn('unsettleForms');
  assert.match(un, /await Promise\.all\(/);
  assert.doesNotMatch(un, /if \(!before\) continue;/, 'no copy here: the service is still asked');
  assert.match(un, /\{ back: asked\.id, \.\.\.was, \.\.\.\(old \? \{ form: old \} : \{\}\) \}/);
  assert.match(un, /published && old \? \{ form: \{ id: asked\.id, \.\.\.old \}, \.\.\.was \}/, 'an undone publish was live: its list is remembered like any change');
  assert.match(un, /catch \{ stuck\+\+;/);
  assert.match(un, /return stuck;/);
  assert.match(fn('formsBack'), /unsettleForms\(ops, \{ published: true \}\)/);
  assert.match(fn('formsBack'), /await Promise\.all\(/);
  assert.match(fn('tellFormsOff'), /await Promise\.all\(/);
  // "Nothing changed" after a kept form: one the file no longer holds goes back; one it holds as it is, is saved.
  assert.match(MAIN, /const noPage = keptForms\.filter\(o => !pageHasForm\(textBefore \|\| '', o\.formId\)\);\n\s*const stuck = noPage\.length \? await unsettleForms\(noPage\) : 0;/);
  assert.match(MAIN, /else if \(keptForms\.length\) setStatus\('The form is saved\.', 'saved'\);/);
  // A failed publish: said at once, the forms put back meanwhile, and the next Publish waits for that.
  assert.match(MAIN, /if \(state\.formsRollback\) await state\.formsRollback;/);
  assert.match(MAIN, /\.then\(\(n\) => \{ state\.formsRollback = null; if \(n\) setStatus\(/, 'one that could not be put back is said');
});

test('the open items: no instructions set down in the panel, short status lines, a 44px close button on every dialog, and a look the site’s own styles win over', async () => {
  const p = fn('formPanel');
  assert.doesNotMatch(p, /press Cancel and then the form/);
  assert.match(p, /id="kiln-form-newer" type="button">Show the newer one<\/button>/);
  assert.match(p, /formPanel\(\{ el, fresh: true \}\)/);
  assert.match(p, /return say\(refusal\);/);
  assert.doesNotMatch(MAIN, /Kiln starts taking entries for it then|Kiln stops taking entries for it then/);
  assert.match(MAIN, /\n\.kiln-modal-x\{top:11px;right:9px;width:44px;height:44px;font-size:16px\}/);
  assert.match(MAIN, /@media \(pointer:coarse\)\{\.kiln-modal-x\{top:8px;right:8px;width:44px;height:44px/);
  assert.doesNotMatch(MAIN, /\.kiln-modal-x\{[^}]*38px/);
  const panel = await import('../src/editor/forms-panel.js');
  const FEATURES = readFileSync(new URL('../src/features.js', import.meta.url), 'utf8');
  assert.ok(FEATURES.includes(`const FORM_LOOK = ${JSON.stringify(panel.FORM_LOOK_CSS)};`), 'the editor and the form script give a form the same look');
  for (const rule of panel.FORM_LOOK_CSS.split('\n').slice(1, -1)) assert.match(rule, /^:where\(form\.kiln-form\) :where\([^{]+\)\{[^}]+\}$/, 'every rule counts for nothing, so any rule of the site’s wins');
  for (const has of [/border:1px solid/, /min-height:44px/, /padding:\.55em/, /font-size:max\(16px,1em\)/]) assert.match(panel.FORM_LOOK_CSS, has);
  assert.match(fn('stageForm'), /formLook\(\);/);
});

test('second review 2, 3 and 4 in the editor: a switched-off form is said after a publish only when that publish brought it back, and its panel can be opened; a page with an older copy of a form is offered the update; the words say “we”', async () => {
  const panel = await import('../src/editor/forms-panel.js');
  const A = 'abcdefghij0123456789', B = 'bbbbbbbbbbbbbbbbbbbb';
  const page = (...ids) => ids.map(id => `<form data-kiln-form="${id}"></form>`).join('<p>x</p>');
  const list = [{ id: A, off: false }, { id: B, off: true }];
  assert.deepEqual(panel.formsBroughtBack(page(A, B), page(A, B), list), [], 'switched off on purpose and on the page before: not said after every publish');
  assert.deepEqual(panel.formsBroughtBack(page(A), page(A, B), list), [B], 'a version from History brought it back');
  assert.deepEqual(panel.formsBroughtBack(null, page(B), list), [B], 'the file before is not known: said');
  assert.match(fn('sayFormsOff'), /const id = got \? formsBroughtBack\(before, text, got\.list\)\[0\] : null;/);
  assert.match(MAIN, /if \(committed\) sayFormsOff\(committed\.text, textBefore\)\.then\(\(said\) => \{ if \(!said\) sayFormsBehind\(\); \}\);/);
  // A form paused on purpose can be reworded: the dialog's third way on opens its panel.
  const d = fn('formOffDialog');
  assert.match(d, /id="kiln-form-change" type="button">Change the form<\/button>/);
  assert.match(d, /change\.onclick = \(\) => \{ d\.remove\(\); if \(el\.isConnected\) formPanel\(\{ el, anyway: true \}\); \};/);
  assert.match(fn('formPanel'), /if \(known\?\.off && !anyway\) \{ formOffDialog\(el, known\); return; \}/);
  // A page whose copy of the form carries an older mark than the service's list.
  const F = [{ name: 'name', label: 'Name', type: 'text', required: true }], G = [...F, { name: 'phone', label: 'Phone', type: 'tel', required: true }];
  assert.equal(panel.formIsBehind(panel.fieldsStamp(F), G), true);
  assert.equal(panel.formIsBehind(panel.fieldsStamp(G), G), false);
  assert.equal(panel.formIsBehind('', G), false, 'a copy with no mark is left alone');
  assert.equal(panel.formIsBehind(undefined, G), false);
  assert.equal(panel.formIsBehind(panel.fieldsStamp(F), F.map(f => ({ ...f, label: 'Your name' }))), false, 'a new label is not a new list');
  const b = fn('formBehindDialog');
  assert.match(b, /<h3>This page has an older copy of this form<\/h3>/);
  assert.match(b, /id="kiln-form-update" type="button">Update the form on this page<\/button>/);
  const up = fn('updateFormOnPage');
  assert.match(up, /replaceFormOnPage\(el, known\.id, kilnFormHtml\(\{ id: known\.id, fields: known\.fields, button: buttonTextOf\(el\), look: buttonLookOf\(el\) \}/);
  assert.doesNotMatch(up, /formsPost|\{ form/, 'nothing is saved at the service: only the page changes');
  const say = fn('sayFormsBehind');
  assert.match(say, /if \(!state\.formsOn \|\| mode !== 'admin' \|\| cfg\.sandbox\) return;/);
  assert.ok(say.indexOf('if (!shown().length) return;') !== -1 && say.indexOf('if (!shown().length) return;') < say.indexOf('editorForms()'), 'a page with no Kiln form asks the service nothing');
  assert.match(fn('formBehind'), /!state\.pendingStructural\.some\(o => o\.formId === id\)/, 'a change of the form that waits for Publish is not an older copy');
  assert.match(fn('formPanel'), /if \(known && el && !anyway && !fresh && formBehind\(el, known\)\) \{ formBehindDialog\(el, known\); return; \}/);
  assert.match(MAIN, /\n  sayFormsBehind\(\);   \/\/ a Kiln form on this page/);
  // What the editor says about forms says "we".
  const words = MAIN.slice(MAIN.indexOf('async function editorForms()'), MAIN.indexOf('function siteStyles(')).replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '');
  assert.doesNotMatch(words, /Kiln (has|have|could|can|keeps?|kept|sends?|sent|will)\b/);
  assert.match(MAIN, /const FORM_STILL_KEPT = ' We have kept the form’s change all the same\.';/);
});

test('second review, nits: on a phone a dialog’s title keeps clear of the 44px close button; the look sits in a layer under any of the site’s; migration 0043 says what it holds', async () => {
  const phone = MAIN.slice(MAIN.indexOf('/* Modals → bottom sheets'));
  const x = /\n\.kiln-modal-x\{top:\d+px;right:(\d+)px;width:(\d+)px/.exec(phone), body = /\n\.kiln-modal-body\{padding:\d+px (\d+)px/.exec(phone), h3 = /\n\.kiln-modal-body h3\{padding-right:(\d+)px\}/.exec(phone);
  assert.ok(x && body && h3, 'the phone block names the close button, the body’s padding and the title’s');
  assert.ok(+body[1] + +h3[1] >= +x[1] + +x[2] + 4, `the title ends ${+body[1] + +h3[1]}px from the dialog’s edge, the close button reaches ${+x[1] + +x[2]}px in`);
  // Any touch screen that is not phone-width: the title's own 34px, under the body's 24px.
  const wide = /@media \(pointer:coarse\)\{\.kiln-modal-x\{top:\d+px;right:(\d+)px;width:(\d+)px/.exec(MAIN), pad = /\n\.kiln-modal-body\{padding:(\d+)px;/.exec(MAIN), h3wide = /\n\.kiln-modal-body h3\{[^}]*padding-right:(\d+)px\}/.exec(MAIN);
  assert.ok(wide && pad && h3wide && +pad[1] + +h3wide[1] >= +wide[1] + +wide[2] + 4);
  assert.match(MAIN, /\n\.kiln-modal-actions\.kiln-acts-grid\{flex-wrap:wrap\}\n\.kiln-modal-actions \.kiln-btn-ghost/, 'a dialog with four buttons wraps them at any width');
  const panel = await import('../src/editor/forms-panel.js');
  const rules = panel.FORM_LOOK_CSS.split('\n');
  assert.deepEqual([rules[0], rules.at(-1)], ['@layer kiln-form{', '}']);
  assert.match(fn('formLook'), /document\.head\.insertBefore\(st, document\.head\.firstChild\);/, 'first in the page, so its layer is the first one named');
  const FEATURES = readFileSync(new URL('../src/features.js', import.meta.url), 'utf8');
  assert.match(FEATURES, /if \(cs\.outlineStyle && cs\.outlineStyle !== 'none' && cs\.outlineStyle !== 'auto' && parseFloat\(cs\.outlineWidth\) > 0\) return false;/);
  const m43 = readFileSync(new URL('../worker/migrations/0043_form_fields_prev.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(m43, /Only the one list/);
  assert.match(m43, /up to five, newest first/);
  assert.match(m43, /\nALTER TABLE forms ADD COLUMN fields_prev TEXT;\s*$/);
});

/** One of main.js's own functions, run with stand-ins for what it reads around it. */
const live = (name, around, more = []) => new Function(...Object.keys(around), `${[name, ...more].map(n => `${MAIN.slice(MAIN.indexOf(`function ${n}(`) - (MAIN.includes(`async function ${n}(`) ? 6 : 0)).split('\n}\n')[0]}\n}`).join('\n')}\nreturn ${name};`)(...Object.values(around));

test('a form that is off the page and could not be switched off is said, and tried again until the service has it', async () => {
  const A = 'aaaaaaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbbbbbb', C = 'cccccccccccccccccccc', D = 'dddddddddddddddddddd';
  const ops = [A, B, C, D].map(id => ({ op: 'removeForm', id, tell: true }));
  const down = new Set([B]), asked = [], said = [], state = { forms: {} };
  const formsPost = async ({ off }) => {
    asked.push(off);
    if (down.has(off)) throw new Error('no answer');
    if (off === C) throw Object.assign(new Error('no such form'), { status: 404 });   // removed in the dashboard meanwhile: it takes no entries
    return { ok: true, was_off: false };
  };
  const { pageHasForm } = await import('../src/editor/forms-panel.js');
  const around = (open) => ({ formsPost, state, pageHasForm, formStillOnDialog: (left) => said.push(['dialog', left.map(o => o.id)]),
    formStillOnWords: () => ({ title: 'still on' }), setStatus: (text, kind, opts) => said.push([kind, text, opts.action.label]), document: { getElementById: () => (open ? {} : null) } });
  // D is still in the file (it was on the page twice): it is not asked about at all.
  await live('formsOff', around(false), ['tellFormsOff'])(ops, `<form data-kiln-form="${D}">`);
  assert.deepEqual(asked.sort(), [A, B, C]);
  assert.deepEqual(said, [['dialog', [B]]], 'only the one that still takes entries');
  assert.deepEqual(ops[0].told, { wasOff: false });
  assert.equal(ops[1].told, undefined, 'an undo has nothing to open again');
  // Another dialog is open: the status line says it, with the same way to try again.
  said.length = 0;
  await live('formsOff', around(true), ['tellFormsOff'])([ops[1]], '');
  assert.deepEqual(said, [['error', 'still on', 'Try again']]);
  // Tried again: still down, then done; the ones that went are not asked again.
  const again = live('tellFormsOff', { formsPost, state });
  assert.deepEqual(await again([ops[1]]), [ops[1]]);
  down.clear();
  assert.deepEqual(await again([ops[1]]), []);
  assert.deepEqual(ops[1].told, { wasOff: false });
  // The dialog: what is true, one button, the failure in the dialog, and its own answer at the end.
  const d = fn('formStillOnDialog');
  assert.match(d, /id="kiln-form-off" type="button">Try again<\/button>/);
  assert.match(d, /waiting = await tellFormsOff\(waiting\);/);
  assert.match(d, /problem\.textContent = w\.problem;/);
  assert.match(d, /textContent = w\.done;/);
});

test('a form pasted without its </form>: removing or changing it leaves what follows it, in the file and on screen alike', () => {
  const id = ID, rest = '<h2>Opening hours</h2><p data-cms="hours">Monday to Friday</p>';
  const open = `<form action="${ACTION}" data-kiln-form="${id}"><p><input name="email" type="email"></p><p><button type="submit">Send</button></p>`;
  const page = (form, after = '') => `<!doctype html><html><body><main><h1>Us</h1>${form}${rest}${after}</main><footer>F</footer></body></html>`;
  assert.equal(kilnFormNeverClosed(page(open), id), true);
  assert.equal(kilnFormNeverClosed(page(`${open}</form>`), id), false);
  assert.equal(kilnFormNeverClosed(page(open), 'nosuchformnosuchform'), false);
  assert.equal(removeForm(page(open), id), page(''));
  assert.equal(replaceKilnForm(page(open), id, '<form>NEW</form>'), page('<form>NEW</form>'));
  // A closed form goes whole, whatever comes after its button.
  assert.equal(removeForm(page(`${open}<p>We never share it.</p></form>`), id), page(''));
  // The next form on the page is not taken either, though the parser gives its </form> to the first.
  const next = '<form action="/search"><input name="q"><button>Search</button></form>';
  assert.equal(kilnFormNeverClosed(page(open, next), id), true);
  assert.equal(removeForm(page(open, next), id), page('', next));
  // No send button: it ends with its last field. No field at all: nothing but its own tag goes.
  assert.equal(removeForm(page(`<form data-kiln-form="${id}"><label>Name <input name="n"></label>`), id), page(''));
  assert.equal(removeForm(page(`<form data-kiln-form="${id}">`), id), page(''));
  // On screen: the same parts come out of the form before it is removed.
  for (const [html, kept] of [[page(open), rest], [page(open, next), null], [page(`${open}</form>`), ''], [page(`<form data-kiln-form="${id}">`), rest]]) {
    const main = dom(`<main>${/<main>(.*)<\/main>/.exec(html)[1]}</main>`);
    const el = main.querySelectorAll('form').find(f => f.getAttribute('data-kiln-form') === id), inside = el.childNodes.length;
    live('closeFormOnPage', { kilnFormNeverClosed, state: { page: { text: html } } })(el);
    if (kept === '') { assert.equal(el.childNodes.length, inside, 'a closed form is left as it is'); continue; }
    assert.ok(!el.outerHTML.includes('Opening hours'));
    el.remove();
    assert.match(main.innerHTML, /^<h1>Us<\/h1><h2>Opening hours<\/h2><p data-cms="hours">Monday to Friday<\/p>/);
    if (kept) assert.equal(main.innerHTML, `<h1>Us</h1>${rest}`);
  }
  assert.match(fn('removeFormFromPage'), /if \(node === el\) closeFormOnPage\(el\);\n\s*const parent = node\.parentNode, next = node\.nextSibling;/, 'before its place is noted for Undo');
  assert.match(fn('replaceFormOnPage'), /^function replaceFormOnPage\([^\n]*\n\s*closeFormOnPage\(el\);/);
});

test('the saved-draft dialog has no blank band under its buttons: its status line takes room only while it says something', () => {
  assert.match(fn('draftDialogBox'), /<\/div>\n\s*<p class="kiln-np-step" id="kiln-dr-status"><\/p>`\);/, 'empty when it opens, with not even a space in it');
  assert.match(MAIN, /\n#kiln-dr-status:empty\{display:none\}\n/);
});
