/**
 * "Your old contact form, made working": the reader of a form that a copied
 * site still shows (src/editor/old-form.js), which forms it leaves alone, and
 * the new form written where the old one stood (engine.js replaceOldForm). The
 * pages are made up; the shapes are those of Wix, Squarespace and WordPress.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'parse5';
import { readOldForm, wordsKept, oldFormLine, leftOutLine } from '../src/editor/old-form.js';
import { formSign, findOldForm, replaceOldForm, replaceKilnForm, indexHtml, oldFormAfter } from '../src/engine.js';
import { findAll, attrOf } from '../src/editor/page-from-page.js';
import { FORM_TYPES, formForService, formProblem, formHtml } from '../src/editor/forms-panel.js';
import { cleanForm } from '../worker/forms.js';

const HERE = 'https://oakbakery.example/contact';
const page = (body, head = '') => `<!doctype html><html><head><title>Contact us | Oak Bakery</title>${head}</head><body>${body}</body></html>`;
/** Where the nth form is, as the editor finds it on the screen: its place, and what it asks for. */
const place = (raw, nth = 0) => {
  const form = findAll(parse(raw), n => n.tagName === 'form' && attrOf(n, 'data-kiln-form') === undefined)[nth];
  return { nth, sign: formSign(findAll(form, n => ['input', 'select', 'textarea', 'button'].includes(n.tagName)).map(n => [n.tagName, attrOf(n, 'type'), attrOf(n, 'name')])) };
};
const read = (raw, nth = 0, more = {}) => readOldForm(raw, place(raw, nth), { page: HERE, ...more });
const short = (r) => r && r.fields.map(f => `${f.label}:${f.type}${f.required ? '!' : ''}${f.options ? `[${f.options.join('|')}]` : ''}`);
/** What the reader hands the panel is a form the service takes, as it is. */
const taken = (r) => {
  const model = { ...r, thanks: '', fields: r.fields.map(f => ({ ...f, options: (f.options || []).join('\n') })) };
  assert.equal(formProblem(model), '');
  const c = cleanForm(formForService(model), 'https://oakbakery.example');
  assert.equal(c.ok, true, JSON.stringify(c));
};

const wixBox = (id, label, attrs, hint = '') => `<!--$--><div id="comp-${id}" class="Q1 comp-${id} wixui-text-input">${label === null ? '' : `<label for="input_comp-${id}" class="Qy wixui-text-input__label">${label}</label>`}<div class="nu"><input id="input_comp-${id}" class="nb" placeholder="${hint}" autocomplete="off" value="" ${attrs}></div></div><!--/$-->`;
const wixButton = (words) => `<!--$--><div class="comp-b mu" id="comp-b" aria-disabled="false"><button aria-disabled="false" aria-label="${words}" class="tw wixui-button"><span class="wixui-button__label">${words}</span></button></div><!--/$-->`;
const wixForm = (id, inner) => `<form id="comp-${id}" class="AY comp-${id} wixui-form"><div data-mesh-id="comp-${id}inlineContent"><div data-testid="mesh-container-content">${inner}</div></div></form>`;
const WIX = page(`<section id="comp-s"><h2>Write to the bakery</h2>${wixForm('f1',
  wixBox('n', 'Name', 'name="name" type="text" required=""', 'Enter your name') + wixBox('e', null, 'name="email" type="email" required=""', 'Email') + wixBox('p', null, 'name="phone" type="tel" aria-required="false"', 'Enter your phone number')
  + '<div id="comp-m" class="wixui-text-box"><label for="textarea_comp-m"></label><textarea id="textarea_comp-m" placeholder="Type your message here..." aria-required="false"></textarea></div>'
  + wixButton('Send') + '<div id="comp-t" class="wixui-rich-text"><p>Thanks for submitting!</p></div>')}</section>
<footer>${wixForm('f2', '<!--$--><div id="comp-h" class="wixui-rich-text"><h2 class="font_2"><span>Bread by email</span></h2></div><!--/$-->' + wixBox('e2', 'Enter your email here', 'name="email" type="email" required=""') + wixButton('Sign Up'))}</footer>`,
'<link rel="canonical" href="https://oak.wixsite.example/oak">');

test('a Wix contact form: its questions in order, from labels and placeholders, what is required, its button, and the heading over it as its name', () => {
  const r = read(WIX);
  assert.deepEqual(short(r), ['Name:text!', 'Email:email!', 'Phone number:tel', 'Message:textarea']);
  assert.deepEqual([r.name, r.button, r.left], ['Write to the bakery', 'Send', []]);
  taken(r);
  const news = read(WIX, 1);
  assert.deepEqual([news.name, news.button, short(news)], ['Bread by email', 'Sign Up', ['Enter your email here:email!']]);
});

test('a Squarespace form: names in two boxes, a phone number in three, choices, a dropdown, a box to tick each; its own server is no service', () => {
  const item = (cls, inner) => `<div class="form-item field ${cls}">${inner}</div>`;
  const raw = page(`<main><h1>Say hello</h1><form class="react-form-contents" method="POST" action="https://oak-bakery.squarespace.com" onsubmit="return Y.use(this)"><div class="field-list clear">
    <fieldset class="form-item fields name required"><legend class="title">Name <span class="required" aria-hidden="true">*</span></legend>
      <div class="field first-name"><label class="caption"><input name="fname" type="text" aria-required="true"><span class="caption-text">First Name</span></label></div>
      <div class="field last-name"><label class="caption"><input name="lname" type="text" aria-required="true"><span class="caption-text">Last Name</span></label></div></fieldset>
    ${item('email required', '<label class="title" for="em">Email <span class="required" aria-hidden="true">*</span></label><input id="em" name="email" type="text">')}
    <fieldset class="form-item fields phone"><legend class="title">Phone</legend>
      ${['(###)', '###', '####'].map((c, i) => `<div class="field"><label class="caption"><input name="p${i}" type="text" maxlength="4"><span class="caption-text">${c}</span></label></div>`).join('')}</fieldset>
    ${item('select', '<label class="title" for="s">What is it about?</label><select id="s" name="SQF_A"><option value="">Select an option</option><option value="Cakes">Cakes</option><option>Bread &amp; rolls</option></select>')}
    <fieldset class="form-item field radio"><legend>How shall we answer?</legend><div class="option"><label><input type="radio" name="how" value="a" required> By email</label></div><div class="option"><label><input type="radio" name="how" value="b"> By phone</label></div></fieldset>
    <fieldset class="form-item field checkbox"><legend>Days</legend><div class="option"><label><input type="checkbox" name="days" value="Sat"> Saturday</label></div><div class="option"><label><input type="checkbox" name="days" value="Sun"> Sunday</label></div></fieldset>
    ${item('textarea', '<label class="title" for="t">Message:</label><textarea id="t"></textarea>')}</div>
    <div class="form-button-wrapper"><input class="button" type="submit" value="Send it"></div><div class="hidden form-submission-text">Thank you!</div></form></main>`);
  const r = read(raw);
  assert.deepEqual(short(r), ['First Name:text!', 'Last Name:text!', 'Email:email!', 'Phone:tel', 'What is it about?:select[Cakes|Bread & rolls]', 'How shall we answer?:select![By email|By phone]', 'Days: Saturday:checkbox', 'Days: Sunday:checkbox', 'Message:textarea']);
  assert.deepEqual([r.name, r.button], ['Say hello', 'Send it']);
  taken(r);
});

test('a WordPress form with no labels, a file and a trap for robots: the file is named, the rest is left out without a word', () => {
  const wrap = (n, inner) => `<span class="wpcf7-form-control-wrap" data-name="${n}">${inner}</span>`;
  const raw = page(`<article><h2>A sentence so long that nobody would ever call a form by it, not even here</h2><form action="/contact/#wpcf7-f12-p7-o1" method="post" class="wpcf7-form init" enctype="multipart/form-data">
    <div style="display: none;"><input type="hidden" name="_wpcf7" value="12"><input type="text" name="_wpcf7_ak"></div>
    <p>Your Name (required)<br>${wrap('your-name', '<input type="text" name="your-name" value="">')}</p>
    <p>${wrap('your-email', '<input type="email" name="your-email" placeholder="jane@oak.example">')}</p>
    <p>Menu (PDF)<br>${wrap('menu', '<input type="file" name="menu">')}</p>
    <p class="oak-hp-field"><label for="hp">Leave this field empty</label><input type="text" name="website" id="hp"></p>
    <p><input type="text" name="url2"></p>
    <p><label><input type="checkbox" name="ok" required> You may write to me</label></p>
    <p><input type="submit" value="Send" class="wpcf7-submit"></p></form></article><script src="/wp-includes/js/jquery.js"></script>`);
  const at = place(raw);
  const hidden = new Set([at.sign.split('|').indexOf('input:text:url2')]);   // the browser shows it to nobody
  const r = readOldForm(raw, at, { page: HERE, unseen: hidden });
  assert.deepEqual(short(r), ['Your Name:text!', 'Your email:email', 'You may write to me:checkbox!']);
  assert.deepEqual(r.left, ['Menu (PDF)']);
  assert.equal(r.name, 'Contact us', 'the page’s own name, when no heading over the form is one');
  taken(r);
});

test('names only a machine reads are never shown, a very long dropdown is asked as words, and a form is never without a label', () => {
  const r = read(page(`<form class="wpforms-form"><input name="wpforms[fields][1]"><input name="firstName"><textarea name="input_4"></textarea><select name="land">${'<option>Aa</option>'.repeat(60)}</select><button type="button">Next</button><button>Go</button></form>`));
  assert.deepEqual(short(r), ['Question 1:text', 'First name:text', 'Message:textarea', 'Land:text']);
  assert.equal(r.button, 'Go');
  taken(r);
  for (const f of r.fields) assert.ok(FORM_TYPES.some(([t]) => t === f.type), f.type);
});

const ASKS = '<input name="name" placeholder="Name"><input type="email" name="email"><textarea name="message"></textarea><button>Send</button>';
test('left alone: a search, a sign-in, a shop, a payment, a comment box, a form round the whole page, a lone box, a Kiln form', () => {
  for (const [why, html] of Object.entries({
    search: '<form role="search"><input name="q"><input type="email"><button>Go</button></form>',
    'search by its box': '<form action="/"><input type="search" name="s"><textarea></textarea></form>',
    'sign-in': '<form><input type="email" name="email"><input type="password" name="p"><button>Go</button></form>',
    'lost password': '<form action="/my-account/lost-password/"><input type="email" name="email"><button>Go</button></form>',
    cart: `<form action="/cart/add">${ASKS}</form>`,
    checkout: `<form class="woocommerce-checkout checkout">${ASKS}</form>`,
    card: `<form>${ASKS}<input name="card_number"></form>`,
    'card by autocomplete': `<form>${ASKS}<input autocomplete="cc-number"></form>`,
    'add to cart': '<form><input type="email"><button name="add-to-cart">Buy</button></form>',
    comments: `<form action="https://oakbakery.example/wp-comments-post.php" id="commentform">${ASKS}</form>`,
    'the whole page': `<form id="aspnetForm"><nav><a href="/">Home</a></nav>${ASKS}</form>`,
    'one lone box': '<form><input name="zip" placeholder="Postcode"><button>Find</button></form>',
    'only choices': '<form><select name="size"><option>Small</option></select></form>',
  })) assert.equal(read(page(html)), null, why);
  assert.equal(readOldForm(page(`<form class="kiln-form" data-kiln-form="abc">${ASKS}</form>`), { nth: 0, sign: 'input::name|input:email:email|textarea::message|button::' }, { page: HERE }), null, 'a Kiln form');
  assert.equal(readOldForm(page(`<form>${ASKS}<p>and the page goes on`), { nth: 0, sign: 'input::name|input:email:email|textarea::message|button::' }, { page: HERE }), null, 'a form that is never closed');
});

test('left alone too: a form another service answers, or that something of the site’s own may send', () => {
  const goes = (attrs, head) => read(page(`<form ${attrs}>${ASKS}</form>`, head)) === null;
  for (const a of ['action="https://formspree.io/f/abc"', 'action="https://oak.us1.list-manage.com/subscribe/post"', 'action="https://forms.hsforms.com/submit"', 'action="https://docs.google.com/forms/d/e/1/formResponse"', 'name="contact" data-netlify="true"', 'netlify', 'action="mailto:hi@oak.example"', 'method="dialog"', 'hx-post="/send"', 'action="/api/contact"', 'action="/.netlify/functions/send"', 'onsubmit="return send(this)"']) assert.equal(goes(a), true, a);
  assert.equal(goes('id="contact"', '<script src="/js/site.js"></script>'), true, 'a script of the site’s own may send it');
  assert.equal(goes('id="contact"', '<script>addEventListener("submit", send)</script>'), true);
  // A form that posts, or that names an address of this site, may have a program behind it that the page does not show…
  const behind = ['action="/contact"', 'method="post"', 'action="/send.php" method="post"', 'action="https://www.oakbakery.example/contact"'];
  for (const a of behind) assert.equal(goes(a), true, a);
  // …which a page Kiln copied from elsewhere has not: what answered there stayed there.
  for (const a of behind) assert.equal(goes(a, '<link rel="stylesheet" href="/assets/rescued/site.css">'), false, `${a}, copied`);
  // And what goes nowhere on any plain page.
  for (const a of ['', 'action=""', 'action="#"', 'method="get"', 'class="w-form-x wf-form-Contact" data-name="Contact"', 'action="/wp-admin/admin-ajax.php" method="post"']) assert.equal(goes(a), false, a);
  assert.equal(goes('id="contact"', '<script src="/assets/kiln.js" defer></script><script src="https://www.googletagmanager.com/gtag/js?id=G"></script><script type="application/ld+json">{"a":"submit"}</script>'), false, 'Kiln’s own script, a visit counter and data send no form');
  assert.equal(goes('class="wpforms-form"', '<script src="/js/site.js"></script>'), false, 'a builder’s form, whatever else runs');
  assert.equal(goes('action="https://oldoak.example/contact"', '<link rel="canonical" href="https://oldoak.example/contact">'), false, 'the old site, by the address the page still names');
  assert.equal(goes('action="https://oldoak.example/contact"'), true, 'an address nobody knows may be a service');
});

const KILN = formHtml({ id: 'abcdefghij0123456789', fields: [{ name: 'email', label: 'Email', type: 'email', required: true }], button: 'Sign Up' }, 'https://forms.example/f/abcdefghij0123456789');
test('in the page’s file: only the old form gives way, its place keeps its id and classes, its heading stays, and every other byte is as it was', () => {
  const at = place(WIX, 1), out = replaceOldForm(WIX, at, KILN, wordsKept);
  const from = WIX.indexOf('<form id="comp-f2"'), to = WIX.indexOf('</form>', from) + 7;
  const put = `<div id="comp-f2" class="AY comp-f2 wixui-form">\n<div id="comp-h" class="wixui-rich-text"><h2 class="font_2"><span>Bread by email</span></h2></div>\n${KILN}\n</div>`;
  assert.equal(out, WIX.slice(0, from) + put + WIX.slice(to));
  assert.ok(out.includes('<form id="comp-f1"'), 'the other form is not touched');
  // From then on it is a Kiln form like any other: the panel changes it by its id.
  assert.equal(replaceKilnForm(out, 'abcdefghij0123456789', '<form>x</form>'), out.replace(KILN, '<form>x</form>'));
  assert.equal(indexHtml(out).fields.size, indexHtml(WIX).fields.size);
  // Nothing of a question goes with the words above it.
  const cf = page('<form class="wpforms-form"><div class="head"><h3>Book</h3><p>“*” indicates required fields</p></div><p>Tell us when you would like to come.</p><div><label for="n">What is your full name</label><input id="n"></div><button>Go</button></form>');
  assert.deepEqual(wordsKept(findOldForm(cf, place(cf))).above.map(n => n.tagName), ['h3', 'p']);
});

test('two of three forms that ask for the same are replaced in one go: each the one that was pressed', () => {
  const one = (n) => `<form id="f${n}">${ASKS}</form>`, raw = page([1, 2, 3].map(one).join('<hr>'));
  const signOf = place(raw, 0).sign, swaps = [{ nth: 0, sign: signOf }, { nth: 1, sign: signOf }];
  for (const order of [swaps, [...swaps].reverse()]) {
    const gone = [];
    let t = raw;
    for (const at of order) { t = replaceOldForm(t, oldFormAfter(at, gone), `<form data-kiln-form="x">${at.nth}</form>`, wordsKept); gone.push(at.nth); }
    assert.match(t, /<div id="f1">\s*<form data-kiln-form="x">0<\/form>/);
    assert.match(t, /<div id="f2">\s*<form data-kiln-form="x">1<\/form>/);
    assert.ok(t.includes(one(3)), 'the third is not touched');
  }
});

test('a note under the questions stays under the new form: it may say what is done with the answers', () => {
  const NOTE = '<p class="fine">By sending this you agree to our <a href="/privacy">privacy policy</a>.</p>', CALL = '<div class="x"><p>Or call us on 555 010 2000.</p></div>';
  const f = page(`<form class="wpcf7-form"><p><label>Your name<input name="n" required></label></p><p>We only use this to answer you.</p><p><label>Email<input name="e" type="email"></label></p>${NOTE}<div><input type="submit" value="Send">${CALL}</div>`
    + '<div class="wpcf7-response-output" aria-hidden="true">There was an error trying to send your message.</div><p>Thank you! We will write to you soon.</p><div role="alert">Please fill in every box first.</div><small>Go!</small></form>');
  const kept = wordsKept(findOldForm(f, place(f)));
  assert.deepEqual([kept.above.length, kept.below.map(n => attrOf(n, 'class'))], [0, ['fine', 'x']]);
  const out = replaceOldForm(f, place(f), KILN, wordsKept);
  assert.equal(out, f.slice(0, f.indexOf('<form')) + `<div class="wpcf7-form">\n${KILN}\n${NOTE}\n${CALL}\n</div>` + f.slice(f.indexOf('</form>') + 7));
  // A form of one question: above and below are told apart all the same.
  const one = page('<form class="wixui-form"><h3>News</h3><input type="email" name="e"><p>No more than one letter a month.</p></form>');
  const k = wordsKept(findOldForm(one, place(one)));
  assert.deepEqual([k.above.map(n => n.tagName), k.below.map(n => n.tagName)], [['h3'], ['p']]);
});

test('the page changed since the form was pressed: the nearest form that asks for the same is it, and none is none', () => {
  const at = place(WIX, 1);
  const moved = WIX.replace('<section id="comp-s">', '<form action="/find"><input name="q"></form><section id="comp-s">').replace('Bread by email', 'Fresh bread by email');
  const out = replaceOldForm(moved, at, KILN, wordsKept);
  assert.ok(out.includes('Fresh bread by email') && out.includes('<form id="comp-f1"') && !out.includes('<form id="comp-f2"'));
  assert.equal(replaceOldForm(WIX.replace(/<footer>[\s\S]*<\/footer>/, ''), at, KILN, wordsKept), null);
  // The same form twice on one page: each press changes its own, in whatever order.
  const twice = page(`<form id="a">${ASKS}</form><form id="b">${ASKS}</form>`);
  const a = place(twice, 0), b = place(twice, 1), K = (id) => `<form data-kiln-form="${id}"></form>`;
  const both = page(`<div id="a">\n${K(1)}\n</div><div id="b">\n${K(2)}\n</div>`);
  assert.equal(replaceOldForm(replaceOldForm(twice, a, K(1)), b, K(2)), both);
  assert.equal(replaceOldForm(replaceOldForm(twice, b, K(2)), a, K(1)), both);
});

test('what is said: that it sends nowhere, whom to ask, and what the new form cannot ask', () => {
  assert.equal(oldFormLine(true), 'This form does not send anywhere.');
  assert.equal(oldFormLine(false), 'This form does not send anywhere. Ask the site’s owner.');
  assert.equal(leftOutLine([]), '');
  assert.equal(leftOutLine(['Menu (PDF)']), 'The new form cannot ask for “Menu (PDF)”.');
  assert.equal(leftOutLine(['A', 'B', 'C']), 'The new form cannot ask for “A”, “B” and “C”.');
});

test('the editor: only an owner where forms are on is offered it, never in the demo, and nothing is asked of the service on the way', () => {
  const MAIN = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  const fn = (name) => { const a = MAIN.indexOf(`function ${name}(`); assert.notEqual(a, -1, name); return MAIN.slice(a, MAIN.indexOf('\n}\n', a)); };
  assert.match(fn('oldForm'), /cfg\.sandbox \|\| el\.matches\(KILN_FORM\)/);
  assert.match(fn('sayOldForm'), /const owner = mode === 'admin';\n\s+if \(owner \? !state\.formsOn : !document\.querySelector\('\.kiln-field'\)\) return false;/);
  assert.match(fn('sayOldForm'), /\.\.\.\(owner \? \{ action: \{ label: MAKE_IT_WORK/);
  for (const f of ['oldForm', 'sayOldForm', 'makeItWork', 'swapOldForm', 'putOldFormBack']) assert.doesNotMatch(fn(f), /ask\(|formsPost|editorForms|await /, f);
  // A form that would have no place in the file stops the publish: it is never called published.
  assert.match(MAIN, /start\.ops\.some\(o => o\.op === 'swapForm' && !pageHasForm\(t, o\.formId\)\)\) throw said\(/);
});
