/**
 * The page's own words in plain elements: what a price, an opening hour or a
 * phone number looks like, and which parts of a page are not its words at all.
 *
 * A small business writes "$25" in a span, "9am to 5pm" in a box and its
 * phone number in a link in the footer. None of those is a paragraph, so the
 * first pass (autotag.js) went past them, and they are what an owner most
 * often wants to change. autotag.js finds the elements and gives them their
 * names; every question about the words themselves is answered here.
 *
 * Reads a parsed page (parse5) and changes nothing. No imports.
 */

export const attrOf = (node, name) => node.attrs?.find(a => a.name === name)?.value;

export function elementChildren(node) {
  return (node.childNodes || []).filter(n => n.tagName);
}

export function textOf(node) {
  let out = '';
  (function walk(n) {
    if (n.nodeName === '#text') out += n.value;
    for (const c of n.childNodes || []) walk(c);
  })(node);
  return out.replace(/\s+/g, ' ').trim();
}

// What stands in the page's file and is code, not words on the page.
const CODE_TAGS = new Set(['script', 'style', 'template', 'noscript']);

/** The same with a line break read as a space: "12 Peach Street<br>Atlanta" is two lines, not "StreetAtlanta". Code in it is no words. */
export function wordsOf(node) {
  let out = '';
  (function walk(n) {
    if (CODE_TAGS.has(n.tagName)) return;
    if (n.nodeName === '#text') out += n.value;
    if (n.tagName === 'br') out += ' ';
    for (const c of n.childNodes || []) walk(c);
  })(node);
  return out.replace(/\s+/g, ' ').trim();
}

const classesOf = (node) => (attrOf(node, 'class') || '').split(/\s+/).filter(Boolean);
/** The classes and the id of a part, in lower case. */
const tokensOf = (node) => [...classesOf(node), attrOf(node, 'id')].filter(Boolean).map(t => t.toLowerCase());

// ── What an owner comes to change ────────────────────────────────────────────

const PRICE = /[$£€¥₹]\s?\d|\d\s?[€£](?!\w)|\d\s?(?:usd|eur|gbp|cad|aud|chf|kr|zł)\b/i;
const CLOCK = /\b\d{1,2}(?:[:.]\d{2})?\s?(?:am|pm|a\.m\.|p\.m\.)(?![\p{L}\d])|\b(?:[01]\d|2[0-3]):[0-5]\d\b|\b\d{1,2}:[0-5]\d\s?(?:-|–|—|to|until)\s?\d{1,2}:[0-5]\d\b/iu;
const DAY = /\b(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:days?)?\b/i;
const HOURS = /\bclosed\b|\bopen\b|\b24 hours\b|\b24\/7\b|\d\s?(?:-|–|—|to)\s?\d/i;
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i;
const PHONE = /(?:^|[^\d$£€.,/-])((?:\+|\(|\d)[\d\s().-]{7,18}\d)(?![\d/-])/g;
const STREET = /\b\d{1,5}[a-z]?,?\s+(?:[\p{L}\d.'’-]+\s+){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|highway|hwy|parkway|pkwy|square|terrace|suite|ste|way)\b\.?(?!\p{L})/iu;
const TOWN = /\b[A-Z][\p{L}.' -]+,?\s+[A-Z]{2}\s+\d{5}(?:-\d{4})?\b|\b[A-Z]{1,2}\d[A-Z\d]?\s\d[A-Z]{2}\b/u;

/** A run of digits long enough to call: with an area code, or written the way a number at home is (0..., +...). */
function hasPhone(text) {
  for (const m of text.matchAll(PHONE)) {
    const run = m[1], digits = run.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 15) continue;
    if (/^(?:19|20)\d\d\s?[-–]\s?(?:19|20)\d\d/.test(run)) continue;   // two years
    if (/^[+(0]/.test(run) || /^1?[\s.-]?\d{3}[\s.)-]+\d{3}[\s.-]+\d{4}$/.test(run) || digits.length === 10) return true;
  }
  return false;
}

const DAYS_ONLY = new RegExp(`^(?:${DAY.source}|\\band\\b|\\bto\\b|\\bthru\\b|\\bthrough\\b|[\\s:.,&/–—-])+$`, 'i');
/** Nothing but days: "Mon – Wed", "Saturday:". */
const onlyDays = (text) => DAY.test(text) && DAYS_ONLY.test(text);
/** True for the "Closed" of a table of opening hours: a day stands before it. */
export function closedThatDay(node, text) {
  if (!/^closed\b[^\d]{0,20}$/i.test(text) || RIGHT_NOW.test(text) || !node.parentNode) return false;
  const all = elementChildren(node.parentNode);
  return all.slice(0, all.indexOf(node)).some(n => onlyDays(textOf(n)));
}

/**
 * What kind of fact some words hold: 'price', 'hours', 'time', 'days',
 * 'phone', 'email', 'address', or null for none.
 */
export function factOf(words) {
  const text = String(words).slice(0, 2000);   // a price is near the start of anything short enough to be one part
  if (PRICE.test(text)) return 'price';
  if (CLOCK.test(text)) return DAY.test(text) || /\d\D{0,8}(?:-|–|—|\bto\b|\buntil\b)/i.test(text) || /\b(?:open|closed|hours)\b/i.test(text) ? 'hours' : 'time';
  if (DAY.test(text) && HOURS.test(text) && text.length <= 120) return 'hours';
  if (onlyDays(text)) return 'days';
  if (EMAIL.test(text)) return 'email';
  if (hasPhone(text)) return 'phone';
  if (STREET.test(text) || TOWN.test(text)) return 'address';
  return null;
}

// ── What is not the page's words ─────────────────────────────────────────────

// fa  fas  fa-solid  material-icons  material-symbols-outlined  glyphicon-star  bi-phone  icon
const ICON_CLASS = /^(?:fa[srlbdt]?|fa-[\w-]+|material-(?:icons|symbols)(?:-[\w-]+)?|google-symbols|glyphicon(?:-[\w-]+)?|bi(?:-[\w-]+)?|mdi(?:-[\w-]+)?|dashicons(?:-[\w-]+)?|lucide(?:-[\w-]+)?|ph(?:-[\w-]+)?|ti(?:-[\w-]+)?|icomoon|iconfont|icon|icons|emoji)$/;
/** An icon that is written as a word in an icon font ("arrow_forward", "phone"), or an element that draws one. */
export function isIcon(node) {
  const words = textOf(node);
  if (/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(words)) return true;
  if (words && !/^[a-z0-9_]+$/.test(words)) return false;   // real words in a box that is called "icon"
  const named = tokensOf(node);
  return named.some(t => ICON_CLASS.test(t)) || (!!words && node.tagName !== 'td' && named.some(t => /(?:^|[-_])icons?(?:[-_]|$)/.test(t)));
}

// Only a screen reader says these; nobody sees them, so nobody can click them.
const UNSEEN_CLASS = /^(?:sr-only|screen-reader(?:-[\w-]+)?|visually-?hidden|a11y-hidden|assistive-text|skip-link|skip-to-[\w-]+)$/;

// A part that a script keeps up to date, or a tool of the page. What is
// changed in the file here is written over the moment the page opens, or was
// never the page's own words: a count, a clock, a basket, a cookie notice.
// "cookies" and "cart" alone are not enough: a bakery sells cookies, and a
// coffee cart is a business.
const WORKING_PART = /(?:^|[-_])(?:counter|countdown|countup|odometer|timer|ticker|loader|loading|preloader|spinner|skeleton|toast|snackbar|captcha|pager|pagination|breadcrumbs?|dots|indicators?)(?:[-_]|$)/;
const COOKIE_NOTICE = /cookie[-_]?(?:banner|notice|consent|bar|law|pop-?up|modal|policy|settings|message|info|overlay|script|yes|bot)|(?:^|[-_])(?:consent|gdpr|ccpa)(?:[-_]|$)|^(?:onetrust|ot-sdk|cky|cmplz|iubenda|usercentrics|cc-window|cc-banner|cybotcookie)/;
const BASKET = /^(?:mini|side|shopping|floating|header|site-header)?[-_]?cart$|(?:^|[-_])(?:mini|side|shopping)[-_]?cart(?:[-_]|$)|(?:^|[-_])cart[-_]?(?:count|total|subtotal|drawer|items?|contents|widget|toggle|quantity)(?:[-_]|$)/;
const LANGUAGES = /(?:^|[-_])(?:lang|language|languages|locale)[-_]?(?:switcher|switch|selector|picker|menu|list|toggle|nav)|^(?:wpml-ls|trp-language|gtranslate|gt_|weglot|goog-te|google_translate|skiptranslate|pll-)/;
// WordPress puts the form for a comment, and its own words over it, in here.
const COMMENT_FORM = /^(?:respond|comment-respond|comment-reply[\w-]*|reply-title)$/;
const SITE_MENU = /(?:^|[-_])(?:nav|navbar|navigation|navmenu|nav-?menu|mega-?menu|mobile-?menu|off-?canvas)(?:[-_]|$)/;

const WORKING_ROLES = new Set(['status', 'timer', 'alert', 'log', 'marquee', 'progressbar', 'navigation', 'menu', 'menubar', 'menuitem',
  'search', 'tablist', 'tab', 'button', 'switch', 'listbox', 'combobox', 'option', 'tooltip', 'slider', 'spinbutton', 'img', 'toolbar']);
// Filled in by the page's own code when it opens.
const FILLED_ATTRS = ['x-text', 'x-html', 'v-text', 'v-html', 'ng-bind', 'ng-bind-html', 'data-bind', 'data-cfemail', 'data-count', 'data-countup',
  'data-count-to', 'data-to-value', 'data-counter', 'data-i18n'];
const SWITCHES = ['aria-expanded', 'aria-haspopup', 'aria-pressed', 'aria-selected', 'data-toggle', 'data-bs-toggle'];
const WORKING_TAGS = new Set(['nav', 'button', 'label', 'select', 'datalist', 'textarea', 'output', 'progress', 'meter', 'dialog', 'summary',
  'object', 'iframe', 'canvas', 'video', 'audio', 'math', 'pre', 'legend', 'title', 'head']);

/** How many letters and digits `node` has, and how many of them are in links. */
function letters(node) {
  let all = 0, linked = 0;
  (function walk(x, inLink) {
    if (x.nodeName === '#text') { const n = x.value.replace(/\s/g, '').length; all += n; if (inLink) linked += n; }
    for (const c of x.childNodes || []) walk(c, inLink || x.tagName === 'a');
  })(node, false);
  return { all, linked };
}
/** More than half of what it says is links: a menu, not words. */
export function mostlyLinks(node) {
  const { all, linked } = letters(node);
  return linked * 2 > all;
}

/**
 * Switched off in the file: a tool's own window or notice. One of several
 * alike of which another is shown is a tab, such as the second page of a
 * menu, and is read like any other part.
 */
function outOfSight(node) {
  const off = (n) => /display:\s*none/i.test(attrOf(n, 'style') || '');
  if (!off(node) || attrOf(node, 'role') === 'tabpanel') return false;
  const own = classesOf(node);
  return !elementChildren(node.parentNode).some(n => n !== node && n.tagName === node.tagName && !off(n) && classesOf(n).some(c => own.includes(c)));
}

/**
 * True for a part whose words are not the page's own, so nothing in it is
 * looked at: menus, tools, icons, what only a screen reader says, and what a
 * script keeps up to date.
 */
export function notItsWords(node) {
  if (WORKING_TAGS.has(node.tagName)) return true;
  const role = (attrOf(node, 'role') || '').toLowerCase();
  if (WORKING_ROLES.has(role)) return true;
  if (attrOf(node, 'aria-hidden') === 'true') return true;
  const live = attrOf(node, 'aria-live');
  if (live !== undefined && live !== 'off') return true;
  if (/breadcrumb/i.test(attrOf(node, 'aria-label') || '')) return true;
  if (outOfSight(node)) return true;
  if (FILLED_ATTRS.some(a => attrOf(node, a) !== undefined) || SWITCHES.some(a => attrOf(node, a) !== undefined)) return true;
  const named = tokensOf(node);
  if (named.some(t => UNSEEN_CLASS.test(t) || WORKING_PART.test(t) || COOKIE_NOTICE.test(t) || BASKET.test(t) || LANGUAGES.test(t) || COMMENT_FORM.test(t) || t === '__cf_email__')) return true;
  // A menu holds its links. A link of its own with "text-nav" on it only has the menu's letters.
  if (elementChildren(node).length && named.some(t => SITE_MENU.test(t) && !/^(?:text|font|has|with|no)-/.test(t))) return true;
  // "menu" is the site's menu when it is links, and a restaurant's when it is dishes.
  if (named.some(t => /(?:^|[-_])menu(?:[-_]|$)/.test(t)) && mostlyLinks(node)) return true;
  return isIcon(node);
}

const WRITES = /\b(?:textContent|innerText|innerHTML)\s*\+?=(?!=)|\.(?:text|html)\(\s*[^)\s]|\.(?:replaceChildren|insertAdjacentText|insertAdjacentHTML)\(/;
const FOUND_BY_ID = /getElementById\(\s*['"`]([\w-]+)['"`]|(?:querySelector(?:All)?|\$|jQuery)\(\s*['"`]#([\w-]+)['"`]/g;
const FOUND_BY_CLASS = /(?:(?<![\w$])([\w$]{1,60})\s*=\s*)?(?:(?<![\w$.])[\w$.]{1,60}\.)?(?:getElementsByClassName\(\s*['"`]|(?:querySelector(?:All)?|\$|jQuery)\(\s*['"`]\.)([\w-]+)['"`]\s*\)/g;

/**
 * What code written in the page puts words into: { ids, classes }.
 *
 * An id is one part's own, so every id such code asks for is left alone. A
 * class is often there for its looks, and asked for to move or to open
 * something: it counts only where the words are written to what was found by
 * it, in the same breath (`querySelector('.total').textContent = ...`) or by
 * the name it was given (`const total = ...; total.textContent = ...`).
 */
export function filledByScripts(doc) {
  const ids = new Set(), classes = new Set();
  (function walk(n) {
    if (n.tagName === 'script') {
      const code = textOf(n).slice(0, 200000);
      if (!WRITES.test(code)) return;
      for (const m of code.matchAll(FOUND_BY_ID)) ids.add(m[1] || m[2]);
      for (const m of code.matchAll(FOUND_BY_CLASS)) {
        const [all, name, cls] = m, next = code.slice(m.index + all.length, m.index + all.length + 160);
        const same = /^[^;]*/.exec(next)[0];
        const later = name && [...code.matchAll(new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?:\\[[^\\]]{1,20}\\])?(\\.[^;]{0,160})`, 'g'))].some(x => WRITES.test(x[1]));
        if (WRITES.test(same) || later) classes.add(cls);
      }
      return;
    }
    for (const c of n.childNodes || []) walk(c);
  })(doc);
  return { ids, classes };
}
/** True for a part such code fills in. */
export const isFilledBy = ({ ids, classes }, node) => ids.has(attrOf(node, 'id')) || (classes.size > 0 && classesOf(node).some(c => classes.has(c)));

// Said by a tool of the page, not by the page.
const TOOL_WORDS = /^(?:(?:open |close |main |site )?menu|close|next|prev|previous|back|back to top|scroll|scroll down|scroll to \w+|skip to .{1,30}|play|pause|mute|unmute|search|toggle .{1,30}|loading|please wait|sold by|share|tweet|pin it|\[email protected\])\W*$/i;
// "Open now", "Closed · opens tomorrow 7am": worked out from the clock by a script.
const RIGHT_NOW = /^(?:we(?:'|’)?re |currently |now )?(?:open|closed)\b.{0,3}(?:now\b|(?:re-?)?(?:opens|closes|opening|closing)\b)/i;
const COPYRIGHT = /©|\(c\)\s*\d{4}|\bcopyright\b|all rights reserved/i;

/**
 * Whether some words are worth marking. `fact` is what factOf says of them,
 * `cell` that they are in a table or a list of terms, where a bare number
 * means something ("12" under "Seats"). Anywhere else a bare number is a
 * slide's, a step's or a page's ("1 / 5", "03").
 */
export function isWorded(text, { fact = null, cell = false } = {}) {
  if (/\{\{|\}\}|\{%|%\}|<%|%>|\$\{|^\[\/?\w+[^\]]*(?:=|\]$)/.test(text)) return false;   // a template's place holder, a plugin's [short_code]
  if (TOOL_WORDS.test(text) || RIGHT_NOW.test(text)) return false;
  if (/^[$£€]\s?0(?:[.,]0+)?$/.test(text)) return false;   // a sum that a script works out
  if (fact) return true;
  if (COPYRIGHT.test(text)) return false;
  if (/^\W*\d+\s*(?:\/|of|von|de)\s*\d+\W*$/i.test(text)) return false;
  if (/\p{L}{2}/u.test(text)) return true;
  if (!/\d/.test(text)) return false;
  return cell || /\d[%+]|\d,\d{3}|\d\s?[km]\b/i.test(text);
}

// ── A name for it ────────────────────────────────────────────────────────────

/**
 * The words of a text that make a name: no numbers, no signs, no "am", "pm",
 * unit or address of a mailbox. "Latte $4.50" gives "Latte"; "$4.50" and
 * "12 min" give ''.
 */
export function nameWords(text) {
  return String(text).slice(0, 500).replace(/\S+@\S+/g, ' ').replace(/['’]/g, '').split(/[^\p{L}\d]+/u)
    .filter(w => /\p{L}{2}/u.test(w) && !/\d/.test(w) && !/^(?:am|pm|usd|eur|gbp|cad|aud|the|and|to|from|at|or|of|until|for|mins?|minutes|hrs?|mi|miles|km|oz|lbs?|kg|ml|ft|sq|sqft|pcs)$/i.test(w))
    .slice(0, 3).join(' ');
}

const HEADS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dt', 'th', 'strong', 'b']);
/**
 * What a number on its own is about, in the words beside it: the dish before
 * its price, the day before its hours, the first cell of its row. Looked for
 * among the parts beside it, then beside what holds it, no further than a
 * card or a row away. '' when nothing near says.
 */
export function wordsBeside(node, stop) {
  for (let x = node, up = 0; x.parentNode && x !== stop && up < 4; x = x.parentNode, up++) {
    const all = elementChildren(x.parentNode).filter(n => n === x || !CODE_TAGS.has(n.tagName)), i = all.indexOf(x);
    if (up && (all.length > 12 && !['dl', 'tr'].includes(x.parentNode.tagName))) return '';
    const before = all.slice(0, i).reverse(), after = all.slice(i + 1);
    const says = (n) => { const t = wordsOf(n); return t.length <= 90 ? nameWords(t) : ''; };
    const head = (list) => { for (const n of list) { const w = HEADS.has(n.tagName) ? says(n) : ''; if (w) return w; } return ''; };
    const plain = (list) => { for (const n of list) { const w = says(n); if (w) return w; } return ''; };
    // A row or a card says what it is about first; a long run says it just before.
    const found = head(before) || plain(all.length <= 5 || x.parentNode.tagName === 'tr' ? before.slice().reverse() : before) || head(after) || (up ? '' : plain(after));
    if (found) return found;
    if (['section', 'article', 'main', 'body', 'table', 'footer', 'header'].includes(x.parentNode.tagName)) return '';
  }
  return '';
}
