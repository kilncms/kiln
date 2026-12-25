/**
 * The contact form a site had before it was copied, read so that a Kiln form can take its place.
 *
 * A site copied from Wix, Squarespace or WordPress keeps its form on the page: the boxes, the button. The builder's own
 * server took what was sent, and that is not behind the page any more. The owner presses the form, and "Make it work"
 * opens the form panel with that form's questions in it (main.js sayOldForm, formPanel).
 *
 * Two questions, both answered from the page's file and not from the screen, since the file is what gets changed:
 *   - does this form go nowhere? Said only when it is sure. A form that posts to another service works; a form that a
 *     script of the site's own may send is left alone; and a search box, a sign-in, a cart, a payment and a comment
 *     box are no contact forms, whatever became of them.
 *   - what does it ask? Its questions in order, as the panel holds them (forms-panel.js).
 *
 * Pure, and tested in node. What only the browser knows, which boxes nobody can see, is handed in.
 */
import { findOldForm } from '../engine.js';
import { attrOf, classesOf, els, find, findAll, isEl, oneLine, textOf, walk, within } from './page-from-page.js';

const CONTROL = new Set(['input', 'select', 'textarea', 'button']);
const HEADING = /^h[1-6]$/;
const NOT_ASKED = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
const typeOf = (n) => (n.tagName === 'input' ? (attrOf(n, 'type') || 'text').toLowerCase().trim() : n.tagName);
const nameOf = (n) => attrOf(n, 'name') || '';
const controlsOf = (n) => findAll(n, x => CONTROL.has(x.tagName));
const isAsked = (n) => n.tagName !== 'button' && !NOT_ASKED.has(typeOf(n));
/** An element's id, classes and name: what a builder calls it. */
const marksOf = (n) => `${attrOf(n, 'id') || ''} ${attrOf(n, 'class') || ''} ${nameOf(n)}`;

// ─── Does it go nowhere? ─────────────────────────────────────────────────────

// Where the site builders take their own forms. A copy is not theirs any more.
const BUILDER_HOST = /(^|\.)(squarespace\.com|wix\.com|wixsite\.com|wixstudio\.(com|io)|editorx\.io|weebly\.com|wordpress\.com|webflow\.(io|com)|godaddysites\.com|myshopify\.com|jimdo(site|free)?\.com|strikingly\.com|square\.site)$/i;
// What the builders and the WordPress form plugins call their forms: each is sent by the builder's own script or server.
const BUILDER_FORM = /wixui-form|react-form-contents|\bsqs-|\bwpcf7|\bwpforms|\bgform|\bnf-form|\belementor-form|\bfrm[-_]|\bfluentform|\bff-el|\bforminator|\bet_pb_contact|\bw-form|\bwsite-form|\bjetpack|\bcontact-form-\d|\bmc4wp|^email-form|\bwf-form|\bninja-forms/i;
const BUILDER_PATH = /\/wp-(admin|json|content|includes)\b|^\/_api\b/i;
// A path a host may answer with a program of the site's own.
const PROGRAM = /^\/(api|functions?|\.netlify|_)[/\w.-]*/i;
const SHOP = /\b(cart|checkout|basket|payment|billing|donat(e|ion)|variations_form|product-form|add-to-cart)\b/i;
const CARD = /\b(card.?(number|no|num)|cc.?(number|num|exp|csc|cvc|name)|cvv|cvc|cvn)\b/i;
const SIGN_IN = /\b(log-?in|sign-?in|password|lost-?pass\w*)\b/i;
const SEARCH = /(^|[\s_-])search(form|box)?([\s_-]|$)/i;
// Scripts that send no form: Kiln's own, and those that only count visits or fetch fonts.
const HARMLESS = /(^|\/)kiln[\w.-]*\.js|googletagmanager|google-analytics|gtag\/js|cloudflareinsights|plausible\.io|fathom|clarity\.ms|connect\.facebook|use\.typekit|kit\.fontawesome/i;

/** Whether the page runs a script that might send its forms: one from a file it is not told of, or one that says so itself. */
const runsScripts = (doc) => !!find(doc, n => n.tagName === 'script' && !/json|template|text\/html/i.test(attrOf(n, 'type') || '')
  && (attrOf(n, 'src') ? !HARMLESS.test(attrOf(n, 'src')) : /submit|fetch\s*\(|XMLHttpRequest|sendBeacon/.test((n.childNodes || []).map(c => c.value || '').join(''))));

const bare = (host) => String(host || '').toLowerCase().replace(/^www\./, '');

/** A page Kiln copied from somewhere else: its pictures and styles stand in the copier's folder. What answered behind it stayed where it was. */
const isCopy = (doc) => !!find(doc, n => ['src', 'href', 'srcset', 'content'].some(a => /(^|[\s/])assets\/rescued\//.test(attrOf(n, a) || '')));

/** True when nothing a visitor writes in this form reaches anybody. `page` is the page's address; `doc` the whole page, which may name the old site's address as its own. */
function goesNowhere(form, doc, page) {
  const marks = `${marksOf(form)} ${findAll(form, n => n.tagName === 'div').slice(0, 12).map(marksOf).join(' ')} ${(form.attrs || []).filter(a => /^data-(name|wf)/.test(a.name)).map(a => a.name).join(' ')}`;
  if ((form.attrs || []).some(a => /^(data-)?netlify$|^data-(formspree|static-form)|^hx-(post|get|put)$/.test(a.name))) return false;
  if ((attrOf(form, 'method') || '').toLowerCase() === 'dialog') return false;
  const action = (attrOf(form, 'action') || '').trim();
  const builders = BUILDER_FORM.test(marks);
  let to = null;
  if (action && !/^(#|javascript:)/i.test(action)) {
    try { to = new URL(action, page); } catch { return false; }
    if (!/^https?:$/.test(to.protocol)) return false;   // mailto: opens the visitor's own mail
    const link = find(doc, n => n.tagName === 'link' && /\bcanonical\b/i.test(attrOf(n, 'rel') || ''));
    let old = ''; try { old = bare(new URL(attrOf(link, 'href'), page).host); } catch { /* the page names no address of its own */ }
    const here = bare(new URL(page).host), host = bare(to.host);
    if (BUILDER_HOST.test(host) || (host === old && host !== here)) return true;
    if (host !== here) return false;   // another service, which goes on working
    if (BUILDER_PATH.test(to.pathname)) return true;
    if (PROGRAM.test(to.pathname)) return false;
  }
  if (builders) return true;
  if (attrOf(form, 'onsubmit') || runsScripts(doc)) return false;
  // Whoever wrote a form that posts, or one with an address on this site, may well have a program behind it, which the page does not show.
  return isCopy(doc) || (!to && (attrOf(form, 'method') || 'get').toLowerCase() !== 'post');
}

/** True when it is a form for something else than writing to the owner: a search, a sign-in, a shop, a comment, or the one form some sites put round a whole page. */
function forSomethingElse(form, asked) {
  const words = `${marksOf(form)} ${attrOf(form, 'action') || ''}`;
  const all = controlsOf(form);
  if (all.some(n => typeOf(n) === 'password') || SIGN_IN.test(words)) return true;
  if (find(form, n => ['main', 'nav', 'header', 'footer'].includes(n.tagName)) || all.some(n => nameOf(n) === '__VIEWSTATE')) return true;
  if ((attrOf(form, 'role') || '').toLowerCase() === 'search' || all.some(n => typeOf(n) === 'search' || nameOf(n) === 's') || SEARCH.test(words)) return true;
  if (SHOP.test(words.replace(/_/g, '-')) || SHOP.test(words) || all.some(n => /^cc-/i.test(attrOf(n, 'autocomplete') || '') || CARD.test(marksOf(n).replace(/[_[\]]+/g, ' ')) || /add.?to.?(cart|basket)/i.test(`${nameOf(n)} ${n.tagName === 'button' ? textOf(n) : attrOf(n, 'value') || ''}`))) return true;
  if (/wp-comments-post|\bcomment-?form\b/i.test(words)) return true;
  // One box that asks for no address and no message (a postcode, a word to look up), or only boxes to tick and choose from: a tool of the page.
  return !asked.some(f => ['email', 'tel', 'textarea'].includes(f.type)) && asked.filter(f => f.type === 'text').length < 2;
}

// ─── What does it ask? ───────────────────────────────────────────────────────

const STAR = /\s*(\*|\(\s*required\s*\))\s*/gi;
const starred = (words) => /\*|\(\s*required\s*\)/i.test(words || '');
/** What a placeholder asks for: "Type your message here..." is Message. One that is an example ("jane@example.com") asks nothing. */
const fromHint = (hint) => { const s = /@|\.com\b/.test(hint) ? '' : oneLine(hint).replace(/^(please )?(type|enter|write|add)( in)? (your|an?|the) /i, '').replace(/ here(?=\W*$)/i, ''); return s && s[0].toUpperCase() + s.slice(1); };
/** Words as a label: no star, no colon, no trailing dots. */
const asLabel = (words) => oneLine(String(words || '').replace(STAR, ' ')).replace(/\s*(:|\.{2,}|…)$/, '').slice(0, 200).trim();
const hasWord = (s) => /\p{L}{2}|\p{L}$/u.test(s || '');
/** The words of a label without those of the boxes in it (the choices of a dropdown, the words of a button). */
function wordsBut(n) {
  let out = '';
  walk(n, x => { if (isEl(x) && (CONTROL.has(x.tagName) || ['script', 'style', 'svg', 'noscript'].includes(x.tagName))) return false; out += x.nodeName === '#text' ? x.value : isEl(x) ? ' ' : ''; });
  return oneLine(out);
}
const up = (n, form, test) => { for (let x = n.parentNode; x && x !== form.parentNode; x = x.parentNode) if (isEl(x) && test(x)) return x; return null; };

/** A box's own name in words: "first-name" is First name. '' for a name only a machine reads ("input_4", "wpforms[fields][2]"). */
function fromName(name) {
  const s = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^\p{L}\d]+/gu, ' ').trim();
  if (!hasWord(s) || /\d/.test(s) || /^(input|field|text|form|your)$/i.test(s) || s.split(' ').some(w => w.length > 20)) return '';
  return s[0].toUpperCase() + s.slice(1).toLowerCase();
}
const BY_TYPE = { email: 'Email', tel: 'Phone', textarea: 'Message', date: 'Date' };

const EMAIL_WORDS = /^(your |my )?e-?mail( address)?$/i, PHONE_WORDS = /^(your |my )?(tele)?(phone|mobile|cell)( (phone|number|no\.?))*$/i;
/** The panel's own kinds of question (FORM_TYPES). An old form often says "text" and means an email address. */
function kindOf(n, label) {
  const t = typeOf(n);
  if (['email', 'tel', 'date', 'textarea', 'checkbox'].includes(t)) return t;
  if (t === 'select' || t === 'radio') return 'select';
  return EMAIL_WORDS.test(label) ? 'email' : PHONE_WORDS.test(label) ? 'tel' : 'text';
}

// A trap for robots: a box a person never sees, with a name that asks to be filled in.
const TRAP = /honey|\bhp\b|[_-]hp\b|\bhp[_-]|gotcha|bot-?field|gform_validation_container|leave.{0,12}(blank|empty)|fax_number_alt/i;
const HIDES = /display:\s*none|visibility:\s*hidden|(left|top|text-indent):\s*-\d{3,}/i;
const TOKEN = /captcha|turnstile|_wpnonce/i;
const isHidden = (n, form) => { const off = (x) => attrOf(x, 'hidden') !== undefined || HIDES.test(attrOf(x, 'style') || '') || TRAP.test(marksOf(x)); return off(n) || !!up(n, form, x => x !== form && off(x)); };

/**
 * The questions of a form: { fields, left }. `left` are the labels of those a Kiln form cannot ask (a file).
 * `unseen` has the places, among the form's controls, of the boxes that the browser shows nobody.
 */
function questionsOf(form, unseen) {
  const all = controlsOf(form), fields = [], left = [], done = new Set();
  const asked = all.filter((n, i) => isAsked(n) && !isHidden(n, form) && !unseen.has(i));
  const byId = (id) => id && find(form, n => attrOf(n, 'id') === id);
  const said = (n) => oneLine((attrOf(n, 'aria-labelledby') || '').split(/\s+/).map(id => { const x = byId(id); return x ? wordsBut(x) : ''; }).join(' ')) || attrOf(n, 'aria-label') || '';
  /** The words beside a box that has no label: those of the smallest part of the form that holds this box alone. */
  const beside = (n) => {
    const part = up(n, form, x => hasWord(wordsBut(x)) || controlsOf(x).filter(isAsked).length > 1);
    const words = part && part !== form && controlsOf(part).filter(isAsked).length === 1 ? wordsBut(part) : '';
    return words.length <= 80 ? words : '';
  };
  /** Its label as the page has it: the first of these that has a word in it. */
  const rawLabel = (n) => {
    const id = attrOf(n, 'id'), tied = id && find(form, x => x.tagName === 'label' && attrOf(x, 'for') === id), round = up(n, form, x => x.tagName === 'label');
    return [tied && wordsBut(tied), round && wordsBut(round), said(n), beside(n), fromHint(attrOf(n, 'placeholder') || '')].find(hasWord) || '';
  };
  const labelOf = (n) => asLabel(rawLabel(n)) || fromName(nameOf(n)) || BY_TYPE[typeOf(n)] || '';
  const must = (n) => attrOf(n, 'required') !== undefined || attrOf(n, 'aria-required') === 'true' || starred(rawLabel(n))
    || !!up(n, form, x => x !== form && classesOf(x).some(c => /^(is-|field-)?required$/i.test(c)) && controlsOf(x).filter(isAsked).length === 1);
  /** The question over a group of boxes: the fieldset's legend, or the name of the group. */
  const groupOf = (n) => up(n, form, x => x !== form && (x.tagName === 'fieldset' || /^(radio)?group$/.test(attrOf(x, 'role') || '')));
  const questionOver = (g) => { const legend = g && find(g, x => x.tagName === 'legend'); return g ? (legend ? wordsBut(legend) : said(g)) : ''; };
  const add = (label, type, required, more = {}) => fields.push({ label: label || `Question ${fields.length + 1}`, type, required, ...more });

  for (const n of asked) {
    if (done.has(n)) continue;
    const t = typeOf(n), group = groupOf(n), mates = group ? asked.filter(x => within(group, x)) : [], over = questionOver(group);
    if (TOKEN.test(marksOf(n))) { if (hasWord(asLabel(rawLabel(n)))) left.push(asLabel(rawLabel(n))); continue; }
    if (t === 'file') { left.push(labelOf(n) || 'A file'); continue; }
    if (t === 'radio') {
      const same = asked.filter(x => typeOf(x) === 'radio' && (nameOf(n) ? nameOf(x) === nameOf(n) : mates.includes(x) || x === n));
      same.forEach(x => done.add(x));
      add(asLabel(over) || fromName(nameOf(n)), 'select', same.some(must) || starred(over), { options: same.map(x => asLabel(rawLabel(x)) || attrOf(x, 'value') || '').filter(Boolean) });
      continue;
    }
    if (t === 'checkbox') {   // one box to tick each, since a Kiln form has no list of them; the question they answer goes in front
      const own = labelOf(n), q = mates.length && mates.every(x => ['checkbox', 'radio'].includes(typeOf(x))) ? asLabel(over) : '';
      add(q && q !== own ? asLabel(`${q}${/[?!.]$/.test(q) ? '' : ':'} ${own}`) : own, 'checkbox', must(n));
      continue;
    }
    if (n.tagName === 'select') {
      const options = findAll(n, x => x.tagName === 'option').filter((o, i) => !(i === 0 && (attrOf(o, 'value') === '' || attrOf(o, 'disabled') !== undefined || /^\W*((please )?(select|choose|pick)\b.*)?$/i.test(textOf(o))))).map(o => textOf(o)).filter(Boolean);
      // A list of every country is more than a dropdown here holds (50): asked as words.
      add(labelOf(n), options.length && options.length <= 50 ? 'select' : 'text', must(n), options.length && options.length <= 50 ? { options } : {});
      continue;
    }
    // A phone number or a day in three boxes ("(###)", "MM"): one question.
    const parts = over && mates.length > 1 && mates.length <= 4 && mates.every(x => ['text', 'tel', 'number'].includes(typeOf(x)) && (!hasWord(rawLabel(x)) || /^(mm|dd|yyyy|month|day|year|country)$/i.test(asLabel(rawLabel(x)))));
    if (parts) {
      mates.forEach(x => done.add(x));
      add(asLabel(over), mates.some(x => /^(mm|month)$/i.test(asLabel(rawLabel(x)))) ? 'date' : kindOf({ tagName: 'input', attrs: [] }, asLabel(over)), mates.some(must) || starred(over) || classesOf(group).includes('required'));
      continue;
    }
    const label = labelOf(n);
    add(/^(first|middle|last)$/i.test(label) ? `${label} name` : label, kindOf(n, label), must(n));
  }
  return { fields, left };
}

/** The words on the button that sends it. */
function buttonOf(form) {
  const all = controlsOf(form).filter(n => n.tagName === 'button' || ['submit', 'image', 'button'].includes(typeOf(n)));
  const kind = (n) => (attrOf(n, 'type') || (n.tagName === 'button' ? 'submit' : '')).toLowerCase();
  const send = all.find(n => ['submit', 'image'].includes(kind(n))) || all.filter(n => kind(n) === 'button').at(-1);
  const words = send ? (send.tagName === 'button' ? textOf(send) : attrOf(send, 'value') || attrOf(send, 'alt')) || attrOf(send, 'aria-label') : '';
  return hasWord(words) ? oneLine(words).slice(0, 80) : 'Send';
}

// What a form says once it is sent, or when a box is left empty. The new form has words of its own for both.
const SAID_LATER = /\b(success|error|fail(ed|ure)?|done|response|validation|thank-?you|message-sent|confirmation|screen-reader|sr-only|visually-hidden)\b/i;

/**
 * What the form shows besides its questions, and that stays on the page with the new form (engine.js oldFormSwap):
 *   above   before the first question: a heading, a line that says what it is for, a picture;
 *   below   after the last one: the note that says what is done with the answers, or whom to call. It may have to be
 *           there by law, so it never goes silently.
 * Elements of the file, whole. What stands between two questions belongs to one of them and goes with it.
 */
export function wordsKept(form) {
  const asked = controlsOf(form).filter(isAsked), first = asked[0], last = asked.at(-1);
  const kept = { above: [], below: [] };
  let where = 'above';
  const look = (n) => {
    if (n === first || n === last) { where = n === last ? 'below' : 'between'; return; }
    if (within(n, first) || within(n, last)) { els(n).forEach(look); return; }
    if (CONTROL.has(n.tagName) || ['label', 'legend', 'script', 'style', 'noscript', 'template'].includes(n.tagName) || HIDES.test(attrOf(n, 'style') || '') || attrOf(n, 'hidden') !== undefined) return;
    if (find(n, x => CONTROL.has(x.tagName) || x.tagName === 'label')) { els(n).forEach(look); return; }
    if (where === 'between') return;
    const words = textOf(n), linked = !!find(n, x => x.tagName === 'a' && attrOf(x, 'href') !== undefined && hasWord(textOf(x)));
    if (starred(words) || (/\brequired\b/i.test(words) && where === 'above')) { els(n).forEach(look); return; }   // "* required": the new form says that its own way
    if (where === 'below' && (SAID_LATER.test(marksOf(n)) || /^(alert|status)$/.test(attrOf(n, 'role') || '') || attrOf(n, 'aria-live') !== undefined || /^(thanks|thank you)\b/i.test(words))) return;
    if (find(n, x => HEADING.test(x.tagName) || x.tagName === 'img') ? hasWord(words) || !!find(n, x => x.tagName === 'img') : linked || words.split(' ').length >= 4) kept[where].push(n);
  };
  if (first) look(form);
  const whole = (list) => list.filter(n => n.sourceCodeLocation?.endOffset != null);
  return { above: whole(kept.above), below: whole(kept.below) };
}

/** What to call it: the heading in it or over it, in the same part of the page, or else the page's own name. */
function nameFor(form, doc) {
  const heads = (root) => findAll(root, n => HEADING.test(n.tagName) && hasWord(textOf(n)) && textOf(n).length <= 60);   // a longer one is a sentence, not a name
  const at = (n) => n.sourceCodeLocation?.startOffset ?? 0;
  const first = controlsOf(form).find(isAsked);
  const inside = heads(form).filter(h => !first || at(h) < at(first)).at(-1);
  const part = up(form, doc, n => ['section', 'footer', 'aside', 'article', 'header', 'main', 'dialog', 'body'].includes(n.tagName));
  const over = inside || (part && part.tagName !== 'body' ? heads(part).filter(h => at(h) < at(form)).at(-1) : null);
  const title = find(doc, n => n.tagName === 'title');
  const page = title ? oneLine((title.childNodes || []).map(c => c.value || '').join('')).split(/\s+[|–—·•-]\s+/)[0] : '';
  return ((over && asLabel(textOf(over))) || page || 'Contact').slice(0, 100).trim();
}

/**
 * The old form at `at` ({ nth, sign }, engine.js findOldForm) in the page's file, when it goes nowhere and a Kiln form
 * can take its place: { name, button, fields, left }. Null for every other form, and nothing is said about it then.
 * `page` is the page's address, `unseen` the places of the boxes the browser shows nobody.
 */
export function readOldForm(raw, at, { page, unseen = new Set() }) {
  const form = findOldForm(raw, at);
  if (!form) return null;
  let doc = form;
  while (doc.parentNode) doc = doc.parentNode;
  const { fields, left } = questionsOf(form, unseen);
  if (!fields.length || forSomethingElse(form, fields) || !goesNowhere(form, doc, page)) return null;
  return { name: nameFor(form, doc), button: buttonOf(form), fields, left };
}

/** What the status line says when such a form is pressed. */
export const oldFormLine = (canMake) => `This form does not send anywhere.${canMake ? '' : ' Ask the site’s owner.'}`;
export const MAKE_IT_WORK = 'Make it work';

/** The one line in the panel about what a Kiln form cannot ask: '' when nothing the visitor saw is left out. */
export function leftOutLine(left) {
  if (!left.length) return '';
  const names = left.map(l => `“${l}”`), list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `The new form cannot ask for ${list}.`;
}
