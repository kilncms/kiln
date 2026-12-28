#!/usr/bin/env node
/**
 * ui-check — drive the editor in a real browser and check the first minute of
 * editing: can a person find what is editable, make an edit, and publish it,
 * with none of Kiln's own interface sitting on top of another part of it.
 *
 *   node scripts/ui-check.mjs http://localhost:8774/ [--shots <dir>] [--only <pass>]
 *
 * The URL is a locally served site in sandbox mode (`sandbox: true` in its
 * kiln-config.js), with the bundles from dist/ copied into its assets. Nothing
 * outside that server is contacted: every other request is blocked, and each
 * one counts as a failure unless it is a stylesheet the site's own page asks
 * for in its own file (its fonts, say), which is not Kiln's doing.
 *
 * Runs at 1440x900, 390x844 and 360x740, twice each — as a returning visitor
 * and as a first-time one (who gets the demo guide on top of everything else).
 * Then once more at 1440 and 390 as a signed-in editor on a real (not sandbox)
 * site, with the worker played by this script: the demo-only parts must be
 * absent, the edit kept in the browser must name its page and what the part
 * held before, Publish must send the commit, and a refused upload must say why.
 * In sandbox mode again, the safety net: in each list a block is removed,
 * added, moved and duplicated, and after each Undo and Redo every block must
 * be there to be seen, the same elements as before. Removing asks nothing in a
 * browser box and offers its own Undo. Then what a nervous person tries next:
 * Save as draft (kept, offered back), a reload with an edit unpublished
 * ("Pick up where you left off?"), Schedule and every other menu item (each
 * opens its dialog and says what a real site does, never an error), History
 * (publish twice, get the first one back), the ✨ button, and the names a
 * person reads. On a phone: nothing of Kiln's lies on the page's buttons, on
 * the menu's items or on a list's words. The link button opens the editor's
 * own dialog (never the browser's box) and hands the cursor and the selection
 * back, and a saved draft's choices are each on one line.
 * Then Undo itself ("undo shows"): the page's first heading is edited as soon
 * as the editor is up, while the site may still be animating in. After Undo,
 * Redo, Esc, "Drop" in the publish sheet and both of History's ways back, the
 * heading's words can be seen (the computed opacity of the heading and of
 * every element inside it is 1), and what Publish writes for it holds no
 * opacity, transform or style a script put there, before and after a reload.
 * Then the rest of what a first-time client met ("first edits"): a price
 * changed in a list and a block added to the same list are both named in the
 * publish sheet, and the number on Publish is the number of things the sheet
 * lists, through an add, a move, a removal and an Undo; a tap on a copy of an
 * editable part that is not itself editable says where the editable one is,
 * and "Show me" goes there; a photo nobody marked says so; the menu is solid
 * enough to read with no blur behind it; "Removed. Undo" is still there five
 * seconds on, and Undo leaves the page where the block comes back; "Start
 * over" and "Delete draft" ask first and say what would go; "Add event" with
 * an empty form says what is missing; Search & jump finds a word deep in a
 * list and a page of the site, and lists no part that does not hold the word;
 * a picture too big for the demo is refused with its size and the limit, and
 * a normal one is published after it.
 * Then the demo's way to get Kiln: once a visitor has published and the card
 * that offers "Put Kiln on my site" has gone, the demo's pill carries the
 * link, fitting beside the pencil.
 * Then what only shows on a real site ("real sites"): a block's buttons are
 * hidden while the block is under a bar the site keeps at the top of the
 * screen; a list is published as the page's file has it, with none of the
 * classes, styles or attributes the site's scripts put on its blocks while
 * the page was open, so that one changed word changes one word in the file;
 * History shows a way back on the page itself, in no frames; and signing out
 * with an edit waiting asks in the editor's own dialog.
 * Then a page a generator built ("generated"), a small one of this script's
 * own on a site in source mode: a field someone else changed is asked about
 * with theirs and yours and each answer does what it says; a failed build's
 * banner lies on nothing else of Kiln's; Search & jump lists the site's real
 * pages and never the sign-in page; a suggest-only and a comment-only editor
 * read what they can do there and are offered nothing that would be refused.
 * Both passes go through the publish sheet (open it, drop one edit, publish)
 * and press Undo; the signed-in pass also has someone else publish in between.
 * A last pass has the worker end the editor's sign-in: on page load the page
 * must say so and /kiln must show the sign-in, and at Publish the edit must
 * stay, come back after signing in again and then be sent; a 500 and a 403
 * must drop neither the sign-in nor the edit.
 * Then the sign-in ends and they find out anywhere else: History, a version
 * (going back to it, naming it), Save as draft, Schedule and its cancel, a
 * comment and a reply, a suggestion, the site's pictures, AI assist, page
 * settings, the site menu, a new page, find and replace, the undo after a
 * publish, or the editor asking by itself. Each must show the same dialog,
 * keep what was typed on screen, and bring back what the saved copy holds.
 * A sign-in that ran out by the browser's own clock must be said once.
 * Then the site owner ("owner"), with the worker playing owner sessions: the
 * browser keeps a session and no GitHub token, nothing is asked of
 * api.github.com, Publish and People & access go through the worker, Sign
 * out ends the session there, an ended session says so, and an owner signed
 * in the old way is moved over (or, with an older worker, carries on as before).
 * An app React draws ("react"): the small app in test/fixtures/react-app.
 * And formatted text from a content file ("formatted"): the toolbar a plain
 * HTML site has, a bold word and a new list item written back as the file's
 * own Markdown with only those lines changed, a table that takes no typing
 * and says why, and Esc.
 * Lists and links ("lists and links"): in a one-paragraph part (a <p> or a
 * heading) the list buttons and the Style menu's formats say why and change
 * nothing; in a rich area a list is made, not nested in its paragraph, with
 * the cursor where it was; a link typed as "example.com" goes to https://,
 * an email address to mailto:, and "about.html" stays as typed.
 * Writing ("writing"): in rich parts of several shapes, the Bullet list and
 * Numbered list buttons on an empty line, a line with words and several lines,
 * pressed once, twice and with Enter, Backspace, Undo and Redo after them; each
 * run ends by typing where the cursor is, and what is kept must be exactly the
 * paragraphs and lists a person sees. The browsers differ here: run it with
 * UI_CHECK_BROWSER=firefox and =webkit too.
 * Pasting ("pasting"): what Word, Google Docs, Pages and another web page put
 * on the clipboard (test/pasted.js) comes into a rich part as headings,
 * paragraphs and lists with none of the look it had; words with no formatting,
 * a paste inside a list and one inside a sentence go where they always did;
 * and what is cut out of a part and pasted back is as it was. Three browsers.
 * The keyboard ("keyboard"): with no mouse, Tab reaches every editable part,
 * each with a focus ring and a name; Enter opens a part as a click does; Tab
 * goes from the box to its toolbar (every button named, Bold saying whether it
 * is on, arrows moving along it), then on to the next part with the edit kept;
 * Esc leaves the box and the keyboard stays on it. Space opens a picture's
 * toolbar and Esc closes it. What would be published holds no tabindex, role
 * or label the editor put there. The publish sheet and People & access are
 * dialogs named by their headings that hold the keyboard and give it back;
 * the Kiln button opens its menu from Enter and Esc closes it.
 * "Make this whole page editable" ("whole page"): with the grant, the bar of
 * make-editable mode offers the button; it asks in the editor's own dialog
 * with what it would mark; confirming makes exactly one write of the page's
 * file, which is the old file with only data-cms marks added, and the page
 * loads again once the site serves it, with every new part editable even
 * though the file is first answered as it was before the write (GitHub does
 * that for a moment); with a change waiting it says to
 * publish or discard first; without the grant, for an editor limited to
 * parts of a page, and in the demo, the button is not there.
 * Forms ("forms"), as the site's owner with the worker and the forms address
 * played by this script: with forms off, the editor asks the service nothing
 * about forms, Add a section offers no Form and is called what it always was;
 * with them on (the service's /auth/session answer says so), Form opens the
 * panel, each starting point shows its fields, a label, Required, a dropdown
 * with choices, a move, the button's words and the thank-you message go to
 * POST /editor/forms once and exactly to be checked, nothing is kept there
 * until Publish, which has the form kept and then commits the plain form; the form pressed while editing opens
 * the same panel and sends nothing; a refusal is said in the panel. On a
 * phone: nothing off the screen sideways, 44 px targets, the panel scrolls,
 * and Save stays above a keyboard laid over the page.
 * Exits non-zero if any check fails. `--shots <dir>` also saves a screenshot
 * of each step as <step>-<width>.png. `--only <pass>` runs the passes whose
 * name has that word in it ("safety net", "signed in", "ended elsewhere"…).
 *
 * Playwright is not a dependency of this repo. Point PLAYWRIGHT_DIR at any
 * installed copy of the `playwright` package (with its Chromium downloaded).
 * Not part of `npm test` or CI.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { wholePagePass, markedWords } from '../src/editor/whole-page.js';
import { onlyAddsMarks } from '../src/autotag.js';
import { FORM_TEMPLATES, formHtml as kilnFormHtml } from '../src/editor/forms-panel.js';
import * as PASTED from '../test/pasted.js';
import { fakeGitHub } from '../test/github-fake.js';
import { checkDocumentWrite } from '../worker/sanitize-guard.js';

// Playwright is not a dependency of this repo: point PLAYWRIGHT_DIR at an installed copy,
// or install it here (npm i --no-save playwright) and the plain name resolves.
const PLAYWRIGHT_DIR = process.env.PLAYWRIGHT_DIR || 'playwright';
const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const SHOTS = shotsAt !== -1 ? args[shotsAt + 1] : null;
const onlyAt = args.indexOf('--only');
const ONLY = onlyAt !== -1 ? args[onlyAt + 1] : '';
const URL_ARG = args.find((a, i) => !a.startsWith('--') && (shotsAt === -1 || i !== shotsAt + 1) && (onlyAt === -1 || i !== onlyAt + 1));
if (!URL_ARG) {
  console.error('usage: node scripts/ui-check.mjs <url of a locally served sandbox site> [--shots <dir>] [--only <pass>]');
  process.exit(2);
}
const BROWSER = process.env.UI_CHECK_BROWSER || 'chromium';   // or firefox, webkit: for the passes about typing ("writing")
let engine;
try { engine = createRequire(import.meta.url)(PLAYWRIGHT_DIR)[BROWSER]; } catch (err) {
  console.error(`ui-check: could not load Playwright from ${PLAYWRIGHT_DIR}\n  set PLAYWRIGHT_DIR to an installed "playwright" package directory\n  (${err.message})`);
  process.exit(2);
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const SIZES = [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 740 }];
const ORIGIN = new URL(URL_ARG).origin;
const MARGIN = 8;
/** A time so many days from now, as a time box takes it: a fixed one is in the past one day, and the service takes none. */
const inDays = (n, clock) => { const d = new Date(Date.now() + n * 864e5), two = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${clock}`; };

let failed = 0;
const lines = [];
function check(scope, name, ok, detail = '') {
  if (!ok) failed++;
  lines.push(`${ok ? '  ok  ' : '  FAIL'}  ${scope}  ${name}${detail ? `  (${detail})` : ''}`);
}

/** Is `el` (or something inside it) what a tap at its centre would land on? */
const hit = (locator) => locator.evaluate((el) => {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return { ok: false, why: 'not rendered' };
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { ok: false, why: `centre off screen at ${Math.round(x)},${Math.round(y)}` };
  const top = document.elementFromPoint(x, y);
  const ok = !!top && (top === el || el.contains(top));
  const name = (n) => n ? (n.id ? `#${n.id}` : `${n.tagName.toLowerCase()}.${String(n.className).split(' ')[0]}`) : 'nothing';
  return { ok, why: ok ? '' : `covered by ${name(top)}` };
});
const box = (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; });
const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
/** scrollWidth vs clientWidth, plus (when they differ) which of Kiln's own elements stick out. */
const sideways = (page) => page.evaluate(() => {
  const d = document.documentElement;
  const out = { sw: d.scrollWidth, cw: d.clientWidth, who: '' };
  if (out.sw !== out.cw) {
    out.who = [...document.querySelectorAll('[id^="kiln-"], [class*="kiln-"]')]
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.right > d.clientWidth + 0.5 || r.left < -0.5); })
      .slice(0, 4).map((el) => `${el.id ? '#' + el.id : '.' + String(el.className).split(' ')[0]} ${getComputedStyle(el).position}`).join(', ');
  }
  return out;
});

/**
 * A request for something outside the local server is never let out, and it
 * counts against Kiln, with one exception: a stylesheet the site's own page
 * asks for in its own file (the test demo's page has a line for its fonts at
 * fonts.googleapis.com). That is the site's doing, with or without Kiln. Only
 * this passes uncounted: a request for a stylesheet, made by a page of the
 * local server, for an address that page's file, as the server sends it,
 * names in a <link rel="stylesheet">. Whatever Kiln's own code asks for (a
 * fetch, a script, a picture, a font, a stylesheet the file does not name)
 * still counts, at Google's addresses as much as anywhere else.
 */
const namedStylesheets = (html, base) => {
  const out = [];
  for (const [tag] of String(html).replace(/<!--[\s\S]*?-->/g, '').matchAll(/<link\b[^>]*>/gi)) {
    const attr = (name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? (m[1] ?? m[2] ?? m[3]) : ''; };
    if (!/(^|\s)stylesheet(\s|$)/i.test(attr('rel'))) continue;
    try { out.push(new URL(attr('href').replace(/&amp;/gi, '&'), base).href); } catch { /* not an address */ }
  }
  return out;
};
const pageFiles = new Map();   // a page's address -> the stylesheets its file names
async function sitesOwnStylesheet(request) {
  if (request.resourceType() !== 'stylesheet') return false;
  let at;
  // (the look at the page on a phone lays the page's own file out in a frame that has no address of its own)
  const frame = request.frame(), of = frame.url() === 'about:srcdoc' && frame.parentFrame() ? frame.parentFrame() : frame;
  try { at = new URL(of.url()); } catch { return false; }
  if (at.origin !== ORIGIN) return false;
  const file = at.origin + at.pathname;
  if (!pageFiles.has(file)) pageFiles.set(file, fetch(file).then(r => (r.ok ? r.text() : '')).then(html => namedStylesheets(html, file)).catch(() => []));
  return (await pageFiles.get(file)).includes(request.url());
}
/** Refuse a request for something outside the local server, and note it in `list` unless it is the site's own stylesheet. */
async function refuse(route, list) {
  const request = route.request();
  if (!(await sitesOwnStylesheet(request))) list.push(request.url());
  return route.abort();
}
/** Take out of `list` the requests for one address a press was meant to open (a guide, a link), and leave every other one counted. */
const forget = (list, address) => { for (let i = list.length - 1; i >= 0; i--) if (list[i].startsWith(address)) list.splice(i, 1); };

/**
 * Bring a block to where a person has it before reaching for its buttons: on
 * the screen, with its top below any bar the site keeps at the top of it. A
 * block's buttons are hidden while they are under such a bar (the "real
 * sites" pass checks that they are), and scrollIntoViewIfNeeded() is content
 * with a block whose top is under one: the test demo has a header that stays.
 */
async function inReach(page, block) {
  await block.scrollIntoViewIfNeeded();
  const bar = (await page.evaluate(roomOnScreen)).top;
  await block.evaluate((el, under) => {
    const top = el.getBoundingClientRect().top;
    if (under && top < under + 16) window.scrollBy({ top: top - under - 16, behavior: 'instant' });
  }, bar);
  await page.waitForTimeout(150);
}
/**
 * The part of the screen nothing stays on top of while the page scrolls, from
 * `top` to `bottom`: below a bar the site keeps at the top of the screen, and
 * above what Kiln keeps along the bottom of it (the pencil, Undo, Redo and
 * Publish, the demo's banner, the guide's second tip). Runs in the page.
 */
const roomOnScreen = () => {
  let top = 0, bottom = innerHeight;
  for (const e of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(e);
    if ((cs.position !== 'fixed' && cs.position !== 'sticky') || cs.visibility === 'hidden') continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || r.height > innerHeight / 2 || r.bottom <= 0 || r.top >= innerHeight) continue;
    const kiln = !!e.closest('[id^="kiln-"], .kiln-item-ctl, .kiln-repeat-add, .kiln-block-gap');
    if (!kiln && r.top <= 1 && r.width >= innerWidth * 0.9) top = Math.max(top, r.bottom);
    if (kiln && cs.position === 'fixed' && (r.top + r.bottom) / 2 > innerHeight / 2) bottom = Math.min(bottom, r.top);
  }
  return { top, bottom };
};
/**
 * What lies on the words of the guide's tip, if anything: at the start, the
 * middle and the end of them, the tip must be what a finger or an eye meets.
 * (On a phone the demo's banner lay on the first words of "Now publish it.")
 */
const overTipWords = (guide) => guide.evaluate((g) => {
  const words = g.querySelector('.kiln-guide-words') || g.querySelector('span');
  const r = words.getBoundingClientRect();
  if (!r.width || !r.height) return ['the tip has no words to read'];
  const y = r.top + r.height / 2;
  const name = (n) => (n ? (n.closest('[id]') ? `#${n.closest('[id]').id}` : n.tagName.toLowerCase()) : 'off the screen');
  return [...new Set([r.left + 2, r.left + r.width / 2, r.right - 2].map((x) => { const at = document.elementFromPoint(x, y); return at && g.contains(at) ? '' : name(at); }).filter(Boolean))];
});
/** Wait until the page has stopped moving (the editor moves it smoothly to show a block's opened buttons). */
async function atRest(page) {
  let was = NaN;
  for (let i = 0; i < 40; i++) {
    const y = await page.evaluate(() => window.scrollY);
    if (y === was) return;
    was = y;
    await page.waitForTimeout(120);
  }
}

async function run(browser, size, firstVisit) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} ${firstVisit ? 'first visit ' : 'returning   '}`;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, reducedMotion: 'no-preference' });
  // Hermetic: only the local server answers.
  const blocked = [];
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    return refuse(route, blocked);
  });
  if (!firstVisit) await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const pencil = page.locator('#kiln-fab');
  const menu = page.locator('#kiln-fab-menu');
  const guide = page.locator('#kiln-guide');

  await page.goto(URL_ARG, { waitUntil: 'load' });
  await pencil.waitFor({ state: 'visible', timeout: 15000 });
  check(scope, 'the site is in sandbox mode', await page.evaluate(() => window.KILN && window.KILN.sandbox === true));

  // ── at rest: editable things can be found ──────────────────────────────────
  const heading = page.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first();
  await heading.scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  const revealed = await heading.evaluate((el) => getComputedStyle(el).outlineColor);
  check(scope, 'editable fields show their outline when editing starts', !/, 0\)$|transparent/.test(revealed), revealed);
  if (firstVisit) {
    await guide.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check(scope, 'guide step 1 points at the first editable heading', /^(Click|Tap) this and type\.$/.test((await guide.locator('span').first().textContent().catch(() => '')) || ''));
    if (await guide.count()) {
      // Under or over the heading, the tip is clear of the heading's whole box. Where both of those places hold
      // something to read or to press, the editor puts it on the heading's own line, after its words (firstrun.js,
      // placeBeside): the box of a heading runs the width of its column, so there the tip is inside that box and
      // must lie on none of the heading's words, begin after the last word of the first line and sit level with
      // that line, and a press on the words must still land on the heading.
      const g = await box(guide);
      const side = ((await guide.getAttribute('class')) || '').replace('kiln-guide--', '');
      const words = await heading.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = [...range.getClientRects()].filter(b => b.width > 1 && b.height > 1).map(b => ({ left: b.left, top: b.top, right: b.right, bottom: b.bottom }));
        if (!lines.length) return { lines, first: null, pressed: false };
        const top = Math.min(...lines.map(b => b.top));
        const one = lines.filter(b => b.top < top + (lines[0].bottom - lines[0].top) / 2);
        const first = { left: Math.min(...one.map(b => b.left)), top, right: Math.max(...one.map(b => b.right)), bottom: Math.max(...one.map(b => b.bottom)) };
        const under = document.elementFromPoint((first.left + first.right) / 2, (first.top + first.bottom) / 2);
        return { lines, first, pressed: !!under && (under === el || el.contains(under)) };
      });
      const offWords = words.lines.length > 0 && words.lines.every(l => apart(g, l));
      const level = !!words.first && (g.top + g.bottom) / 2 > words.first.top && (g.top + g.bottom) / 2 < words.first.bottom;
      const clear = side === 'beside'
        ? offWords && level && g.left >= words.first.right && words.pressed
        : apart(g, await box(heading));
      check(scope, 'guide step 1 does not cover the heading', clear,
        `tip ${side} the heading, at x ${Math.round(g.left)} to ${Math.round(g.right)}, y ${Math.round(g.top)} to ${Math.round(g.bottom)}${words.first ? `; first line of words x ${Math.round(words.first.left)} to ${Math.round(words.first.right)}, y ${Math.round(words.first.top)} to ${Math.round(words.first.bottom)}` : ''}`);
      const over1 = await overTipWords(guide);
      check(scope, 'guide step 1\'s words can be read: nothing lies on them', over1.length === 0, over1.join(', '));
    }
    if (await guide.count()) {
      await page.waitForTimeout(2400);   // the page's own fade-ins have settled, and the tip has been looked at again
      const on = await guide.evaluate((g) => {
        const r = g.getBoundingClientRect();
        return [...document.querySelectorAll('a[href], button')].filter(el => !el.closest('[id^="kiln-"], .kiln-item-ctl, .kiln-repeat-add, .kiln-block-gap'))
          .filter((el) => { const b = el.getBoundingClientRect(); return b.width && b.height && !(b.right <= r.left || r.right <= b.left || b.bottom <= r.top || r.bottom <= b.top); })
          .map(el => (el.textContent || '').trim().slice(0, 20));
      });
      check(scope, 'guide step 1 lies on none of the page\'s own buttons or links', on.length === 0, on.join(', '));
    }
    // Read out as it appears, without taking the keyboard; its Skip is a named button in the Tab order.
    const live = await page.evaluate(() => { const r = document.getElementById('kiln-guide-said'); const g = document.getElementById('kiln-guide');
      const skip = g?.querySelector('.kiln-guide-skip');
      return { role: r?.getAttribute('role'), live: r?.getAttribute('aria-live'), said: r?.textContent || '', inGuide: !!document.activeElement?.closest('#kiln-guide'),
        modal: g?.getAttribute('aria-modal'), skip: skip ? { name: skip.getAttribute('aria-label'), tab: skip.tabIndex, tag: skip.tagName } : null }; });
    check(scope, 'guide step 1 is read out politely as it appears, naming the heading, and the keyboard stays where it was', live.role === 'status' && live.live === 'polite' && /^(Click|Tap) “.+” and type\.$/.test(live.said) && !live.inGuide && live.modal !== 'true', JSON.stringify(live));
    check(scope, 'its Skip is a button reached by Tab, named "Skip the guide"', live.skip?.tag === 'BUTTON' && live.skip.name === 'Skip the guide' && live.skip.tab >= 0, JSON.stringify(live.skip));
    // Someone who presses Tab is told what to press instead.
    await page.keyboard.press('Tab');
    await page.waitForTimeout(200);
    const keyed = await page.evaluate(() => ({ words: document.querySelector('#kiln-guide .kiln-guide-words')?.textContent, said: document.getElementById('kiln-guide-said')?.textContent }));
    check(scope, 'after a press of Tab, guide step 1 says to press Enter, and says so aloud', keyed.words === 'Press Enter on this and type.' && /^Press Enter on “.+” and type\.$/.test(keyed.said || ''), JSON.stringify(keyed));
    await shot('guide-1-keys');
    await page.evaluate(() => document.activeElement?.blur());
    await shot('guide-1');
  } else {
    check(scope, 'no guide for a returning visitor', (await guide.count()) === 0);
    await shot('rest');
  }
  await page.waitForTimeout(2300);   // the reveal has faded
  const resting = await heading.evaluate((el) => getComputedStyle(el).outlineColor);
  if (phone) check(scope, 'touch: a faint outline stays on editable fields', !/, 0\)$|transparent/.test(resting), resting);
  else check(scope, 'pointer: the outline fades once the reveal is over', /, 0\)$|transparent/.test(resting), resting);
  if (!firstVisit) await shot('rest-settled');
  check(scope, 'pencil can be pressed', ...Object.values(await hit(pencil)));
  let s = await sideways(page);
  check(scope, 'page does not scroll sideways', s.sw === s.cw, `scrollWidth ${s.sw}, clientWidth ${s.cw}${s.who ? `: ${s.who}` : ''}`);
  check(scope, 'no Publish button while nothing is unpublished', (await page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).count()) === 0);
  const banner = page.locator('#kiln-sandbox-banner');
  if (phone && await banner.count()) {
    check(scope, 'demo banner leaves the pencil alone', apart(await box(banner), await box(pencil)));
    const text = banner.locator('span').first();
    const oneLine = await text.evaluate((el) => el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) * 1.5);
    check(scope, 'demo banner text fits on one line', oneLine);
  }
  const status = page.locator('#kiln-status');
  if (phone) {
    await page.waitForTimeout(2600);   // ~5.5 s after load
    check(scope, 'the status hint has gone away by itself', !(await status.isVisible()));
  }

  // ── the pencil menu: hover opens, the click that follows keeps it ──────────
  if (!phone) {
    const b = await box(pencil);
    await page.mouse.move(b.left + b.width / 2, b.top + b.height / 2, { steps: 4 });
    await page.waitForTimeout(250);
    check(scope, 'hovering the pencil opens the menu', await menu.isVisible());
    await page.mouse.down(); await page.mouse.up();
    await page.waitForTimeout(250);
    check(scope, 'clicking the pencil after hovering it leaves the menu open', await menu.isVisible());
    await page.mouse.move(200, 200, { steps: 4 });
    await page.waitForTimeout(700);
    check(scope, 'a pinned menu stays open when the mouse leaves', await menu.isVisible());
    await pencil.click();
    await page.waitForTimeout(200);
    check(scope, 'a second click on the pencil closes it', !(await menu.isVisible()));
    await page.mouse.move(200, 200);
    // keyboard
    await pencil.focus();
    await page.keyboard.press('Enter');
    check(scope, 'Enter on the pencil opens the menu', await menu.isVisible());
    const first = await page.evaluate(() => document.activeElement && document.activeElement.closest('#kiln-fab-menu') ? document.activeElement.textContent.trim() : null);
    await page.keyboard.press('ArrowDown');
    const second = await page.evaluate(() => document.activeElement && document.activeElement.closest('#kiln-fab-menu') ? document.activeElement.textContent.trim() : null);
    check(scope, 'arrow keys move through the menu items', !!first && !!second && first !== second, `${first} -> ${second}`);
    await page.keyboard.press('Escape');
    check(scope, 'Escape closes the menu and returns focus to the pencil', !(await menu.isVisible()) && await pencil.evaluate((el) => document.activeElement === el));
    await pencil.click();
    // A spot with nothing editable under it. (A fixed 300,300 lies on the
    // demo's big heading, and a click there starts editing it, as it should:
    // the heading's later edit then began with the caret where that click was.)
    const blank = await page.evaluate(() => {
      for (let y = 120; y < innerHeight - 120; y += 20) for (let x = 40; x < innerWidth - 300; x += 20) {
        const el = document.elementFromPoint(x, y);
        if (el && !el.closest('[data-cms], [data-cms-repeat], [data-cms-attr], .kiln-field, a, button, input, img, [id^="kiln-"]')) return { x, y };
      }
      return { x: 300, y: 300 };
    });
    await page.mouse.click(blank.x, blank.y);
    await page.waitForTimeout(150);
    check(scope, 'a click outside closes a pinned menu', !(await menu.isVisible()));
  } else {
    await pencil.tap();
    await page.waitForTimeout(350);
    check(scope, 'tapping the pencil opens the menu', await menu.isVisible());
    check(scope, 'demo banner steps aside while the menu is open', !(await banner.isVisible()));
    check(scope, 'pencil can be pressed with the menu open', ...Object.values(await hit(pencil)));
    await pencil.tap();
    await page.waitForTimeout(250);
    check(scope, 'tapping the pencil again closes the menu', !(await menu.isVisible()));
  }

  // ── one edit ───────────────────────────────────────────────────────────────
  await heading.scrollIntoViewIfNeeded();
  // The heading as a person reads it (a line break inside it is a space).
  const read = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
  const before = await read(heading);
  await press(heading);
  if (firstVisit) {
    const words = await page.evaluate(() => document.querySelector('#kiln-guide .kiln-guide-words')?.textContent || '');
    check(scope, 'a click or tap after that makes guide step 1 say click or tap again', /^(Click|Tap) this and type\.$/.test(words), words);
  }
  const toolbar = page.locator('#kiln-toolbar');
  await toolbar.waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(350);
  const controls = toolbar.locator('button, select, input').filter({ visible: true });
  const n = await controls.count();
  const covered = [];
  for (let i = 0; i < n; i++) {
    const h = await hit(controls.nth(i));
    if (!h.ok) covered.push(`${((await controls.nth(i).getAttribute('title')) || (await controls.nth(i).textContent()) || '?').trim().slice(0, 22)}: ${h.why}`);
  }
  check(scope, `every toolbar control can be pressed (${n})`, n > 0 && covered.length === 0, covered.join('; '));
  if (phone) {
    check(scope, 'demo banner steps aside while the toolbar is open', !(await banner.isVisible()));
    check(scope, 'pencil steps aside while the toolbar is open', !(await pencil.isVisible()));
    if (firstVisit) check(scope, 'the guide steps aside while the toolbar is open', !(await guide.isVisible()));
  }
  if (!firstVisit) await shot('editing');
  await page.keyboard.type(' Hello');
  await press(toolbar.locator('.kiln-tb-save'));
  await page.waitForTimeout(450);
  check(scope, 'the edit is on the page', (await read(heading)) === `${before} Hello`);

  // ── after one edit: Publish is in the open ─────────────────────────────────
  const publish = page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first();
  const name = (await publish.count()) ? (await publish.textContent()).trim() : '';
  check(scope, 'a control named "Publish…" is visible after one edit', name === 'Publish 1 edit', name || 'none');
  if (name) {
    check(scope, 'Publish can be pressed', ...Object.values(await hit(publish)));
    check(scope, 'Publish can be reached by keyboard', await publish.evaluate((el) => el.tagName === 'BUTTON' && !el.disabled && el.tabIndex >= 0));
  }
  check(scope, 'pencil can be pressed', ...Object.values(await hit(pencil)));
  for (const label of ['Undo', 'Redo']) {
    const pill = page.getByRole('button', { name: new RegExp(`^${label}`) }).filter({ visible: true }).first();
    check(scope, `${label} pill can be pressed`, ...Object.values((await pill.count()) ? await hit(pill) : { ok: false, why: 'not shown' }));
  }
  if (phone) {
    // One row at the bottom: Undo and Redo as icons with their names read out, Publish, the pencil.
    const row = await page.evaluate(() => ['#kiln-undo-btn', '#kiln-redo-btn', '#kiln-publish-quick', '#kiln-fab'].map((q) => {
      const el = document.querySelector(q);
      const r = el && el.getBoundingClientRect();
      return r && r.width ? { q, top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, name: el.getAttribute('aria-label') || '' } : { q, missing: true };
    }));
    const shown = row.filter(r => !r.missing);
    const mid = (r) => (r.top + r.bottom) / 2;
    const oneRow = shown.length === 4 && shown.every(r => Math.abs(mid(r) - mid(shown[3])) <= 4);
    const inOrder = shown.every((r, i) => i === 0 || shown[i - 1].right <= r.left + 0.5) && shown[3].right <= size.width;
    const covered = size.height - Math.min(...shown.map(r => r.top));
    check(scope, 'Undo, Redo, Publish and the pencil are one row at the bottom, side by side on the screen', oneRow && inOrder, JSON.stringify(shown.map(r => [r.q, Math.round(r.left), Math.round(r.top)])));
    check(scope, 'the row covers no more than the pencil\'s own band of the page', covered <= 80, `${Math.round(covered)}px`);
    check(scope, 'Undo and Redo are icons, named for screen readers', row[0].name === 'Undo' && row[1].name === 'Redo' && row[0].width <= 48 && row[1].width <= 48, `${row[0].name} ${Math.round(row[0].width)}px, ${row[1].name} ${Math.round(row[1].width)}px`);
  }
  if (firstVisit) await guide.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  if (phone && await banner.count()) {
    if (firstVisit && await guide.isVisible()) {
      // The guide's second tip stands over Publish. On a phone that is where the banner sits while Undo, Redo
      // or Publish share the pencil's row, and it lay on the tip's first words. It steps aside for the tip, as
      // it does for a field's toolbar and the menu, and is back when the tip has gone (checked after the guide).
      check(scope, 'the demo banner steps aside while the guide points at Publish', !(await banner.isVisible()));
    } else {
      const bb = await box(banner);
      const others = [pencil, publish, page.locator('#kiln-undo-btn'), page.locator('#kiln-redo-btn')];
      let clear = await banner.isVisible();
      for (const o of others) if (await o.count()) clear = clear && apart(bb, await box(o));
      check(scope, 'demo banner covers none of pencil, Publish, Undo, Redo', clear);
    }
  }
  if (firstVisit) {
    check(scope, 'guide step 2 points at Publish', ((await guide.locator('span').first().textContent().catch(() => '')) || '') === 'Now publish it.');
    if (await guide.count()) {
      const over2 = await overTipWords(guide);
      check(scope, 'guide step 2\'s words can be read: nothing lies on them', over2.length === 0, over2.join(', '));
    }
    if (await guide.count() && name) {
      const g = await box(guide);
      let clear = true;
      for (const o of [publish, pencil, page.locator('#kiln-undo-btn'), page.locator('#kiln-redo-btn')]) clear = clear && apart(g, await box(o));
      check(scope, 'guide step 2 covers none of Publish, pencil, Undo, Redo', clear);
    }
    await shot('guide-2');
  } else {
    await shot('after-edit');
    if (phone) await pencil.tap(); else await pencil.click();
    await page.waitForTimeout(400);
    check(scope, 'the menu opens with the edit pending', await menu.isVisible());
    await shot('menu');
    if (phone) await pencil.tap(); else await pencil.click();
    await page.waitForTimeout(300);
  }

  // ── a block's control bar stays on screen and inside its block ─────────────
  const item = page.locator('[data-cms-repeat="products"] > .kiln-repeat-item, [data-cms-repeat] > .kiln-repeat-item').first();
  if (await item.count()) {
    // Put the block's top a quarter of the way down the screen. Jump there (a
    // site with smooth scrolling would still be moving when we measure) and
    // try again if images loading above it pushed it somewhere else.
    for (let i = 0; i < 6; i++) {
      const off = await item.evaluate((el) => {
        const want = innerHeight * 0.25, top = el.getBoundingClientRect().top;
        if (Math.abs(top - want) > 4) window.scrollTo({ top: window.scrollY + top - want, behavior: 'instant' });
        return Math.abs(top - want);
      });
      if (off <= 4) break;
      await page.waitForTimeout(300);
    }
    const bar = item.locator(':scope > .kiln-item-ctl');
    const vw = size.width;
    const inside = (b) => b.left >= MARGIN - 0.5 && b.right <= vw - MARGIN + 0.5;
    const span = (b) => `x ${Math.round(b.left)} to ${Math.round(b.right)} of ${vw}`;
    if (phone) {
      // Phones: one "more" button per block, and the bar opens on a tap.
      const more = bar.locator('.kiln-ctl-more');
      const next = page.locator('[data-cms-repeat] > .kiln-repeat-item > .kiln-item-ctl').nth(1);
      check(scope, 'a block shows its "more" button', ...Object.values((await more.count()) ? await hit(more) : { ok: false, why: 'no button' }));
      if (await next.count()) check(scope, 'two neighbouring blocks\' controls do not overlap', apart(await box(bar), await box(next)));
      // A finger lands where the button is; it does not scroll the page first.
      const m = await box(more);
      const was = await box(item);
      await page.touchscreen.tap(m.left + m.width / 2, m.top + m.height / 2);
      await page.waitForTimeout(250);
      // The bar opens at the foot of the block. Where that is under Kiln's own buttons along the bottom of
      // the screen, or below it, the page moves just far enough to show it: every button is then pressed below.
      await atRest(page);
      // Its corner is the block's corner. The block itself may move: a site's
      // own :hover lift (the demo's cards rise 4px) holds on a phone after a tap.
      const m2 = await box(more), is = await box(item);
      check(scope, 'the "more" button stays in its corner when the bar opens', Math.abs((m2.right - is.right) - (m.right - was.right)) < 1 && Math.abs((m2.top - is.top) - (m.top - was.top)) < 1,
        `${Math.round(m2.right - is.right)},${Math.round(m2.top - is.top)} from the block's corner, was ${Math.round(m.right - was.right)},${Math.round(m.top - was.top)}`);
      check(scope, 'the opened bar stays inside its block', (await box(bar)).bottom <= is.bottom + 1, `bar ends at ${Math.round((await box(bar)).bottom)}, block at ${Math.round(is.bottom)}`);
    } else {
      // The pointer goes onto the block where it is. (hover() first scrolls a
      // block taller than the screen to the top of it, which on a site with a
      // header pinned there is under that header, where a block's buttons are
      // hidden: see the "real sites" pass.)
      const at = await box(item);
      await page.mouse.move(at.left + at.width / 2, at.top + Math.min(at.height / 2, 120));
      await page.waitForTimeout(350);
    }
    const b = await box(bar), it = await box(item);
    check(scope, 'first block\'s control bar lies inside the viewport, 8 px clear of both edges', inside(b), span(b));
    check(scope, 'the control bar stays inside its own block', b.left >= it.left - 0.5 && b.right <= it.right + 0.5,
      `bar ${Math.round(b.left)}-${Math.round(b.right)}, block ${Math.round(it.left)}-${Math.round(it.right)}`);
    const buttons = bar.locator('button').filter({ visible: true });
    const count = await buttons.count();
    let unreachable = [];
    for (let i = 0; i < count; i++) {
      const h = await hit(buttons.nth(i));
      if (!h.ok) unreachable.push({ more: await buttons.nth(i).evaluate(el => el.classList.contains('kiln-ctl-more')), said: `${(await buttons.nth(i).getAttribute('title')) || `button ${i + 1}`}: ${h.why}` });
    }
    // On a phone the "more" button keeps its corner at the top of the block and the row it opened is at the
    // foot. A block that is taller, with its row, than the room the screen has between the site's own bar and
    // Kiln's buttons along the bottom cannot show both. The row is what was asked for, so every button of it
    // must be pressed all the same; the "more" button may then be above that room, and only there. (It also
    // folds the bar away. So does a tap anywhere else: checked next.)
    let tall = '';
    if (phone && unreachable.some(u => u.more)) {
      const room = await page.evaluate(roomOnScreen);
      const whole = await box(item), corner = await box(bar.locator('.kiln-ctl-more'));
      if (whole.height > room.bottom - room.top && corner.top < room.top) {
        unreachable = unreachable.filter(u => !u.more);
        tall = `the block is ${Math.round(whole.height)} px tall and the screen has ${Math.round(room.bottom - room.top)} px between the site's bar and Kiln's buttons: the row shows, and the "more" button is above that room`;
      }
    }
    check(scope, `every button in the open control bar can be pressed (${count})`, count >= 5 && unreachable.length === 0, [...unreachable.map(u => u.said), tall].filter(Boolean).join('; '));
    if (!firstVisit) await shot('grid');
    else await shot('grid-guided');
    if (phone) {
      await page.touchscreen.tap(4, size.height / 2);   // a tap elsewhere folds it away
      await page.waitForTimeout(200);
      check(scope, 'a tap elsewhere folds the control bar away', (await bar.locator('button').filter({ visible: true }).count()) === 1);
    }
  } else {
    check(scope, 'the page has a repeatable block to check', false, 'no [data-cms-repeat] found');
  }
  s = await sideways(page);
  check(scope, 'page still does not scroll sideways', s.sw === s.cw, `scrollWidth ${s.sw}, clientWidth ${s.cw}${s.who ? `: ${s.who}` : ''}`);

  // ── section dividers keep out of the way ───────────────────────────────────
  {
    const shown = () => page.evaluate(() => [...document.querySelectorAll('.kiln-block-gap')].filter(g => {
      const cs = getComputedStyle(g); return cs.opacity !== '0' && cs.visibility !== 'hidden';
    }).length);
    if (phone) check(scope, 'on a phone at most two "+ Add section" dividers show: the ones around the section last touched', (await shown()) <= 2, `${await shown()} showing`);
    // walk the whole page with edits unpublished: no divider may sit under the Undo / Redo / Publish row, the pencil or the banner
    const total = await page.evaluate(() => document.documentElement.scrollHeight);
    let under = 0, where = -1;
    for (let y = 0; y < total; y += 61) {
      await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'instant' }), y);
      await page.waitForTimeout(35);
      const n = await page.evaluate(() => {
        const held = ['#kiln-quick', '#kiln-fab', '#kiln-sandbox-banner'].map(q => document.querySelector(q)?.getBoundingClientRect()).filter(r => r && r.width && r.height);
        return [...document.querySelectorAll('.kiln-block-gap')].filter(g => {
          const cs = getComputedStyle(g);
          if (cs.visibility === 'hidden' || (cs.opacity === '0' && !g.matches(':hover'))) return false;
          const r = g.getBoundingClientRect();
          return held.some(h => r.top < h.bottom && r.bottom > h.top);
        }).length;
      });
      if (n > under) { under = n; where = y; }
    }
    check(scope, 'no "+ Add section" divider ever sits under the Undo, Redo and Publish row, the pencil or the banner', under === 0, under ? `${under} at scroll ${where}` : '');
  }

  // ── the publish sheet: see it, drop one edit, publish ──────────────────────
  // a second edit, so there is one to drop
  const para = page.locator('p.kiln-field:not([data-cms-plain])').first();
  const paraBefore = (await para.count()) ? await read(para) : '';
  if (await para.count()) {
    await para.scrollIntoViewIfNeeded();
    await press(para);
    await page.waitForTimeout(300);
    await page.keyboard.type(' Extra');
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(400);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(250);
  const sheet = page.locator('#kiln-modal.kiln-pubsheet .kiln-modal-card');
  const go = page.locator('#kiln-pubsheet-go');
  const rows = page.locator('.kiln-ps-item');
  if (name) await press(publish);
  await page.waitForTimeout(500);
  check(scope, 'Publish opens a sheet with one row per edit', (await sheet.count()) === 1 && (await rows.count()) === 2, `${await rows.count()} rows`);
  if (await sheet.count()) {
    const said = await read(sheet);
    check(scope, 'the sheet shows the heading before and after', said.toLowerCase().includes(`before ${before} after ${before} hello`.toLowerCase()), said.slice(0, 140));
    check(scope, 'the sheet has one primary action, named for the edits', (await go.textContent()).trim() === 'Publish 2 edits' && (await sheet.locator('.kiln-btn-publish').count()) === 1, (await go.textContent()).trim());
    const c = await box(sheet);
    check(scope, 'the sheet fits on screen', c.left >= 0 && c.top >= 0 && c.right <= size.width + 0.5 && c.bottom <= size.height + 0.5, `${Math.round(c.left)},${Math.round(c.top)} to ${Math.round(c.right)},${Math.round(c.bottom)}`);
    if (phone) check(scope, 'on a phone the sheet sits along the bottom edge', Math.abs(c.bottom - size.height) <= 1 && Math.abs(c.right - c.left - size.width) <= 1);
    check(scope, 'the sheet\'s Publish can be pressed', ...Object.values(await hit(go)));
    check(scope, 'the sheet\'s Cancel can be pressed', ...Object.values(await hit(sheet.getByRole('button', { name: 'Cancel' }))));
    if (firstVisit) {
      check(scope, 'guide step 2 follows Publish into the sheet', ((await guide.locator('span').first().textContent().catch(() => '')) || '') === 'This is what changes. Publish it.' && await guide.isVisible());
      await page.waitForTimeout(200);
      const g = await box(guide);
      check(scope, 'and covers neither the note nor the buttons', apart(g, await box(page.locator('#kiln-ps-note'))) && apart(g, await box(go)) && apart(g, await box(sheet.getByRole('button', { name: 'Cancel' }))));
      await shot('guide-2-sheet');
    } else await shot('publish-sheet');
    // Escape closes it and loses nothing
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    check(scope, 'Escape closes the sheet and keeps every edit', (await sheet.count()) === 0 && ((await publish.textContent().catch(() => '')) || '').trim() === 'Publish 2 edits');
    await press(publish);
    await page.waitForTimeout(400);
    // drop the second edit
    await press(rows.nth(1).locator('.kiln-ps-drop'));
    await page.waitForTimeout(350);
    check(scope, 'dropping one edit leaves the other', (await rows.count()) === 1 && (await go.textContent()).trim() === 'Publish 1 edit', `${await rows.count()} rows, "${(await go.textContent()).trim()}"`);
    check(scope, 'the dropped edit is off the page', (await read(para)) === paraBefore, (await read(para)).slice(0, 60));
    check(scope, 'the kept edit is still on the page', (await read(heading)) === `${before} Hello`);
    await press(go);
  }
  await page.waitForTimeout(600);
  check(scope, 'the sheet closes on publish', (await sheet.count()) === 0);
  check(scope, 'Publish goes away once there is nothing unpublished', (await page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).count()) === 0);
  const undoBtn = status.locator('.kiln-status-act');
  check(scope, 'the confirmation says it is published and offers Undo', /^Published/.test((await status.innerText().catch(() => '')) || '') && (await undoBtn.count()) === 1 && (await undoBtn.textContent()).trim() === 'Undo',
    ((await status.innerText().catch(() => '')) || '').replace(/\n/g, ' '));
  if (!firstVisit && await undoBtn.count()) {
    check(scope, 'Undo can be pressed', ...Object.values(await hit(undoBtn)));
    await shot('published-undo');
    await press(undoBtn);
    await page.waitForTimeout(450);
    const again = page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first();
    check(scope, 'Undo brings the edit back as unpublished', (await again.count()) === 1 && (await again.textContent()).trim() === 'Publish 1 edit' && (await read(heading)) === `${before} Hello`,
      ((await status.innerText().catch(() => '')) || '').replace(/\n/g, ' '));
    check(scope, 'Undo says what it did', /^Undone/.test((await status.innerText().catch(() => '')) || ''));
    // and the page keeps the undo across a reload: the edit is not in the saved copy
    await press(again);
    await page.waitForTimeout(400);
    await press(go);
    await page.waitForTimeout(500);
  }
  if (firstVisit) {
    const card = page.locator('#kiln-guide-card');
    await card.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
    const text = (await card.count()) ? await read(card) : '';
    check(scope, 'guide step 3 says the change is live', /^That’s it\. Your change is live\./.test(text), text.slice(0, 80));
    check(scope, 'guide step 3 shows the old and the new text', text.toLowerCase().includes(`before ${before} after ${before} hello`.toLowerCase()),
      (/before .*/i.exec(text) || [''])[0].slice(0, 120));
    check(scope, 'guide step 3 says nothing of Git or commits', !/\bgit|commit/i.test(text), (/.{0,30}(\bgit|commit).{0,30}/i.exec(text) || [''])[0]);
    const link = card.getByRole('link', { name: 'Put Kiln on my site' });
    check(scope, 'guide step 3 links to the get-started page', (await link.count()) === 1 && (await link.getAttribute('href')) === 'https://kilncms.com/get-started.html');
    if (await card.count()) {
      const c = await box(card);
      check(scope, 'guide step 3 fits on screen', c.left >= 0 && c.top >= 0 && c.right <= size.width && c.bottom <= size.height);
      let clear = apart(c, await box(pencil));
      if (await banner.isVisible()) clear = clear && apart(c, await box(banner));
      if (await status.isVisible()) clear = clear && apart(c, await box(status));
      check(scope, 'guide step 3 covers none of pencil, banner, status', clear);
    }
    await shot('guide-3');
    // Undo with the card still up: it must stop saying the change is live.
    if (await undoBtn.count()) {
      check(scope, 'Undo can be pressed while guide step 3 is up', ...Object.values(await hit(undoBtn)));
      await press(undoBtn);
      await page.waitForTimeout(450);
      const after = (await card.count()) ? await read(card) : '';
      check(scope, 'after Undo the card says the edit is back, not published', /^Your edit is back, not published/.test(after) && !/Your change is live/.test(after), after.slice(0, 80));
      check(scope, 'after Undo the card says nothing of Git or commits', !/\bgit|commit/i.test(after), after.slice(0, 160));
      const again = page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first();
      check(scope, 'after Undo the edit is on the page, unpublished', (await again.count()) === 1 && (await again.textContent()).trim() === 'Publish 1 edit' && (await read(heading)) === `${before} Hello`);
      if (await card.count()) {
        const c = await box(card);
        let clear = c.left >= 0 && c.top >= 0 && c.right <= size.width && c.bottom <= size.height && apart(c, await box(pencil));
        if (await banner.isVisible()) clear = clear && apart(c, await box(banner));
        if (await status.isVisible()) clear = clear && apart(c, await box(status));
        if (await again.count()) clear = clear && apart(c, await box(again));
        check(scope, 'after Undo the card fits on screen and covers none of pencil, banner, status, Publish', clear);
      }
      await shot('guide-3-undone');
    }
    const keep = card.getByRole('button', { name: 'Keep exploring' });
    if (await keep.count()) await press(keep);
    await page.waitForTimeout(200);
    check(scope, '"Keep exploring" closes the guide', (await card.count()) === 0 && (await guide.count()) === 0);
    if (phone && await banner.count()) check(scope, 'with the guide gone, the demo banner is back', await banner.isVisible());
    await page.reload({ waitUntil: 'load' });
    await pencil.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);
    check(scope, 'the guide is not shown a second time', (await guide.count()) === 0 && (await page.locator('#kiln-guide-card').count()) === 0);
  }
  // ── Help in the menu ───────────────────────────────────────────────────────
  if (!firstVisit) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    if (!(await menu.isVisible())) await press(pencil);
    await page.waitForTimeout(300);
    const help = page.locator('#kiln-help');
    // the demo's menu is the full menu of a real site: on a phone its last items are a scroll of the sheet away
    await help.scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(150);
    check(scope, 'the menu has Help, and it can be pressed', (await help.isVisible().catch(() => false)) && (await hit(help)).ok);
    await shot('help-in-menu');
    const popup = context.waitForEvent('page', { timeout: 3000 }).catch(() => null);
    if (await help.count()) await press(help);
    const tab = await popup;
    check(scope, 'Help opens the editors\' guide in a new tab', !!tab && (await help.getAttribute('data-href')) === 'https://kilncms.com/editors', tab ? tab.url() : 'no new tab');
    if (tab) { forget(blocked, 'https://kilncms.com/editors'); await tab.close().catch(() => {}); }
  }
  check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
  check(scope, 'nothing outside the local server was needed', blocked.length === 0, blocked.slice(0, 3).join(', '));
  await context.close();
}

/**
 * The safety net, in sandbox mode: what a person tries right after a first
 * edit. Lists first: remove, add, reorder and duplicate a block, and after
 * each press Undo and then Redo. Every block of the list must be there to be
 * SEEN each time (a site that fades its blocks in on scroll hides any block
 * that is written to the page as a new element), and the blocks that were on
 * the page must still be the same elements.
 */
async function runSafetyNet(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} safety net  `;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, reducedMotion: 'no-preference' });
  const blocked = [];
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    return refuse(route, blocked);
  });
  await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const boxes = [];   // the browser's own confirm / alert boxes
  page.on('dialog', async (d) => { boxes.push(d.message()); await d.accept().catch(() => {}); });
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const undo = page.locator('#kiln-undo-btn'), redo = page.locator('#kiln-redo-btn');
  const opened = [];   // tabs a click opened
  context.on('page', (p) => { if (p !== page) { opened.push(p.url()); p.close().catch(() => {}); } });
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(500);

  // ── lists: Undo and Redo after remove, add, reorder, duplicate ─────────────
  const keys = await page.evaluate(() => [...document.querySelectorAll('[data-cms-repeat]:not([data-kiln-gallery]):not([data-kiln-events])')]
    .filter(l => l.querySelectorAll(':scope > .kiln-repeat-item').length >= 3).map(l => l.getAttribute('data-cms-repeat')).slice(0, 2));
  check(scope, 'the page has a list of three or more blocks to check', keys.length > 0);
  const blocksOf = (key) => `[data-cms-repeat="${key}"] > .kiln-repeat-item`;
  /** Bring every block of a list through the screen, then say what a person can see of each. */
  const look = async (key) => {
    const n = await page.locator(blocksOf(key)).count();
    for (let i = 0; i < n; i += 2) {
      await page.evaluate(([q, at]) => document.querySelectorAll(q)[at]?.scrollIntoView({ block: 'center', behavior: 'instant' }), [blocksOf(key), i]);
      await page.waitForTimeout(70);
    }
    await page.waitForTimeout(950);   // a fade-in has finished
    return page.evaluate((q) => [...document.querySelectorAll(q)].map((el) => {
      const cs = getComputedStyle(el);
      return { seen: cs.opacity === '1' && cs.visibility !== 'hidden' && el.getBoundingClientRect().height > 0,
        mark: el.__uiCheck ?? null, bars: el.querySelectorAll(':scope > .kiln-item-ctl, :scope > .kiln-ctl-cell').length };
    }), blocksOf(key));
  };
  const allSeen = (list) => list.every(b => b.seen);
  const told = (list) => `${list.filter(b => b.seen).length} of ${list.length} can be seen`;
  for (const key of keys) {
    const list = page.locator(`[data-cms-repeat="${key}"]`);
    const second = list.locator(':scope > .kiln-repeat-item').nth(1);
    const start = await look(key);
    check(scope, `list "${key}": every block can be seen to begin with`, allSeen(start), told(start));
    const bar = async (title) => {
      await inReach(page, second);
      if (phone) { await second.locator('.kiln-ctl-more').tap(); await page.waitForTimeout(250); } else { await second.hover(); await page.waitForTimeout(250); }
      await press(second.locator(`button[title="${title}"]`));
      await page.waitForTimeout(400);
    };
    const changes = {
      remove: () => bar('Remove this block'),
      add: async () => { const add = page.locator(`.kiln-repeat-add[data-kiln-add="${key}"]`).first(); await add.scrollIntoViewIfNeeded(); await press(add); await page.waitForTimeout(500); },
      reorder: () => bar('Move down'),
      duplicate: () => bar('Duplicate this block'),
    };
    for (const [what, change] of Object.entries(changes)) {
      // mark the elements that are the list now
      await page.evaluate((q) => document.querySelectorAll(q).forEach((el, i) => { el.__uiCheck = i; }), blocksOf(key));
      const order = (l) => l.map(b => b.mark).join(',');
      const before = await look(key);
      await change();
      const changed = await page.locator(blocksOf(key)).count();
      check(scope, `list "${key}", ${what}: the change is made`, what === 'reorder' ? order(await look(key)) !== order(before) : changed === before.length + (what === 'remove' ? -1 : 1), `${before.length} -> ${changed}`);
      // Undo: with the button, and the second time round with the keyboard (laptop)
      await press(undo);
      await page.waitForTimeout(700);
      let now = await look(key);
      check(scope, `list "${key}", ${what}, Undo: the list is as it was and every block can be seen`, now.length === before.length && allSeen(now) && order(now) === order(before), `${told(now)}; ${order(now)}`);
      check(scope, `list "${key}", ${what}, Undo: every block has its controls, once`, now.every(b => b.bars === 1));
      if (what === 'remove') await shot(`list-undo-remove-${key}`);
      await press(redo);
      await page.waitForTimeout(700);
      now = await look(key);
      check(scope, `list "${key}", ${what}, Redo: the change is back and every block can be seen`, now.length === changed && allSeen(now) && now.every(b => b.bars === 1), told(now));
      if (phone) await press(undo);
      else { await page.mouse.click(3, size.height / 2); await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); }
      await page.waitForTimeout(700);
      now = await look(key);
      check(scope, `list "${key}", ${what}, Undo ${phone ? 'again' : 'from the keyboard'}: back as it was, every block seen`, now.length === before.length && allSeen(now) && order(now) === order(before), `${told(now)}; ${order(now)}`);
    }
  }
  check(scope, 'with every change undone, nothing is unpublished', (await page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).count()) === 0);

  // ── removing a block: at once, with the editor's own way back ──────────────
  check(scope, 'removing a block never opens the browser\'s own box', boxes.length === 0, (boxes[0] || '').slice(0, 60));
  if (keys.length) {
    const key = keys[keys.length - 1];
    const second = page.locator(`[data-cms-repeat="${key}"] > .kiln-repeat-item`).nth(1);
    await page.evaluate((q) => document.querySelectorAll(q).forEach((el, i) => { el.__uiCheck = i; }), blocksOf(key));
    const before = await look(key);
    // (look() leaves the page wherever the last block it looked at is: the block is brought back within reach each time)
    const reach = async () => {
      await inReach(page, second);
      if (phone) { await second.locator('.kiln-ctl-more').tap(); await page.waitForTimeout(250); } else { await second.hover(); await page.waitForTimeout(250); }
    };
    await reach();
    await press(second.locator('button[title="Remove this block"]'));
    await page.waitForTimeout(400);
    const line = page.locator('#kiln-status');
    const way = line.locator('.kiln-status-act');
    const said = ((await line.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    check(scope, 'the block is gone at once, and the line reads "Removed." with an Undo button', (await page.locator(blocksOf(key)).count()) === before.length - 1
      && /^Removed\. ?Undo$/.test(said) && (await way.count()) === 1 && (await line.isVisible()), said);
    if (await way.count()) {
      check(scope, 'that Undo can be pressed', ...Object.values(await hit(way)));
      await shot('removed-undo');
      await press(way);
      await page.waitForTimeout(700);
      const now = await look(key);
      check(scope, 'it puts the block back where it was, there to be seen', now.length === before.length && allSeen(now) && now.map(b => b.mark).join(',') === before.map(b => b.mark).join(','), told(now));
    }
    // once something else has been changed, that button would undo the wrong thing: the line has gone
    await reach();
    await press(second.locator('button[title="Remove this block"]'));
    await page.waitForTimeout(300);
    await reach();
    await press(second.locator('button[title="Duplicate this block"]'));
    await page.waitForTimeout(300);
    check(scope, 'after another change the "Removed. Undo" line is put away', !(await line.isVisible()) || !/^Removed/.test((await line.innerText()) || ''));
    await press(undo); await page.waitForTimeout(400);
    await press(undo); await page.waitForTimeout(600);
    check(scope, 'and the two Undo presses beside the pencil bring the list back', (await page.locator(blocksOf(key)).count()) === before.length && allSeen(await look(key)));
  }
  // a block that is itself a link (a card that opens its page) is not followed when one of its buttons is pressed
  check(scope, 'pressing a block\'s buttons opened no other page', opened.length === 0 && blocked.length === 0 && page.url() === URL_ARG, [...opened, ...blocked].slice(0, 2).join(', '));

  // ── the rest of the safety net: a draft, the restore offer, Schedule, the menu, History ──
  const words = async (locator) => ((await locator.count()) ? ((await locator.first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim() : '');
  const status = page.locator('#kiln-status');
  const dialog = page.locator('#kiln-modal .kiln-modal-card');
  const pencil = page.locator('#kiln-fab');
  const menu = page.locator('#kiln-fab-menu');
  const toTop = () => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const started = async () => { await pencil.waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(900); };
  const item = async (id) => {
    await toTop();
    if (!(await menu.isVisible())) { await press(pencil); await page.waitForTimeout(350); }
    const b = page.locator(`#${id}`);
    await b.scrollIntoViewIfNeeded().catch(() => {});
    await press(b);
    await page.waitForTimeout(600);
  };
  const putAway = async () => {
    for (let i = 0; i < 3 && await page.locator('#kiln-modal').count(); i++) { await page.locator('#kiln-modal [data-close]').first().click().catch(() => {}); await page.waitForTimeout(200); }
  };
  const heading = page.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first();
  const key = await heading.getAttribute('data-cms');
  const read = async () => (await heading.innerText()).replace(/\s+/g, ' ').trim();
  const original = await read();
  const retype = async (text) => {
    await heading.scrollIntoViewIfNeeded();
    await press(heading);
    await page.waitForTimeout(350);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
    await page.keyboard.type(text);
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(400);
  };
  const publishNow = async () => {
    await toTop();
    await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.waitForTimeout(450);
    await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(600);
  };
  const plain = (text) => !/!|[—–]| - |Cannot read|undefined|null|forbidden|TypeError|failed/i.test(text);

  // names: what the person editing reads is not the developer's name for the field
  await heading.scrollIntoViewIfNeeded();
  const hint = (await heading.getAttribute('title')) || '';
  check(scope, 'the hover hint names the field in words', /^Edit: [A-Z]/.test(hint) && !hint.includes('_') && !hint.includes(key), hint);
  await press(heading);
  await page.waitForTimeout(350);
  if (!phone) {
    const label = page.locator('#kiln-toolbar .kiln-tb-label');
    check(scope, 'the toolbar is labelled in words, and keeps the stored name as its title', !((await label.textContent()) || '').includes('_') && (await label.getAttribute('title')) === key, `${await label.textContent()} / ${await label.getAttribute('title')}`);
  }
  // ✨: says what it is, beside the button
  const spark = page.locator('#kiln-toolbar #kiln-ai');
  check(scope, 'the ✨ button is there to be looked at', (await spark.count()) > 0);
  if (await spark.count()) {
    await press(spark);
    await page.waitForTimeout(400);
    const note = page.locator('#kiln-ai-menu');
    const said = await words(note);
    check(scope, 'the ✨ button says what it is and where it works', /^Nothing here in the demo\. On a real site, /.test(said) && plain(said) && await note.isVisible(), said.slice(0, 90));
    if (await note.count()) {
      const n = await box(note), s2 = await box(spark);
      if (!phone) check(scope, 'and says it beside the button, on screen', Math.abs(n.left - s2.left) < 40 && Math.abs(n.top - s2.bottom) < 40 && n.right <= size.width && n.bottom <= size.height, `note at ${Math.round(n.left)},${Math.round(n.top)}; button at ${Math.round(s2.left)},${Math.round(s2.bottom)}`);
      await shot('sparkle-note');
      await press(note.getByRole('button', { name: 'Got it' }));
      await page.waitForTimeout(250);
      check(scope, '"Got it" puts the note away and the edit stays open', (await note.count()) === 0 && (await page.locator('#kiln-toolbar').count()) === 1);
    }
  }
  let said = '';
  // the link button: the editor's own dialog, never the browser's box, and the edit stays open under it
  const linkBtn = page.locator('#kiln-toolbar [data-cmd="link"]');
  check(scope, 'the link button is there to be looked at', (await linkBtn.count()) > 0);
  if (await linkBtn.count()) {
    const picked = await heading.evaluate((el) => {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walk.nextNode())) if (n.nodeValue.trim().length >= 4) break;
      const at = n.nodeValue.indexOf(n.nodeValue.trim());
      const r = document.createRange();
      r.setStart(n, at); r.setEnd(n, at + 4);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      return s.toString();
    });
    const here = () => heading.evaluate((el) => ({ sel: getSelection().toString(), focus: document.activeElement === el, a: el.querySelector('a') ? `${el.querySelector('a').getAttribute('href')}|${el.querySelector('a').textContent}` : '' }));
    const box2 = page.locator('#kiln-link-url');
    await press(linkBtn);
    await page.waitForTimeout(400);
    said = await words(dialog);
    check(scope, 'the link button opens the editor\'s own dialog: one box, "Add link", Cancel', /^(✕ )?Add a link/.test(said) && (await box2.count()) === 1 && (await dialog.getByRole('button', { name: 'Add link' }).count()) === 1
      && (await dialog.getByRole('button', { name: 'Cancel' }).count()) === 1 && (await dialog.getByRole('button', { name: 'Remove link' }).count()) === 0, said.slice(0, 80));
    check(scope, 'and never the browser\'s box', boxes.length === 0, (boxes[0] || '').slice(0, 50));
    check(scope, 'the cursor is in the address box', await box2.evaluate((el) => document.activeElement === el).catch(() => false));
    const c = (await dialog.count()) ? await box(dialog) : null;
    check(scope, 'the link dialog fits on screen', !!c && c.left >= 0 && c.top >= 0 && c.right <= size.width + 0.5 && c.bottom <= size.height + 0.5);
    await shot('link-dialog');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    let now = await here();
    check(scope, 'Escape cancels: the edit is still open, the cursor is back in it and the selection is as it was', (await page.locator('#kiln-modal').count()) === 0 && (await page.locator('#kiln-toolbar').count()) === 1
      && now.focus && now.sel === picked && now.a === '', JSON.stringify(now));
    await press(linkBtn);
    await page.waitForTimeout(350);
    if (await box2.count()) { await box2.fill('/about'); await page.keyboard.press('Enter'); }
    await page.waitForTimeout(350);
    now = await here();
    check(scope, 'an address and Enter make the selected words a link, with the selection kept and the edit open', now.a === `/about|${picked}` && now.focus && now.sel === picked && (await page.locator('#kiln-toolbar').count()) === 1, JSON.stringify(now));
    // the cursor inside that link, nothing selected
    await heading.evaluate((el) => { const a = el.querySelector('a'); if (!a) return; const r = document.createRange(); r.setStart(a.firstChild, 2); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
    await press(linkBtn);
    await page.waitForTimeout(350);
    said = await words(dialog);
    check(scope, 'with the cursor in a link the dialog holds its address and offers "Change link" and "Remove link"', /^(✕ )?Change this link/.test(said) && (await box2.inputValue().catch(() => '')) === '/about'
      && (await dialog.getByRole('button', { name: 'Change link' }).count()) === 1 && (await dialog.getByRole('button', { name: 'Remove link' }).count()) === 1, said.slice(0, 80));
    if (phone && await dialog.count()) {
      const lines = await dialog.locator('.kiln-modal-actions button').evaluateAll((bs) => bs.map((b) => { const r = document.createRange(); r.selectNodeContents(b); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; }));
      check(scope, 'its three buttons are each on one line', lines.length === 3 && lines.every(n => n === 1), lines.join(','));
    }
    await shot('link-dialog-change');
    if (await dialog.getByRole('button', { name: 'Remove link' }).count()) await press(dialog.getByRole('button', { name: 'Remove link' }));
    await page.waitForTimeout(350);
    now = await here();
    check(scope, '"Remove link" takes the link off and keeps the words', now.a === '' && now.focus && (await read()).includes(picked) && (await page.locator('#kiln-toolbar').count()) === 1, JSON.stringify(now));
  }
  if (await page.locator('#kiln-toolbar .kiln-tb-cancel').count()) await press(page.locator('#kiln-toolbar .kiln-tb-cancel'));
  await page.waitForTimeout(250);

  // Save as draft: kept in this browser, said so, offered back
  await retype('A draft of the heading');
  await item('kiln-draft');
  said = await words(status);
  check(scope, 'Save as draft works in the demo and says where the draft is', /^Draft saved in this browser\./.test(said) && plain(said), said.slice(0, 110));
  check(scope, 'the draft is put aside: nothing is waiting to be published', (await page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).count()) === 0);
  await shot('draft-saved');
  await page.reload({ waitUntil: 'load' });
  await started();
  check(scope, 'the next visit offers the draft back', /^(✕ )?There's a saved draft of this page/.test(await words(dialog)) && (await read()) === original, (await words(dialog)).slice(0, 60));
  if (await dialog.count()) {
    const lay = await dialog.evaluate((card) => {
      const c = card.getBoundingClientRect();
      const bs = [...card.querySelectorAll('.kiln-modal-actions button')].map((b) => {
        const r = b.getBoundingClientRect();
        const t = document.createRange(); t.selectNodeContents(b);
        return { name: b.textContent.trim(), l: r.left, r: r.right, t: r.top, b: r.bottom, lines: new Set([...t.getClientRects()].map(x => Math.round(x.top))).size,
          primary: b.classList.contains('kiln-btn-publish'), inside: r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.bottom <= c.bottom + 0.5 };
      });
      const over = bs.some((a, i) => bs.some((o, j) => j > i && !(a.r <= o.l || o.r <= a.l || a.b <= o.t || o.b <= a.t)));
      return { bs, over, under: Math.round(c.bottom - Math.max(...bs.map(b => b.b))) };
    });
    check(scope, 'no blank band under the draft\'s choices', lay.under <= 32, `${lay.under}px`);
    check(scope, 'the draft\'s choices are each on one line, inside the dialog, none on another', lay.bs.length >= 3 && lay.bs.every(b => b.lines === 1 && b.inside) && !lay.over,
      lay.bs.map(b => `${b.name}:${b.lines}${b.inside ? '' : ' outside'}`).join(', '));
    check(scope, '"Resume draft" is the one plain primary choice, and the last', lay.bs.filter(b => b.primary).map(b => b.name).join() === 'Resume draft' && lay.bs[lay.bs.length - 1].name === 'Resume draft');
  }
  await shot('draft-offered');
  if (await page.locator('#kiln-dr-resume').count()) await press(page.locator('#kiln-dr-resume'));
  await page.waitForTimeout(500);
  check(scope, 'Resume draft puts it on the page, unpublished', (await read()) === 'A draft of the heading' && (await words(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first())) === 'Publish 1 edit');

  // "Pick up where you left off?": an edit that was not published is there after a reload
  await page.reload({ waitUntil: 'load' });
  await started();
  said = await words(dialog);
  check(scope, 'after a reload the unpublished edit is offered back', /Pick up where you left off\?/.test(said) && /1 unpublished edit/.test(said), said.slice(0, 120));
  check(scope, 'and it names the part in words', !said.includes(key) && !/\([a-z0-9]+_[a-z0-9_]+\)/.test(said), said.slice(-50));
  await shot('restore-offered');
  if (await page.locator('#kiln-rest-yes').count()) await press(page.locator('#kiln-rest-yes'));
  await page.waitForTimeout(500);
  check(scope, 'Restore edits brings it back, ready to publish', (await read()) === 'A draft of the heading' && (await words(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first())) === 'Publish 1 edit');

  // Schedule: what a real site does, and nothing asked of a worker
  await item('kiln-schedule');
  said = await words(dialog);
  check(scope, 'Schedule says what a real site does, in the demo\'s words', /Nothing is scheduled in the demo\. On a real site, /.test(said) && plain(said.replace(/Schedule (this edit|these \d+ edits) Kiln .*? rebuilds\./, '')) && !/these 1 edit/.test(said), said.slice(-150));
  await shot('schedule');
  if (await page.locator('#kiln-sc-go').count()) await press(page.locator('#kiln-sc-go'));
  await page.waitForTimeout(300);
  check(scope, 'pressing Schedule says the edit is still here', /^Nothing is scheduled in the demo\. Your edit is still here/.test(await words(page.locator('#kiln-sc-status'))), await words(page.locator('#kiln-sc-status')));
  await putAway();

  // the menu is the menu of a real site, and each item opens its own dialog and says something plain
  await toTop();
  if (!(await menu.isVisible())) { await press(pencil); await page.waitForTimeout(350); }
  const shown = await page.evaluate(() => [...document.querySelectorAll('#kiln-fab-menu button')].filter(b => b.getClientRects().length).map(b => b.id));
  const wanted = ['kiln-newpost', 'kiln-pagesettings', 'kiln-history', 'kiln-menu', 'kiln-findreplace', 'kiln-invite', 'kiln-theme', 'kiln-sitenotice', 'kiln-suggestions', 'kiln-settings', 'kiln-help', 'kiln-done'];
  check(scope, 'the demo\'s menu has what a real site\'s menu has', wanted.every(id => shown.includes(id)), wanted.filter(id => !shown.includes(id)).join(', '));
  check(scope, 'and leaves out Comments and Sign out', !shown.includes('kiln-comments') && !shown.includes('kiln-signout'));
  {
    const m = await box(menu), p = await box(pencil), done = page.locator('#kiln-done');
    check(scope, 'the open menu lies inside the screen', m.top >= 0 && m.bottom <= size.height + 0.5 && m.left >= 0 && m.right <= size.width + 0.5, `${Math.round(m.top)} to ${Math.round(m.bottom)} of ${size.height}`);
    check(scope, '"Done editing" is in sight without scrolling, and can be pressed', (await done.isVisible()) && (await hit(done)).ok);
    // no item of the menu lies under the pencil where it can be seen (the foot is the pencil's own strip)
    const under = await page.evaluate(() => {
      const f = document.querySelector('#kiln-fab').getBoundingClientRect();
      const foot = document.querySelector('.kiln-fab-foot').getBoundingClientRect();
      return [...document.querySelectorAll('#kiln-fab-menu .kiln-fab-item')].filter(b => b.getClientRects().length).filter((b) => {
        const r = b.getBoundingClientRect();
        const bottom = Math.min(r.bottom, foot.top);
        return r.right > f.left && r.left < f.right && bottom > f.top + 1 && r.top < f.bottom;
      }).map(b => b.textContent.trim());
    });
    check(scope, 'the pencil lies on none of the menu\'s items', under.length === 0, under.join(', '));
    if (!phone) check(scope, 'the menu ends above the pencil', m.bottom <= p.top + 0.5);
    await shot('full-menu');
  }
  if (phone) { await press(pencil); await page.waitForTimeout(250); }
  const acts = { 'kiln-sitenotice': ['#kiln-nt-go', '#kiln-nt-status', 'Nothing is saved in the demo'], 'kiln-newpost': ['#kiln-np-go', '#kiln-np-said', 'Nothing is created in the demo'], 'kiln-pagesettings': ['#kiln-ps-go', '#kiln-ps-status', 'Nothing is saved in the demo'],
    'kiln-menu': ['#kiln-menu-save', '#kiln-menu-status', 'Nothing is saved in the demo'], 'kiln-findreplace': ['#kiln-fr-scan', '#kiln-fr-status', 'Nothing is replaced in the demo'],
    'kiln-invite': ['#kiln-p-add', '#kiln-people-list', 'Nobody is added in the demo'] };
  for (const [id, [go, where, says]] of Object.entries(acts)) {
    await item(id);
    const opened = (await dialog.count()) === 1;
    for (const [sel, value] of [['#kiln-np-title', 'A new page'], ['#kiln-nt-text', 'Closed on Monday'], ['#kiln-fr-find', 'shirt'], ['#kiln-fr-repl', 'tee'], ['#kiln-p-email', 'pat@example.com']]) { if (await page.locator(sel).count()) await page.locator(sel).fill(value); }
    if (await page.locator(go).count()) { await page.locator(go).scrollIntoViewIfNeeded().catch(() => {}); await press(page.locator(go)); }
    await page.waitForTimeout(400);
    said = await words(page.locator(where));
    check(scope, `"${id.replace('kiln-', '')}" opens its own dialog and says the demo's sentence where it would act`, opened && said.startsWith(says) && plain(said), said.slice(0, 100));
    await putAway();
  }
  // Theme and Search & jump speak to an editor
  await item('kiln-theme');
  await page.waitForTimeout(500);
  said = await words(dialog.locator('p').first());
  const settings = await page.locator('.kiln-th-name').allTextContents();
  check(scope, 'Theme is said in an editor\'s words, and names its settings without the stylesheet\'s dashes', /^The site’s colors and type sizes\./.test(said) && !/CSS|:root/.test(said)
    && settings.length > 0 && !settings.some(n => /--/.test(n)), `${said.slice(0, 60)} / ${settings.slice(0, 4).join(', ')}`);
  await putAway();
  await item('kiln-palette-btn');
  const names = await page.locator('.kiln-pal-item .kiln-pal-name').allTextContents();
  check(scope, 'Search & jump lists this page\'s parts in words', names.length > 0 && !names.some(n => /_/.test(n)) && !names.includes('hero img'), names.slice(-4).join(' | '));
  await page.locator('.kiln-pal-input').fill('history');
  await page.waitForTimeout(350);
  const found = await page.locator('.kiln-pal-item .kiln-pal-name').allTextContents();
  check(scope, 'typing "history" finds History, not parts that only share its letters', found[0] === 'History & restore' && found.every(n => /history/i.test(n)), found.join(' | '));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await putAway();

  // History: publish twice, and get the first one back
  await retype('First version');
  await publishNow();
  await retype('Second version');
  await publishNow();
  await item('kiln-history');
  const rows = page.locator('#kiln-hist .kiln-hist-row');
  check(scope, 'History lists the demo\'s publishes, newest first, the newest marked live', (await rows.count()) >= 2 && /live now/.test(await words(rows.first())), `${await rows.count()} rows`);
  check(scope, 'each has "Undo this change", and all but the newest "Go back to this"', (await rows.first().locator('[data-act="undo"]').count()) === 1 && (await rows.first().locator('[data-act="restore"]').count()) === 0 && (await rows.nth(1).locator('[data-act="restore"]').count()) === 1);
  await shot('history');
  if (await rows.nth(1).locator('[data-act="restore"]').count()) await press(rows.nth(1).locator('[data-act="restore"]'));
  await page.waitForTimeout(700);
  const bar = page.locator('#kiln-previewbar');
  check(scope, '"Go back to this" shows the earlier version on the page first', (await bar.isVisible().catch(() => false)) && (await read()) === 'First version', `${await read()} / ${(await words(bar)).slice(0, 50)}`);
  await shot('history-preview');
  const barWords = (await words(bar).catch(() => '')).replace(/\s+/g, ' ');
  check(scope, 'the bar says what is left to do, and its buttons are Cancel and Keep', /Nothing is live yet\. Keep it, then press Publish\./.test(barWords) && (await page.locator('#kiln-pv-keep').innerText().catch(() => '')) === 'Keep' && !/—/.test(barWords), barWords.slice(0, 140));
  if (phone && await bar.isVisible().catch(() => false)) {
    const b = await box(bar);
    const line = page.locator('#kiln-status');
    const st = (await line.isVisible().catch(() => false)) ? await box(line) : null;
    check(scope, 'on a phone it is as wide as the screen, clear of the top and of the status line', b.width > size.width - 40 && b.top > 120 && (!st || apart(b, st)), `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}`);
    check(scope, 'and clear of the pencil', apart(b, await box(pencil)));
  }
  if (await page.locator('#kiln-pv-keep').count()) await press(page.locator('#kiln-pv-keep'));
  await page.waitForTimeout(400);
  await publishNow();
  await page.reload({ waitUntil: 'load' });
  await started();
  check(scope, 'kept and published, the first version is the page again', (await read()) === 'First version' && (await page.locator('#kiln-modal').count()) === 0, await read());
  // one section's clock lists that section's versions
  await heading.scrollIntoViewIfNeeded();
  await press(heading);
  await page.waitForTimeout(350);
  check(scope, 'the clock of a section is there to be looked at', (await page.locator('#kiln-toolbar [data-cmd="hist"]').count()) > 0);
  if (await page.locator('#kiln-toolbar [data-cmd="hist"]').count()) {
    await press(page.locator('#kiln-toolbar [data-cmd="hist"]'));
    await page.waitForTimeout(500);
    const list = await words(page.locator('#kiln-fh'));
    check(scope, 'a section\'s clock lists its versions, down to before the first publish', /First version/.test(list) && /Second version/.test(list) && /before your first publish/.test(list), list.slice(0, 120));
  }
  await putAway();

  // phone: a block's opened buttons cover none of the list's words
  if (phone && keys.length) {
    const key2 = keys[keys.length - 1];
    const second = page.locator(`[data-cms-repeat="${key2}"] > .kiln-repeat-item`).nth(1);
    // Clear of the site's own header, which stays at the top: a button under it is put away on purpose.
    await second.evaluate(el => window.scrollBy({ top: el.getBoundingClientRect().top - 160, behavior: 'instant' }));
    await page.waitForTimeout(400);
    await second.locator('.kiln-ctl-more').tap({ timeout: 8000 }).catch(async (err) => {
      // Said in full: it has happened on GitHub's machines and nowhere else.
      await shot('no-tap');
      const saw = await second.locator('.kiln-ctl-more').evaluate((b) => {
        const r = b.getBoundingClientRect(), over = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), getComputedStyle(b).display, 'over it:', over ? `${over.tagName}#${over.id}.${over.className} in ${over.closest('[id^="kiln"]')?.id || 'the page'}` : 'nothing'].join(' ');
      }).catch(e => `no such button (${String(e.message).slice(0, 80)})`);
      throw new Error(`the second block's buttons cannot be opened: ${saw}; ${String(err.message).split('\n').filter(l => /intercepts|visible|stable|viewport/.test(l)).slice(-2).join(' ')}`.replace(/\s+/g, ' '));
    });
    await page.waitForTimeout(350);
    const covered = await page.evaluate((k) => {
      const item = document.querySelectorAll(`[data-cms-repeat="${k}"] > .kiln-repeat-item`)[1];
      const btns = [...item.querySelectorAll('.kiln-item-ctl button')].filter(b => b.getClientRects().length && !b.classList.contains('kiln-ctl-more')).map(b => b.getBoundingClientRect());
      return [...document.querySelectorAll(`[data-cms-repeat="${k}"] [data-cms]`)].filter((f) => {
        const r = f.getBoundingClientRect();
        return btns.some(b => b.right > r.left + 1 && b.left < r.right - 1 && b.bottom > r.top + 1 && b.top < r.bottom - 1);
      }).map(f => (f.textContent || '').trim().slice(0, 24));
    }, key2);
    check(scope, 'a block\'s opened buttons lie on none of the list\'s words', covered.length === 0, covered.join(' | '));
    await shot('row-buttons-open');
    await page.touchscreen.tap(4, size.height / 2);
    await page.waitForTimeout(200);
  }

  // Settings, Top bar: the top of the page is not slid under the bar
  await item('kiln-settings');
  check(scope, 'the top bar in Settings is there to be looked at', (await page.locator('input[name="kiln-uimode"][value="bar"]').count()) > 0);
  if (await page.locator('input[name="kiln-uimode"][value="bar"]').count()) {
    await page.locator('input[name="kiln-uimode"][value="bar"]').check();
    await press(page.locator('#kiln-set-save'));
    await page.locator('#kiln-topbar').waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(900);
    const top = await page.evaluate(() => {
      const barEl = document.querySelector('#kiln-topbar');
      const first = [...document.body.children].find(el => !el.id.startsWith('kiln-') && el.getBoundingClientRect().height > 0);
      return barEl && first ? { y: window.scrollY, bar: barEl.getBoundingClientRect().bottom, first: first.getBoundingClientRect().top } : null;
    });
    check(scope, 'choosing the top bar leaves the top of the page in sight under it', !!top && top.y === 0 && top.first >= top.bar - 1, top ? `scrolled ${top.y}, bar ends ${Math.round(top.bar)}, page starts ${Math.round(top.first)}` : 'no bar');
    await shot('top-bar');
  }

  check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
  check(scope, 'nothing outside the local server was needed', blocked.length === 0, blocked.slice(0, 3).join(', '));
  await context.close();
}

/**
 * The demo keeps its way to get Kiln in sight. A first-time visitor publishes:
 * while the card that offers "Put Kiln on my site" is up, the demo's pill does
 * not repeat it; from the moment the card goes ("Keep exploring", and in a
 * second visit by itself) the pill carries the same link, fits beside the
 * pencil with nothing overlapping and nothing cut, opens a new tab, is still
 * there after a reload, and goes with "Start over".
 */
/**
 * Undo must never hide what it restores. The editor used to copy each field's
 * markup as it started, while the site was still animating in, and Undo put
 * that copy back: on a site whose heading slides in, the invisible start of
 * the slide. History's "Undo this change" then published it.
 */
async function runUndoShows(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} undo shows  `;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, reducedMotion: 'no-preference' });
  await context.route('**/*', (route) => {
    const u = route.request().url();
    return (u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:')) ? route.continue() : route.abort();
  });
  await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
  const page = await context.newPage();
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const started = async () => { await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 }); };
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await started();
  // The page's first heading that is a field of its own, with elements inside it if there is one (lines an animation moves).
  const key = await page.evaluate(() => {
    const own = [...document.querySelectorAll('h1[data-cms], h2[data-cms]')].filter(h => !h.closest('[data-cms-repeat]') && h.classList.contains('kiln-field'));
    return (own.find(h => h.children.length) || own[0])?.getAttribute('data-cms') || null;
  });
  check(scope, 'the page has a heading to edit', !!key);
  if (!key) { await context.close(); return; }
  const heading = page.locator(`[data-cms="${key}"]`).first();
  /** What a person can see of the heading: its words, and whether it and everything inside it is fully opaque. */
  const look = () => heading.evaluate((h) => {
    const all = [h, ...h.querySelectorAll('*')];
    const dim = all.filter(e => getComputedStyle(e).opacity !== '1' || getComputedStyle(e).visibility === 'hidden').length;
    return { words: h.innerText.replace(/\s+/g, ' ').trim(), dim, tall: h.getBoundingClientRect().height > 4 };
  });
  const seen = (l, words) => l.dim === 0 && l.tall && l.words === words;
  const told = (l) => `"${l.words}", ${l.dim} not fully opaque`;
  const staged = () => page.evaluate((k) => {
    const at = Object.keys(localStorage).find(n => n.startsWith('kiln_pending:'));
    try { return JSON.parse(localStorage.getItem(at))?.edits?.[k]?.html ?? null; } catch { return null; }
  }, key);
  const published = () => page.evaluate((k) => {
    try { const s = JSON.parse(localStorage.getItem('kiln_sandbox')); return Object.values(s.pages || {}).map(p => p[k]?.html).find(h => typeof h === 'string') ?? null; } catch { return null; }
  }, key);
  const clean = (html) => typeof html === 'string' && !/opacity|transform|translate|style=|is-inview/.test(html);
  const retype = async (text) => {
    await heading.scrollIntoViewIfNeeded();
    await press(heading);
    await page.locator('#kiln-toolbar').waitFor({ state: 'visible', timeout: 5000 });
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(text);
  };
  const keep = async () => { await press(page.locator('#kiln-toolbar .kiln-tb-save')); await page.waitForTimeout(350); };
  const publishNow = async () => {
    await press(page.locator('#kiln-publish-quick'));
    await page.locator('#kiln-pubsheet-go').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(200);
    await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(600);
  };
  const history = async () => {
    await press(page.locator('#kiln-fab'));
    await page.waitForTimeout(350);
    await press(page.locator('#kiln-history'));
    await page.locator('#kiln-hist .kiln-hist-row').first().waitFor({ state: 'visible', timeout: 5000 });
  };

  // Edited at once: on a site with an entrance animation the heading is still arriving.
  await retype('Big sale this Saturday.');
  await keep();
  await page.waitForTimeout(1500);   // whatever was animating has finished
  const original = await page.evaluate(async (k) => {
    const html = await (await fetch(location.pathname)).text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const h = doc.querySelector(`[data-cms="${k}"]`);
    const copy = document.querySelector(`[data-cms="${k}"]`).cloneNode(false);
    copy.innerHTML = h.innerHTML;
    copy.style.cssText = 'position:absolute;left:-9999px;top:0';
    document.body.appendChild(copy);
    const words = copy.innerText.replace(/\s+/g, ' ').trim();
    copy.remove();
    return words;
  }, key);
  let l = await look();
  check(scope, 'an edit made as the page arrives is kept, and can be seen', seen(l, 'Big sale this Saturday.'), told(l));
  const first = await staged();
  check(scope, 'what Publish would write for it holds the words and nothing a script put on the page', clean(first) && /Big sale this Saturday\./.test(first), String(first).slice(0, 160));
  await press(page.locator('#kiln-undo-btn'));
  await page.waitForTimeout(900);
  l = await look();
  check(scope, 'Undo: the old words are back and can be seen, every element inside fully opaque', seen(l, original), told(l));
  await shot('undo-shows-undone');
  await press(page.locator('#kiln-redo-btn'));
  await page.waitForTimeout(900);
  l = await look();
  check(scope, 'Redo: the new words can be seen', seen(l, 'Big sale this Saturday.'), told(l));
  // "Drop" in the publish sheet
  await press(page.locator('#kiln-publish-quick'));
  await page.locator('#kiln-pubsheet-go').waitFor({ state: 'visible', timeout: 5000 });
  await press(page.locator('.kiln-ps-drop').first());
  await page.waitForTimeout(400);
  if (await page.locator('#kiln-modal').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  if (await page.locator('#kiln-modal').count()) await press(page.locator('#kiln-modal .kiln-modal-x').first());
  await page.waitForTimeout(500);
  l = await look();
  check(scope, '"Drop" in the publish sheet: the old words can be seen', seen(l, original), told(l));
  // Esc, or Revert where there is no keyboard, in the middle of typing
  await retype('Typed and thrown away');
  if (phone) await press(page.locator('#kiln-toolbar .kiln-tb-cancel')); else await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  l = await look();
  check(scope, `${phone ? 'Revert' : 'Esc'} while typing: the old words can be seen`, seen(l, original), told(l));

  // Published, and after a reload
  await retype('Big sale this Saturday.');
  await keep();
  await publishNow();
  let html = await published();
  check(scope, 'what was published holds no opacity, transform or style', clean(html) && /Big sale/.test(html), String(html).slice(0, 160));
  await page.reload({ waitUntil: 'load' });
  await started();
  await page.waitForTimeout(1800);
  l = await look();
  check(scope, 'after a reload the published words can be seen', seen(l, 'Big sale this Saturday.'), told(l));

  // History: "Undo this change", Keep, Publish, reload
  await history();
  await press(page.locator('#kiln-hist [data-act="undo"]').first());
  await page.locator('#kiln-previewbar').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(900);
  l = await look();
  check(scope, 'History, "Undo this change": the preview shows the old words where they can be seen', seen(l, original), told(l));
  await shot('undo-shows-history-preview');
  await press(page.locator('#kiln-pv-keep'));
  await page.waitForTimeout(400);
  await publishNow();
  html = await published();
  check(scope, 'kept and published, what was written holds no opacity, transform or style', clean(html), String(html).slice(0, 200));
  l = await look();
  check(scope, 'and the heading can be seen', seen(l, original), told(l));
  await page.reload({ waitUntil: 'load' });
  await started();
  await page.waitForTimeout(1800);
  l = await look();
  check(scope, 'and still after a reload', seen(l, original), told(l));
  await shot('undo-shows-history-reloaded');
  // "Go back to this", then Cancel
  await history();
  const older = page.locator('#kiln-hist [data-act="restore"]').first();
  check(scope, 'History has an older publish to go back to', (await older.count()) === 1);
  if (await older.count()) {
    await press(older);
    await page.locator('#kiln-previewbar').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(900);
    l = await look();
    check(scope, 'History, "Go back to this": what it shows can be seen', seen(l, 'Big sale this Saturday.'), told(l));
    await press(page.locator('#kiln-pv-cancel'));
    await page.waitForTimeout(700);
    l = await look();
    check(scope, 'and Cancel puts the page back where it can be seen', seen(l, original), told(l));
  }
  await context.close();
}

/**
 * The rest of what a first-time client met in their first five minutes, on
 * the demo: a change the publish sheet hid, taps that did nothing, a menu the
 * page showed through, a picture store that stayed full, an Undo that ran the
 * page away, buttons that did not ask.
 */
async function runFirstEdits(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} first edits `;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, reducedMotion: 'no-preference' });
  await context.route('**/*', (route) => {
    const u = route.request().url();
    return (u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:')) ? route.continue() : route.abort();
  });
  await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const boxes = [];
  page.on('dialog', async (d) => { boxes.push(d.message()); await d.dismiss().catch(() => {}); });
  const tabs = [];
  context.on('page', (p) => { if (p !== page) { tabs.push(p.url()); p.close().catch(() => {}); } });
  const press = async (locator) => { await locator.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); return phone ? locator.tap() : locator.click(); };
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const started = async () => { await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(1500); };
  const line = () => page.evaluate(() => { const e = document.getElementById('kiln-status'); return e && !e.hidden && e.getClientRects().length ? e.innerText.replace(/\s+/g, ' ').trim() : ''; });
  const label = () => page.evaluate(() => { const b = document.getElementById('kiln-publish-quick'); return b && !b.hidden ? b.textContent.trim() : ''; });
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await started();

  // A list of three or more blocks whose blocks hold a short field (a price, a name).
  const key = await page.evaluate(() => [...document.querySelectorAll('[data-cms-repeat]:not([data-kiln-gallery]):not([data-kiln-events])')]
    .find(l => l.querySelectorAll(':scope > .kiln-repeat-item').length >= 4 && l.querySelector('.kiln-repeat-item [data-cms]'))?.getAttribute('data-cms-repeat') || null);
  check(scope, 'the page has a list to check', !!key);
  if (!key) { await context.close(); return; }
  const blocks = page.locator(`[data-cms-repeat="${key}"] > .kiln-repeat-item`);
  const bar = async (block, title) => {
    await inReach(page, block);
    await page.waitForTimeout(600);
    if (phone) { await block.locator('.kiln-ctl-more').tap(); await page.waitForTimeout(250); }
    else { const b = await block.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 200)); await page.waitForTimeout(250); }
    const btn = block.locator(`button[title="${title}"]`);
    await (phone ? btn.tap() : btn.click());
    await page.waitForTimeout(450);
  };
  const sheet = async () => {
    await press(page.locator('#kiln-publish-quick'));
    await page.locator('#kiln-pubsheet-go').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(250);
    const got = await page.evaluate(() => ({
      title: document.querySelector('#kiln-ps-title')?.textContent || '', go: document.querySelector('#kiln-pubsheet-go')?.textContent || '',
      notes: [...document.querySelectorAll('#kiln-ps-list .kiln-ps-note')].map(n => n.textContent),
      texts: [...document.querySelectorAll('#kiln-ps-list .kiln-ps-line')].map(n => n.innerText.replace(/\s+/g, ' ')),
      pics: document.querySelectorAll('#kiln-ps-list .kiln-ps-pics').length,
    }));
    got.listed = got.notes.length + got.texts.length / 2 + got.pics;
    return got;
  };
  const closeSheet = async () => { if (await page.locator('#kiln-modal [data-close]').count()) await press(page.locator('#kiln-modal [data-close]').first()); await page.waitForTimeout(300); };

  // ── the publish sheet names every change, and Publish counts what it lists ──
  const field = blocks.nth(0).locator('[data-cms]').last();
  const was = (await field.innerText()).trim();
  await press(field);
  await page.locator('#kiln-toolbar').waitFor({ state: 'visible', timeout: 5000 });
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Changed in the list');
  await press(page.locator('#kiln-toolbar .kiln-tb-save'));
  await page.waitForTimeout(350);
  const one = await label();
  await bar(blocks.nth(2), 'Duplicate this block');
  const two = await label();
  let s = await sheet();
  check(scope, 'a field changed in a list and a block added to the same list are both in the sheet', s.notes.some(n => /^Added: /.test(n)) && s.texts.some(t => /^Before/i.test(t) && t.includes(was.slice(0, 12))) && s.texts.some(t => /^After/i.test(t) && /Changed in the list/.test(t)), `${s.notes.join(' | ')} / ${s.texts.join(' | ').slice(0, 160)}`);
  check(scope, 'the number on Publish is the number of things the sheet lists', one === 'Publish 1 edit' && two === 'Publish 2 edits' && s.listed === 2 && /^2 changes/.test(s.title) && s.go === 'Publish 2 edits', `${one} | ${two} | ${s.title} | ${s.go} | ${s.listed} listed`);
  await shot('first-edits-sheet');
  await closeSheet();
  await bar(blocks.nth(4), 'Move down');
  const three = await label();
  await bar(blocks.nth(6), 'Remove this block');
  const four = await label();
  check(scope, '"Removed." is said, with an Undo button', /^Removed\. ?Undo$/.test(await line()), await line());
  await page.waitForTimeout(5000);
  check(scope, 'and is still there five seconds later', /^Removed\./.test(await line()), await line());
  s = await sheet();
  check(scope, 'a move and a removal are each one more, on the button and in the sheet', three === 'Publish 3 edits' && four === 'Publish 4 edits' && s.listed === 4 && /^4 changes/.test(s.title), `${three} | ${four} | ${s.title} | ${s.listed} listed: ${s.notes.join(' | ')}`);
  await closeSheet();
  const y1 = await page.evaluate(() => scrollY);
  await press(page.locator('#kiln-undo-btn'));
  await page.waitForTimeout(1300);
  const y2 = await page.evaluate(() => scrollY);
  const back = await blocks.nth(6).evaluate((b) => { const r = b.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight }; });
  check(scope, 'Undo of the removal shows the block that came back, and moves the page less than a screen to do it', Math.abs(y2 - y1) < size.height && back.bottom > 60 && back.top < back.vh - 60, `scrollY ${y1} -> ${y2}, the block at ${back.top} to ${back.bottom}`);
  check(scope, 'and takes one off the number', (await label()) === 'Publish 3 edits', await label());

  // ── "Start over" asks first ────────────────────────────────────────────────
  await press(page.locator('#kiln-sandbox-reset'));
  await page.waitForTimeout(500);
  let asks = await page.locator('#kiln-modal.kiln-ask').innerText().catch(() => '');
  check(scope, '"Start over" asks first, in the editor\'s own box, and says what would go', /Start the demo over\?/.test(asks) && /your 3 unpublished edits/.test(asks) && /can be brought back/.test(asks) && boxes.length === 0, asks.replace(/\s+/g, ' ').slice(0, 200));
  await shot('first-edits-start-over');
  await press(page.locator('#kiln-modal [data-close]').first());
  await page.waitForTimeout(400);
  check(scope, 'the other button keeps everything', (await label()) === 'Publish 3 edits' && (await page.locator('#kiln-modal').count()) === 0, await label());
  // ── a draft, and "Delete draft" ────────────────────────────────────────────
  await press(page.locator('#kiln-fab'));
  await page.waitForTimeout(350);
  await press(page.locator('#kiln-draft'));
  await page.waitForTimeout(600);
  await page.reload({ waitUntil: 'load' });
  await started();
  if (await page.locator('#kiln-dr-del').count()) {
    await press(page.locator('#kiln-dr-del'));
    await page.waitForTimeout(500);
    asks = await page.locator('#kiln-modal.kiln-ask').innerText().catch(() => '');
    check(scope, '"Delete draft" asks first, and says what the draft holds and what stays', /Delete this draft\?/.test(asks) && /change in it|changes in it/.test(asks) && /stays as it is/.test(asks) && boxes.length === 0, asks.replace(/\s+/g, ' ').slice(0, 200));
    await press(page.locator('#kiln-modal.kiln-ask [data-close]').first());
    await page.waitForTimeout(400);
    const kept = await page.evaluate(() => { try { return Object.keys(JSON.parse(localStorage.getItem('kiln_sandbox')).drafts || {}).length; } catch { return -1; } });
    check(scope, '"Keep the draft" keeps it, and the draft is still offered', kept === 1 && (await page.locator('#kiln-dr-del').count()) === 1, `${kept} draft`);
    await press(page.locator('#kiln-dr-del'));
    await page.waitForTimeout(400);
    await press(page.locator('#kiln-ask-go'));
    await page.waitForTimeout(500);
    const gone = await page.evaluate(() => { try { return Object.keys(JSON.parse(localStorage.getItem('kiln_sandbox')).drafts || {}).length; } catch { return -1; } });
    check(scope, 'and "Delete draft" in the question deletes it', gone === 0 && /Draft deleted/.test(await line()), `${gone} drafts, ${await line()}`);
  } else check(scope, 'a saved draft is offered back, with a way to delete it', false);

  // ── a copy that is not editable says where the editable one is ─────────────
  // Words that are on the page twice: once in a part that can be changed, once in a link to the same place that cannot.
  // (the first such link on the page: in a row that scrolls sideways, that is the one in sight)
  const twin = await page.evaluate(() => {
    const flat = (t) => t.replace(/\s+/g, ' ').trim().toLowerCase();
    const fields = [...document.querySelectorAll('.kiln-repeat-item .kiln-field[data-cms]')].filter(f => f.closest('a[href]'));
    for (const a of document.querySelectorAll('a[href]')) {
      if (a.closest('[data-cms-repeat], [data-cms], [id^="kiln-"], nav, header, footer')) continue;
      for (const f of fields.filter(x => x.closest('a[href]').href === a.href)) {
        const copy = [...a.querySelectorAll('*')].find(e => !e.children.length && flat(e.innerText || '') === flat(f.innerText) && flat(f.innerText).length > 1);
        if (copy) { copy.setAttribute('data-ui-check-copy', '1'); f.setAttribute('data-ui-check-twin', '1'); return true; }
      }
    }
    return false;
  });
  if (twin) {
    tabs.length = 0;
    // from the top of the page: a row the site moves sideways as the page scrolls is at its start there
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(500);
    const before = page.url();
    await press(page.locator('[data-ui-check-copy]'));
    await page.waitForTimeout(600);
    let said = await line();
    check(scope, 'a tap on a copy that is not editable says where the editable one is, and does not follow its link', /^This copy can’t be changed here\. The same words can, in /.test(said) && /Show me$/.test(said) && tabs.length === 0 && page.url() === before, `${said} / ${tabs.length} tabs`);
    await shot('first-edits-copy');
    await press(page.locator('#kiln-status .kiln-status-act'));
    await page.waitForTimeout(1400);
    const at = await page.locator('[data-ui-check-twin]').evaluate((f) => { const r = f.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight }; });
    check(scope, '"Show me" brings the part that can be changed onto the screen', at.top > 0 && at.bottom < at.vh, JSON.stringify(at));
    const photo = page.locator(`[data-cms-repeat="${key}"] > .kiln-repeat-item img:not([data-cms])`).first();
    check(scope, 'a photo is there to be looked at', (await photo.count()) > 0);
    if (await photo.count()) {
      await press(photo);
      await page.waitForTimeout(600);
      said = await line();
      check(scope, 'a picture nobody marked, in a block whose words are editable, says so', /^This picture isn’t set up to be changed here\./.test(said), said);
    }
  } else console.log(`  (${scope}: nothing on this page shows twice, once editable and once not, so that was not looked at)`);

  // ── the menu, Search & jump ────────────────────────────────────────────────
  await press(page.locator('#kiln-fab'));
  await page.waitForTimeout(450);
  const menu = await page.evaluate(() => { const m = getComputedStyle(document.querySelector('#kiln-fab-menu')).backgroundColor.match(/[\d.]+/g); return { alpha: m.length > 3 ? Number(m[3]) : 1, who: document.querySelector('.kiln-user')?.textContent.trim() }; });
  check(scope, 'the menu is solid enough to read with no blur behind it', menu.alpha >= 0.97, `alpha ${menu.alpha}`);
  check(scope, 'the demo calls its visitor "You": they hold every tool', menu.who === 'You', menu.who);
  await shot('first-edits-menu');
  await press(page.locator('#kiln-palette-btn'));
  await page.waitForTimeout(500);
  const rowsFor = async (q) => {
    await page.locator('.kiln-pal-input').fill(q);
    await page.waitForTimeout(450);
    return page.evaluate(() => { const o = []; let sec = ''; for (const n of document.querySelectorAll('#kiln-pal-list > *')) { if (n.classList.contains('kiln-pal-sec')) sec = n.textContent; else if (n.classList.contains('kiln-pal-item')) o.push(`${sec}: ${n.innerText.replace(/\s+/g, ' ')}`); } return o; });
  };
  // a word from the last block of the list: far beyond the first words of the list
  const deep = await blocks.last().evaluate((b) => ([...b.querySelectorAll('[data-cms]')].map(f => f.innerText).join(' ').match(/[A-Za-z]{6,}/g) || []).sort((x, y) => y.length - x.length)[0] || '');
  check(scope, 'the last block of the list has a word to look for', !!deep, deep);
  if (deep) {
    const rows = await rowsFor(deep);
    check(scope, 'Search & jump finds a word from the last block of the list, and shows the words around it', rows.some(r => /^On this page: /.test(r) && r.toLowerCase().includes(deep.toLowerCase())), `${deep}: ${rows.join(' | ').slice(0, 160)}`);
  }
  const page2 = await page.evaluate(() => { const a = [...document.querySelectorAll('a[href]')].find(l => !l.closest('[id^="kiln-"]') && new URL(l.href).origin === location.origin && new URL(l.href).pathname !== location.pathname && /\/$|\.html$/.test(new URL(l.href).pathname)); return a ? new URL(a.href).pathname : ''; });
  if (page2) {
    const rows = await rowsFor(page2.replace(/\//g, ' ').trim().split(' ').pop());
    check(scope, 'and a page of the site this page links to', rows.some(r => r.startsWith(`Pages: ${page2}`)), `${page2}: ${rows.join(' | ').slice(0, 160)}`);
  }
  const loose = await rowsFor('headline');
  check(scope, 'no part is listed that does not hold what was typed', loose.filter(r => /^On this page: /.test(r)).every(r => /headline/i.test(r)), loose.join(' | ').slice(0, 200));
  const foot = await page.evaluate(() => (document.querySelector('.kiln-pal-foot')?.getClientRects().length || 0) > 0);
  check(scope, phone ? 'the hints about keys are not shown on a touch screen' : 'the hints about keys are shown where there is a keyboard', foot === !phone);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (await page.locator('#kiln-modal').count()) await press(page.locator('#kiln-modal .kiln-modal-x').first());

  // ── "Add event" with an empty form ─────────────────────────────────────────
  await press(page.locator('#kiln-fab'));
  await page.waitForTimeout(350);
  await press(page.locator('#kiln-addsection'));
  await page.waitForTimeout(450);
  await page.locator('input[name="kiln-add-kind"][value="events"]').check();
  await press(page.locator('#kiln-add-go'));
  await page.waitForTimeout(500);
  const where = (await page.locator('#kiln-pickbar').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(scope, phone ? 'choosing a place: no mention of Esc on a touch screen, and a Cancel button' : 'choosing a place: Esc is offered, and a Cancel button', (phone ? !/Esc/.test(where) && /Tap a section/.test(where) : /Esc cancels/.test(where)) && (await page.locator('#kiln-spot-cancel').count()) === 1, where);
  await press(page.locator('#kiln-spot-end'));
  await page.waitForTimeout(800);
  await press(page.locator('.kiln-added .kiln-repeat-add').first());
  await page.waitForTimeout(450);
  await press(page.locator('#kiln-ev-go'));
  await page.waitForTimeout(350);
  const lacks = await page.locator('#kiln-ev-status').innerText().catch(() => '');
  check(scope, '"Add event" with an empty form says what is missing', lacks === 'An event needs a title and a date.' && (await page.locator('#kiln-ev-go').count()) === 1, lacks);
  await page.locator('#kiln-ev-title').fill('Sidewalk sale');
  await page.locator('#kiln-ev-date').fill('2026-10-17');
  await press(page.locator('#kiln-ev-go'));
  await page.waitForTimeout(800);
  const look = await page.evaluate(() => {
    const cs = (n) => (n ? { font: getComputedStyle(n).fontFamily.split(',')[0], size: parseFloat(getComputedStyle(n).fontSize) } : null);
    return { title: cs(document.querySelector('.kiln-added .kiln-added-title')), event: cs(document.querySelector('.kiln-added .kiln-ev-title')),
      site: cs([...document.querySelectorAll('h2, h1')].find(h => !h.closest('.kiln-added, [id^="kiln-"]') && h.getClientRects().length)), body: parseFloat(getComputedStyle(document.body).fontSize) };
  });
  check(scope, 'the added list\'s heading is in the site\'s own heading type, and stands out from the text', !!look.title && !!look.site && look.title.font === look.site.font && look.title.size >= look.body * 1.4 && look.event.size > look.body, JSON.stringify(look));
  await page.locator('.kiln-added').scrollIntoViewIfNeeded();
  await shot('first-edits-events');

  // ── pictures in the demo ───────────────────────────────────────────────────
  const picture = page.locator('img.kiln-field[data-cms-attr="src"]').first();
  check(scope, 'a picture is there to be looked at', (await picture.count()) > 0);
  if (await picture.count()) {
    const upload = async (file) => {
      const altWas = (await picture.getAttribute('alt')) || '';
      await press(picture);
      await page.waitForTimeout(400);
      await press(page.locator('#kiln-toolbar [data-act="replace"]'));
      await page.waitForTimeout(350);
      const chooser = page.waitForEvent('filechooser', { timeout: 8000 });
      await press(page.locator('#kiln-pick-upload'));
      await (await chooser).setFiles(file);
      for (let i = 0; i < 60; i++) { await page.waitForTimeout(300); if (!/Adding image/.test(await page.evaluate(() => document.getElementById('kiln-status')?.innerText || ''))) break; }
      await page.waitForTimeout(500);
      const said = await page.evaluate(() => document.getElementById('kiln-status')?.innerText.replace(/\s+/g, ' ') || '');
      // a picture that went in is described next, starting from the old picture's words
      const ask = page.locator('#kiln-describe');
      if (await ask.count()) {
        const asked = await page.evaluate(() => document.querySelector('.kiln-describe').innerText.replace(/\s+/g, ' '));
        check(scope, 'a replaced picture is described next, in plain words, starting from the old description',
          /Describe this picture for people who cannot see it\./.test(asked) && !/alt text/i.test(asked) && (await ask.inputValue()) === altWas.trim(), `${asked} / “${await ask.inputValue()}”`);
        await ask.fill('A new picture, described');
        await press(page.locator('#kiln-describe-go'));
        await page.waitForTimeout(300);
        check(scope, 'and the new description is on the picture', (await picture.getAttribute('alt')) === 'A new picture, described', await picture.getAttribute('alt'));
      }
      if (await page.locator('#kiln-toolbar [data-act="done"]').count()) { await press(page.locator('#kiln-toolbar [data-act="done"]')); await page.waitForTimeout(300); }
      return said;
    };
    // A picture that does not shrink: noise, as an uncompressed bitmap. And one that does: two flat colours.
    const bmp = (w, h, fill) => {
      const row = Math.ceil(w * 3 / 4) * 4, buf = Buffer.alloc(54 + row * h);
      buf.write('BM'); buf.writeUInt32LE(buf.length, 2); buf.writeUInt32LE(54, 10); buf.writeUInt32LE(40, 14); buf.writeInt32LE(w, 18); buf.writeInt32LE(h, 22);
      buf.writeUInt16LE(1, 26); buf.writeUInt16LE(24, 28); buf.writeUInt32LE(row * h, 34);
      for (let i = 54; i < buf.length; i++) buf[i] = fill(i);
      return buf;
    };
    let seed = 7;
    const noise = { name: 'noise.bmp', mimeType: 'image/bmp', buffer: bmp(2600, 2600, () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255) };
    const flat = { name: 'flat.bmp', mimeType: 'image/bmp', buffer: bmp(1200, 800, (i) => (i % 3 === 0 ? 180 : 90)) };
    const src0 = await picture.getAttribute('src');
    const pending = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('kiln_pending:')).reduce((n, k) => n + localStorage.getItem(k).length, 0));
    const p0 = await pending();
    const said = await upload(noise);
    if (/^This picture is /.test(said)) {
      check(scope, 'a picture too big for the demo is refused with its size and the limit', /^This picture is [\d.]+ MB once it is made web-sized, and the demo keeps pictures up to 1 MB in this browser\./.test(said), said);
      check(scope, 'and nothing of it is kept: the picture on the page and what is saved are as they were', (await picture.getAttribute('src')) === src0 && (await pending()) === p0, `${await pending()} kept, was ${p0}`);
    } else {
      // on a small screen the web-sized copy is small enough to keep
      check(scope, 'a large picture is made web-sized and kept', /Image added/.test(said) && (await pending()) - p0 < 1.5 * 1024 * 1024, `${said} / ${(await pending()) - p0} more kept`);
    }
    const ok = await upload(flat);
    const kept = (await pending()) - p0;
    check(scope, 'a normal picture goes in after it, and takes little room', /Image added/.test(ok) && kept > 0 && kept < 1.5 * 1024 * 1024, `${ok} / ${kept} kept`);
    await press(page.locator('#kiln-publish-quick'));
    await page.locator('#kiln-pubsheet-go').waitFor({ state: 'visible', timeout: 5000 });
    await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(800);
    check(scope, 'and is published', /^Published to your private demo\./.test(await line()), await line());
  }
  check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
  check(scope, 'nothing was asked in a browser box', boxes.length === 0, boxes.join(' | ').slice(0, 120));
  await context.close();
}

async function runListsAndLinks(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} lists and links`;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, reducedMotion: 'no-preference' });
  await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
  const front = new URL(URL_ARG).href;
  await context.route('**/*', async (route) => {
    const u = route.request().url();
    if (u === front) {
      // the demo has no rich area of its own: one is added to the page, before the first heading of the second section
      const res = await route.fetch();
      const body = (await res.text()).replace(/(<h2\b[^>]*\bdata-cms="[^"]+"[^>]*>)/, '<div data-cms="lists_rich"><p>Rich area words</p></div>\n$1');
      return route.fulfill({ response: res, body });
    }
    if (u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // force: a button that says why is dimmed (aria-disabled) but can still be pressed
  const press = (locator) => (phone ? locator.tap({ force: true }) : locator.click({ force: true }));
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(600);
  const status = () => page.locator('#kiln-status').textContent().catch(() => '');
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const btn = (cmd) => page.locator(`#kiln-toolbar [data-cmd="${cmd}"]`);
  const open = async (field) => {
    await field.scrollIntoViewIfNeeded();
    // A page that moves things as it scrolls needs a moment, and the part is pressed where it is then
    // (no force: that presses where it was).
    await page.waitForTimeout(900);
    await (phone ? field.tap() : field.click());
    await page.waitForTimeout(350);
    // the cursor at the end of the words, as after typing
    await field.evaluate((el) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n, last = null;
      while ((n = w.nextNode())) last = n;
      const r = document.createRange(); r.setStart(last, last.length); r.collapse(true);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    });
  };
  const shut = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(300); };
  const blocks = (field) => field.evaluate((el) => el.querySelectorAll('ul, ol, li, h1, h2, h3, h4, h5, h6, blockquote, p').length);

  // The first paragraph and the first heading that take up room at this width and take formatting: a site may
  // leave a paragraph out on a phone (display: none), keep one as plain text, or still be fading one in.
  const firstShown = (sel) => page.evaluate((q) => [...document.querySelectorAll(q)].findIndex((el) => {
    const b = el.getBoundingClientRect();
    return b.width > 0 && b.height > 0 && !el.hasAttribute('data-cms-plain') && !el.closest('[data-cms-repeat]') && /\w{4}/.test(el.textContent);
  }), sel);
  for (const [name, field] of [['a paragraph', page.locator('p[data-cms]').nth(Math.max(0, await firstShown('p[data-cms]')))], ['a heading', page.locator('h2[data-cms]').nth(Math.max(0, await firstShown('h2[data-cms]')))]]) {
    const was = await field.innerHTML();
    await open(field);
    check(scope, `in ${name} the list buttons are dimmed and their hint says why`, (await btn('insertUnorderedList').getAttribute('aria-disabled')) === 'true'
      && /can’t go in this part/.test((await btn('insertOrderedList').getAttribute('title')) || ''));
    await press(btn('insertUnorderedList'));
    await page.waitForTimeout(250);
    let said = await status();
    check(scope, `in ${name} Bullet list says why and makes no list`, /^A list can’t go in this part of the page\./.test(said) && (await blocks(field)) === 0, said.slice(0, 80));
    await press(btn('insertOrderedList'));
    await page.waitForTimeout(250);
    check(scope, `in ${name} Numbered list makes no list either`, (await blocks(field)) === 0);
    await page.locator('#kiln-toolbar .kiln-style-select').selectOption('fmt:h3');
    await page.waitForTimeout(250);
    said = await status();
    check(scope, `in ${name} the Style menu's Subheading says why and changes nothing`, /can’t be made a heading/.test(said) && (await blocks(field)) === 0 && (await field.innerHTML()).includes(was.trim().slice(0, 12)), said.slice(0, 80));
    await shot(`lists-${name.split(" ")[1]}`);
    await shut();
  }

  const rich = page.locator('[data-cms="lists_rich"]');
  for (const [cmd, tag] of [['insertUnorderedList', 'ul'], ['insertOrderedList', 'ol']]) {
    await open(rich);
    check(scope, `in a rich area the ${tag === 'ul' ? 'Bullet' : 'Numbered'} list button is not dimmed`, (await btn(cmd).getAttribute('aria-disabled')) === null);
    await press(btn(cmd));
    await page.waitForTimeout(250);
    await page.keyboard.type(' and more');
    // while it is typed the list stands inside its paragraph, for the browser's undo: what is kept, and shown from then on, is what counts
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(250);
    const html = (await rich.innerHTML()).replace(/&nbsp;/g, ' ');
    check(scope, `in a rich area it makes a list, not inside a paragraph, and the words typed next go at the end of the item`, html === `<${tag}><li>Rich area words and more</li></${tag}>`, html.slice(0, 90));
    await press(page.locator('#kiln-undo-btn'));
    await page.waitForTimeout(300);
    check(scope, 'and Undo has the paragraph back', (await rich.innerHTML()) === '<p>Rich area words</p>');
  }

  const body = page.locator('p[data-cms]').filter({ hasText: /\w{4}/ }).nth(1);
  await open(body);
  for (const [typed, want] of [['example.com', 'https://example.com'], ['www.example.com/page', 'https://www.example.com/page'], ['pat@example.com', 'mailto:pat@example.com'], ['about.html', 'about.html'], ['/about', '/about']]) {
    await body.evaluate((el) => {
      el.querySelectorAll('a').forEach(a => a.replaceWith(...a.childNodes));
      el.normalize();
      const n = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      const r = document.createRange(); r.setStart(n, 0); r.setEnd(n, 4);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    });
    await press(btn('link'));
    await page.waitForTimeout(300);
    await page.locator('#kiln-link-url').fill(typed);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const got = await body.evaluate((el) => el.querySelector('a')?.getAttribute('href') ?? '');
    check(scope, `a link typed as "${typed}" goes to ${want}`, got === want, got);
  }
  await shut();
  check(scope, 'no errors on the page', errors.length === 0, errors[0] || '');
  await context.close();
}

/**
 * Lists as a person makes them. Each line: what the part holds, where the
 * cursor (or the selection) is, given as [text, character] or two of them,
 * what is pressed, and what the page keeps. LIST is the tag of the button.
 */
const LIST_RUNS = [
  ['a new list after a line', '<p>What to bring:</p>', null, ['Enter', 'list', '+A jar', 'Enter', '+Gloves', 'Enter', 'Enter', '+See you'], '<p>What to bring:</p><LIST><li>A jar</li><li>Gloves</li></LIST><p>See you</p>'],
  ['a line with words, cursor at its end', '<p>What to bring:</p>', null, ['list', '+#'], '<LIST><li>What to bring:#</li></LIST>'],
  ['a line with words, cursor at its start', '<p>What to bring:</p>', [[0, 0]], ['list', '+#'], '<LIST><li>#What to bring:</li></LIST>'],
  ['the middle line, cursor inside a word', '<p>One</p><p>Two <b>bold</b> words</p><p>Three</p>', [[2, 2]], ['list', '+#'], '<p>One</p><LIST><li>Two <b>bo#ld</b> words</li></LIST><p>Three</p>'],
  ['the last line of several', '<p>One</p><p>Two</p>', null, ['list', '+#', 'Enter', '+Three'], '<p>One</p><LIST><li>Two#</li><li>Three</li></LIST>'],
  ['an empty line between two others', '<p>One</p><p>Two</p><p>Three</p>', [[1, 3]], ['Enter', 'list', '+#'], '<p>One</p><p>Two</p><LIST><li>#</li></LIST><p>Three</p>'],
  ['several lines, the selection kept', '<p>One</p><p>Two</p><p>Three</p>', [[0, 1], [1, 2]], ['list', 'ArrowRight', '+#'], '<LIST><li>One</li><li>Tw#o</li></LIST><p>Three</p>'],
  ['every line of the part', '<p>One</p><p>Two</p><p>Three</p>', [[0, 0], [2, 5]], ['list', 'ArrowRight', '+#'], '<LIST><li>One</li><li>Two</li><li>Three#</li></LIST>'],
  ['a line with others around it in one paragraph', '<p>One<br>Two<br>Three</p>', [[1, 1]], ['list', '+#'], '<p>One</p><LIST><li>T#wo</li></LIST><p>Three</p>'],
  ['pressed again on a line with words', '<p>One</p><p>Two</p><p>Three</p>', [[1, 1]], ['list', 'list', '+#'], '<p>One</p><p>T#wo</p><p>Three</p>'],
  ['pressed again on a new empty line', '<p>One</p>', null, ['Enter', 'list', 'list', '+#'], '<p>One</p><p>#</p>'],
  ['pressed again on several lines', '<p>One</p><p>Two</p><p>Three</p>', [[0, 1], [1, 2]], ['list', 'list', 'ArrowRight', '+#'], '<p>One</p><p>Tw#o</p><p>Three</p>'],
  ['the site\'s own list turned back', '<p>We open:</p><LIST><li>Monday</li><li>Tuesday</li></LIST><p>Bye</p>', [[1, 0], [2, 7]], ['list', 'ArrowRight', '+#'], '<p>We open:</p><p>Monday</p><p>Tuesday#</p><p>Bye</p>'],
  ['one item of the site\'s own list turned back', '<LIST><li>Monday</li><li>Tuesday</li><li>Friday</li></LIST>', [[1, 3]], ['list', '+#'], '<LIST><li>Monday</li></LIST><p>Tue#sday</p><LIST><li>Friday</li></LIST>'],
  ['Undo after several lines were turned back', '<LIST><li>Monday</li><li>Tuesday</li></LIST>', [[0, 1], [1, 2]], ['list', 'undo', 'ArrowRight', '+#'], '<LIST><li>Monday</li><li>Tu#esday</li></LIST>'],
  ['Undo, then Redo, after several lines were turned back', '<LIST><li>Monday</li><li>Tuesday</li></LIST>', [[0, 1], [1, 2]], ['list', 'undo', 'redo', 'ArrowRight', '+#'], '<p>Monday</p><p>Tu#esday</p>'],
  ['Undo of a new list', '<p>One</p><p>Two</p>', [[0, 2]], ['list', 'undo', '+#'], '<p>On#e</p><p>Two</p>'],
  ['Undo and Redo of a new list', '<p>One</p><p>Two</p>', [[0, 2]], ['list', 'undo', 'redo', '+#'], '<LIST><li>On#e</li></LIST><p>Two</p>'],
  ['Backspace at once', '<p>One</p>', null, ['Enter', 'list', 'Backspace', '+#'], '<p>One</p><p>#</p>'],
  ['Backspace at the start of a list with words', '<p>One</p><p>Two</p><p>Three</p>', [[1, 0], [2, 1]], ['list', 'ArrowLeft', 'Backspace', '+#'], '<p>One</p><p>#Two</p><LIST><li>Three</li></LIST>'],
  ['Backspace at the start, then Undo', '<p>One</p><LIST><li>Two</li></LIST>', [[1, 0]], ['Backspace', 'undo', '+#'], '<p>One</p><LIST><li>#Two</li></LIST>'],
  ['Backspace in the words of a list is only Backspace', '<LIST><li>Two</li><li>Three</li></LIST>', [[0, 2]], ['Backspace', '+#'], '<LIST><li>T#o</li><li>Three</li></LIST>'],
  ['Backspace at the start of a later item joins it to the one above', '<LIST><li>Two</li><li>Three</li></LIST>', [[1, 0]], ['Backspace', '+#'], '<LIST><li>Two#Three</li></LIST>'],
  ['the other kind of list', '<LIST><li>Two</li></LIST>', [[0, 1]], ['other', '+#'], '<OTHER><li>T#wo</li></OTHER>'],
  ['a part with no paragraph in it', 'Loose words', null, ['list', '+#'], '<LIST><li>Loose words#</li></LIST>'],
  ['a new list after words in no paragraph', 'Loose words', null, ['Enter', 'list', '+#'], /^(?:<p>)?Loose words(?:<\/p>)?<LIST><li>#<\/li><\/LIST>$/],
  ['a second line after words in no paragraph', 'Loose words', null, ['Enter', '+More'], /^(?:<p>)?Loose words(?:<\/p>)?<p>More<\/p>$/],
  ['a line with a class of the site', '<p class="kw-lede">Two</p><p>Three</p>', [[0, 1]], ['list', 'list', '+#'], /^<p(?: class="kw-lede")?>T#wo<\/p><p>Three<\/p>$/],
  ['a heading', '<h3>Two</h3><p>Three</p>', [[0, 1]], ['list', '+#'], /^<LIST><li>(?:<h3>)?T#wo(?:<\/h3>)?<\/li><\/LIST><p>Three<\/p>$/],
  ['a list button pressed on an empty line, and nothing typed', '<p>One</p>', null, ['Enter', 'list'], '<p>One</p>'],
  ['a part laid out over several lines of its file', '\n  <p>One\n  two</p>\n  <p>\n    Three four\n  </p>\n', [[3, 11]], ['list', '+#'], /^\s*<p>One\s+two<\/p>\s*<LIST><li>\s*Three #four\s*<\/li><\/LIST>\s*$/],
];

// What a part marked by hand can hold besides words: one word changed takes nothing of it out (own-parts.js).
const SITES_OWN = '<h2 id="hours">Hours</h2><p>We open early.</p><table class="t"><tbody><tr><th scope="row">Mon</th><td>9 to 5</td></tr></tbody></table>'
  + '<iframe src="about:blank" title="A film" allowfullscreen=""></iframe><div class="btns"><a href="/book">Book</a></div>'
  + '<div class="box"><p>Boxed words.</p><svg viewBox="0 0 1 1" width="9" height="9"><path d="M0 0h1v1z"></path></svg></div>';
async function runWriting(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} writing`;
  const context = await browser.newContext({ viewport: size, ...(phone && BROWSER !== 'firefox' ? { isMobile: true, hasTouch: true } : {}) });
  await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
  const front = new URL(URL_ARG).href;
  const kinds = [['UL', 'insertUnorderedList'], ['OL', 'insertOrderedList']];
  const as = (html, k) => String(html).replace(/LIST/g, kinds[k][0].toLowerCase()).replace(/OTHER/g, kinds[1 - k][0].toLowerCase());
  const parts = LIST_RUNS.flatMap((r, i) => kinds.map((_, k) => `<div data-cms="writing_${i}_${k}">${as(r[1], k)}</div>`)).join('\n') + '\n<h3 data-cms="writing_own" style="font-weight:700">Fresh <span style="color:#b45309">bread</span> daily</h3>'
    + `\n<div data-cms="writing_site">${SITES_OWN}</div>`;
  await context.route('**/*', async (route) => {
    const u = route.request().url();
    if (u === front) {
      const res = await route.fetch();
      return route.fulfill({ response: res, body: (await res.text()).replace(/<h2\b[^>]*\bdata-cms="[^"]+"[^>]*>/, (h2) => `${parts}\n${h2}`) });
    }
    return u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:') ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const fresh = async () => {
    await page.goto(URL_ARG, { waitUntil: 'load' });
    if (await page.evaluate(() => { const n = Object.keys(localStorage).filter(k => /pending|draft/.test(k)); n.forEach(k => localStorage.removeItem(k)); return n.length; })) await page.goto(URL_ARG, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(500);
  };
  await fresh();
  const press = async (cmd) => { const b = page.locator(`#kiln-toolbar [data-cmd="${cmd}"]`); await (phone && BROWSER !== 'firefox' ? b.tap() : b.click()); };
  for (let i = 0; i < LIST_RUNS.length; i++) for (let k = 0; k < 2; k++) {
    const [name, , at, steps, want] = LIST_RUNS[i], key = `writing_${i}_${k}`;
    const part = page.locator(`[data-cms="${key}"]`);
    // Driven like this, Safari takes back the edits of every part at once: Undo is tried on a page with no other edit
    if (BROWSER === 'webkit' && steps.includes('undo')) await fresh();
    await part.scrollIntoViewIfNeeded();
    await (phone && BROWSER !== 'firefox' ? part.tap() : part.click());
    await page.locator('#kiln-toolbar').waitFor({ state: 'visible' });
    if (at) await part.evaluate((el, [a, f]) => {
      const texts = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) texts.push(w.currentNode);
      const [n, o] = a, [m, q] = f || a;
      getSelection().setBaseAndExtent(texts[n], o, texts[m], q);
    }, at);
    const began = (await part.innerHTML()).replace(/&nbsp;/g, ' ');
    for (const s of steps) {
      if (s === 'list') await press(kinds[k][1]);
      else if (s === 'other') await press(kinds[1 - k][1]);
      else if (s === 'undo') await page.keyboard.press('ControlOrMeta+z');
      else if (s === 'redo') await page.keyboard.press('ControlOrMeta+Shift+z');
      else if (s[0] === '+') await page.keyboard.type(s.slice(1));
      else await page.keyboard.press(s);
      if (s === 'undo' || s === 'redo') await page.waitForTimeout(120);   // Safari's undo is not at once
    }
    await page.waitForTimeout(30);
    const kept = () => page.evaluate((q) => { for (let j = 0; j < localStorage.length; j++) { try { const v = JSON.parse(localStorage.getItem(localStorage.key(j))); if (v?.edits?.[q]) return v.edits[q].html ?? null; } catch { /* not ours */ } } return null; }, key);
    await page.locator('#kiln-toolbar .kiln-tb-save').click();
    await page.waitForTimeout(30);
    const got = (await part.innerHTML()).replace(/&nbsp;/g, ' ');
    const should = want instanceof RegExp ? new RegExp(as(want.source, k)) : as(want, k);
    check(scope, `${k ? 'Numbered' : 'Bullet'} list, ${name}`, want instanceof RegExp ? should.test(got) : got === should, got.slice(0, 160));
    const store = await kept();
    check(scope, `${k ? 'Numbered' : 'Bullet'} list, ${name}: what is kept is what is shown`, store === null ? got === began : store.replace(/&nbsp;/g, ' ') === got, store === null ? 'nothing is kept' : store.slice(0, 160));
  }
  // The site's own table, film, boxes and drawing around the words: opened and closed, a word in a paragraph, a word in a cell, and after a reload.
  await fresh();
  const site = page.locator('[data-cms="writing_site"]');
  const siteKept = () => page.evaluate(() => { for (const v of Object.values(localStorage)) { try { const h = JSON.parse(v)?.edits?.writing_site?.html; if (h) return h; } catch { /* not ours */ } } return ''; });
  const inSite = async (words, typed) => {
    const spot = site.getByText(words, { exact: true });
    await spot.scrollIntoViewIfNeeded();
    await (phone && BROWSER !== 'firefox' ? spot.tap() : spot.click());
    await page.locator('#kiln-toolbar').waitFor({ state: 'visible' });
    await spot.evaluate((el) => { const t = el.lastChild; getSelection().collapse(t, t.data.length); });
    if (typed) await page.keyboard.type(typed);
    await page.waitForTimeout(60);
    await page.locator('#kiln-toolbar .kiln-tb-save').click();
    await page.waitForTimeout(80);
    return siteKept();
  };
  let holds = await inSite('We open early.', '');
  check(scope, 'a part with a table, a film and boxes, opened and closed again: nothing waits', holds === '' && await site.innerHTML() === SITES_OWN, holds);
  holds = await inSite('We open early.', ' More.');
  let after = SITES_OWN.replace('early.', 'early. More.');
  check(scope, 'a word typed beside them: they are all still there', holds === after && await site.innerHTML() === after, holds);
  holds = await inSite('9 to 5', '30');
  after = after.replace('9 to 5', '9 to 530');
  check(scope, 'a word typed in the table: it is still a table', holds === after && await site.innerHTML() === after, holds);
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(700);
  const again = page.getByRole('button', { name: /^(Bring|Put) .*back|^Restore|^Keep (them|it|editing)/i }).first();
  if (await again.isVisible().catch(() => false)) { await again.click(); await page.waitForTimeout(300); }
  check(scope, 'and the edit comes back after a reload', await site.innerHTML() === after, (await site.innerHTML()).slice(0, 200));
  // A colored word of the page's own, which a fade-in has written on: a letter, B and Clear take nothing but what they are for.
  await fresh();
  const own = page.locator('[data-cms="writing_own"]');
  const inOwn = async (from, to, ...what) => {
    await own.scrollIntoViewIfNeeded();
    await (phone && BROWSER !== 'firefox' ? own.tap({ position: { x: 8, y: 8 } }) : own.click({ position: { x: 8, y: 8 } }));
    await page.locator('#kiln-toolbar').waitFor({ state: 'visible' });
    await own.evaluate((el, [a, b]) => {
      const spot = (at) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && at > n.data.length) at -= n.data.length; return [n, at]; };
      getSelection().setBaseAndExtent(...spot(a), ...spot(b));
    }, [from, to]);
    for (const w of what) await (w[0] === '+' ? page.keyboard.type(w.slice(1)) : press(w));
    await page.waitForTimeout(30);
    await page.locator('#kiln-toolbar .kiln-tb-save').click();
    await page.waitForTimeout(60);
    return page.evaluate(() => { for (const v of Object.values(localStorage)) { try { const h = JSON.parse(v)?.edits?.writing_own?.html; if (h) return h; } catch { /* not ours */ } } return ''; });
  };
  const COLOR = /<span style="color: ?(?:#b45309|rgb\(180, 83, 9\));?">bread<\/span>/;
  await own.evaluate((el) => { el.querySelector('span').style.opacity = '1'; });
  let has = await inOwn(17, 17, '+!');
  check(scope, 'a letter typed beside a colored word: the color stays, and what a script wrote does not come along', COLOR.test(has) && has.endsWith('daily!'), has);
  has = await inOwn(12, 17, 'bold');
  if (BROWSER !== 'firefox') check(scope, 'B on a word of a heading makes it lighter, and it stays so', /font-weight: ?normal/.test(has) && COLOR.test(has), has);   // Firefox writes it another way
  has = await inOwn(0, 18, 'removeFormat');
  check(scope, 'Clear takes the look off', has === 'Fresh bread daily!', has);
  // the words of that heading, pasted into a text of several paragraphs, are words there (Safari, driven, would write to the clipboard of the person whose computer this is)
  if (BROWSER !== 'webkit') {
    await own.click({ position: { x: 8, y: 8 } });
    await own.evaluate((el) => getSelection().selectAllChildren(el));
    await page.keyboard.press('ControlOrMeta+c');
    await page.locator('#kiln-toolbar .kiln-tb-save').click();
    const into = page.locator('[data-cms="writing_0_0"]');
    await into.click();
    await page.keyboard.press('ControlOrMeta+v');
    await page.waitForTimeout(120);
    const now = await into.innerHTML();
    check(scope, 'words copied out of a heading are pasted as words', /bread/.test(now) && !/<h\d/.test(now), now);
    await page.keyboard.press('Escape');
  }
  has = await inOwn(3, 3);
  check(scope, 'opened again and left as it is, the change still waits to be published', has.replace(/<\/?span>/g, '') === 'Fresh bread daily!', has);   // a span that says nothing may stay
  check(scope, 'no errors on the page', errors.length === 0, errors[0] || '');
  await context.close();
}

const plain = (text) => ({ text });
// A pasted heading takes the level the page itself uses, and Chrome leaves out a style the site's own rules give already.
const onThisPage = (html) => html.replace(/ style="max-width: ?100%;?"/g, '').replace(/<(\/?)h[34]>/g, '<$1h3>');
/** Pastes: the part, the cursor, the clipboard, and what the page keeps ("#" is typed after it). */
const PASTE_RUNS = [
  ...Object.entries(PASTED).filter(([name]) => name !== 'FEW_WORDS').map(([name, clip]) => [`${name} on a new line`, '<p>Before</p>', null, clip, (got) => onThisPage(got.replace('#', '')) === onThisPage(`<p>Before</p>${clip.gives}`), ['Enter']]),
  ['a few words inside a sentence', '<p>One two</p>', [[0, 4]], PASTED.FEW_WORDS, '<p>One a few <b>red</b> words#two</p>'],
  ['a few words inside a list', '<ul><li>One</li><li>Two</li></ul>', [[0, 3]], PASTED.FEW_WORDS, '<ul><li>Onea few <b>red</b> words#</li><li>Two</li></ul>'],
  ['a list inside a list', '<ul><li>One</li><li>Two</li></ul>', [[0, 3]], { text: 'A\nB', html: '<ul style="color:red"><li style="font:9px Times"><span style="color:red">A</span></li><li>B</li></ul>' }, /^<ul><li>One(?:<\/li><li>)?A<\/li><li>B#<\/li><li>Two<\/li><\/ul>$/, ],
  ['two paragraphs in the middle of one', '<p>One two</p>', [[0, 3]], { text: 'A\n\nB', html: '<p style="color:red">A</p><p style="color:red">B</p>' }, (got) => /^<p>One(?:<\/p><p>)?A<\/p><p>B#(?:<\/p><p>)? two<\/p>$/.test(got)],
  ['words with no formatting', '<p>One two</p>', [[0, 4]], plain('red '), '<p>One red #two</p>'],
];

async function runPasting(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} pasting`;
  const context = await browser.newContext({ viewport: size, ...(phone && BROWSER !== 'firefox' ? { isMobile: true, hasTouch: true } : {}) });
  await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
  const front = new URL(URL_ARG).href;
  const parts = [...PASTE_RUNS.map((r, i) => `<div data-cms="pasting_${i}">${r[1]}</div>`), '<div data-cms="pasting_own"><p>One <span class="kw-own">styled</span> word</p><p>Two</p></div>', '<div data-cms="pasting_undo"><p>Before</p></div>'].join('\n');
  await context.route('**/*', async (route) => {
    const u = route.request().url();
    if (u === front) {
      const res = await route.fetch();
      return route.fulfill({ response: res, body: (await res.text()).replace(/<h2\b[^>]*\bdata-cms="[^"]+"[^>]*>/, (h2) => `${parts}\n${h2}`) });
    }
    return u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:') ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(500);
  const open = async (key, at) => {
    const part = page.locator(`[data-cms="${key}"]`);
    await part.scrollIntoViewIfNeeded();
    await (phone && BROWSER !== 'firefox' ? part.tap() : part.click());
    await page.locator('#kiln-toolbar').waitFor({ state: 'visible' });
    if (at) await part.evaluate((el, [a, f]) => {
      const texts = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) texts.push(w.currentNode);
      const [n, o] = a, [m, q] = f || a;
      getSelection().setBaseAndExtent(texts[n], o, texts[m], q);
    }, at);
    return part;
  };
  const done = async (part) => { await page.waitForTimeout(40); await page.locator('#kiln-toolbar .kiln-tb-save').click(); await page.waitForTimeout(40); return (await part.innerHTML()).replace(/&nbsp;/g, ' '); };
  for (let i = 0; i < PASTE_RUNS.length; i++) {
    const [name, , at, clip, want, keys = []] = PASTE_RUNS[i];
    const part = await open(`pasting_${i}`, at);
    for (const k of keys) await page.keyboard.press(k);
    // A paste event with the clipboard's two forms; one the editor leaves alone is the browser's, which here is the same words typed.
    // Firefox gives a made-up paste event no clipboard: there the two forms are copied, and pasted with the keys.
    let taken;
    if (BROWSER === 'firefox') {
      await page.evaluate((c) => {
        window.addEventListener('copy', (e) => { e.preventDefault(); e.stopImmediatePropagation(); e.clipboardData.setData('text/plain', c.text); if (c.html) e.clipboardData.setData('text/html', c.html); }, { capture: true, once: true });
        window.addEventListener('paste', (e) => { window.kwTaken = e.defaultPrevented; }, { once: true });
      }, clip);
      await page.keyboard.press('ControlOrMeta+c');
      await page.waitForTimeout(60);
      await page.keyboard.press('ControlOrMeta+v');
      await page.waitForTimeout(100);
      taken = await page.evaluate(() => window.kwTaken);
    } else taken = await part.evaluate((el, c) => {
      const data = new DataTransfer(); data.setData('text/plain', c.text); if (c.html) data.setData('text/html', c.html);
      return !el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, clip);
    check(scope, `${name}: ${clip.html ? 'the editor brings it in' : 'is left to the browser'}`, taken === !!clip.html);
    if (!taken && BROWSER !== 'firefox') await page.keyboard.insertText(clip.text);
    await page.keyboard.type('#');
    if (name === 'WORD on a new line' && SHOTS) await page.screenshot({ path: path.join(SHOTS, `paste-word-${size.width}.png`) });
    const got = await done(part);
    check(scope, `${name}: the words with what they are, and nothing of how they looked`, typeof want === 'function' ? want(got) : want instanceof RegExp ? want.test(got) : got === want, got);
  }
  // cut out of the part and put back: the site's own class is there still. Not in Safari: driven like this it
  // writes to the clipboard of the person whose computer this is, where the other two keep one of their own.
  if (BROWSER !== 'webkit') {
  const own = await open('pasting_own', [[0, 0], [2, 5]]);
  await page.keyboard.press('ControlOrMeta+x');
  await page.waitForTimeout(80);
  await page.keyboard.press('ControlOrMeta+v');
  await page.waitForTimeout(150);
  const back = await done(own);
  check(scope, 'words cut out of a part and pasted back are as they were', /^(?:<p>)?One <span class="kw-own">styled<\/span> word(?:<\/p>)?<p>Two<\/p>$/.test(back), back);
  }
  // one Undo takes a paste back whole
  // (only Chromium lets a program make up a paste, so it is looked at there)
  const again = await open('pasting_undo', null);
  await page.keyboard.press('Enter');
  if (BROWSER === 'chromium') {
    await again.evaluate((el, c) => { const data = new DataTransfer(); data.setData('text/plain', c.text); data.setData('text/html', c.html); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); }, PASTED.WORD);
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(120);
    await page.keyboard.type('#');
    const undone = await done(again);
    check(scope, 'one Undo takes a paste back whole, and the cursor is where it was', undone === '<p>Before</p><p>#</p>', undone);
  } else await done(again);
  check(scope, 'no errors on the page', errors.length === 0, errors[0] || '');
  await context.close();
}

async function runKeyboard(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} keyboard`;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, reducedMotion: 'no-preference' });
  await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
  await context.route('**/*', (route) => {
    const u = route.request().url();
    return u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:') ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const key = async (k) => { await page.keyboard.press(k); await page.waitForTimeout(60); };
  /** What has the keyboard: its tag, the editor's marks on it, its role and name. */
  const focused = () => page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return { tag: 'body' };
    return { tag: a.tagName.toLowerCase(), id: a.id, key: a.getAttribute('data-cms'), field: a.classList.contains('kiln-field'), role: a.getAttribute('role'),
      label: a.getAttribute('aria-label'), editing: a.isContentEditable, inToolbar: !!a.closest('#kiln-toolbar'), inDialog: !!a.closest('#kiln-modal'),
      ring: a.matches(':focus-visible') ? getComputedStyle(a).outlineStyle : 'none' };
  });
  /** Tab until `want(focused)` holds, at most `max` presses. */
  const tabTo = async (want, max = 400) => {
    for (let i = 0; i < max; i++) { await page.keyboard.press('Tab'); const f = await focused(); if (want(f)) return f; }
    return null;
  };
  const stored = () => page.evaluate(() => Object.keys(localStorage).map(k => localStorage.getItem(k)).join('\n'));
  try {
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);

    // ── every editable part reachable and named ──────────────────────────────
    const parts = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.kiln-field[data-cms]')].filter(el => !el.classList.contains('kiln-source-field'));
      const bad = all.filter(el => el.tabIndex !== 0 || !el.getAttribute('aria-label') || el.getAttribute('role') !== 'button');
      return { n: all.length, bad: bad.length, first: bad.slice(0, 3).map(el => el.getAttribute('data-cms')).join(', ') };
    });
    check(scope, 'every editable part is in the tab order, a button with a name', parts.n > 20 && parts.bad === 0, `${parts.n} parts, ${parts.bad} not: ${parts.first}`);
    const head = await tabTo(f => f.field && f.tag === 'h1');
    check(scope, 'Tab reaches the page\'s heading, with a focus ring', !!head && head.ring !== 'none' && head.ring !== '', JSON.stringify(head));
    const said = head ? await page.locator(':focus').ariaSnapshot().catch(() => '') : '';
    check(scope, 'the heading is read as a button that says what it is and what it holds', /button "Edit .+: .+"/.test(said), said.split('\n')[0]);
    await shot('keyboard-heading');

    // ── Enter opens it; Tab to the toolbar and along it; Esc leaves ─────────
    const before = await page.locator(':focus').innerText();
    await key('Enter');
    let f = await focused();
    check(scope, 'Enter opens the heading for typing, the keyboard in it, read as a text box', f.field && f.editing && f.role === 'textbox' && (await page.locator('#kiln-toolbar[role="toolbar"]').count()) === 1, JSON.stringify(f));
    await page.keyboard.type(' typed');
    await key('Tab');
    f = await focused();
    check(scope, 'Tab from the open box goes to its toolbar', f.inToolbar, JSON.stringify(f));
    const names = await page.$$eval('#kiln-toolbar button, #kiln-toolbar select', bs => bs.filter(b => b.getClientRects().length).map(b => b.getAttribute('aria-label') || b.textContent.trim()));
    const tbLabel = await page.locator('#kiln-toolbar').getAttribute('aria-label');
    check(scope, 'the toolbar and every button in it have names in words', /^Text tools: /.test(tbLabel || '') && names.includes('Bold') && names.includes('Italic') && names.includes('Add a link') && names.every(n => n && n.length > 2), `${tbLabel} | ${names.join(', ')}`);
    check(scope, 'Bold says whether it is on', (await page.locator('#kiln-toolbar [data-cmd="bold"]').getAttribute('aria-pressed')) !== null);
    await key('Tab');
    const at0 = (await focused()).label;
    await key('ArrowRight');
    const at1 = await focused();
    check(scope, 'an arrow key moves along the toolbar', at1.inToolbar && (at1.label || at1.tag) !== at0, `${at0} → ${at1.label || at1.tag}`);
    await key('Home');
    await key('Shift+Tab');
    f = await focused();
    check(scope, 'Shift+Tab from the toolbar\'s first control goes back into the box', f.field && f.editing, JSON.stringify(f));
    await key('Escape');
    f = await focused();
    const after = await page.locator('h1.kiln-field').first().innerText();
    check(scope, 'Esc leaves the box, throws the typing away, and the keyboard stays on the heading', f.field && !f.editing && f.role === 'button' && after === before && !(await page.locator('#kiln-toolbar').count()), `${JSON.stringify(f)} "${after}"`);

    // ── an edit kept by Tabbing on: box → toolbar → next part ──────────────
    await key('Enter');
    await key('End');
    await page.keyboard.type(' now');
    await key('Tab');
    const stops = await page.$$eval('#kiln-toolbar button, #kiln-toolbar select, #kiln-toolbar input', bs => bs.filter(b => !b.disabled && b.getClientRects().length).length);
    for (let i = 1; i < stops; i++) await key('Tab');
    await key('Tab');
    f = await focused();
    const kept = await page.locator('h1.kiln-field').first().evaluate(el => ({ words: el.innerText, modified: el.classList.contains('kiln-modified'), editing: el.isContentEditable }));
    check(scope, 'Tab past the toolbar keeps the edit and goes on to the next part', /now$/.test(kept.words) && kept.modified && !kept.editing && !f.inToolbar && f.tag !== 'body' && !(await page.locator('#kiln-toolbar').count()), `${JSON.stringify(kept)} → ${JSON.stringify(f)}`);

    // ── a part inside a list block ──────────────────────────────────────────
    await page.evaluate(() => document.querySelector('[data-cms-repeat] .kiln-field[data-cms]:not(img)')?.focus());
    f = await focused();
    check(scope, 'a part inside a list block is reachable and named', f.field && !!f.label, JSON.stringify(f));
    await key('Enter');
    await key('End');
    await page.keyboard.type(' listed');
    await key('Shift+Tab');   // leaves the box the other way: the edit is kept
    await page.waitForTimeout(200);
    const text = await stored();
    // A site has labels and roles of its own (a product card's aria-label), and those belong in what is saved:
    // only an attribute that is not in the page's own file was put there by the editor.
    const added = await page.evaluate(async (saved) => {
      const own = await (await fetch(location.pathname.endsWith('/') ? `${location.pathname}index.html` : location.pathname)).text();
      const marks = [...saved.replace(/\\"/g, '"').matchAll(/\b(tabindex|role|aria-label|aria-multiline|data-kiln-focus)="[^"]*"/g)].map(m => m[0]);
      return [...new Set(marks.filter(a => !own.includes(a)))];
    }, text);
    check(scope, 'what would be published holds no tabindex, role or label the editor put there', /now/.test(text) && /listed/.test(text) && !/data-kiln-focus/.test(text) && added.length === 0, added.slice(0, 3).join(' '));

    // ── a picture: Space opens its toolbar, Esc closes it ───────────────────
    const pic = await tabTo(x => x.field && x.tag === 'img');
    check(scope, 'Tab reaches an editable picture, named as one', !!pic && /^Change picture: /.test(pic.label || ''), JSON.stringify(pic));
    if (pic) {
      await key(' ');
      f = await focused();
      const ptb = await page.locator('#kiln-toolbar').getAttribute('aria-label').catch(() => null);
      check(scope, 'Space opens the picture\'s toolbar, named, with the keyboard in it', f.inToolbar && /^Picture tools: /.test(ptb || ''), `${ptb} ${JSON.stringify(f)}`);
      await key('Escape');
      f = await focused();
      check(scope, 'Esc closes the picture\'s toolbar and the keyboard is on the picture again', f.tag === 'img' && f.field && !(await page.locator('#kiln-toolbar').count()), JSON.stringify(f));
    }

    // ── the Kiln button and its menu ────────────────────────────────────────
    const fab = await tabTo(x => x.id === 'kiln-fab', 600);
    check(scope, 'Tab reaches the Kiln button', !!fab, JSON.stringify(fab));
    await key('Enter');
    f = await focused();
    check(scope, 'Enter opens the menu with the keyboard on its first item', !(await page.locator('#kiln-fab-menu').isHidden()) && /kiln-fab-item/.test(await page.evaluate(() => document.activeElement.className)), JSON.stringify(f));
    await key('ArrowDown');
    const moved = await focused();
    check(scope, 'an arrow key moves to the next item', moved.id !== f.id, `${f.id} → ${moved.id}`);
    await key('Escape');
    f = await focused();
    check(scope, 'Esc closes the menu and the keyboard is back on the Kiln button', f.id === 'kiln-fab' && await page.locator('#kiln-fab-menu').isHidden(), JSON.stringify(f));
    check(scope, 'the status line is announced', (await page.locator('#kiln-status').getAttribute('role')) === 'status');

    // ── dialogs: named, holding the keyboard, giving it back ───────────────
    const dialog = async (what) => {
      const info = await page.locator('#kiln-modal .kiln-modal-card').evaluate((c) => {
        const by = c.getAttribute('aria-labelledby');
        return { role: c.getAttribute('role'), modal: c.getAttribute('aria-modal'), name: by ? document.getElementById(by)?.textContent.trim() : c.getAttribute('aria-label') };
      }).catch(() => null);
      check(scope, `${what} is a dialog named by its heading, with the keyboard in it`, !!info && info.role === 'dialog' && info.modal === 'true' && !!info.name && (await focused()).inDialog, JSON.stringify(info));
      let out = 0;
      for (let i = 0; i < 25; i++) { await page.keyboard.press('Tab'); if (!(await focused()).inDialog) out++; }
      for (let i = 0; i < 5; i++) { await page.keyboard.press('Shift+Tab'); if (!(await focused()).inDialog) out++; }
      check(scope, `Tab and Shift+Tab stay inside ${what}`, out === 0, `${out} presses left it`);
      return info;
    };
    const pub = await tabTo(x => x.id === 'kiln-publish-quick', 600);
    if (pub) {
      await key('Enter');
      await page.waitForTimeout(300);
      const info = await dialog('the publish sheet');
      await shot('keyboard-publish-sheet');
      await key('Escape');
      f = await focused();
      check(scope, 'Esc closes the publish sheet and gives the keyboard back to Publish', !(await page.locator('#kiln-modal').count()) && f.id === 'kiln-publish-quick', `${info?.name} → ${JSON.stringify(f)}`);
    } else check(scope, 'Tab reaches Publish', false);
    await page.evaluate(() => document.getElementById('kiln-fab').focus());
    await key('Enter');
    const invite = page.locator('#kiln-invite');
    check(scope, 'People & access is there to be looked at', (await invite.count()) > 0);
    if (await invite.count()) {
      await invite.focus();
      await key('Enter');
      await page.waitForTimeout(400);
      await dialog('People & access');
      await key('Escape');
      f = await focused();
      check(scope, 'Esc closes People & access and the keyboard is on the Kiln button', !(await page.locator('#kiln-modal').count()) && f.id === 'kiln-fab', JSON.stringify(f));
    }
  } finally {
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    await context.close();
  }
}

async function runGetKiln(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} get Kiln    `;
  const WANT = 'https://kilncms.com/get-started.html';
  const fresh = async () => {
    const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, reducedMotion: 'no-preference' });
    const asked = [];
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(ORIGIN) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
      return refuse(route, asked);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(600);
    return { context, page, asked, errors };
  };
  const drive = (page) => {
    const press = (locator) => (phone ? locator.tap() : locator.click());
    const heading = page.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first();
    return {
      press,
      edit: async (text) => {
        await heading.scrollIntoViewIfNeeded();
        await press(heading);
        await page.waitForTimeout(350);
        await page.keyboard.type(text);
        await press(page.locator('#kiln-toolbar .kiln-tb-save'));
        await page.waitForTimeout(400);
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      },
      publish: async () => {
        await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
        await page.waitForTimeout(450);
        await press(page.locator('#kiln-pubsheet-go'));
        await page.waitForTimeout(700);
      },
      shot: async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); },
    };
  };
  /** The pill, its link, and whether they sit clear of everything else of Kiln's. */
  const pillState = (page) => page.evaluate(() => {
    const rect = (q) => { const el = document.querySelector(q); if (!el || !el.getClientRects().length) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
    const apart = (a, o) => !a || !o || a.r <= o.l || o.r <= a.l || a.b <= o.t || o.b <= a.t;
    const within = (a, o) => !!a && !!o && a.l >= o.l - 0.5 && a.r <= o.r + 0.5 && a.t >= o.t - 0.5 && a.b <= o.b + 0.5;
    const pill = document.querySelector('#kiln-sandbox-banner'), link = document.querySelector('#kiln-sandbox-get');
    const P = rect('#kiln-sandbox-banner'), L = rect('#kiln-sandbox-get'), S = rect('#kiln-sandbox-reset');
    const lines = (el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; };
    return { shown: !!L, text: L ? link.textContent.trim() : '', href: link ? link.getAttribute('href') : '', target: link ? link.getAttribute('target') : '', rel: link ? link.getAttribute('rel') : '',
      onScreen: !!P && P.l >= 0 && P.r <= innerWidth && P.b <= innerHeight && P.t >= 0, cut: !!pill && pill.scrollWidth > pill.clientWidth + 1,
      inPill: within(L, P) && within(S, P), sideBySide: apart(L, S), oneLine: !!L && lines(link) === 1 && lines(document.querySelector('#kiln-sandbox-reset')) === 1,
      clear: apart(P, rect('#kiln-fab')) && apart(P, rect('#kiln-quick')) && apart(P, rect('#kiln-status')), pillText: pill ? pill.innerText.replace(/\s+/g, ' ').trim() : '' };
  });
  const fits = (s) => s.onScreen && !s.cut && s.inPill && s.sideBySide && s.oneLine && s.clear;
  const why = (s) => `"${s.pillText}" onScreen ${s.onScreen} cut ${s.cut} inPill ${s.inPill} sideBySide ${s.sideBySide} oneLine ${s.oneLine} clear ${s.clear}`;

  // ── "Keep exploring", the link, a reload, "Start over" ─────────────────────
  {
    const { context, page, asked, errors } = await fresh();
    const { press, edit, publish, shot } = drive(page);
    let s = await pillState(page);
    check(scope, 'before any publish the pill has no link to Kiln', !s.shown, s.pillText);
    await edit(' Hello');
    await publish();
    const card = page.locator('#kiln-guide-card');
    await card.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
    const cardLink = card.getByRole('link', { name: 'Put Kiln on my site' });
    s = await pillState(page);
    check(scope, 'while the card offers "Put Kiln on my site" the pill does not repeat it', (await cardLink.count()) === 1 && !s.shown);
    const keep = card.getByRole('button', { name: 'Keep exploring' });
    if (await keep.count()) await press(keep);
    await page.waitForTimeout(300);
    s = await pillState(page);
    check(scope, 'the moment the card goes, the pill carries the link', (await card.count()) === 0 && s.shown && s.text === 'Put Kiln on my site', s.pillText);
    check(scope, 'it goes where the card\'s button went, in a new tab', s.href === WANT && s.target === '_blank' && /noopener/.test(s.rel || ''), `${s.href} ${s.target}`);
    check(scope, 'the pill fits: on screen, nothing cut, the link and "Start over" side by side on one line each, clear of the pencil and the status line', fits(s), why(s));
    await shot('get-kiln-pill');
    await page.waitForTimeout(10500);   // "Published. Undo" has had its ten seconds
    s = await pillState(page);
    check(scope, 'it is still there when the page has settled', s.shown && fits(s), why(s));
    const link = page.locator('#kiln-sandbox-get');
    check(scope, 'the link can be pressed', ...Object.values((await link.count()) ? await hit(link) : { ok: false, why: 'no link' }));
    const tab = context.waitForEvent('page', { timeout: 3000 }).catch(() => null);
    if (await link.count()) await press(link);
    const opened = await tab;
    check(scope, 'pressing it opens the get-started page in a new tab', !!opened && asked.some(url => url.startsWith(WANT)), asked.slice(-1).join(''));
    if (opened) await opened.close().catch(() => {});
    forget(asked, WANT);
    // with an edit waiting, the pill shares the foot of the screen with Undo, Redo and Publish
    await edit(' Again');
    s = await pillState(page);
    check(scope, 'with an edit waiting it covers none of the pencil, Undo, Redo and Publish', s.shown && fits(s), why(s));
    await shot('get-kiln-pill-with-edit');
    check(scope, '"Start over" can still be pressed', ...Object.values(await hit(page.locator('#kiln-sandbox-reset'))));
    await page.reload({ waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);
    if (await page.locator('#kiln-rest-no').count()) { await press(page.locator('#kiln-rest-no')); await page.waitForTimeout(300); }
    s = await pillState(page);
    check(scope, 'on a later visit the link is there from the start', s.shown && s.href === WANT && fits(s), why(s));
    await press(page.locator('#kiln-sandbox-reset'));
    await page.waitForTimeout(400);
    // it asks first now: the demo has a publish in it, and that is what would go
    const asks = await page.locator('#kiln-modal.kiln-ask').innerText().catch(() => '');
    check(scope, '"Start over" asks first, and names what was published', /Start the demo over\?/.test(asks) && /what you published/.test(asks), asks.replace(/\s+/g, ' ').slice(0, 160));
    if (await page.locator('#kiln-ask-go').count()) await press(page.locator('#kiln-ask-go'));
    await page.waitForTimeout(300);
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);
    s = await pillState(page);
    check(scope, '"Start over" takes the link away with the rest of the demo\'s state', !s.shown, s.pillText);
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed, but the link', asked.length === 0, asked.slice(0, 3).join(', '));
    await context.close();
  }
  // ── the card closes by itself ──────────────────────────────────────────────
  {
    const { context, page, errors } = await fresh();
    const { edit, publish, shot } = drive(page);
    await edit(' Hello');
    await publish();
    const card = page.locator('#kiln-guide-card');
    await card.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
    check(scope, 'the card is up after a first publish, and the pill has no link yet', (await card.count()) === 1 && !(await pillState(page)).shown);
    await card.waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(300);
    const s = await pillState(page);
    check(scope, 'when the card closes by itself, the pill carries the link', (await card.count()) === 0 && s.shown && s.text === 'Put Kiln on my site' && s.href === WANT && fits(s), why(s));
    await shot('get-kiln-after-card-closed');
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    await context.close();
  }
}

/**
 * The same site as a signed-in invited editor, NOT in sandbox mode. The site's
 * kiln-config.js is swapped for one that names a repo and a worker, and every
 * call to that worker (sign-in state, the GitHub proxy) is answered here.
 */
async function runSignedIn(browser, size, opts = {}) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} ${opts.features ? 'granted     ' : 'signed in   '}`;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  // Two pictures of our own at the end of the page, for "From this site": the demo's front page has only drawings (.svg).
  const OURS = { '/img/oak-table.png': 'Oak table', '/img/walnut-bench.png': 'Walnut bench' };
  const source = (await (await fetch(URL_ARG)).text()).replace(/<\/main>/, () => `<section>${Object.entries(OURS).map(([src, alt], n) => `<img data-cms="pick_${n}" data-cms-attr="src" src="${src}" alt="${alt}" width="300" height="200">`).join('')}</section>\n</main>`);
  const file = new URL(URL_ARG).pathname.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html');
  const b64 = (text) => Buffer.from(text).toString('base64');
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
  await context.addInitScript(([repo, seenGuide]) => {
    try {
      localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' }));
      if (seenGuide) localStorage.setItem('kiln_guide', '1');
    } catch { /* ignore */ }
  }, [REPO, !!opts.features]);
  const puts = [];
  const blocked = [];
  const gitWrites = [];
  // the repository's files, as "From this site" reads them: the page's own pictures, and things that must not be listed
  const pictures = [...new Set([...source.matchAll(/<img\b[^>]*\ssrc="(\/[^"?#]+\.(?:jpe?g|png|webp|avif|gif))"/gi)].map(m => m[1].slice(1)))];
  const tree = [...pictures.map(path => ({ path, type: 'blob', size: 48 * 1024 })),
    { path: 'img/archive/old-banner.jpg', type: 'blob', size: 300 * 1024 },
    { path: 'assets/uploads/master-abc123.webp', type: 'blob', size: 900000 }, { path: 'docs/price-list.pdf', type: 'blob', size: 1000 },
    { path: 'favicon.png', type: 'blob', size: 500 }, { path: file, type: 'blob', size: source.length }];
  let current = source, sha = 'sha0', commitAnswer = { status: 201, body: { sha: 'upload' } };
  await context.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
    if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
      return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
    }
    if (u.origin === ORIGIN && OURS[u.pathname]) return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
    if (u.origin === ORIGIN && req.resourceType() === 'document' && u.pathname === new URL(URL_ARG).pathname) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: source });
    if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (u.origin !== WORKER) return refuse(route, blocked);
    const p = decodeURIComponent(u.pathname);
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
    }
    if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: opts.features || null, mode: null } });
    if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'] });
    if (p === `/gh/repos/${REPO}/contents/${file}`) {
      if (req.method() === 'GET') return json({ sha, content: b64(current) });
      const body = JSON.parse(req.postData());
      puts.push(body);
      current = Buffer.from(body.content, 'base64').toString();
      sha = `sha${puts.length}`;
      return json({ commit: { sha: `commit${puts.length}` }, content: {} });
    }
    if (p === `/gh/repos/${REPO}/contents`) return json([{ path: 'index.html', type: 'file' }, { path: 'assets', type: 'dir' }]);
    if (p.startsWith(`/gh/repos/${REPO}/git/`) && req.method() !== 'GET') gitWrites.push(`${req.method()} ${p}`);
    if (p === `/gh/repos/${REPO}/git/trees/main` && req.method() === 'GET') return json({ sha: 'tree', tree, truncated: false });
    if (p === `/gh/repos/${REPO}/git/ref/heads/main`) return json({ object: { sha: 'head' } });
    if (p.startsWith(`/gh/repos/${REPO}/git/refs/`)) return json({ object: { sha: 'upload' } });
    if (p.startsWith(`/gh/repos/${REPO}/git/commits/`)) return json({ tree: { sha: 'tree' } });
    if (p === `/gh/repos/${REPO}/git/blobs`) return json({ sha: 'blob' }, 201);
    if (p === `/gh/repos/${REPO}/git/trees`) return json({ sha: 'tree2' }, 201);
    if (p === `/gh/repos/${REPO}/git/commits`) return json(commitAnswer.body, commitAnswer.status);
    if (p.includes('/deployments')) return json([]);
    if (p.endsWith('/status')) return json({ total_count: 0 });
    return json({ message: 'Not Found' }, 404);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const status = page.locator('#kiln-status');
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(700);
  check(scope, 'not in sandbox mode', await page.evaluate(() => !window.KILN.sandbox));
  check(scope, 'no demo banner on a real site', (await page.locator('#kiln-sandbox-banner').count()) === 0);
  const guide = page.locator('#kiln-guide');
  if (opts.features) check(scope, 'the guide is not shown to an editor who has had it', (await guide.count()) === 0);
  else check(scope, 'an invited editor\'s first session starts the guide at the first heading', /^(Click|Tap) this and type\.$/.test((await guide.locator('span').first().textContent().catch(() => '')) || '')
    && (await page.evaluate(() => localStorage.getItem('kiln_guide'))) === '1');

  // ── the "Make things editable" grant ───────────────────────────────────────
  if (!opts.features) {
    check(scope, 'an editor without the grant is not offered "Make text/images editable"', (await page.locator('#kiln-makeblock, #kiln-addsection').count()) === 0);
  } else {
    page.on('dialog', (d) => d.accept());
    await press(page.locator('#kiln-fab'));
    await page.waitForTimeout(300);
    const make = page.locator('#kiln-makeblock');
    check(scope, 'an editor with the grant sees both tools in the menu', (await make.isVisible().catch(() => false)) && await page.locator('#kiln-addsection').isVisible().catch(() => false));
    await shot('make-editable-granted');
    await press(make);
    await page.waitForTimeout(300);
    check(scope, 'the tool starts: "Click anything to make it editable"', /Click anything to make it editable/.test((await page.locator('#kiln-pickbar').innerText().catch(() => '')) || ''));
    check(scope, 'its bar offers "Make this whole page editable" as well (the "whole page" pass presses it)', ((await page.locator('#kiln-pick-all').innerText().catch(() => '')) || '').trim() === 'Make this whole page editable');
    // something on the page that is not editable yet: plain text outside every field
    const found = await page.evaluate(() => {
      for (const el of document.querySelectorAll('main p, main li, main span, footer p, footer span, footer li')) {
        if (el.closest('[data-cms],[data-cms-repeat],[data-cms-menu],[id^="kiln-"]') || el.querySelector('[data-cms],[data-cms-repeat]')) continue;
        if (el.children.length || (el.textContent || '').trim().length < 8 || !el.getClientRects().length) continue;
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        window.__uiCheckSpot = el;
        return true;
      }
      return false;
    });
    await page.waitForTimeout(400);
    const spot = found ? await page.evaluate(() => {
      const el = window.__uiCheckSpot, r = el.getBoundingClientRect();
      const x = r.left + Math.min(r.width / 2, 40), y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      return { x, y, text: el.textContent.trim().slice(0, 40), reachable: top === el || el.contains(top) };
    }) : null;
    check(scope, 'the page has plain text that is not editable yet', !!spot);
    if (spot) {
      await page.mouse.click(spot.x, spot.y);
      await page.waitForTimeout(400);
      const mk = page.locator('#kiln-mk-go');
      check(scope, 'clicking it asks how to make it editable', (await mk.count()) === 1, spot.text);
      if (await mk.count()) await press(mk);
      await page.waitForTimeout(700);
      const exit = page.locator('#kiln-pick-exit');
      if (await exit.count()) await press(exit);
      await page.waitForTimeout(300);
      const publish = page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first();
      check(scope, 'it is staged like any other edit', (await publish.count()) === 1);
      if (await publish.count()) {
        await press(publish);
        await page.waitForTimeout(500);
        const said = ((await page.locator('#kiln-modal .kiln-modal-card').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
        check(scope, 'the publish sheet names it', /Made editable:/.test(said), said.slice(0, 100));
        await press(page.locator('#kiln-pubsheet-go'));
        await page.waitForTimeout(1800);
        const count = (html) => (html.match(/\sdata-cms="/g) || []).length;
        const sent = puts.length ? Buffer.from(puts[puts.length - 1].content, 'base64').toString() : '';
        check(scope, 'publishing sends one page commit with one more editable field', puts.length === 1 && count(sent) === count(source) + 1, `${puts.length} writes, ${count(sent) - count(source)} added`);
      }
    }
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed', blocked.length === 0, blocked.slice(0, 3).join(', '));
    await context.close();
    return;
  }

  const heading = page.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first();
  const key = await heading.getAttribute('data-cms');
  await heading.scrollIntoViewIfNeeded();
  await press(heading);
  await page.keyboard.type(' Hello');
  await press(page.locator('#kiln-toolbar .kiln-tb-save'));
  await page.waitForTimeout(300);
  const publish = page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first();
  check(scope, 'a control named "Publish…" is visible after one edit', (await publish.count()) === 1 && (await publish.textContent()).trim() === 'Publish 1 edit');
  // What is kept in the browser for this edit says which page it belongs to and what the part held
  // before, so that it can be published without the page open (saved-edits.js pageRecord).
  const kept = await page.evaluate(([mine, k]) => {
    const name = Object.keys(localStorage).find(n => n.startsWith(mine));
    try {
      const c = JSON.parse(localStorage.getItem(name));
      return { at: name.slice(mine.length), path: c.page?.path, url: c.page?.url, title: c.page?.title || '', was: c.more?.[k]?.was, html: c.edits?.[k]?.html, here: location.pathname, named: document.title.trim().slice(0, 300) };
    } catch { return null; }
  }, [`kiln_pending:${REPO}:`, key]);
  check(scope, 'the edit kept in this browser names its page and what the part held before', !!kept && !!kept.path && kept.path === kept.at && kept.url === kept.here && kept.title === kept.named
    && typeof kept.was === 'string' && typeof kept.html === 'string' && kept.was !== kept.html, JSON.stringify(kept).slice(0, 240));

  // An upload the worker will not take is turned away the moment it is picked…
  const para = page.locator('p.kiln-field:not([data-cms-plain])').first();
  let staged = false;
  check(scope, 'a paragraph is there to be looked at', (await para.count()) > 0);
  if (await para.count()) {
    const pick = async (name, mimeType, bytes) => {
      await para.scrollIntoViewIfNeeded();
      if (!(await page.locator('#kiln-toolbar [data-cmd="doc"]').count())) { await press(para); await page.waitForTimeout(300); }
      const chooser = page.waitForEvent('filechooser');
      await press(page.locator('#kiln-toolbar [data-cmd="doc"]'));
      await (await chooser).setFiles({ name, mimeType, buffer: Buffer.from(bytes) });
      await page.waitForTimeout(350);
    };
    await pick('notes.md', 'text/markdown', '# notes');
    check(scope, 'a file type editors cannot add is refused when picked, in plain words', /^That file type can’t be added here\./.test(await status.innerText()));
    await pick('logo.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>');
    check(scope, 'an SVG is refused when picked, and the reason is given', /^SVG and XML files can run scripts/.test(await status.innerText()));
    // …and one the worker refuses at publish (its bytes are not what its name says) is explained too.
    await pick('Minutes.pdf', 'application/pdf', 'not really a pdf');
    const insert = page.locator('#kiln-doc-go');
    if (await insert.count()) { await press(insert); await page.waitForTimeout(300); }
    if (await page.locator('#kiln-toolbar .kiln-tb-save').count()) await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(300);
    staged = true;
    commitAnswer = { status: 415, body: { error: 'That file is named like a PDF, but it holds something else. Check the file and try again.', code: 'file_mismatch', path: 'assets/files/minutes.pdf' } };
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(publish);
    await page.waitForTimeout(400);
    await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(900);
    const said = await status.innerText();
    check(scope, 'an upload refused at publish shows the reason and the file\'s name', said === 'That file is named like a PDF, but it holds something else. Check the file and try again. (minutes.pdf)', said.slice(0, 120));
    check(scope, 'the refused publish wrote nothing and kept the edits', puts.length === 0 && (await publish.isVisible()));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `upload-refused-${size.width}.png`) });
    commitAnswer = { status: 201, body: { sha: 'upload' } };
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await press(publish);
  await page.waitForTimeout(500);
  const go = page.locator('#kiln-pubsheet-go');
  check(scope, 'Publish opens the sheet first: nothing is sent yet', (await go.count()) === 1 && puts.length === 0, `${puts.length} writes`);
  if (await go.count()) await press(go);
  await page.waitForTimeout(1800);
  check(scope, 'Publish sent one commit for the page', puts.length === 1, `${puts.length} writes`);
  if (puts.length) {
    const message = puts[0].message;
    check(scope, 'the commit message names the file and the field', new RegExp(`^Edit ${file.replace(/[.]/g, '\\.')}: ${key}${staged ? ', [\\w-]+' : ''} \\(via Kiln\\)$`).test(message), message);
    check(scope, 'the commit carries the edit', Buffer.from(puts[0].content, 'base64').toString().includes(' Hello'));
  }
  check(scope, 'Publish goes away once there is nothing unpublished', (await page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).count()) === 0);
  {
    const card = page.locator('#kiln-guide-card');
    const text = (await card.count()) ? (await card.innerText()).replace(/\s+/g, ' ') : '';
    check(scope, 'the guide ends by saying what happened, in an editor\'s words', /^That is published Your change is saved to the site/.test(text) && !/Git|GitHub|Put Kiln on my site/.test(text), text.slice(0, 90));
    const link = card.getByRole('link', { name: 'Read the guide' });
    check(scope, 'it links to the editors\' guide', (await link.count()) === 1 && (await link.getAttribute('href')) === 'https://kilncms.com/editors');
    await shot('editor-guide-3');
  }

  // ── Undo after publishing ──────────────────────────────────────────────────
  const undoBtn = status.locator('.kiln-status-act');
  const said = async () => ((await status.innerText().catch(() => '')) || '').replace(/\n/g, ' ');
  check(scope, 'the confirmation says "Published." with an Undo button', /^Published\./.test(await said()) && (await undoBtn.count()) === 1, await said());
  if (await undoBtn.count()) {
    const before1 = puts.length;
    await press(undoBtn);
    await page.waitForTimeout(1500);
    check(scope, 'Undo sent one more commit', puts.length === before1 + 1, `${puts.length - before1} writes`);
    const undo = puts[before1] || {};
    check(scope, 'the undo commit puts the file back exactly', Buffer.from(undo.content || '', 'base64').toString() === source);
    check(scope, 'the undo commit is written against the published file, without force', undo.sha === `sha${before1}` && undo.force === undefined && /^Undo "Edit .*" \(via Kiln\)$/.test(undo.message || ''), `${undo.sha} ${undo.message}`);
    check(scope, 'Undo says what it did', /^Undone\. The site is back as it was/.test(await said()), await said());
    {
      // The first-session card was still up: it must stop saying the change is published.
      const card = page.locator('#kiln-guide-card');
      const text = (await card.count()) ? (await card.innerText()).replace(/\s+/g, ' ') : '';
      check(scope, 'after Undo the guide says the edit is back, not published, in an editor\'s words', (staged ? /^Your edits are back, not published Undo took that publish back\. Your changes are/ : /^Your edit is back, not published Undo took that publish back\. Your change is/).test(text) && !/That is published|Git|commit/i.test(text), text.slice(0, 90));
      await shot('editor-guide-3-undone');
      if (await card.count()) await press(card.getByRole('button', { name: 'Got it' }));
      await page.waitForTimeout(200);
      check(scope, '"Got it" closes the guide', (await card.count()) === 0 && (await guide.count()) === 0);
    }
    const again = page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first();
    check(scope, 'the edit is unpublished again, still on the page', (await again.count()) === 1 && (await again.textContent()).trim() === `Publish ${staged ? 2 : 1} edit${staged ? 's' : ''}`
      && (await heading.innerText()).includes('Hello'));
    // publish it again, this time with a note, and let someone else publish before Undo is pressed
    if (await again.count()) {
      await press(again);
      await page.waitForTimeout(400);
      await page.locator('#kiln-ps-note').fill('Say hello <b>properly</b>');
      await press(go);
      await page.waitForTimeout(1800);
      check(scope, 'the note becomes the commit message, as plain text', (puts[puts.length - 1] || {}).message === 'Say hello properly (via Kiln)', (puts[puts.length - 1] || {}).message);
      const before2 = puts.length;
      current += '\n<!-- published by someone else -->';
      sha = 'someone-else';
      if (await undoBtn.count()) await press(undoBtn);
      await page.waitForTimeout(1200);
      const dialog = page.locator('#kiln-modal .kiln-modal-card');
      const text = (await dialog.count()) ? (await dialog.innerText()).replace(/\s+/g, ' ') : '';
      check(scope, 'Undo after someone else published writes nothing', puts.length === before2, `${puts.length - before2} writes`);
      check(scope, 'and explains, offering History', /Someone else has published since/.test(text) && /Nothing was changed/.test(text), text.slice(0, 120));
      await shot('undo-blocked');
      if (await dialog.count()) await press(dialog.getByRole('button', { name: 'Close' }).last());
    }
  }

  // ── "From this site": choose a picture that is already there ───────────────
  const picture = page.locator('img.kiln-field[data-cms="pick_0"]');
  check(scope, 'the page has pictures to choose from', (await picture.count()) === 1 && pictures.length > 1, `${pictures.length} pictures`);
  if ((await picture.count()) && pictures.length > 1) {
    await picture.scrollIntoViewIfNeeded();
    await press(picture);
    await page.waitForTimeout(350);
    await press(page.locator('#kiln-toolbar [data-act="replace"]'));
    await page.waitForTimeout(300);
    const picker = page.locator('#kiln-modal.kiln-imgpick .kiln-modal-card');
    check(scope, '"Replace image…" offers Upload and From this site', (await picker.getByRole('tab').allTextContents()).join(' | ') === 'Upload | From this site');
    await press(picker.getByRole('tab', { name: 'From this site' }));
    await page.waitForTimeout(700);
    const tiles = picker.locator('.kiln-pick-tile');
    const names = await tiles.locator('.kiln-pick-name').allTextContents();
    check(scope, 'it lists the site\'s pictures and nothing else', (await tiles.count()) === Math.min(24, pictures.length + 1)
      && !names.some(n => /^master-|\.pdf$|^favicon/.test(n)), `${await tiles.count()} of ${pictures.length + 1}`);
    check(scope, 'the pictures on this page come first, under their own label', (await picker.locator('#kiln-pick-grid > *').first().textContent()) === 'On this page'
      && pictures.includes((await picture.getAttribute('src') || '').slice(1)) && names[0] === pictures[0].split('/').pop(), names[0]);
    check(scope, 'each picture has a name and a size', /\.\w+$/.test(names[0] || '') && /48 KB$/.test((await tiles.first().locator('.kiln-pick-meta').textContent()) || ''));
    const c = await box(picker);
    check(scope, 'the chooser fits on screen', c.left >= 0 && c.top >= 0 && c.right <= size.width + 0.5 && c.bottom <= size.height + 0.5);
    await shot('from-this-site');
    // search, then choose a picture other than the one in place
    const now = await picture.getAttribute('src');
    const want = pictures.map(pth => '/' + pth).find(u => u !== now);
    const wantName = want.split('/').pop();
    await picker.locator('#kiln-pick-search').fill(wantName.replace(/\.\w+$/, ''));
    await page.waitForTimeout(250);
    check(scope, 'search narrows the list by name', (await tiles.count()) >= 1 && (await tiles.locator('.kiln-pick-name').allTextContents()).every(n => n.includes(wantName.replace(/\.\w+$/, ''))), `${await tiles.count()} left`);
    const writesBefore = gitWrites.length, putsBefore = puts.length;
    await press(picker.locator('.kiln-pick-tile', { hasText: wantName }).first());
    await page.waitForTimeout(400);
    check(scope, 'choosing a picture puts it on the page and closes the chooser', (await picture.getAttribute('src')) === want && (await picker.count()) === 0, await picture.getAttribute('src'));
    // A picture chosen from the site is described next, as an uploaded one is (describe-picture.js).
    await page.locator('#kiln-describe').waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
    check(scope, 'and its description is asked for, with the old one\'s words to start from', (await page.locator('#kiln-describe').count()) === 1);
    if (await page.locator('#kiln-describe').count()) { await press(page.locator('#kiln-describe-go')); await page.waitForTimeout(300); }
    if (await page.locator('#kiln-toolbar [data-act="done"]').count()) await press(page.locator('#kiln-toolbar [data-act="done"]'));
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(300);
    await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.waitForTimeout(500);
    const pics = page.locator('.kiln-ps-pics img');
    check(scope, 'the publish sheet shows the old and the new picture', (await pics.count()) === 2 && (await pics.nth(1).getAttribute('src') || '').endsWith(want), `${await pics.count()} thumbnails`);
    await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1800);
    const sent = puts.slice(putsBefore);
    check(scope, 'publishing the chosen picture is one page commit', sent.length === 1 && Buffer.from(sent[0].content, 'base64').toString().includes(`src="${want}"`), `${sent.length} writes`);
    check(scope, 'and no new file is committed', gitWrites.length === writesBefore, gitWrites.slice(writesBefore).join(', '));
  }

  // ── a picture uploaded but not yet published survives a closed tab ─────────
  if (!phone && await picture.count()) {
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: 96, height: 64 } });
    await picture.scrollIntoViewIfNeeded();
    await press(picture);
    await page.waitForTimeout(350);
    const chooser = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
    await press(page.locator('#kiln-toolbar [data-act="replace"]'));
    await page.waitForTimeout(300);
    await press(page.locator('#kiln-pick-upload'));
    const fc = await chooser;
    if (fc) await fc.setFiles({ name: 'New sign.png', mimeType: 'image/png', buffer: png });
    await page.waitForTimeout(1800);
    const staged = (await picture.getAttribute('data-kiln-src')) || '';
    check(scope, 'an uploaded picture waits for Publish', /^\/assets\/uploads\/img-/.test(staged), staged);
    if (await page.locator('#kiln-describe').count()) { await press(page.locator('#kiln-describe-go')); await page.waitForTimeout(300); }
    if (await page.locator('#kiln-toolbar [data-act="done"]').count()) await press(page.locator('#kiln-toolbar [data-act="done"]'));
    await page.waitForTimeout(600);
    await page.reload({ waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);
    const offer = page.locator('#kiln-rest-yes');
    check(scope, 'after the tab is closed and reopened, the edits are offered back', (await offer.count()) === 1);
    if (await offer.count()) {
      await press(offer);
      await page.waitForTimeout(800);
      const back = picture;
      check(scope, 'the picture comes back with them, shown from the kept file', (await back.getAttribute('data-kiln-src')) === staged && ((await back.getAttribute('src')) || '').startsWith('blob:'),
        `${await back.getAttribute('data-kiln-src')} ${((await back.getAttribute('src')) || '').slice(0, 24)}`);
      check(scope, 'the picture is drawn, not broken', await back.evaluate((img) => img.complete && img.naturalWidth > 0));
      const writes0 = gitWrites.length, puts0 = puts.length;
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.waitForTimeout(300);
      await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
      await page.waitForTimeout(500);
      await press(page.locator('#kiln-pubsheet-go'));
      await page.waitForTimeout(2200);
      const last = puts.length > puts0 ? Buffer.from(puts[puts.length - 1].content, 'base64').toString() : '';
      check(scope, 'publishing commits the picture\'s file, then the page that uses it', gitWrites.slice(writes0).some(w => /git\/blobs$/.test(w)) && puts.length === puts0 + 1 && last.includes(staged),
        `${gitWrites.length - writes0} file writes, ${puts.length - puts0} page writes`);
    }
  }
  check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
  check(scope, 'nothing outside the local server was needed', blocked.length === 0, blocked.slice(0, 3).join(', '));
  await context.close();
}

/**
 * A signed-in invited editor whose sign-in the worker ends (it answers 401 to
 * a session it no longer has). The worker, its sign-in included, is played
 * here: "signing in" hands the page a fresh session and sends it back.
 */
async function runSignInEnded(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} sign-in ended`;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  const source = await (await fetch(URL_ARG)).text();
  const file = new URL(URL_ARG).pathname.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html');
  const hasEntry = (await fetch(`${ORIGIN}/kiln`).catch(() => ({ ok: false }))).ok;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
  await context.addInitScript(([repo]) => {
    try {
      if (sessionStorage.getItem('ui_check_seeded')) return;   // once per tab: a sign-in that is dropped stays dropped
      sessionStorage.setItem('ui_check_seeded', '1');
      localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' }));
      localStorage.setItem('kiln_guide', '1');
    } catch { /* ignore */ }
  }, [REPO]);
  const worker = { known: new Set(), answer: 200, puts: [], signIns: [], current: source, sha: 'sha0' };
  const blocked = [];
  await context.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
    if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
      return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
    }
    if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (u.origin !== WORKER) return refuse(route, blocked);
    const p = decodeURIComponent(u.pathname);
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
    }
    if (p === '/google/login') {
      const fresh = 'b'.repeat(64);
      worker.signIns.push(u.searchParams.get('return_to'));
      worker.known.add(fresh);
      return route.fulfill({ status: 302, headers: { Location: `${ORIGIN}${u.searchParams.get('return_to') || '/'}#${new URLSearchParams({ 'kiln-esession': fresh, 'kiln-name': 'Sam', 'kiln-repo': REPO })}` } });
    }
    if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'] });
    const signedIn = worker.known.has(req.headers()['x-kiln-session'] || '');
    if (p === '/presence') return signedIn ? json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: null, mode: null } }) : json({ error: 'forbidden' }, 403);
    if (!p.startsWith('/gh/')) return json({ error: 'unauthorized' }, 401);
    if (!signedIn) return json({ error: 'session expired' }, 401);
    if (worker.answer === 500) return json({ error: 'internal error' }, 500);
    if (p === `/gh/repos/${REPO}/contents/${file}`) {
      if (req.method() === 'GET') return json({ sha: worker.sha, content: Buffer.from(worker.current).toString('base64') });
      if (worker.answer === 403) return json({ error: 'outside your editing scope', path: file }, 403);
      const body = JSON.parse(req.postData());
      worker.puts.push(body);
      worker.current = Buffer.from(body.content, 'base64').toString();
      worker.sha = `sha${worker.puts.length}`;
      return json({ commit: { sha: `commit${worker.puts.length}` }, content: {} });
    }
    if (p.includes('/deployments')) return json([]);
    if (p.endsWith('/status')) return json({ total_count: 0 });
    return json({ message: 'Not Found' }, 404);
  });
  const page = await context.newPage();
  const errors = [], leaving = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => { leaving.push(d.type()); d.accept(); });
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const stored = () => page.evaluate(() => !!localStorage.getItem('kiln_editor'));
  const words = async (locator) => ((await locator.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const notice = page.locator('#kiln-notice');
  const dialog = page.locator('#kiln-modal .kiln-modal-card');
  const status = page.locator('#kiln-status');
  const pencil = page.locator('#kiln-fab');
  const started = async () => { await pencil.waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(700); };

  // ── page load: the worker does not know the stored sign-in ─────────────────
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await notice.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  check(scope, 'page load: the page says the sign-in has ended and how to get back in', (await words(notice.locator('p').first())) === 'Your sign-in to edit this site has ended, so please sign in again.', await words(notice));
  check(scope, 'page load: the sign-in is dropped and the editor draws nothing', !(await stored()) && (await pencil.count()) === 0 && (await page.locator('style[data-kiln]').count()) === 0);
  if (await notice.count()) {
    const n = await box(notice);
    check(scope, 'page load: the sentence is on screen, in the lower half, clear of the top of the page', n.left >= 0 && n.right <= size.width + 0.5 && n.bottom <= size.height + 0.5 && n.top > size.height / 2, `${Math.round(n.left)},${Math.round(n.top)} to ${Math.round(n.right)},${Math.round(n.bottom)}`);
    const s = await sideways(page);
    check(scope, 'page load: the page does not scroll sideways', s.sw === s.cw, `scrollWidth ${s.sw}, clientWidth ${s.cw}`);
    check(scope, 'page load: "Sign in again" can be pressed', ...Object.values(await hit(notice.getByRole('button', { name: 'Sign in again' }))));
    await shot('sign-in-ended-load');
    const dismiss = notice.getByRole('button', { name: 'Dismiss' });
    check(scope, 'page load: the sentence can be put away', ...Object.values(await hit(dismiss)));
    await press(dismiss);
    check(scope, 'page load: once put away, nothing of Kiln is left on the page', (await notice.count()) === 0);
  }
  if (hasEntry) {
    const hops = [];
    const hop = (f) => { if (f === page.mainFrame()) hops.push(new URL(f.url()).pathname); };
    page.on('framenavigated', hop);
    for (let i = 0; i < 2; i++) { await page.goto(`${ORIGIN}/kiln`, { waitUntil: 'load' }); await page.waitForTimeout(500); }
    check(scope, '/kiln shows the sign-in and sends nobody round', hops.every(h => /^\/kiln/.test(h)) && (await page.locator('#kiln-entry').count()) === 1, hops.join(' -> '));
    page.off('framenavigated', hop);
  }

  // ── signed in; the worker ends the sign-in while an edit is unpublished ────
  worker.known.add('a'.repeat(64));
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await page.evaluate((repo) => localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' })), REPO);
  await page.reload({ waitUntil: 'load' });
  await started();
  const heading = page.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first();
  const publishNow = async () => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.waitForTimeout(500);
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1800);
  };
  await heading.scrollIntoViewIfNeeded();
  await press(heading);
  await page.keyboard.type(' Kept words');
  await press(page.locator('#kiln-toolbar .kiln-tb-save'));
  await page.waitForTimeout(300);

  // trouble first: a 500 drops neither the sign-in nor the edit
  worker.answer = 500;
  await publishNow();
  check(scope, 'a 500 at Publish: the status line says nothing was lost and to try again', (await words(status)) === 'Not published: the site had a problem just now. Your edit is still here, so please try again in a moment.', await words(status));
  check(scope, 'a 500 at Publish: still signed in, the edit still on the page, nothing written', (await stored()) && (await words(heading)).includes('Kept words') && worker.puts.length === 0 && (await dialog.count()) === 0);
  // a 403: the edit stays and the text can be copied; signing in again is not offered
  worker.answer = 403;
  await publishNow();
  check(scope, 'a 403 at Publish: a dialog says the sign-in does not allow it, without the service’s own words, and the edit is still there',
    /^✕ This was not published Your sign-in does not allow this change, so nothing was published\. Your edit is still on this page: copy your text to keep it, and ask the site’s owner\./.test(await words(dialog)) && !/The answer was|editing scope/.test(await words(dialog)), (await words(dialog)).slice(0, 140));
  check(scope, 'a 403 at Publish: "Copy my text" is offered and "Sign in again" is not', (await dialog.locator('#kiln-stop-copy').count()) === 1 && (await dialog.locator('#kiln-stop-go').count()) === 0 && (await stored()));
  await shot('publish-not-allowed');
  if (await dialog.count()) await press(dialog.locator('[data-close]').last());
  worker.answer = 200;

  // the sign-in ends
  worker.known.clear();
  await publishNow();
  check(scope, 'sign-in ended at Publish: a dialog says nothing was published and that the edit is saved',
    (await words(dialog)) === '✕ Your sign-in has ended Nothing was published. Your edit is saved in this browser and will be back on this page when you have signed in again. Not now Sign in again', await words(dialog));
  if (await dialog.count()) {
    const c = await box(dialog);
    check(scope, 'sign-in ended at Publish: the dialog fits on screen', c.left >= 0 && c.top >= 0 && c.right <= size.width + 0.5 && c.bottom <= size.height + 0.5);
  }
  check(scope, 'sign-in ended at Publish: nothing was written and the words are still on the page', worker.puts.length === 0 && (await words(heading)).includes('Kept words'));
  await shot('sign-in-ended-publish');
  if (await dialog.count()) await press(dialog.locator('[data-close]').last());
  await page.waitForTimeout(300);
  check(scope, 'sign-in ended at Publish: the dialog can be put away, and the status line keeps a way back to it', (await dialog.count()) === 0
    && (await words(status)) === 'Not published: your sign-in has ended. Sign in again' && (await page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).count()) === 1);
  if (await status.locator('.kiln-status-act').count()) await press(status.locator('.kiln-status-act'));
  await page.waitForTimeout(300);
  if (await page.locator('#kiln-stop-go').count()) await press(page.locator('#kiln-stop-go'));
  if (hasEntry) {   // the site's own card, where each person has their way in
    const google = page.locator('#kiln-entry button', { hasText: 'Continue with Google' });
    await google.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(scope, 'signing in again goes to the sign-in card of the site, which offers a link by email too', new URL(page.url()).pathname.startsWith('/kiln') && (await page.locator('#kiln-entry button', { hasText: 'by email' }).count()) === 1, page.url());
    if (await google.count()) await press(google);
  }
  await page.waitForURL((u) => !u.hash.includes('kiln-esession'), { timeout: 15000 }).catch(() => {});
  await started();
  check(scope, 'signing in again comes back to the same page, without the browser asking about leaving', worker.signIns.length === 1 && worker.signIns[0] === new URL(URL_ARG).pathname && leaving.length === 0, `${worker.signIns.join(', ')}; ${leaving.length} prompts`);
  check(scope, 'the edit is back on the page without a question', (await page.locator('#kiln-rest-yes').count()) === 0 && (await words(heading)).includes('Kept words')
    && (await words(status)) === 'You are signed in again, and your edit is back on this page. Publish when ready.', await words(status));
  await shot('signed-in-again');
  await publishNow();
  check(scope, 'Publish then sends the same edit', worker.puts.length === 1 && Buffer.from(worker.puts[0]?.content || '', 'base64').toString().includes('Kept words'), `${worker.puts.length} writes`);
  check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
  check(scope, 'nothing outside the local server was needed', blocked.length === 0, blocked.slice(0, 3).join(', '));
  await context.close();
}

/**
 * The worker ends an invited editor's sign-in, and they find out somewhere
 * other than at Publish: opening History, going back to a version, naming one,
 * saving a draft, scheduling, cancelling a schedule, posting a comment or a
 * reply, sending a suggestion, listing the site's pictures, asking the AI,
 * page settings, the site menu, a new page, find and replace, undoing a
 * publish, or doing nothing at all (the editor asks who else is here).
 * Each must show the dialog Publish shows, lose nothing that was typed, and
 * bring back what the saved copy holds after signing in again. A sign-in that
 * ran out by the browser's own clock must be said once on the next page.
 */
async function runSignInEverywhere(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} ended elsewhere`;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  const OLD = 'a'.repeat(64), FRESH = 'b'.repeat(64);
  const source = await (await fetch(URL_ARG)).text();
  const file = new URL(URL_ARG).pathname.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html');
  // the page as an earlier publish left it: the first heading read differently
  const firstHeading = /<(h[1-3])\b[^>]*\sdata-cms="[^"]+"[^>]*>([\s\S]*?)<\/\1>/.exec(source);
  const older = firstHeading ? source.replace(firstHeading[0], firstHeading[0].replace(firstHeading[2], 'An older headline')) : source;
  const pictures = [...new Set([...source.matchAll(/<img\b[^>]*\ssrc="(\/[^"?#]+\.(?:jpe?g|png|webp|avif|gif))"/gi)].map(m => m[1].slice(1)))];
  const tree = [...pictures.map(path => ({ path, type: 'blob', size: 48 * 1024 })), { path: file, type: 'blob', size: source.length }];
  const TOOLS = ['pagesettings', 'history', 'draft', 'schedule', 'comments', 'ai', 'newpost', 'menu', 'findreplace', 'theme'];
  const day = 24 * 3600 * 1000;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN }).catch(() => {});
  await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
  const worker = {};
  const reset = () => Object.assign(worker, {
    known: new Set([OLD]), mode: null, fail: null, grantSchedule: true, signIns: [], puts: [], current: source, sha: 'sha0', draftBranch: false,
    schedules: [{ id: '1'.repeat(32), at: Date.now() + 3 * day, desc: `${file} (opening hours)`, path: file, by: 'Sam' }], scheduled: [], cancelled: [],
    threads: [{ id: 't1', status: 'open', created: Date.now() - day, anchor: null, messages: [{ by: 'Ana', ts: Date.now() - day, text: 'Is the price still right?' }] }], posted: [],
    suggested: [], tags: [], asked: 0,
  });
  reset();
  const blocked = [];
  await context.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
    if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
      return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
    }
    if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (u.origin !== WORKER) return refuse(route, blocked);
    const p = decodeURIComponent(u.pathname);
    const method = req.method();
    if (method === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS' } });
    }
    if (p === '/google/login') {
      worker.signIns.push(u.searchParams.get('return_to'));
      worker.known.add(FRESH);
      return route.fulfill({ status: 302, headers: { Location: `${ORIGIN}${u.searchParams.get('return_to') || '/'}#${new URLSearchParams({ 'kiln-esession': FRESH, 'kiln-name': 'Sam', 'kiln-repo': REPO })}` } });
    }
    if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'] });
    const signedIn = worker.known.has(req.headers()['x-kiln-session'] || '');
    const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } };
    // what the worker answers to someone it does not know, route by route (worker/index.js)
    const unknown403 = () => json({ error: 'forbidden' }, 403);
    const unknown401 = () => json({ error: 'unauthorized' }, 401);
    if (worker.fail && worker.fail.test(`${method} ${p}`)) return json({ error: 'internal error' }, 500);
    if (p === '/presence') return signedIn ? json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: TOOLS, mode: worker.mode } }) : unknown403();
    if (p === '/schedules') return signedIn ? json({ schedules: worker.schedules }) : unknown403();
    if (p === '/schedule') {
      if (!signedIn) return unknown403();
      if (!worker.grantSchedule) return json({ error: 'your access does not include scheduling', code: 'grant_required', grant: 'schedule' }, 403);
      const b = body();
      worker.scheduled.push(b);
      worker.schedules.push({ id: '2'.repeat(32), at: Date.parse(b.at), desc: b.desc, path: b.path, by: 'Sam' });
      return json({ ok: true, id: '2'.repeat(32), at: Date.parse(b.at) });
    }
    if (p === '/schedule/cancel') {
      if (!signedIn) return unknown403();
      worker.cancelled.push(body().id);
      worker.schedules = worker.schedules.filter(x => x.id !== body().id);
      return json({ ok: true });
    }
    if (p === '/comments/counts') return signedIn ? json({ total: worker.threads.length, counts: { [file]: worker.threads.filter(t => t.status === 'open').length } }) : unknown401();
    if (p === '/comments' && method === 'GET') return signedIn ? json({ threads: worker.threads }) : unknown401();
    if (p === '/comments') {
      if (!signedIn) return unknown401();
      const b = body();
      worker.posted.push(b);
      let thread = worker.threads.find(t => t.id === b.thread);
      if (thread) thread.messages.push({ by: 'Sam', ts: Date.now(), text: b.text });
      else { thread = { id: `t${worker.threads.length + 1}`, status: 'open', created: Date.now(), anchor: b.anchor || null, messages: [{ by: 'Sam', ts: Date.now(), text: b.text }] }; worker.threads.unshift(thread); }
      return json({ thread });
    }
    if (p === '/suggestions' && method === 'GET') return signedIn ? json({ suggestions: [], counts: { open: 0 } }) : unknown401();
    if (p === '/suggestions') {
      if (!signedIn) return unknown401();
      worker.suggested.push(body());
      return json({ suggestion: { id: 's1', status: 'open' } });
    }
    if (p === '/ai/assist') { worker.asked++; return signedIn ? json({ text: 'A brighter headline' }) : unknown401(); }
    if (!p.startsWith('/gh/')) return json({ error: 'not found' }, 404);
    if (!signedIn) return json({ error: 'session expired' }, 401);
    const gh = p.slice(`/gh/repos/${REPO}`.length);
    if (gh === `/contents/${file}`) {
      if (method === 'GET') {
        const ref = u.searchParams.get('ref');
        if (ref === 'kiln-drafts') return json({ message: 'Not Found' }, 404);
        return json({ sha: ref === 'c1' ? 'old' : worker.sha, content: Buffer.from(ref === 'c1' ? older : worker.current).toString('base64') });
      }
      const b = body();
      worker.puts.push(b);
      if (b.branch === 'main') { worker.current = Buffer.from(b.content, 'base64').toString(); worker.sha = `sha${worker.puts.length}`; }
      return json({ commit: { sha: `commit${worker.puts.length}` }, content: {} });
    }
    if (gh === '/contents') return json([{ path: 'index.html', type: 'file' }, { path: 'assets', type: 'dir' }]);
    if (gh === '/commits') {
      const commit = (sha, parent, daysAgo) => ({ sha, parents: [{ sha: parent }], commit: { message: `Edit ${file}: hero_headline (via Kiln)`, author: { name: 'Sam', date: new Date(Date.now() - daysAgo * day).toISOString() } } });
      return json([commit('c2', 'c1', 1), commit('c1', 'c0', 9)]);
    }
    if (gh === '/git/matching-refs/tags/kiln/') return json(worker.tags);
    if (gh === '/git/refs' && method === 'POST') {
      const b = body();
      if (b.ref.startsWith('refs/tags/')) worker.tags.push({ ref: b.ref, object: { sha: b.sha } }); else worker.draftBranch = true;
      return json({ ref: b.ref, object: { sha: b.sha } }, 201);
    }
    if (gh === '/git/ref/heads/main') return json({ object: { sha: 'head' } });
    if (gh === '/git/ref/heads/kiln-drafts') return worker.draftBranch ? json({ object: { sha: 'head' } }) : json({ message: 'Not Found' }, 404);
    if (gh === '/git/trees/main' && method === 'GET') return json({ sha: 'tree', tree, truncated: false });
    if (gh.includes('/deployments')) return json([]);
    if (gh.endsWith('/status')) return json({ total_count: 0 });
    return json({ message: 'Not Found' }, 404);
  });
  const page = await context.newPage();
  const errors = [], leaving = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => { leaving.push(d.type()); d.accept(); });
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const words = async (locator) => ((await locator.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const dialog = page.locator('#kiln-modal .kiln-modal-card');             // whatever panel or dialog is on top
  const told = page.locator('#kiln-modal[data-over] .kiln-modal-card');    // the dialog about the sign-in, over a panel or on its own
  const status = page.locator('#kiln-status');
  const pencil = page.locator('#kiln-fab');
  const heading = page.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first();
  const started = async () => { await pencil.waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(700); };
  /**
   * The editor on the page has finished with the sign-in it found: it started, or it said why not and
   * dropped it. Only then is the browser's storage ours to set (it would otherwise remove what we put there).
   */
  const settled = () => page.locator('#kiln-fab, #kiln-notice').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  /** A fresh page, signed in, with nothing left over from the case before. */
  const fresh = async (opts = {}) => {
    reset();
    Object.assign(worker, opts);
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await settled();
    await page.evaluate(([repo, session]) => {
      for (const k of Object.keys(localStorage)) if (/^kiln_(pending|publishing)/.test(k)) localStorage.removeItem(k);
      sessionStorage.clear();
      localStorage.setItem('kiln_editor', JSON.stringify({ session, name: 'Sam', repo, role: 'editor' }));
    }, [REPO, OLD]);
    await page.reload({ waitUntil: 'load' });
    await started();
    leaving.length = 0;   // "leave this page?" prompts from here on belong to this case
  };
  const end = () => worker.known.clear();
  /** A menu entry, pressed the way the menu presses it (the menu itself is checked elsewhere). */
  const menu = async (id) => { await page.evaluate((i) => document.getElementById(i).click(), id); await page.waitForTimeout(500); };
  const edit = async () => {
    await heading.scrollIntoViewIfNeeded();
    await press(heading);
    await page.keyboard.type(' Kept words');
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(300);
  };
  const ENDED = '✕ Your sign-in has ended ';
  const BACK = 'when you have signed in again';
  /** The dialog says `text` (after its title), fits on screen, and offers the way back in. */
  const ended = async (name, text, buttons = 'Not now Sign in again') => {
    await told.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    const said = (await told.count()) ? await words(told) : `no dialog; on screen: ${await words(dialog)} ${await words(status)}`;
    check(scope, `${name}: the dialog says the sign-in has ended, and what is kept`, said === `${ENDED}${text} ${buttons}`, said.slice(0, 260));
    if (await told.count()) {
      const c = await box(told);
      check(scope, `${name}: the dialog fits on screen`, c.left >= 0 && c.top >= 0 && c.right <= size.width + 0.5 && c.bottom <= size.height + 0.5);
    }
  };
  const notNow = async () => { if (await told.count()) await press(told.locator('[data-close]').last()); await page.waitForTimeout(300); };
  const signInAgain = async () => {
    if (await page.locator('#kiln-stop-go').count()) await press(page.locator('#kiln-stop-go'));
    const google = page.locator('#kiln-entry button', { hasText: 'Continue with Google' });
    if (await google.waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false)) await press(google);   // the site's sign-in card, when it has one
    await page.waitForURL((u) => u.origin === ORIGIN && !u.hash.includes('kiln-esession'), { timeout: 15000 }).catch(() => {});
    await started();
  };
  /** One case: whatever goes wrong inside it is that case's failure, and the next one starts afresh. */
  const scene = async (name, fn) => {
    try { await fn(name); } catch (err) { check(scope, `${name}: ran to the end`, false, String(err.message || err).split('\n')[0].slice(0, 200)); }
  };

  // ── History: the list, an earlier version, a name for one ──────────────────
  await scene('History', async (name) => {
    await fresh();
    end();
    await menu('kiln-history');
    await ended(name, 'Please sign in again to carry on.');
    await shot('ended-history');
    await notNow();
    check(scope, `${name}: put away, the panel is still there and says why it is empty`, (await words(dialog)).includes('Page history') && (await words(page.locator('#kiln-hist-status'))) === 'Your sign-in has ended.', (await words(dialog)).slice(-120));
  });
  await scene('History, going back to a version', async (name) => {
    await fresh();
    await edit();
    await menu('kiln-history');
    await page.locator('#kiln-hist [data-act="restore"]').first().waitFor({ state: 'visible', timeout: 5000 });
    end();
    await press(page.locator('#kiln-hist [data-act="restore"]').first());
    await ended(name, `Your edit is saved in this browser and will be back on this page ${BACK}.`);
    await shot('ended-history-restore');
    await notNow();
    check(scope, `${name}: put away, History is as it was, with its list`, (await page.locator('#kiln-modal #kiln-hist .kiln-hist-row').count()) === 2 && (await words(page.locator('#kiln-hist-status'))) === 'Your sign-in has ended.');
  });
  await scene('History, naming a version', async (name) => {
    await fresh();
    await menu('kiln-history');
    await page.locator('#kiln-hist [data-act="name"]').first().waitFor({ state: 'visible', timeout: 5000 });
    await press(page.locator('#kiln-hist [data-act="name"]').first());
    await page.locator('.kiln-nv-input').fill('Summer menu');
    end();
    await press(page.locator('.kiln-nv-form [data-nv="save"]'));
    await ended(name, `Nothing was saved. The name you typed is saved in this browser and will be back on this page ${BACK}.`);
    await shot('ended-history-name');
    await notNow();
    check(scope, `${name}: put away, the name is still in its box`, (await page.locator('#kiln-modal .kiln-nv-input').inputValue().catch(() => '')) === 'Summer menu');
    await press(page.locator('.kiln-nv-form [data-nv="save"]'));   // pressed again, it says the same, and this time they go
    await told.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await signInAgain();
    await page.locator('#kiln-modal .kiln-nv-input').waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
    check(scope, `${name}: after signing in again History is open with the name in its box`, (await page.locator('#kiln-modal .kiln-nv-input').inputValue().catch(() => '')) === 'Summer menu'
      && (await words(status)) === 'You are signed in again, and the name you typed is back on this page.', await words(status));
    if (await page.locator('.kiln-nv-form [data-nv="save"]').count()) await press(page.locator('.kiln-nv-form [data-nv="save"]'));
    await page.waitForTimeout(600);
    check(scope, `${name}: saving it then names that version`, worker.tags.length === 1 && /^refs\/tags\/kiln\/\d+-summer-menu$/.test(worker.tags[0]?.ref || '') && worker.tags[0]?.object.sha === 'c2', JSON.stringify(worker.tags));
  });

  // ── Save as draft ──────────────────────────────────────────────────────────
  await scene('Save as draft', async (name) => {
    await fresh();
    await edit();
    end();
    await menu('kiln-draft');
    await ended(name, `Nothing was saved. Your edit is saved in this browser and will be back on this page ${BACK}.`);
    await shot('ended-draft');
    await notNow();
    check(scope, `${name}: the words are still on the page, still unpublished, and the status line keeps a way back`, (await words(heading)).includes('Kept words')
      && (await words(status)) === 'Not saved: your sign-in has ended. Sign in again' && worker.puts.length === 0, await words(status));
  });

  // ── Schedule: the time, an ended sign-in told apart from "not allowed", cancel ─
  await scene('Schedule', async (name) => {
    await fresh();
    await edit();
    await menu('kiln-schedule');
    await page.locator('#kiln-sc-list .kiln-inv-row').first().waitFor({ state: 'visible', timeout: 5000 });
    const at = inDays(40, '09:30');
    await page.locator('#kiln-sc-at').fill(at);
    // trouble first: nothing is lost and nothing is asked about the sign-in
    worker.fail = /^POST \/schedule$/;
    await press(page.locator('#kiln-sc-go'));
    await page.waitForTimeout(600);
    check(scope, `${name}: a 500 says nothing was lost and to try again, in the panel`, (await words(page.locator('#kiln-sc-status'))) === 'Not scheduled: the site had a problem just now. Your edit is still here, so please try again in a moment.', await words(page.locator('#kiln-sc-status')));
    worker.fail = null;
    // signed in, but scheduling is not part of this person's access
    worker.grantSchedule = false;
    await press(page.locator('#kiln-sc-go'));
    await told.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check(scope, `${name}: a 403 with the sign-in still good says it is not allowed, with the reason, and does not offer to sign in`,
      /^✕ This was not scheduled Your sign-in does not allow this change, so nothing was scheduled\. Your edit is still on this page: copy your text to keep it, and ask the site’s owner\. The answer was: your access does not include scheduling/.test(await words(told))
      && (await told.locator('#kiln-stop-go').count()) === 0, (await words(dialog)).slice(0, 200));
    await shot('schedule-not-allowed');
    await notNow();
    worker.grantSchedule = true;
    // the worker answers 403 here to a sign-in it no longer knows: the editor finds out which it is
    end();
    await press(page.locator('#kiln-sc-go'));
    await ended(name, `Nothing was scheduled. Your edit is saved in this browser and will be back on this page ${BACK}, and so will the time you chose.`);
    await shot('ended-schedule');
    await notNow();
    check(scope, `${name}: put away, the panel is still there with the time`, (await page.locator('#kiln-modal #kiln-sc-at').inputValue().catch(() => '')) === at
      && (await words(page.locator('#kiln-sc-status'))) === 'Not scheduled: your sign-in has ended.', await words(page.locator('#kiln-sc-status')));
    await shot('ended-schedule-put-away');
    await press(page.locator('#kiln-sc-go'));   // pressed again, it says the same, and this time they go
    await told.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await signInAgain();
    await page.locator('#kiln-modal #kiln-sc-at').waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
    check(scope, `${name}: after signing in again the edit is back and the panel is open with the time`, (await words(heading)).includes('Kept words')
      && (await page.locator('#kiln-modal #kiln-sc-at').inputValue().catch(() => '')) === at && leaving.length === 0
      && (await words(status)) === 'You are signed in again, and your edit is back on this page, with the time you chose. Publish when ready.', await words(status));
    await shot('ended-schedule-back');
    if (await page.locator('#kiln-sc-go').count()) await press(page.locator('#kiln-sc-go'));
    await page.waitForTimeout(700);
    check(scope, `${name}: Schedule then sends that edit for that time`, worker.scheduled.length === 1 && worker.scheduled[0].at === new Date(at).toISOString()
      && JSON.stringify(worker.scheduled[0].edits || '').includes('Kept words'), `${worker.scheduled.length} scheduled`);
  });
  await scene('Schedule, cancelling one', async (name) => {
    await fresh();
    await edit();
    await menu('kiln-schedule');
    await page.locator('#kiln-sc-list .kiln-inv-row button').first().waitFor({ state: 'visible', timeout: 5000 });
    end();
    await press(page.locator('#kiln-sc-list .kiln-inv-row button').first());
    // Cancel asks first now ("Yes, cancel it"): the ended sign-in is found when the answer is yes.
    await press(page.locator('#kiln-sc-list [data-yes]').first());
    await ended(name, `Nothing was canceled. Your edit is saved in this browser and will be back on this page ${BACK}.`);
    await notNow();
    check(scope, `${name}: nothing was cancelled, and the list is as it was`, worker.cancelled.length === 0 && (await page.locator('#kiln-modal #kiln-sc-list .kiln-inv-row').count()) === 1);
  });

  // ── Comments: a new one, and a reply ───────────────────────────────────────
  await scene('Comment', async (name) => {
    await fresh();
    await menu('kiln-comments');
    await press(page.locator('#kiln-cmt-new'));
    const spot = await box(heading);
    await page.mouse.click(spot.left + Math.min(40, spot.width / 2), spot.top + spot.height / 2);
    const composer = page.locator('#kiln-cmt-composer');
    await composer.locator('textarea').fill('The price on the third card is out of date.');
    end();
    await press(composer.getByRole('button', { name: 'Post' }));
    await ended(name, `Nothing was posted. Your comment is saved in this browser and will be back on this page ${BACK}.`);
    await shot('ended-comment');
    await notNow();
    check(scope, `${name}: put away, the comment is still in its box, unposted`, (await composer.locator('textarea').inputValue().catch(() => '')) === 'The price on the third card is out of date.' && worker.posted.length === 0
      && (await words(status)) === 'Not posted: your sign-in has ended. Sign in again', await words(status));
    await shot('ended-comment-put-away');
    await press(status.locator('.kiln-status-act'));
    await signInAgain();
    await composer.waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
    check(scope, `${name}: after signing in again the comment is back in its box`, (await composer.locator('textarea').inputValue().catch(() => '')) === 'The price on the third card is out of date.'
      && (await words(status)) === 'You are signed in again, and your comment is back on this page.' && leaving.length === 0, await words(status));
    await shot('ended-comment-back');
    if (await composer.count()) await press(composer.getByRole('button', { name: 'Post' }));
    await page.waitForTimeout(700);
    check(scope, `${name}: Post then sends it, pinned where it was put`, worker.posted.length === 1 && worker.posted[0].text === 'The price on the third card is out of date.' && !!worker.posted[0].anchor, JSON.stringify(worker.posted).slice(0, 160));
  });
  await scene('Comment, a reply', async (name) => {
    await fresh();
    await edit();
    await menu('kiln-comments');
    const reply = page.locator('#kiln-modal .kiln-cmt-reply');
    await reply.locator('input').fill('Yes, until June.');
    end();
    await press(reply.getByRole('button', { name: 'Reply' }));
    await ended(name, `Nothing was posted. Your edit is saved in this browser and will be back on this page ${BACK}, and so will your reply.`);
    await shot('ended-reply');
    await notNow();
    check(scope, `${name}: put away, the reply is still in its box`, (await page.locator('#kiln-modal .kiln-cmt-reply input').inputValue().catch(() => '')) === 'Yes, until June.' && worker.posted.length === 0);
    await press(page.locator('#kiln-modal .kiln-cmt-reply').getByRole('button', { name: 'Reply' }));
    await told.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await signInAgain();
    await page.locator('#kiln-modal .kiln-cmt-reply input').waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(600);
    check(scope, `${name}: after signing in again the edit and the reply are back`, (await words(heading)).includes('Kept words')
      && (await page.locator('#kiln-modal .kiln-cmt-reply input').inputValue().catch(() => '')) === 'Yes, until June.'
      && (await words(status)) === 'You are signed in again, and your edit is back on this page, with your reply. Publish when ready.', await words(status));
  });

  // ── A suggestion, with its note ────────────────────────────────────────────
  await scene('Suggestion', async (name) => {
    await fresh({ mode: 'suggest' });
    await edit();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page.getByRole('button', { name: /^Send|^Suggest/ }).filter({ visible: true }).first());
    await page.locator('#kiln-ps-note').fill('Corrected the opening line');
    end();
    await press(page.locator('#kiln-pubsheet-go'));
    await ended(name, `Nothing was sent. Your edit is saved in this browser and will be back on this page ${BACK}, and so will your note.`);
    await shot('ended-suggestion');
    await signInAgain();
    check(scope, `${name}: after signing in again the edit is back, and the status line says the note is too`, (await words(heading)).includes('Kept words')
      && (await words(status)) === 'You are signed in again, and your edit is back on this page, with your note. Send for review when ready.', await words(status));
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page.getByRole('button', { name: /^Send|^Suggest/ }).filter({ visible: true }).first());
    check(scope, `${name}: the note is back in its box`, (await page.locator('#kiln-ps-note').inputValue().catch(() => '')) === 'Corrected the opening line');
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(800);
    check(scope, `${name}: sending it then carries the edit and the note`, worker.suggested.length === 1 && worker.suggested[0].note === 'Corrected the opening line' && JSON.stringify(worker.suggested[0].edits).includes('Kept words'), JSON.stringify(worker.suggested).slice(0, 160));
  });

  // ── The site's pictures ────────────────────────────────────────────────────
  await scene('Pictures of this site', async (name) => {
    await fresh();
    const picture = page.locator('img[data-cms].kiln-field, img.kiln-field').first();
    await picture.scrollIntoViewIfNeeded();
    await press(picture);
    await press(page.locator('#kiln-toolbar [data-act="replace"]'));
    end();
    await press(page.locator('#kiln-pick-tab-site'));
    await ended(name, 'Please sign in again to carry on.');
    await shot('ended-pictures');
    await notNow();
    check(scope, `${name}: put away, the picker is still there, says why the list is empty, and still offers an upload`, (await words(page.locator('#kiln-modal #kiln-pick-note'))) === 'Your sign-in has ended.'
      && (await page.locator('#kiln-modal #kiln-pick-tab-upload').count()) === 1, await words(page.locator('#kiln-pick-note')));
  });

  // ── AI assist: the words being typed are kept too ──────────────────────────
  await scene('AI assist', async (name) => {
    await fresh();
    await heading.scrollIntoViewIfNeeded();
    await press(heading);
    await page.keyboard.type(' Kept words');
    end();
    await press(page.locator('#kiln-toolbar #kiln-ai'));
    await press(page.locator('#kiln-ai-menu button').first());
    await ended(name, `Your edit is saved in this browser and will be back on this page ${BACK}.`);
    await shot('ended-ai');
    await signInAgain();
    check(scope, `${name}: after signing in again the words that were being typed are back`, (await words(heading)).includes('Kept words')
      && (await words(status)) === 'You are signed in again, and your edit is back on this page. Publish when ready.', await words(status));
  });

  // ── Panels whose boxes the saved copy does not hold: kept on screen, and offered as a copy ─
  await scene('Page settings', async (name) => {
    await fresh();
    await menu('kiln-pagesettings');
    await page.locator('#kiln-ps-title').fill('Muskrat and Rorke, summer');
    end();
    await press(page.locator('#kiln-ps-go'));
    await ended(name, 'Nothing was published. Signing in again loads this page afresh. What you typed here cannot be saved and will need typing again. Copy your text first to be sure of it.', 'Not now Copy my text Sign in again');
    await shot('ended-page-settings');
    if (await page.locator('#kiln-stop-copy').count()) await press(page.locator('#kiln-stop-copy'));
    await page.waitForTimeout(300);
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    const shown = await page.locator('#kiln-stop-text').inputValue().catch(() => '');
    check(scope, `${name}: "Copy my text" gives what was typed in the panel`, (copied || shown).includes('Muskrat and Rorke, summer'), (copied || shown).slice(0, 120));
    await notNow();
    check(scope, `${name}: put away, the panel is still there with what was typed`, (await page.locator('#kiln-modal #kiln-ps-title').inputValue().catch(() => '')) === 'Muskrat and Rorke, summer'
      && (await words(page.locator('#kiln-ps-status'))) === 'Not published: your sign-in has ended.', await words(page.locator('#kiln-ps-status')));
    await shot('ended-page-settings-put-away');
  });
  await scene('Site menu', async (name) => {
    await fresh();
    await menu('kiln-menu');
    await press(page.locator('#kiln-menu-add'));
    await page.locator('.kiln-menu-label').last().fill('Stockists');
    end();
    await press(page.locator('#kiln-menu-save'));
    await ended(name, 'Nothing was saved. Signing in again loads this page afresh. What you typed here cannot be saved and will need typing again. Copy your text first to be sure of it.', 'Not now Copy my text Sign in again');
    await shot('ended-site-menu');
    await notNow();
    check(scope, `${name}: put away, the rows are as they were typed`, (await page.locator('#kiln-modal .kiln-menu-label').last().inputValue().catch(() => '')) === 'Stockists'
      && (await words(page.locator('#kiln-menu-status'))) === 'Not saved: your sign-in has ended.', await words(page.locator('#kiln-menu-status')));
  });
  await scene('New page', async (name) => {
    await fresh();
    await menu('kiln-newpost');
    await page.locator('#kiln-np-title').fill('Autumn drop');
    end();
    await press(page.locator('#kiln-np-go'));
    await ended(name, 'Nothing was created. Signing in again loads this page afresh. What you typed here cannot be saved and will need typing again. Copy your text first to be sure of it.', 'Not now Copy my text Sign in again');
    await shot('ended-new-page');
    await notNow();
    check(scope, `${name}: put away, the title is still in its box and Create can be pressed again`, (await page.locator('#kiln-modal #kiln-np-title').inputValue().catch(() => '')) === 'Autumn drop'
      && await page.locator('#kiln-modal #kiln-np-go').isVisible().catch(() => false));
  });
  await scene('Find and replace', async (name) => {
    await fresh();
    await menu('kiln-findreplace');
    await page.locator('#kiln-fr-find').fill('Atlanta');
    await page.locator('#kiln-fr-repl').fill('Decatur');
    end();
    await press(page.locator('#kiln-fr-scan'));
    await ended(name, 'Signing in again loads this page afresh. What you typed here cannot be saved and will need typing again. Copy your text first to be sure of it.', 'Not now Copy my text Sign in again');
    await shot('ended-find-replace');
    await notNow();
    check(scope, `${name}: put away, both boxes are as they were typed`, (await page.locator('#kiln-modal #kiln-fr-find').inputValue().catch(() => '')) === 'Atlanta'
      && (await page.locator('#kiln-modal #kiln-fr-repl').inputValue().catch(() => '')) === 'Decatur');
  });

  // ── Undo, in the ten seconds after a publish ───────────────────────────────
  await scene('Undo after publishing', async (name) => {
    await fresh();
    await edit();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.waitForTimeout(500);
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await status.locator('.kiln-status-act').waitFor({ state: 'visible', timeout: 6000 });
    await page.waitForTimeout(1200);   // the editor's first look at whether the publish is live has been answered
    end();
    await press(status.locator('.kiln-status-act'));
    await ended(name, 'Nothing was undone. Please sign in again to carry on.');
    await shot('ended-undo');
    check(scope, `${name}: the publish itself is as it was`, worker.puts.length === 1);
  });

  // ── Nobody pressed anything: the editor asks who else is here, and is told ─
  await scene('Found out by the editor itself', async (name) => {
    await fresh();
    await edit();
    end();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(900);
    check(scope, `${name}: the status line says so and offers the way back in, with no dialog in the way`, (await words(status)) === 'Your sign-in has ended. Sign in again' && (await dialog.count()) === 0, await words(status));
    await shot('ended-found-out');
    if (await status.locator('.kiln-status-act').count()) await press(status.locator('.kiln-status-act'));
    await ended(name, `Your edit is saved in this browser and will be back on this page ${BACK}.`);
  });

  await scene('A comment half written when the editor finds out', async (name) => {
    await fresh();
    await menu('kiln-comments');
    await press(page.locator('#kiln-cmt-new'));
    const spot = await box(heading);
    await page.mouse.click(spot.left + Math.min(40, spot.width / 2), spot.top + spot.height / 2);
    const composer = page.locator('#kiln-cmt-composer');
    await composer.locator('textarea').fill('Half a thought');
    end();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await status.locator('.kiln-status-act').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    if (await status.locator('.kiln-status-act').count()) await press(status.locator('.kiln-status-act'));
    await ended(name, `Your comment is saved in this browser and will be back on this page ${BACK}.`);
    await signInAgain();
    await composer.waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
    check(scope, `${name}: after signing in again the comment is back in its box, though Post was never pressed`, (await composer.locator('textarea').inputValue().catch(() => '')) === 'Half a thought' && worker.posted.length === 0);
  });

  // ── Publish itself, with a line typed under "What changed?" ────────────────
  await scene('Publish, with a note', async (name) => {
    await fresh();
    await edit();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.locator('#kiln-ps-note').fill('New opening line');
    end();
    await press(page.locator('#kiln-pubsheet-go'));
    await ended(name, `Nothing was published. Your edit is saved in this browser and will be back on this page ${BACK}, and so will your note.`);
    await notNow();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    check(scope, `${name}: put away, the note is back in its box when the sheet is opened again`, (await page.locator('#kiln-ps-note').inputValue().catch(() => '')) === 'New opening line');
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await told.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await signInAgain();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    check(scope, `${name}: after signing in again the edit is back, and the note is in its box`, (await words(heading)).includes('Kept words') && (await page.locator('#kiln-ps-note').inputValue().catch(() => '')) === 'New opening line');
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1500);
    check(scope, `${name}: Publish then sends the edit with the note as its message`, worker.puts.length === 1 && worker.puts[0].message === 'New opening line (via Kiln)' && Buffer.from(worker.puts[0].content || '', 'base64').toString().includes('Kept words'), `${worker.puts.length} writes, ${worker.puts[0]?.message}`);
  });

  // ── The sign-in ran out by the browser's own clock ─────────────────────────
  await scene('Run out by the clock', async (name) => {
    reset();
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await settled();
    await page.evaluate(([repo, session]) => {
      sessionStorage.clear();
      localStorage.setItem('kiln_editor', JSON.stringify({ session, name: 'Sam', repo, role: 'editor', exp: Date.now() - 60000 }));
    }, [REPO, OLD]);
    await page.reload({ waitUntil: 'load' });
    const notice = page.locator('#kiln-notice');
    await notice.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    check(scope, `${name}: the next page says the sign-in has ended, in the card the page-load path shows`, (await words(notice.locator('p').first())) === 'Your sign-in to edit this site has ended, so please sign in again.'
      && (await notice.getByRole('button', { name: 'Sign in again' }).count()) === 1, await words(notice));
    check(scope, `${name}: the sign-in is gone and the editor draws nothing`, !(await page.evaluate(() => localStorage.getItem('kiln_editor'))) && (await pencil.count()) === 0 && (await page.locator('style[data-kiln]').count()) === 0);
    await shot('ended-by-clock');
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(900);
    check(scope, `${name}: it is said once: the page after that is the plain site`, (await notice.count()) === 0 && (await pencil.count()) === 0);
  });

  check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
  check(scope, 'nothing outside the local server was needed', blocked.length === 0, blocked.slice(0, 3).join(', '));
  await context.close();
}

/**
 * What only shows on a real site: one whose own scripts change its blocks
 * while the page is open, and which keeps a bar at the top of the screen.
 *
 * In sandbox mode: a block's buttons are hidden while the block is under a
 * bar pinned to the top, and a list is published as the page's file has it,
 * with none of the state a script put on its blocks. Then as a signed-in
 * editor, with the worker played here: one changed word in a list changes
 * that word in the page file and nothing else; History shows a way back on
 * the page itself, in no frames; and signing out with an edit waiting asks in
 * the editor's own dialog, never the browser's box.
 */
/** The fake's commit list, newest first, one page of it, the way GitHub pages it (per_page, page). */
function commitsPage(versions, u) {
  const per = Number(u.searchParams.get('per_page')) || 30;
  const pg = Number(u.searchParams.get('page')) || 1;
  return [...versions].reverse().map((v, i, all) => ({ sha: v.sha, parents: all[i + 1] ? [{ sha: all[i + 1].sha }] : [],
    commit: { message: v.message, author: { name: v.by, date: new Date(Date.now() - i * 60000).toISOString() } } })).slice((pg - 1) * per, pg * per);
}

async function runRealSites(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} real sites  `;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  const source = await (await fetch(URL_ARG)).text();
  const file = new URL(URL_ARG).pathname.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html');
  const b64 = (text) => Buffer.from(text).toString('base64');
  const press = (locator) => (phone ? locator.tap() : locator.click());
  // What a site's scripts do to a block while the page is open, done to every block of a list.
  const scriptState = (page, key) => page.evaluate((k) => {
    const blocks = [...document.querySelectorAll(`[data-cms-repeat="${k}"] > .kiln-repeat-item`)];
    blocks.forEach((b, i) => {
      b.classList.add('is-uicheck-seen');
      b.setAttribute('aria-hidden', 'false');
      b.setAttribute('data-uicheck-state', 'on');
      if (i === 1) b.style.display = 'none';
      else b.style.opacity = '1';
      const field = b.querySelector('[data-cms]');
      if (field) field.classList.add('is-uicheck-seen');
    });
    return blocks.length;
  }, key);
  const STATE = /is-uicheck-seen|data-uicheck-state|display:\s*none/;
  /** The first list whose first block has a text field, and that field's words. */
  const listWithField = (page) => page.evaluate(() => {
    for (const list of document.querySelectorAll('[data-cms-repeat]:not([data-kiln-gallery]):not([data-kiln-events])')) {
      const field = list.querySelector(':scope > .kiln-repeat-item [data-cms]:not(img)');
      if (field && list.querySelectorAll(':scope > .kiln-repeat-item').length >= 2 && field.textContent.trim()) return { key: list.getAttribute('data-cms-repeat'), was: field.textContent };
    }
    return null;
  });
  const typeInto = async (page, key, text) => {
    const field = page.locator(`[data-cms-repeat="${key}"] > .kiln-repeat-item [data-cms]:not(img)`).first();
    await field.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await press(field);
    await page.waitForTimeout(250);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.type(text);
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(300);
  };
  const publish = async (page) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(200);
    await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.waitForTimeout(500);
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1500);
  };

  // ── sandbox: the bar, and what a list is published as ──────────────────────
  {
    const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
    const blocked = [];
    await context.route('**/*', (route) => {
      const u = route.request().url();
      if (u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
      return refuse(route, blocked);
    });
    await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(600);

    // A bar of the site's own, pinned to the top, above the page and below Kiln.
    await page.evaluate(() => {
      const bar = document.createElement('div');
      bar.id = 'uicheck-bar';
      bar.textContent = 'The site’s own bar';
      bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:72px;z-index:60;background:#fff;border-bottom:2px solid #111;font:16px/72px sans-serif;text-align:center';
      document.body.appendChild(bar);
    });
    const block = page.locator('[data-cms-repeat] > .kiln-repeat-item').first();
    check(scope, 'the page has a list to check', (await block.count()) === 1);
    // the block's top corner (where its buttons are) goes to the middle of the bar
    await block.scrollIntoViewIfNeeded();
    await page.evaluate(() => { const b = document.querySelector('[data-cms-repeat] > .kiln-repeat-item'); window.scrollBy(0, b.getBoundingClientRect().top - 30); });
    await page.waitForTimeout(500);
    if (!phone) { const b = await block.boundingBox(); await page.mouse.move(b.x + b.width / 2, 120); await page.waitForTimeout(400); }
    const under = await block.evaluate((b) => {
      const ctl = b.querySelector(':scope > .kiln-item-ctl');
      const r = ctl.getBoundingClientRect(), cs = getComputedStyle(ctl);
      const btn = (ctl.querySelector('button') || ctl).getBoundingClientRect();
      const top = document.elementFromPoint(btn.left + btn.width / 2, Math.min(70, Math.max(2, btn.top + btn.height / 2)));
      return { top: Math.round(r.top), hidden: cs.visibility === 'hidden', onButton: !!(top && top.closest('.kiln-item-ctl')) };
    });
    check(scope, 'a block\'s buttons are hidden while they are under the site\'s bar', under.top < 72 && under.hidden, `buttons at ${under.top}px, ${under.hidden ? 'hidden' : 'showing'}`);
    check(scope, 'and a press there does not reach one of them', !under.onButton);
    await shot('real-under-bar');
    await page.evaluate(() => window.scrollBy(0, -160));
    await page.waitForTimeout(500);
    if (!phone) { const b = await block.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + 40); await page.waitForTimeout(400); }
    const clear = await block.evaluate((b) => { const ctl = b.querySelector(':scope > .kiln-item-ctl'); const cs = getComputedStyle(ctl); return { top: Math.round(ctl.getBoundingClientRect().top), shows: cs.visibility !== 'hidden' && cs.opacity !== '0' }; });
    check(scope, 'clear of the bar they are back', clear.top >= 72 && clear.shows, `buttons at ${clear.top}px, ${clear.shows ? 'showing' : 'hidden'}`);
    await page.evaluate(() => document.getElementById('uicheck-bar').remove());

    // A list published after the site's scripts have been at its blocks.
    const list = await listWithField(page);
    check(scope, 'the page has a list with a text field in its blocks', !!list);
    if (list) {
      const n = await scriptState(page, list.key);
      await typeInto(page, list.key, 'Changed by ui-check');
      await page.evaluate((k) => { const b = document.querySelectorAll(`[data-cms-repeat="${k}"] > .kiln-repeat-item`)[1]; if (b) b.style.display = 'none'; }, list.key);
      await publish(page);
      const html = await page.evaluate((k) => {
        for (const name of Object.keys(localStorage)) {
          try { const v = JSON.parse(localStorage.getItem(name)); const page = v && v.pages && Object.values(v.pages)[0]; if (page && page[k]) return page[k].html; } catch { /* not it */ }
        }
        return null;
      }, list.key);
      check(scope, 'the demo publishes the list', typeof html === 'string' && html.includes('Changed by ui-check'), html ? '' : 'nothing stored');
      check(scope, `and none of what a script put on its ${n} blocks is in it`, typeof html === 'string' && !STATE.test(html) && !/aria-hidden="false"/.test(html), (String(html).match(STATE) || [''])[0]);
      const inFile = (source.match(/is-inview/g) || []).length;
      check(scope, 'nor the class the site\'s own fade-in adds, unless the file has it', typeof html === 'string' && (inFile > 0 || !/is-inview/.test(html)));
    }
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed', blocked.length === 0, blocked.slice(0, 3).join(', '));
    await context.close();
  }

  // ── a signed-in editor on a real site, the worker played here ──────────────
  {
    const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
    await context.addInitScript(([repo]) => {
      try {
        if (!sessionStorage.getItem('uicheck_out')) localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' }));
        localStorage.setItem('kiln_guide', '1');
      } catch { /* ignore */ }
    }, [REPO]);
    const versions = [{ sha: 'c0'.repeat(20), text: source, message: 'site', by: 'Site Owner' }];   // newest last
    const blocked = [];
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
      if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
      }
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (u.origin !== WORKER) return refuse(route, blocked);
      const p = decodeURIComponent(u.pathname);
      const head = versions[versions.length - 1];
      if (req.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
      }
      if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: null, mode: null } });
      if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'] });
      if (p === `/gh/repos/${REPO}/contents/${file}`) {
        if (req.method() === 'GET') {
          const ref = u.searchParams.get('ref');
          const v = versions.find(x => x.sha === ref) || (ref === 'main' ? head : null);
          return v ? json({ sha: `blob-${v.sha}`, content: b64(v.text) }) : json({ message: 'Not Found' }, 404);
        }
        const body = JSON.parse(req.postData());
        const sha = `c${versions.length}`.padEnd(40, 'a');
        versions.push({ sha, text: Buffer.from(body.content, 'base64').toString(), message: body.message, by: 'Sam (via Kiln)' });
        return json({ commit: { sha }, content: {} });
      }
      if (p === `/gh/repos/${REPO}/commits`) {
        return json(commitsPage(versions, u));
      }
      if (p.startsWith(`/gh/repos/${REPO}/git/matching-refs/`)) return json([]);
      if (p === `/gh/repos/${REPO}/contents`) return json([{ path: 'index.html', type: 'file' }, { path: 'assets', type: 'dir' }]);
      if (p === `/gh/repos/${REPO}/git/ref/heads/main`) return json({ object: { sha: head.sha } });
      if (p.includes('/deployments')) return json([]);
      if (p.endsWith('/status')) return json({ total_count: 0 });
      return json({ message: 'Not Found' }, 404);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const boxes = [];   // the browser's own confirm / prompt boxes
    page.on('dialog', async (d) => { boxes.push(d.message()); await d.accept().catch(() => {}); });
    const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);

    // One changed word in a list, after the page has been scrolled through and its blocks marked.
    const list = await listWithField(page);
    if (list) {
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < h; y += 600) { await page.evaluate((yy) => window.scrollTo(0, yy), y); await page.waitForTimeout(60); }
      await scriptState(page, list.key);
      await typeInto(page, list.key, 'Changed by ui-check');
      await publish(page);
      const now = versions[versions.length - 1].text;
      check(scope, 'a real site: publishing one changed word in a list writes the page file', versions.length === 2 && now.includes('Changed by ui-check'), `${versions.length - 1} writes`);
      // The list as each file has it, read the way a browser reads it (so that
      // `plain` and `plain=""` are one thing). With the old words put back where
      // the new ones are, the published list must be the list as it was.
      const [was, is] = await page.evaluate(([a, b, k]) => [a, b].map((text) => {
        const list = new DOMParser().parseFromString(text, 'text/html').querySelector(`[data-cms-repeat="${k}"]`);
        return list ? list.innerHTML : null;
      }), [source, now, list.key]);
      const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const undone = String(is).replace('Changed by ui-check', esc(list.was));
      let at = 0; while (at < String(was).length && String(was)[at] === undone[at]) at++;
      check(scope, 'and nothing else in the list changes: no class, style or attribute a script added', was !== null && undone === was,
        undone === was ? '' : `first difference at ${at}: ${JSON.stringify(String(was).slice(Math.max(0, at - 40), at + 60))} became ${JSON.stringify(undone.slice(Math.max(0, at - 40), at + 60))}`);
      // and outside the list not a byte
      const outside = (text) => { const i = text.indexOf(`data-cms-repeat="${list.key}"`); return i === -1 ? null : text.slice(0, i); };
      check(scope, 'and nothing before the list in the file changes at all', outside(source) !== null && outside(source) === outside(now));

      // History: a way back is shown on the page, in no frames.
      await typeInto(page, list.key, 'Changed twice by ui-check');
      await publish(page);
      await press(page.locator('#kiln-fab'));
      await page.waitForTimeout(300);
      const hist = page.locator('#kiln-history');
      if (await hist.isVisible().catch(() => false)) {
        await press(hist);
        await page.waitForTimeout(900);
        const framesBefore = await page.locator('iframe').count();
        const goBack = page.locator('#kiln-modal button', { hasText: 'Go back to this' }).first();
        check(scope, 'History lists the publishes with a way back', (await goBack.count()) === 1);
        if (await goBack.count()) {
          await press(goBack);
          await page.waitForTimeout(1500);
          const bar = page.locator('#kiln-previewbar');
          check(scope, '"Go back to this" shows the earlier version on the page itself', await bar.isVisible().catch(() => false), (await page.locator('#kiln-modal').innerText().catch(() => '')).slice(0, 60));
          check(scope, 'in no frames', (await page.locator('iframe').count()) === framesBefore);
          const seen = await page.evaluate((k) => [...document.querySelectorAll(`[data-cms-repeat="${k}"] > .kiln-repeat-item`)].filter(b => getComputedStyle(b).opacity !== '0' && b.getClientRects().length).length, list.key);
          check(scope, 'and the list can be seen in it', seen > 0, `${seen} blocks`);
          await shot('real-history-on-page');
          if (await bar.isVisible().catch(() => false)) await press(page.locator('#kiln-pv-cancel'));
          await page.waitForTimeout(400);
        }
      } else {
        check(scope, 'History is in this editor\'s menu', false);
      }
    }

    // Signing out with an edit waiting.
    if (list) {
      await page.keyboard.press('Escape');
      await typeInto(page, list.key, 'An edit that is waiting');
      await press(page.locator('#kiln-fab'));
      await page.waitForTimeout(300);
      await press(page.locator('#kiln-signout'));
      await page.waitForTimeout(500);
      const ask = page.locator('#kiln-modal.kiln-ask');
      check(scope, 'signing out with an edit waiting asks in the editor\'s own dialog', (await ask.count()) === 1 && /^Sign out and discard your edit\?/.test((await ask.locator('h3').textContent().catch(() => '')) || ''), ((await ask.locator('h3').textContent().catch(() => '')) || '').slice(0, 50));
      check(scope, 'whose buttons say what they do', (await ask.locator('.kiln-modal-actions button').allTextContents()).map(t => t.trim()).join(' | ') === 'Stay signed in | Discard and sign out');
      check(scope, 'never in the browser\'s box', boxes.length === 0, (boxes[0] || '').slice(0, 50));
      await shot('real-sign-out');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      check(scope, 'Escape keeps the sign-in and the edit', !!(await page.evaluate(() => localStorage.getItem('kiln_editor'))) && (await page.locator('.kiln-modified').count()) > 0);
      await press(page.locator('#kiln-fab'));
      await page.waitForTimeout(300);
      await press(page.locator('#kiln-signout'));
      await page.waitForTimeout(400);
      await page.evaluate(() => sessionStorage.setItem('uicheck_out', '1'));
      await press(page.locator('#kiln-ask-go'));
      await page.waitForTimeout(1200);
      check(scope, '"Discard and sign out" signs out', !(await page.evaluate(() => localStorage.getItem('kiln_editor'))));
    }
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed', blocked.length === 0, blocked.slice(0, 3).join(', '));
    await context.close();
  }

  // ── History on a page published 45 times: older versions, down to the first ─
  {
    const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
    await context.addInitScript(([repo]) => {
      try { localStorage.setItem('kiln_editor', JSON.stringify({ session: 'b'.repeat(64), name: 'Sam', repo, role: 'editor' })); localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ }
    }, [REPO]);
    // Publish n (1 = the first) gives the first heading the words "Version n".
    // (A heading may hold markup of its own, two lines in spans, say: all of it gives way to the words.)
    const H1 = /(<h1[^>]*data-cms="[^"]+"[^>]*>)([\s\S]*?)(<\/h1>)/;
    const versions = Array.from({ length: 45 }, (_, i) => ({ sha: `v${i + 1}`.padEnd(40, 'f'), text: source.replace(H1, `$1Version ${i + 1}$3`), message: `Publish number ${i + 1} (via Kiln)`, by: 'Sam (via Kiln)' }));
    const asked = [];
    let failPage = 0;   // a page of commits that fails once
    const blocked = [];
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
      if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
      }
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (u.origin !== WORKER) return refuse(route, blocked);
      const p = decodeURIComponent(u.pathname);
      const head = versions[versions.length - 1];
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
      if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: null, mode: null } });
      if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'] });
      if (p === `/gh/repos/${REPO}/contents/${file}` && req.method() === 'GET') {
        const ref = u.searchParams.get('ref');
        const v = versions.find(x => x.sha === ref) || (ref === 'main' ? head : null);
        return v ? json({ sha: `blob-${v.sha}`, content: b64(v.text) }) : json({ message: 'Not Found' }, 404);
      }
      if (p === `/gh/repos/${REPO}/commits`) {
        asked.push(u.search);
        if (u.searchParams.get('page') !== '1') await new Promise(r => setTimeout(r, 400));   // older pages take a moment
        if (failPage && u.searchParams.get('page') === String(failPage)) { failPage = 0; return json({ message: 'Server Error' }, 502); }
        return json(commitsPage(versions, u));
      }
      if (p.startsWith(`/gh/repos/${REPO}/git/matching-refs/`)) return json([]);
      if (p === `/gh/repos/${REPO}/contents`) return json([{ path: 'index.html', type: 'file' }, { path: 'assets', type: 'dir' }]);
      if (p === `/gh/repos/${REPO}/git/ref/heads/main`) return json({ object: { sha: head.sha } });
      if (p.includes('/deployments')) return json([]);
      if (p.endsWith('/status')) return json({ total_count: 0 });
      return json({ message: 'Not Found' }, 404);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);
    await press(page.locator('#kiln-fab'));
    await page.waitForTimeout(300);
    await press(page.locator('#kiln-history'));
    const rows = page.locator('#kiln-hist .kiln-hist-row');
    await rows.first().waitFor({ state: 'visible', timeout: 5000 });
    const more = page.locator('#kiln-modal .kiln-hist-more button');
    check(scope, 'History of 45 publishes lists the newest 20 first', (await rows.count()) === 20, `${await rows.count()} rows`);
    check(scope, 'with "Show older versions" at the end', (await more.count()) === 1 && (await more.textContent()).trim() === 'Show older versions');
    // A page of older versions that fails says so and can be tried again.
    failPage = 2;
    await more.scrollIntoViewIfNeeded();
    await press(more);
    await page.waitForTimeout(600);
    const note = page.locator('#kiln-modal .kiln-hist-more .kiln-dim');
    check(scope, 'a failed load says so in plain words', /^The older versions could not be read\. .*try again/i.test((await note.textContent().catch(() => '')) || ''), ((await note.textContent().catch(() => '')) || '').slice(0, 80));
    check(scope, 'and can be tried again', (await rows.count()) === 20 && (await more.isEnabled()));
    // Pressed twice quickly: one page is asked for, once.
    const before = asked.length;
    await more.click({ noWaitAfter: true });
    const said = (await more.textContent()).trim();
    await more.click({ force: true, noWaitAfter: true, timeout: 500 }).catch(() => {});
    await page.waitForTimeout(800);
    check(scope, 'while loading the control says so', said === 'Loading older versions…', said);
    check(scope, 'and pressing twice loads one page', asked.length - before === 1 && (await rows.count()) === 40, `${asked.length - before} asks, ${await rows.count()} rows`);
    await press(more);
    await page.waitForTimeout(800);
    check(scope, 'the last page lists the first publish', (await rows.count()) === 45 && /Publish number 1\b/.test(await rows.last().innerText()), `${await rows.count()} rows`);
    const first = page.locator('#kiln-modal .kiln-hist-first');
    check(scope, 'and the control gives way to a quiet line', (await more.count()) === 0 && (await first.textContent().catch(() => '')) === 'This is the first version of this page.');
    check(scope, 'each page was asked for by number, 20 at a time', [...new Set(asked)].join(' ') === [1, 2, 3].map(n => `?path=${encodeURIComponent(file)}&per_page=20&page=${n}`).join(' '), asked.join(' '));
    await rows.last().scrollIntoViewIfNeeded();
    await shot('real-history-older');
    // An old version comes back exactly as a new one does.
    const back = rows.nth(40).locator('button', { hasText: 'Go back to this' });
    await press(back);
    await page.waitForTimeout(1500);
    const bar = page.locator('#kiln-previewbar');
    const h1 = await page.evaluate(() => document.querySelector('h1[data-cms]')?.textContent || '');
    check(scope, '"Go back to this" on an old version shows it on the page', await bar.isVisible().catch(() => false) && h1 === 'Version 5', h1);
    await shot('real-history-older-back');
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed', blocked.length === 0, blocked.slice(0, 3).join(', '));
    await context.close();
  }
}

/**
 * A page a generator built ("generated"): a small page of this script's own,
 * as Astro would build it, on a site in source mode, with the worker played
 * here. What is looked at is what the person is asked and offered: a field
 * someone else changed is asked about with both versions and never listed as
 * "not saved"; Search & jump lists the site's real pages and not the sign-in
 * page; a suggest-only and a comment-only editor read what they can do there
 * and are offered nothing that would be refused; and on a phone the bars that
 * wait for an answer lie on nothing else of Kiln's.
 */
async function runGenerated(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} generated   `;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  const AT = '/uicheck-generated/';
  const ONE = 'src/content/events/one.md';
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const head = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:17px/1.5 system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:0 16px 200px}header{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:12px 0;display:flex;gap:16px}h1{margin:28px 0 8px}</style>';
  const tail = '<script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script>';
  const nav = `<header><strong>Remembrance</strong><a href="${AT}">Home</a><a href="${AT}about/">About</a><a href="/kiln.html">Sign in</a></header>`;
  const pages = {
    [AT]: `<!doctype html><html lang="en"><head>${head}<title>Week of Welcome</title></head><body>${nav}<main>
      <h1 data-kiln-source="src/content/site/home.md#/frontmatter/heading">Week of Welcome</h1>
      <p data-kiln-source="src/content/site/home.md#/frontmatter/intro">Three gatherings, one week.</p>
      <article><h3 data-kiln-source="${ONE}#/frontmatter/title">Interfaith Worship Service</h3>
      <time data-kiln-source="${ONE}#/frontmatter/start?type=time">18:00</time>
      <p data-kiln-source="${ONE}#/frontmatter/venue">Hill Chapel</p>
      <a href="${AT}events/one/">Details</a></article></main>${tail}</body></html>`,
    [`${AT}about/`]: `<!doctype html><html lang="en"><head>${head}<title>About the week</title></head><body>${nav}<main><h1>About the week</h1><p>Seven days, open to everyone.</p></main>${tail}</body></html>`,
    [`${AT}events/one/`]: `<!doctype html><html lang="en"><head>${head}<title>Interfaith Worship Service</title></head><body>${nav}<main><h1 data-kiln-source="${ONE}#/frontmatter/title">Interfaith Worship Service</h1></main>${tail}</body></html>`,
  };
  const TREE = ['astro.config.mjs', 'public/kiln.html', 'src/pages/uicheck-generated/index.astro', 'src/pages/uicheck-generated/about.astro', 'src/pages/uicheck-generated/events/[id].astro', 'src/pages/uicheck-generated/pricing.astro', ONE, 'src/content/site/home.md'];

  /** One visit by one person. `who` is the scope the worker gives them; `theirs` what the file says of the title by now. */
  const visit = async (who, fn) => {
    const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
    await context.addInitScript(([repo]) => {
      try { localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' })); localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ }
    }, [REPO]);
    const worker = { commits: [], asked: [], build: 'none', theirs: null };
    const blocked = [];
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
      if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', mode: 'source', adapter: 'astro', styles: [] };` });
      }
      if (u.origin === ORIGIN && u.pathname.startsWith(AT)) {
        return pages[u.pathname] ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: pages[u.pathname] }) : route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' });
      }
      if (u.origin === ORIGIN && /^\/(sitemap|kiln-no-such-page)/.test(u.pathname)) return route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' });
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (u.origin !== WORKER) return refuse(route, blocked);
      const p = decodeURIComponent(u.pathname);
      if (req.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
      }
      worker.asked.push(`${req.method()} ${p}`);
      if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: null, mode: null, ...who } });
      if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'], sourceWas: true });
      if (p === '/source/commit') {
        const body = JSON.parse(req.postData());
        worker.commits.push(body);
        // The worker's own rule: an edit that says what it read is left out when the file says something else by now.
        const skipped = []; const applied = [];
        for (const e of body.edits) {
          const moved = worker.theirs !== null && e.pointer === '/frontmatter/title' && 'was' in e && e.was !== worker.theirs && e.value !== worker.theirs;
          if (moved) skipped.push({ key: e.key, reason: 'changed since it was read', current: worker.theirs }); else applied.push(e.key);
        }
        if (!applied.length) return json({ error: 'no edits could be applied', skipped }, 422);
        return json({ ok: true, file: body.file, commit: { sha: `c${worker.commits.length}`.padEnd(40, 'a'), parent: 'b'.repeat(40) }, applied, skipped });
      }
      if (p === '/source/revert') return json({ ok: true, file: ONE, commit: { sha: 'd'.repeat(40), parent: 'c'.repeat(40) } });
      if (p.startsWith(`/gh/repos/${REPO}/git/trees/`)) return json({ tree: TREE.map(path => ({ path, type: 'blob' })) });
      if (p.endsWith('/status')) return json(worker.build === 'failure' ? { state: 'failure', total_count: 1 } : { total_count: 0 });
      if (p.includes('/deployments')) return json([]);
      if (p === '/comments' || p === '/comments/counts') return json({ error: 'bad path' }, 400);
      return json({ message: 'Not Found' }, 404);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const boxes = [];
    page.on('dialog', async (d) => { boxes.push(d.message()); await d.dismiss().catch(() => {}); });
    await page.goto(`${ORIGIN}${AT}`, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);
    try { await fn({ page, worker, boxes, shot: async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); } }); }
    finally {
      check(scope, `${who.mode || 'publishing'} editor: no script errors, no browser box, nothing outside the local server`, errors.length === 0 && boxes.length === 0 && blocked.length === 0, [...errors, ...boxes, ...blocked].join(' | ').slice(0, 200));
      await context.close();
    }
  };
  const statusLine = (page) => page.evaluate(() => { const el = document.getElementById('kiln-status'); return el && !el.hidden ? el.textContent.trim() : ''; });
  const title = (page) => page.locator(`[data-kiln-source="${ONE}#/frontmatter/title"]`).first();
  const retitle = async (page, text) => {
    await title(page).scrollIntoViewIfNeeded();
    await press(title(page));
    await page.waitForTimeout(250);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.type(text);
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(250);
  };
  const publish = async (page) => {
    await press(page.locator('#kiln-publish-quick'));
    await page.waitForTimeout(450);
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1300);
  };
  const dialogWords = (page) => page.locator('#kiln-modal .kiln-modal-body').innerText().catch(() => '');
  const menuWords = async (page) => {
    if (!(await page.locator('#kiln-fab-menu').isVisible().catch(() => false))) { await press(page.locator('#kiln-fab')); await page.waitForTimeout(350); }
    return page.evaluate(() => [...document.querySelectorAll('#kiln-fab-menu button, #kiln-fab-menu .kiln-fab-label')].filter(b => b.getClientRects().length && getComputedStyle(b).display !== 'none' && getComputedStyle(b).visibility !== 'hidden').map(b => b.textContent.trim().replace(/\s+/g, ' ')));
  };

  // ── someone else changed the title: asked, then "Use mine" ─────────────────
  await visit({}, async ({ page, worker, shot }) => {
    worker.theirs = 'The owner renamed this';
    await retitle(page, 'The editor renamed this');
    const venue = page.locator(`[data-kiln-source="${ONE}#/frontmatter/venue"]`);
    await press(venue); await page.waitForTimeout(200);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A'); await page.keyboard.type('River Chapel');
    await press(page.locator('#kiln-toolbar .kiln-tb-save')); await page.waitForTimeout(200);
    await publish(page);
    const first = worker.commits[0]?.edits || [];
    check(scope, 'each edit says what its field showed when the page was read', first.length === 2 && first[0].was === 'Interfaith Worship Service' && first[1].was === 'Hill Chapel', JSON.stringify(first.map(e => e.was)));
    const words = await dialogWords(page);
    check(scope, 'a field someone else changed is asked about, with theirs and yours', /Someone else changed this/.test(words) && /Theirs\s+The owner renamed this/.test(words) && /Yours\s+The editor renamed this/.test(words), words.replace(/\s+/g, ' ').slice(0, 160));
    check(scope, 'its two buttons say what they do', (await page.locator('#kiln-which-theirs').innerText().catch(() => '')) === 'Keep theirs' && (await page.locator('#kiln-which-mine').innerText().catch(() => '')) === 'Use mine');
    check(scope, 'it is not listed as "not saved"', (await page.locator('#kiln-srcskip').count()) === 0);
    check(scope, 'the other edit of that publish was saved meanwhile', !(await venue.evaluate(el => el.classList.contains('kiln-modified'))) && (await title(page).evaluate(el => el.classList.contains('kiln-modified'))));
    await shot('generated-theirs-or-mine');
    await press(page.locator('#kiln-which-mine'));
    await page.waitForTimeout(1300);
    const second = worker.commits[1]?.edits || [];
    check(scope, '"Use mine" publishes that edit again, saying what the file holds now', worker.commits.length === 2 && second.length === 1 && second[0].value === 'The editor renamed this' && second[0].was === 'The owner renamed this', JSON.stringify(second));
    check(scope, 'and it is saved: nothing is waiting, and the line says the site is rebuilding', (await page.locator('.kiln-modified').count()) === 0 && /Saved\. The site is rebuilding/.test(await statusLine(page)), await statusLine(page));
  });

  // ── …and "Keep theirs"; then the bars on top of one another ────────────────
  await visit({}, async ({ page, worker, shot }) => {
    worker.theirs = 'The owner renamed this';
    await retitle(page, 'The editor renamed this');
    await publish(page);
    check(scope, 'with only that field edited, nothing is saved until the person answers', worker.commits.length === 1 && (await page.locator('#kiln-which-theirs').count()) === 1 && !/rebuilding|Published/.test(await statusLine(page)), await statusLine(page));
    await press(page.locator('#kiln-which-theirs'));
    await page.waitForTimeout(500);
    check(scope, '"Keep theirs" drops the edit and shows their words', (await title(page).innerText()) === 'The owner renamed this' && (await page.locator('.kiln-modified').count()) === 0 && worker.commits.length === 1, await title(page).innerText());
    check(scope, 'and no Publish is offered for it', !(await page.locator('#kiln-publish-quick').isVisible().catch(() => false)));
    // A publish whose build then fails: the banner, the status line, the Publish row and the pencil.
    worker.theirs = null;
    await retitle(page, 'A title that breaks the build');
    const start = page.locator(`[data-kiln-source="${ONE}#/frontmatter/start?type=time"]`);
    await publish(page);
    worker.build = 'failure';
    await page.locator('#kiln-srcfail').waitFor({ state: 'visible', timeout: 16000 }).catch(() => {});
    await press(start); await page.waitForTimeout(200);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A'); await page.keyboard.type('19:00');
    await press(page.locator('#kiln-toolbar .kiln-tb-save')); await page.waitForTimeout(300);
    const at = await page.evaluate(() => {
      const r = (sel) => { const el = document.querySelector(sel); if (!el || el.hidden || !el.getClientRects().length) return null; const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
      return { status: r('#kiln-status'), banner: r('#kiln-srcfail'), publish: r('#kiln-publish-quick'), pencil: r('#kiln-fab') };
    });
    const names = Object.keys(at).filter(k => at[k]);
    const on = [];
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (!apart(at[names[i]], at[names[j]])) on.push(`${names[i]} on ${names[j]}`);
    check(scope, 'a failed build: the banner, the status line, the Publish button and the pencil are all there', names.length === 4, names.join(', '));
    check(scope, 'and none of them lies on another', on.length === 0, on.join(', '));
    if (phone) check(scope, 'on a phone the banner is as wide as the screen and clear of the top, which is the status line\'s', !!at.banner && at.banner.right - at.banner.left > size.width - 40 && at.banner.top > 120, JSON.stringify(at.banner));
    await shot('generated-failed-build');
  });

  // ── no mouse: Tab, Enter and Esc on the parts a content file holds ─────────
  const focused = (page) => page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return { tag: 'body' };
    return { tag: a.tagName.toLowerCase(), src: a.getAttribute('data-kiln-source'), role: a.getAttribute('role'), label: a.getAttribute('aria-label'),
      editing: a.isContentEditable, inToolbar: !!a.closest('#kiln-toolbar'), toolbar: document.querySelector('#kiln-toolbar')?.getAttribute('aria-label') || null,
      ring: a.matches(':focus-visible') ? getComputedStyle(a).outlineStyle : 'none' };
  });
  const tabTo = async (page, want, max = 60) => {
    for (let i = 0; i < max; i++) { await page.keyboard.press('Tab'); const f = await focused(page); if (want(f)) return f; }
    return null;
  };
  const TITLE = `${ONE}#/frontmatter/title`;
  const VENUE = `${ONE}#/frontmatter/venue`;
  await visit({}, async ({ page, worker, shot }) => {
    await page.evaluate(() => document.activeElement?.blur());
    const at = await tabTo(page, f => f.src === TITLE);
    check(scope, 'keyboard: Tab reaches a title from a content file, as a button named for it, with a ring', !!at && at.role === 'button' && at.label === 'Edit Title: Interfaith Worship Service' && at.ring !== 'none', JSON.stringify(at));
    await shot('generated-keyboard-rest');
    await page.keyboard.press('Enter'); await page.waitForTimeout(250);
    const open = await focused(page);
    check(scope, 'keyboard: Enter opens it for typing, a text box named for the part, with its toolbar named too', open.editing && open.role === 'textbox' && open.label === 'Title' && open.toolbar === 'Text tools: Title', JSON.stringify(open));
    await page.keyboard.press('End'); await page.keyboard.type(' at noon');
    await page.keyboard.press('Tab'); await page.waitForTimeout(80);
    const tool = await focused(page);
    check(scope, 'keyboard: Tab from the box goes to its toolbar', tool.inToolbar, JSON.stringify(tool));
    let next = tool;
    for (let i = 0; i < 6 && next.inToolbar; i++) { await page.keyboard.press('Tab'); await page.waitForTimeout(80); next = await focused(page); }
    check(scope, 'keyboard: Tab from the toolbar\'s last button goes on to the next part, and the edit is kept', !!next.src && next.src !== TITLE && !next.inToolbar
      && await title(page).evaluate(el => el.classList.contains('kiln-modified') && el.getAttribute('role') === 'button' && !el.isContentEditable), JSON.stringify(next));
    const venue = await tabTo(page, f => f.src === VENUE, 10) || await focused(page);
    await page.keyboard.press('Space'); await page.waitForTimeout(200);
    await page.keyboard.press('End'); await page.keyboard.type(' Hall');
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    const back = await focused(page);
    check(scope, 'keyboard: Esc throws the typing away and the keyboard stays on the part', back.src === VENUE && back.role === 'button' && !back.editing && back.label === 'Edit Venue: Hill Chapel'
      && (await page.locator(`[data-kiln-source="${VENUE}"]`).textContent()) === 'Hill Chapel' && !(await page.locator('#kiln-toolbar').count()), JSON.stringify({ venue, back }));
    await publish(page);
    const sent = JSON.stringify(worker.commits);
    check(scope, 'keyboard: what is published is the typed words, nothing the editor added for the keyboard', worker.commits.length === 1 && /Interfaith Worship Service at noon/.test(sent) && !/tabindex|aria-|data-kiln-focus|role/.test(sent), sent.slice(0, 200));
  });
  await visit({ mode: 'suggest' }, async ({ page, shot }) => {
    await page.evaluate(() => document.activeElement?.blur());
    const at = await tabTo(page, f => f.src === TITLE);
    check(scope, 'keyboard: a read-only part is reached too, and says why it can\'t be changed', !!at && at.role === 'button' && /^Title: Interfaith Worship Service\. A suggestion can’t be made to this text yet/.test(at.label || '') && at.ring !== 'none', JSON.stringify(at));
    await page.keyboard.press('Enter'); await page.waitForTimeout(250);
    check(scope, 'keyboard: Enter on it puts the same words on the status line as a click, and takes no typing', /A suggestion can’t be made to this text yet/.test(await statusLine(page)) && !(await focused(page)).editing, await statusLine(page));
    await shot('generated-keyboard-locked');
  });

  // ── Search & jump ──────────────────────────────────────────────────────────
  await visit({}, async ({ page, shot }) => {
    await press(page.locator('#kiln-fab')); await page.waitForTimeout(300);
    await press(page.locator('#kiln-palette-btn'));
    await page.locator('#kiln-pal-list .kiln-pal-item').first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1800);
    const rows = await page.evaluate(() => { const out = []; let sec = ''; for (const n of document.querySelectorAll('#kiln-pal-list > *')) { if (n.classList.contains('kiln-pal-sec')) sec = n.textContent; else if (n.classList.contains('kiln-pal-item')) out.push(`${sec}: ${n.querySelector('.kiln-pal-name')?.textContent}`); } return out; });
    const listed = rows.filter(r => r.startsWith('Pages: ')).map(r => r.slice(7));
    check(scope, 'Search & jump lists the site\'s real pages, the one behind a parameter route included', JSON.stringify(listed) === JSON.stringify([AT, `${AT}about/`, `${AT}events/one/`]), listed.join(' '));
    check(scope, 'never the sign-in page, a repository path, or a route the built site does not have', !listed.some(p => /kiln|public|pricing|\.astro/.test(p)), listed.join(' '));
    check(scope, 'and the fields that can be edited on this page', rows.some(r => r === 'On this page: Title · One') && rows.some(r => r === 'On this page: Heading · Home'), rows.filter(r => r.startsWith('On this page')).join(' | '));
    await shot('generated-search');
  });

  // ── a suggest-only editor ──────────────────────────────────────────────────
  await visit({ mode: 'suggest' }, async ({ page, worker, shot }) => {
    const line = await statusLine(page);
    check(scope, 'a suggest-only editor reads at once that suggestions cannot be made on this page', /Suggestions can’t be made here yet, because the site builds this page from its content files\.$/.test(line), line);
    const fields = await page.evaluate(() => ({ editable: document.querySelectorAll('[data-kiln-source].kiln-field:not(.kiln-source-locked)').length, readOnly: document.querySelectorAll('[data-kiln-source].kiln-source-locked').length }));
    check(scope, 'no field invites typing; each is read-only', fields.editable === 0 && fields.readOnly === 5, JSON.stringify(fields));
    await press(title(page));
    await page.waitForTimeout(350);
    check(scope, 'a click on one says why, and it takes no typing', /A suggestion can’t be made to this text yet/.test(await statusLine(page)) && !(await title(page).evaluate(el => el.isContentEditable)), await statusLine(page));
    const menu = await menuWords(page);
    check(scope, 'no "Suggest changes" is offered, in the menu or beside the pencil', !menu.some(t => /Suggest|Publish/.test(t)) && !(await page.locator('#kiln-publish-quick').isVisible().catch(() => false)), menu.join(' | '));
    check(scope, 'and the worker was never asked to save anything', worker.commits.length === 0);
    await shot('generated-suggest-only');
  });

  // ── a comment-only editor ──────────────────────────────────────────────────
  await visit({ mode: 'review', features: ['comments'] }, async ({ page, worker, shot }) => {
    const line = await statusLine(page);
    check(scope, 'a comment-only editor reads that comments cannot be left on this page, and nothing about outlines', /Comments can’t be left here yet, because the site builds this page from its content files\.$/.test(line) && !/outlined/.test(line), line);
    const menu = await menuWords(page);
    check(scope, 'the menu offers neither Comments nor Publish, and no heading with nothing under it', !menu.some(t => /Comments|Publish|This page/.test(t)), menu.join(' | '));
    check(scope, 'and no comment is asked of the worker, which would refuse it', !worker.asked.some(a => /\/comments/.test(a)), worker.asked.filter(a => /comments/.test(a)).join(', '));
    await shot('generated-comment-only');
  });
}

/**
 * Formatted text on a generated page ("formatted"): an entry's body that
 * Astro made from Markdown, with a list, a table and code, on a site whose
 * worker takes Markdown back. The person clicks the text and gets the same
 * toolbar as on a plain HTML site, bolds a word, adds a list item, finds the
 * table says why it takes no typing, and Esc puts typing back. What reaches
 * the worker is the file's own Markdown with only those lines changed. The
 * page and the file are the real ones in test/fixtures/astro-formatted.
 */
async function runFormatted(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} formatted   `;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  const AT = '/uicheck-formatted/';
  const FILE = 'src/content/posts/spring-fair.md';
  const FIX = path.join(path.dirname(path.dirname(new URL(import.meta.url).pathname)), 'test', 'fixtures', 'astro-formatted');
  const src = readFileSync(path.join(FIX, 'src', 'content', 'posts', 'spring-fair.md'), 'utf8');
  const body = src.slice(src.indexOf('\n---\n', 4) + 5);
  const built = readFileSync(path.join(FIX, 'built', 'spring-fair.html'), 'utf8');
  const inner = /<body>([\s\S]*)<\/body>/.exec(built)[1];
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Spring fair</title><style>body{font:17px/1.55 system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:0 16px 220px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}pre{overflow:auto}</style></head><body>${inner}<script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body></html>`;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
  await context.addInitScript(([repo]) => {
    try { localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' })); localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ }
  }, [REPO]);
  const worker = { commits: [], reads: 0 };
  const blocked = [];
  await context.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(b) });
    if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', mode: 'source', adapter: 'astro', styles: [] };` });
    if (u.origin === ORIGIN && u.pathname === AT) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    if (u.origin === ORIGIN && u.pathname.startsWith(AT)) return route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' });
    if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (u.origin !== WORKER) return refuse(route, blocked);
    const p = decodeURIComponent(u.pathname);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
    if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: null, mode: null } });
    if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'], sourceWas: true, sourceMarkdown: true });
    if (p === '/source/read') { worker.reads++; const b = JSON.parse(req.postData()); return b.pointer === '/body' ? json({ value: body, sha: 'f'.repeat(40) }) : json({ error: 'pointer not found in source' }, 404); }
    if (p === '/source/commit') {
      const b = JSON.parse(req.postData());
      worker.commits.push(b);
      return json({ ok: true, file: b.file, commit: { sha: 'c'.repeat(40), parent: 'b'.repeat(40) }, applied: b.edits.map(e => e.key), skipped: [] });
    }
    if (p.startsWith(`/gh/repos/${REPO}/git/trees/`)) return json({ tree: ['astro.config.mjs', FILE].map(x => ({ path: x, type: 'blob' })) });
    if (p.endsWith('/status')) return json({ total_count: 0 });
    if (p.includes('/deployments')) return json([]);
    if (p === '/comments' || p === '/comments/counts') return json({ error: 'bad path' }, 400);
    return json({ message: 'Not Found' }, 404);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const boxes = [];
  page.on('dialog', async (d) => { boxes.push(d.message()); await d.dismiss().catch(() => {}); });
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const statusLine = () => page.evaluate(() => { const el = document.getElementById('kiln-status'); return el && !el.hidden ? el.textContent.trim() : ''; });
  /** Put the caret in (or select) the words `w` inside the element matching `sel`. */
  const selectWords = (sel, w, collapseToEnd = false) => page.evaluate(([s, word, end]) => {
    const root = document.querySelector(s);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.data.indexOf(word);
      if (at === -1) continue;
      const r = document.createRange();
      r.setStart(n, end ? at + word.length : at);
      r.setEnd(n, at + word.length);
      const selection = getSelection(); selection.removeAllRanges(); selection.addRange(r);
      return true;
    }
    return false;
  }, [sel, w, collapseToEnd]);
  try {
    await page.goto(`${ORIGIN}${AT}`, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);
    const text = page.locator(`[data-kiln-source="${FILE}#/body"]`);
    check(scope, 'the formatted text is offered for editing, not read-only', await text.evaluate(el => el.classList.contains('kiln-source-rich') && !el.classList.contains('kiln-source-locked')));

    // No mouse: Tab reaches the text, Enter opens it with the same toolbar, Tab goes to it, Esc comes back and keeps nothing.
    await page.evaluate(() => document.activeElement?.blur());
    const kf = () => page.evaluate(() => { const a = document.activeElement; return { src: a?.getAttribute('data-kiln-source'), role: a?.getAttribute('role'), label: a?.getAttribute('aria-label'),
      editing: !!a?.isContentEditable, inToolbar: !!a?.closest('#kiln-toolbar'), toolbar: document.querySelector('#kiln-toolbar')?.getAttribute('aria-label') || null }; });
    let kat = null;
    for (let i = 0; i < 60 && kat?.src !== `${FILE}#/body`; i++) { await page.keyboard.press('Tab'); kat = await kf(); }
    check(scope, 'keyboard: Tab reaches the formatted text, as a button named for it', kat?.role === 'button' && /^Edit Text: /.test(kat.label || ''), JSON.stringify(kat));
    const before = await text.innerText();
    await page.keyboard.press('Enter');
    await page.locator('#kiln-toolbar').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    const kopen = await kf();
    check(scope, 'keyboard: Enter opens it for typing, a text box with its text tools named', kopen.editing && kopen.role === 'textbox' && kopen.label === 'Text' && kopen.toolbar === 'Text tools: Text', JSON.stringify(kopen));
    await page.keyboard.type('zz');
    await page.keyboard.press('Tab'); await page.waitForTimeout(80);
    check(scope, 'keyboard: Tab from the text goes to its toolbar', (await kf()).inToolbar);
    await page.keyboard.press('Shift+Tab'); await page.waitForTimeout(80);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    const kback = await kf();
    check(scope, 'keyboard: Esc puts typing back as it was and the keyboard stays on the text', kback.src === `${FILE}#/body` && kback.role === 'button' && !kback.editing && (await text.innerText()) === before && !(await page.locator('#kiln-toolbar').count()), JSON.stringify(kback));

    // The toolbar is the one a plain HTML site has, without what Markdown cannot hold.
    await press(text.locator('p').first());
    await page.locator('#kiln-toolbar').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(300);
    const buttons = await page.evaluate(() => [...document.querySelectorAll('#kiln-toolbar [data-cmd]')].map(b => b.dataset.cmd));
    check(scope, 'the toolbar has bold, italic, both lists, link and the format menu', ['bold', 'italic', 'insertUnorderedList', 'insertOrderedList', 'link'].every(c => buttons.includes(c)) && await page.locator('#kiln-toolbar .kiln-style-select').count() === 1, buttons.join(' '));
    check(scope, 'and nothing Markdown cannot hold: no underline, no upload, no site styles, no section history', !['underline', 'img', 'doc', 'hist'].some(c => buttons.includes(c)) && await page.locator('#kiln-toolbar optgroup[label="Site styles"]').count() === 0, buttons.join(' '));
    check(scope, 'the file was read once, to match the page to it', worker.reads === 1, `reads ${worker.reads}`);
    const tb = await box(page.locator('#kiln-toolbar'));
    check(scope, 'the toolbar fits the screen', tb.left >= 0 && tb.right <= size.width + 0.5, `${Math.round(tb.left)}–${Math.round(tb.right)}`);
    const table = text.locator('table');
    check(scope, 'the table is kept as the file has it: it takes no typing', await table.evaluate(t => t.getAttribute('contenteditable') === 'false' && /^b\d+$/.test(t.getAttribute('data-kiln-keep') || '')));
    await shot('formatted-toolbar');

    // Bold one word with the toolbar.
    await selectWords(`[data-kiln-source="${FILE}#/body"] p`, 'green');
    await press(page.locator('#kiln-toolbar [data-cmd="bold"]'));
    await page.waitForTimeout(150);
    // A new item at the end of the list: Enter after "Food", then the words.
    await selectWords(`[data-kiln-source="${FILE}#/body"] > ul > li:last-child`, 'Food', true);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Games');
    await page.waitForTimeout(150);
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(300);
    check(scope, 'Done keeps it on the page as an edit waiting to be published', await text.evaluate(el => el.classList.contains('kiln-modified') && !el.isContentEditable && /Games/.test(el.textContent)));

    // A click on the table says why it takes no typing.
    await press(table.locator('td').first());
    await page.waitForTimeout(250);
    check(scope, 'a click on the table says why it is kept as it is, where a phone can see it', /table/i.test(await statusLine()), await statusLine());

    // Esc puts typing back.
    await press(text.locator('h2'));
    await page.locator('#kiln-toolbar').waitFor({ state: 'visible', timeout: 5000 });
    await selectWords(`[data-kiln-source="${FILE}#/body"] h2`, 'Getting there', true);
    await page.keyboard.type(' quickly');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    check(scope, 'Esc puts back what was typed since the text was opened, and keeps the earlier edit', await text.evaluate(el => !/quickly/.test(el.textContent) && /Games/.test(el.textContent) && !el.isContentEditable));

    // Publish: the file's Markdown, with only those two lines changed.
    await press(page.locator('#kiln-publish-quick'));
    await page.waitForTimeout(450);
    const sheet = await page.locator('.kiln-pubsheet').innerText().catch(() => '');
    await shot('formatted-sheet');
    check(scope, 'the publish sheet names the text and shows its words, not Markdown', /Text/.test(sheet) && /Food\s+Games/.test(sheet) && !/\*\*/.test(sheet), sheet.replace(/\s+/g, ' ').slice(0, 160));
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1300);
    const sent = worker.commits[0]?.edits?.[0];
    check(scope, 'one commit to the entry\'s file, its body as Markdown', worker.commits.length === 1 && worker.commits[0].file === FILE && sent?.pointer === '/body' && typeof sent.value === 'string');
    const was = body.split('\n');
    const now = String(sent?.value || '').split('\n');
    const removed = was.filter(l => !now.includes(l));
    const added = now.filter(l => !was.includes(l));
    check(scope, 'only the bolded line and the new item changed, in the file\'s own style', JSON.stringify(removed) === JSON.stringify(['The **spring fair** is on the green, from ten until four. Entry is'])
      && JSON.stringify(added) === JSON.stringify(['The **spring fair** is on the **green**, from ten until four. Entry is', '- Games']), JSON.stringify({ removed, added }).slice(0, 220));
    check(scope, 'the table, the code and the reference link went back byte for byte', ['| 10:00 | Doors open  |', "const open = '10:00';", '[c]: mailto:fair@example.org', 'Take the 12 bus to the church.  '].every(l => now.includes(l)));
    check(scope, 'the edit says the Markdown it was made from, so a change made since is not written over', sent?.was === body);
    await shot('formatted-published');
  } finally {
    check(scope, 'no script errors, no browser box, nothing outside the local server', errors.length === 0 && boxes.length === 0 && blocked.length === 0, [...errors, ...boxes, ...blocked].join(' | ').slice(0, 200));
    await context.close();
  }
}

/**
 * Pictures and link addresses on a generated page ("media"): an Astro entry
 * with a picture Astro's image() checks, a link whose words and address are
 * two fields, a link whose address is a field, and a picture inside the
 * Markdown text, on a site that publishes its schema. The person replaces
 * both pictures and describes one, changes both addresses (and is told why a
 * page address will not do where the site wants a full one), and is told why
 * a title is too long. What reaches the repository: the pictures first, in
 * the folder the entry keeps them in, then the entry naming them. The page,
 * the file and the schema are the real ones in test/fixtures/astro-media.
 */
async function runMedia(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} media       `;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  const AT = '/uicheck-media/';
  const FILE = 'src/content/posts/spring-fair.md';
  const FIX = path.join(path.dirname(path.dirname(new URL(import.meta.url).pathname)), 'test', 'fixtures', 'astro-media');
  const src = readFileSync(path.join(FIX, 'src', 'content', 'posts', 'spring-fair.md'), 'utf8');
  const body = src.slice(src.indexOf('\n---\n', 4) + 5);
  const fm = { '/frontmatter/cover': './images/green.png', '/frontmatter/banner': '/img/hall.png', '/body': body };
  const built = readFileSync(path.join(FIX, 'built', 'spring-fair.html'), 'utf8');
  const inner = /<body>([\s\S]*)<\/body>/.exec(built)[1];
  const assets = {
    '/kiln-schema.json': ['application/json', readFileSync(path.join(FIX, 'built', 'kiln-schema.json'))],
    '/img/hall.png': ['image/png', readFileSync(path.join(FIX, 'public', 'img', 'hall.png'))],
  };
  for (const f of readdirSync(path.join(FIX, 'built', '_astro'))) assets[`/_astro/${f}`] = ['image/webp', readFileSync(path.join(FIX, 'built', '_astro', f))];
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Spring fair</title><style>body{font:17px/1.55 system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:0 16px 220px}img{display:block;width:240px;height:auto;margin:10px 0;background:#eee}a{display:inline-block;margin:6px 12px 6px 0}</style></head><body>${inner}<script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body></html>`;
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
  await context.addInitScript(([repo]) => {
    try { localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' })); localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ }
  }, [REPO]);
  const worker = { commits: [], reads: [], order: [], blobs: 0, tree: [] };
  const blocked = [];
  await context.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(b) });
    if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', mode: 'source', adapter: 'astro', styles: [] };` });
    if (u.origin === ORIGIN && u.pathname === AT) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    if (u.origin === ORIGIN && assets[u.pathname]) return route.fulfill({ contentType: assets[u.pathname][0], body: assets[u.pathname][1] });
    if (u.origin === ORIGIN && u.pathname.startsWith(AT)) return route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' });
    if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (u.origin !== WORKER) return refuse(route, blocked);
    const p = decodeURIComponent(u.pathname);
    const m = req.method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
    if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: null, mode: null } });
    if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'], sourceWas: true, sourceMarkdown: true, sourceMedia: true });
    if (p === '/source/read') {
      const b = JSON.parse(req.postData());
      worker.reads.push(b.pointer);
      return b.pointer in fm ? json({ value: fm[b.pointer], sha: 'f'.repeat(40) }) : json({ error: 'pointer not found in source' }, 404);
    }
    if (p === '/source/commit') {
      const b = JSON.parse(req.postData());
      worker.order.push('source');
      worker.commits.push(b);
      return json({ ok: true, file: b.file, commit: { sha: 'c'.repeat(40), parent: 'b'.repeat(40) }, applied: b.edits.map(e => e.key), skipped: [] });
    }
    const gh = `/gh/repos/${REPO}`;
    if (p === `${gh}/git/ref/heads/main` && m === 'GET') return json({ object: { sha: 'a'.repeat(40) } });
    if (p.startsWith(`${gh}/git/commits/`) && m === 'GET') return json({ sha: 'a'.repeat(40), tree: { sha: 't'.repeat(40) } });
    if (p === `${gh}/git/blobs` && m === 'POST') { worker.blobs++; return json({ sha: String(worker.blobs).padStart(40, '0') }); }
    if (p === `${gh}/git/trees` && m === 'POST') { worker.tree = JSON.parse(req.postData()).tree.map(t => t.path); return json({ sha: 'e'.repeat(40) }); }
    if (p === `${gh}/git/commits` && m === 'POST') return json({ sha: 'd'.repeat(40) });
    if (p === `${gh}/git/refs/heads/main` && m === 'PATCH') { worker.order.push('pictures'); return json({ object: { sha: 'd'.repeat(40) } }); }
    if (p.startsWith(`${gh}/git/trees/`)) return json({ tree: ['astro.config.mjs', FILE].map(x => ({ path: x, type: 'blob' })) });
    if (p.endsWith('/status')) return json({ total_count: 0 });
    if (p.includes('/deployments')) return json([]);
    if (p === '/comments' || p === '/comments/counts') return json({ error: 'bad path' }, 400);
    return json({ message: 'Not Found' }, 404);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const boxes = [];
  page.on('dialog', async (d) => { boxes.push(d.message()); await d.dismiss().catch(() => {}); });
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const statusLine = () => page.evaluate(() => { const el = document.getElementById('kiln-status'); return el && !el.hidden ? el.textContent.trim() : ''; });
  // A picture from this device: a small PNG, made here.
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 48;
    const x = c.getContext('2d'); x.fillStyle = '#3a7'; x.fillRect(0, 0, 64, 48); x.fillStyle = '#fd3'; x.fillRect(8, 8, 20, 20);
    const b = await new Promise(r => c.toBlob(r, 'image/png'));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  const upload = async (name) => {
    const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
    await press(page.locator('#kiln-toolbar [data-act="replace"]'));
    await (await chooser).setFiles({ name, mimeType: 'image/png', buffer: Buffer.from(png) });
    // A replaced picture is described next (describe-picture.js): the question is answered as a person in a hurry would.
    await page.locator('#kiln-describe').waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
    if (await page.locator('#kiln-describe').count()) { await press(page.locator('#kiln-describe-go')); await page.waitForTimeout(300); }
    await page.waitForFunction(() => /Picture added/.test(document.getElementById('kiln-status')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  };
  try {
    await page.goto(`${ORIGIN}${AT}`, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);
    const cover = page.locator(`img[data-kiln-source^="${FILE}#/frontmatter/cover"]`);
    check(scope, 'the picture Astro checks is offered for replacing, not read-only', await cover.evaluate(el => el.classList.contains('kiln-field') && !el.classList.contains('kiln-source-locked')));

    // No mouse: Tab reaches the picture, Enter opens its toolbar with the keyboard on it, Esc puts it away and comes back.
    await page.evaluate(() => document.activeElement?.blur());
    const kfocused = () => page.evaluate(() => {
      const a = document.activeElement;
      return { tag: a?.tagName.toLowerCase(), src: a?.getAttribute('data-kiln-source'), role: a?.getAttribute('role'), label: a?.getAttribute('aria-label'), act: a?.getAttribute('data-act'),
        inToolbar: !!a?.closest('#kiln-toolbar'), toolbar: document.querySelector('#kiln-toolbar')?.getAttribute('aria-label') || null, ring: a?.matches(':focus-visible') ? getComputedStyle(a).outlineStyle : 'none' };
    });
    let kat = null;
    for (let i = 0; i < 60 && !(kat?.src || '').startsWith(`${FILE}#/frontmatter/cover`); i++) { await page.keyboard.press('Tab'); kat = await kfocused(); }
    check(scope, 'keyboard: Tab reaches the picture, named as one with its description, with a ring', kat?.role === 'button' && kat.label === 'Change picture: Cover. The green with stalls' && kat.ring !== 'none', JSON.stringify(kat));
    await page.keyboard.press('Enter');
    await page.locator('#kiln-toolbar [data-act="replace"]').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(150);
    const kopen = await kfocused();
    check(scope, 'keyboard: Enter opens its toolbar, named, with the keyboard on its first button', kopen.inToolbar && kopen.act === 'replace' && kopen.toolbar === 'Picture tools: Cover', JSON.stringify(kopen));
    // The next button is Crop, and then the box for the description.
    await page.keyboard.press('Tab'); const kcrop = await kfocused(); await page.keyboard.press('Tab'); const kalt = await kfocused();
    check(scope, 'keyboard: Tab goes on to Crop and then to the description', kcrop.act === 'crop' && kalt.act === 'alt', JSON.stringify([kcrop.act, kalt.act]));
    await page.keyboard.type('typed and dropped');
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    const kback = await kfocused();
    check(scope, 'keyboard: Esc puts the toolbar away, keeps nothing typed, and the keyboard is back on the picture', !kback.inToolbar && !(await page.locator('#kiln-toolbar').count()) && (kback.src || '').startsWith(`${FILE}#/frontmatter/cover`)
      && await cover.evaluate(el => !el.classList.contains('kiln-modified') && el.getAttribute('alt') === 'The green with stalls'), JSON.stringify(kback));

    // Replace it, and describe it.
    await press(cover);
    await page.locator('#kiln-toolbar [data-act="replace"]').waitFor({ state: 'visible', timeout: 5000 });
    check(scope, 'its toolbar has Replace picture and the description the file holds', await page.locator('#kiln-toolbar [data-act="alt"]').inputValue() === 'The green with stalls');
    check(scope, 'the file was read to find the folder its pictures are kept in', worker.reads.includes('/frontmatter/cover'), worker.reads.join(' '));
    const tb = await box(page.locator('#kiln-toolbar'));
    check(scope, 'the toolbar fits the screen', tb.left >= 0 && tb.right <= size.width + 0.5, `${Math.round(tb.left)}–${Math.round(tb.right)}`);
    await upload('Fête on the green.png');
    check(scope, 'the new picture shows at once, without the old responsive files', await cover.evaluate(el => el.getAttribute('src').startsWith('blob:') && !el.hasAttribute('srcset')), await statusLine());
    await page.locator('#kiln-toolbar [data-act="alt"]').fill('Stalls on the green at noon');
    await shot('media-picture');
    await press(page.locator('#kiln-toolbar [data-act="done"]'));
    await page.waitForTimeout(250);
    check(scope, 'Done keeps the picture and its description as edits waiting to be published', await cover.evaluate(el => el.classList.contains('kiln-modified') && el.getAttribute('alt') === 'Stalls on the green at noon'));

    // A title longer than the site's schema takes is not kept, and that is said.
    const title = page.locator(`h1[data-kiln-source^="${FILE}#/frontmatter/title"]`);
    await press(title);
    await page.keyboard.type(' and a great deal more that goes on for far too long for any page heading at all');
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(250);
    check(scope, 'a title longer than the site takes is not kept, and the line says the limit', /at most 80 characters/.test(await statusLine()) && await title.innerText() === 'Spring fair', await statusLine());

    // The link: its address beside its words. A page address is not a full one.
    const cta = page.locator('a.cta');
    await press(cta);
    await page.locator('#kiln-toolbar [data-act="href"]').waitFor({ state: 'visible', timeout: 5000 });
    check(scope, 'a link offers its address beside its words', await page.locator('#kiln-toolbar [data-act="href"]').inputValue() === 'https://example.com/book');
    await page.locator('#kiln-toolbar [data-act="href"]').fill('/book');
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(250);
    check(scope, 'a page address where the site wants a full one is not kept, and that is said', /full web address/.test(await statusLine()) && await cta.getAttribute('href') === 'https://example.com/book', await statusLine());
    await press(cta);
    await page.locator('#kiln-toolbar [data-act="href"]').fill('https://example.com/stalls');
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(250);
    check(scope, 'a full address is kept, and the link goes there on the page', await cta.getAttribute('href') === 'https://example.com/stalls' && await cta.evaluate(el => el.classList.contains('kiln-modified')));

    // A link whose address is the field: only the address is typed.
    const site = page.locator('a.site');
    await press(site);
    await page.locator('#kiln-toolbar [data-act="href"]').waitFor({ state: 'visible', timeout: 5000 });
    check(scope, 'a link whose address is the field takes no typing in its words', await site.evaluate(el => !el.isContentEditable) && await page.locator('#kiln-toolbar [data-act="href"]').inputValue() === 'https://example.com');
    await page.locator('#kiln-toolbar [data-act="href"]').fill('https://example.org/fair');
    await page.locator('#kiln-toolbar [data-act="href"]').press('Enter');
    await page.waitForTimeout(250);
    check(scope, 'Enter keeps the address', await site.getAttribute('href') === 'https://example.org/fair' && await site.innerText() === 'Our website');

    // A picture inside the text, replaced from within the text.
    const stalls = page.locator('.post-body img[alt="Stalls on the green"]');
    await press(stalls);
    await page.locator('#kiln-toolbar [data-act="replace"]').waitFor({ state: 'visible', timeout: 5000 });
    check(scope, 'a picture in the text opens its own toolbar, with its description', await page.locator('#kiln-toolbar [data-act="alt"]').inputValue() === 'Stalls on the green');
    await upload('stalls.png');
    await press(page.locator('#kiln-toolbar [data-act="done"]'));
    await page.locator('#kiln-toolbar .kiln-tb-save').waitFor({ state: 'visible', timeout: 5000 });
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(300);
    check(scope, 'Done on the text keeps it as an edit', await page.locator('.post-body').evaluate(el => el.classList.contains('kiln-modified')));

    // Publish: the pictures first, in the entry's own picture folder, then the entry.
    await press(page.locator('#kiln-publish-quick'));
    await page.waitForTimeout(450);
    const sheet = await page.locator('.kiln-pubsheet').innerText().catch(() => '');
    await shot('media-sheet');
    check(scope, 'the publish sheet shows the new picture, its description and both addresses', /New picture: fete-on-the-green-/.test(sheet) && /Picture description/.test(sheet) && (sheet.match(/Link goes to/g) || []).length === 2, sheet.replace(/\s+/g, ' ').slice(0, 200));
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1500);
    check(scope, 'the pictures were committed first, then the entry', worker.order.join(' ') === 'pictures source', worker.order.join(' '));
    check(scope, 'both pictures went in the folder the entry keeps its pictures in, as WebP', worker.tree.length === 2 && worker.tree.every(t => /^src\/content\/posts\/images\/(fete-on-the-green|stalls)-[a-z0-9]+\.webp$/.test(t)), worker.tree.join(' '));
    const edits = Object.fromEntries((worker.commits[0]?.edits || []).map(e => [e.pointer, e]));
    const coverFile = worker.tree.find(t => /fete/.test(t)) || '';
    check(scope, 'the cover names its new picture the way the file names pictures', edits['/frontmatter/cover']?.value === `./images/${coverFile.split('/').pop()}` && edits['/frontmatter/cover']?.type === 'image' && edits['/frontmatter/cover']?.was === './images/green.png', JSON.stringify(edits['/frontmatter/cover']));
    check(scope, 'the description and both addresses went as their own fields', edits['/frontmatter/coverAlt']?.value === 'Stalls on the green at noon' && edits['/frontmatter/cta/href']?.value === 'https://example.com/stalls' && edits['/frontmatter/website']?.value === 'https://example.org/fair' && !edits['/frontmatter/title']);
    const was = body.split('\n');
    const now = String(edits['/body']?.value || '').split('\n');
    const removed = was.filter(l => !now.includes(l));
    const added = now.filter(l => !was.includes(l));
    const stallsFile = worker.tree.find(t => /stalls/.test(t)) || '';
    check(scope, 'in the text only the picture\'s line changed, its title kept', JSON.stringify(removed) === JSON.stringify(['![Stalls on the green](./images/green.png "The green at noon")'])
      && JSON.stringify(added) === JSON.stringify([`![Stalls on the green](./images/${stallsFile.split('/').pop()} "The green at noon")`]), JSON.stringify({ removed, added }).slice(0, 220));
    await shot('media-published');
  } finally {
    check(scope, 'no script errors, no browser box, nothing outside the local server', errors.length === 0 && boxes.length === 0 && blocked.length === 0, [...errors, ...boxes, ...blocked].join(' | ').slice(0, 200));
    await context.close();
  }
}

/**
 * Entries on a generated page ("entries"): the list Astro built from a
 * collection, and one entry's own page, on a site whose worker adds, removes,
 * lists and schedules entries. The person moves an entry down, adds one from
 * the collection's schema (told what is missing first; a name that is taken
 * is passed over), removes one after the editor's own question, opens the
 * draft that the list does not show and schedules it, publishes the new
 * order, then on the entry's page goes back to an earlier version from
 * History and changes the description in Page settings. The pages, the files
 * and the schema are the real ones in test/fixtures/astro-entries.
 */
async function runEntries(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} entries     `;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  const AT = '/uicheck-entries/';
  const DIR = 'src/content/posts';
  const FIX = path.join(path.dirname(path.dirname(new URL(import.meta.url).pathname)), 'test', 'fixtures', 'astro-entries');
  const files = Object.fromEntries(readdirSync(path.join(FIX, 'src', 'content', 'posts')).map(f => [`${DIR}/${f}`, readFileSync(path.join(FIX, 'src', 'content', 'posts', f), 'utf8')]));
  const front = (text) => {
    const fm = /^---\n([\s\S]*?)\n---/.exec(text)[1];
    const out = {};
    for (const line of fm.split('\n')) {
      const m = /^([A-Za-z]+):\s*(.*)$/.exec(line);
      if (!m) continue;
      out[m[1]] = m[2] === 'true' ? true : m[2] === 'false' ? false : /^\d+$/.test(m[2]) ? Number(m[2]) : m[2];
    }
    return out;
  };
  const schema = readFileSync(path.join(FIX, 'built', 'kiln-schema.json'));
  const pageOf = (name) => {
    const built = readFileSync(path.join(FIX, 'built', name), 'utf8');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${/<head>([\s\S]*?)<\/head>/.exec(built)[1]}<style>body{font:17px/1.55 system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:0 16px 220px}ul.posts{list-style:none;padding:0}ul.posts li{border:1px solid #ddd;border-radius:10px;padding:10px 14px;margin:10px 0}</style></head><body>${/<body>([\s\S]*)<\/body>/.exec(built)[1]}<script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body></html>`;
  };
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
  await context.addInitScript(([repo]) => {
    try { localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' })); localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ }
  }, [REPO]);
  const worker = { created: [], removed: [], commits: [], schedules: [], reverts: [], taken: new Set([`${DIR}/autumn-fair-crafts.md`]) };
  const blocked = [];
  await context.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(b) });
    if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', mode: 'source', adapter: 'astro', styles: [] };` });
    if (u.origin === ORIGIN && u.pathname === `${AT}posts/`) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: pageOf('posts.html') });
    if (u.origin === ORIGIN && u.pathname === `${AT}posts/spring-fair/`) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: pageOf('spring-fair.html') });
    if (u.origin === ORIGIN && u.pathname === '/kiln-schema.json') return route.fulfill({ contentType: 'application/json', body: schema });
    if (u.origin === ORIGIN && u.pathname.startsWith(AT)) return route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' });
    if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (u.origin !== WORKER) return refuse(route, blocked);
    const p = decodeURIComponent(u.pathname);
    const m = req.method();
    const body = () => JSON.parse(req.postData() || '{}');
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
    if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: ['newpost', 'history', 'schedule', 'pagesettings', 'draft'], mode: null } });
    if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'], sourceWas: true, sourceMarkdown: true, sourceMedia: true, sourceEntries: true });
    const commit = (n) => ({ sha: String(n).padStart(40, 'c'), parent: 'b'.repeat(40) });
    if (p === '/source/fields') {
      const b = body();
      if (!files[b.file]) return json({ error: 'content file no longer exists' }, 404);
      const text = b.at ? files[b.file].replace('The village spring fair', 'The spring fair') : files[b.file];
      return json({ format: 'yaml', fields: front(text), body: text.split('\n---\n')[1] || '', sha: 'f'.repeat(40) });
    }
    if (p === '/source/read') { const b = body(); return json({ value: String(front(files[b.file] || '')[b.pointer.split('/').pop()] ?? ''), sha: 'f'.repeat(40) }); }
    if (p === '/source/create') {
      const b = body();
      if (worker.taken.has(b.file) || files[b.file]) return json({ error: 'a file with that name is already there' }, 409);
      worker.created.push(b);
      return json({ ok: true, file: b.file, commit: commit(1) });
    }
    if (p === '/source/remove') { worker.removed.push(body().file); return json({ ok: true, file: body().file, commit: commit(2) }); }
    if (p === '/source/history') {
      const b = body();
      if (b.folder) return json({ versions: [] });
      return json({ versions: [
        { sha: 'a1'.padEnd(40, '1'), parent: 'a0'.padEnd(40, '0'), when: '2026-10-05T10:00:00Z', who: 'Sam', what: 'Kiln: update src/content/posts/spring-fair.md' },
        { sha: 'a0'.padEnd(40, '0'), parent: null, when: '2026-09-01T09:00:00Z', who: 'Site Owner', what: 'Add the spring fair' },
      ] });
    }
    if (p === '/source/revert') { worker.reverts.push(body()); return json({ ok: true, file: body().file, commit: commit(3) }); }
    if (p === '/source/commit') { const b = body(); worker.commits.push(b); return json({ ok: true, file: b.file, commit: commit(4 + worker.commits.length), applied: b.edits.map(e => e.key), skipped: [] }); }
    if (p === '/schedule' && m === 'POST') { worker.schedules.push(body()); return json({ ok: true, id: 'e'.repeat(32), at: Date.parse(body().at) }); }
    if (p === '/schedules') return json({ schedules: [] });
    const gh = `/gh/repos/${REPO}`;
    if (p.startsWith(`${gh}/git/trees/`)) return json({ tree: Object.keys(files).map(x => ({ path: x, type: 'blob' })), truncated: false });
    if (p.startsWith(`${gh}/commits/`) && p.endsWith('/status')) return json({ state: 'success', total_count: 1, statuses: [{ state: 'success' }] });
    if (p.includes('/deployments')) return json([]);
    if (p === '/comments' || p === '/comments/counts') return json({ error: 'bad path' }, 400);
    return json({ message: 'Not Found' }, 404);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const boxes = [];
  page.on('dialog', async (d) => { boxes.push(d.message()); await d.dismiss().catch(() => {}); });
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
  const statusLine = () => page.evaluate(() => { const el = document.getElementById('kiln-status'); return el && !el.hidden ? el.textContent.trim() : ''; });
  const modalText = () => page.locator('#kiln-modal').innerText().catch(() => '');
  const button = (text) => page.locator('#kiln-modal button', { hasText: text }).first();
  const menuItem = async (id) => { await press(page.locator('#kiln-fab')); await page.waitForTimeout(350); await press(page.locator(`#${id}`)); };
  try {
    await page.goto(`${ORIGIN}${AT}posts/`, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);
    const items = page.locator('ul.posts > li');
    check(scope, 'each entry in the list has its own Entry button', await page.locator('ul.posts > li > .kiln-entry-ctl').count() === 2);
    check(scope, 'and the list has a way to add one', await page.locator('.kiln-entry-add').count() === 1);
    const ctl = await box(page.locator('ul.posts > li > .kiln-entry-ctl').first());
    check(scope, 'the Entry button is on screen and big enough to press', ctl.left >= 0 && ctl.right <= size.width && ctl.height >= (phone ? 36 : 20), `${Math.round(ctl.left)}–${Math.round(ctl.right)} × ${Math.round(ctl.height)}`);

    // No mouse: Tab reaches each entry's controls by name; Enter opens the entry's box, whose actions are buttons; Esc comes back.
    await page.evaluate(() => document.activeElement?.blur());
    const kf = () => page.evaluate(() => { const a = document.activeElement; return { cls: a?.className || '', label: a?.getAttribute('aria-label') || a?.textContent.trim(), tag: a?.tagName.toLowerCase() }; });
    let kat = null;
    for (let i = 0; i < 60 && !/kiln-entry-ctl/.test(kat?.cls || ''); i++) { await page.keyboard.press('Tab'); kat = await kf(); }
    check(scope, 'keyboard: Tab reaches an entry\'s button, named for the entry', kat?.tag === 'button' && kat.label === 'Entry: Spring fair', JSON.stringify(kat));
    await page.keyboard.press('Enter');
    await page.locator('#kiln-modal .kiln-entry-acts button').first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    const acts = await page.evaluate(() => [...document.querySelectorAll('#kiln-modal .kiln-entry-acts button')].map(b => ({ name: (b.getAttribute('aria-label') || b.textContent).trim(), tab: b.tabIndex })));
    check(scope, 'keyboard: Enter opens its box, where move, copy, draft and remove are buttons with names', ['Make it a draft', 'Move down', 'Copy', 'Remove'].every(t => acts.some(a => a.name.includes(t) && a.tab >= 0)), JSON.stringify(acts));
    await page.keyboard.press('Escape'); await page.waitForTimeout(250);
    const kback = await kf();
    check(scope, 'keyboard: Esc closes it and the keyboard is back on the entry\'s button', !(await page.locator('#kiln-modal').count()) && kback.label === 'Entry: Spring fair', JSON.stringify(kback));
    for (let i = 0; i < 60 && !/kiln-entry-add/.test(kat?.cls || ''); i++) { await page.keyboard.press('Tab'); kat = await kf(); }
    check(scope, 'keyboard: and "Add an entry" is reached by name too', /kiln-entry-add/.test(kat?.cls || '') && /^Add an entry to /.test(kat.label), JSON.stringify(kat));

    // Move the first entry down.
    await press(items.nth(0).locator('.kiln-entry-ctl'));
    await page.locator('#kiln-modal .kiln-entry-acts button').first().waitFor({ state: 'visible', timeout: 5000 });
    const panel = await modalText();
    await shot('entries-panel');
    check(scope, 'the entry\'s box says it is on the site and offers what can be done', /On the site\./.test(panel) && ['Make it a draft', 'Move down', 'Copy', 'History', 'Remove'].every(t => panel.includes(t)) && !panel.includes('Move up'), panel.replace(/\s+/g, ' ').slice(0, 160));
    await press(button('Move down'));
    await page.waitForTimeout(400);
    check(scope, 'moving it down shows the new order on the page at once', (await items.nth(0).innerText()).includes('Summer fete') && (await items.nth(1).innerText()).includes('Spring fair'));

    // Add an entry: what is missing is said first; a name that is taken is passed over.
    await press(page.locator('.kiln-entry-add'));
    await page.locator('#kiln-ne-title').waitFor({ state: 'visible', timeout: 5000 });
    check(scope, 'the new-entry box asks for the title and the date the schema requires, and starts it as a draft', await page.locator('#kiln-ne-date').count() === 1 && await page.locator('#kiln-ne-draft').isChecked());
    await page.locator('#kiln-ne-title').fill('Autumn fair: crafts');
    await press(page.locator('#kiln-ne-go'));
    await page.waitForTimeout(250);
    check(scope, 'without a date it says the date is needed, and adds nothing', /Date is needed/.test(await modalText()) && worker.created.length === 0, (await modalText()).replace(/\s+/g, ' ').slice(-80));
    await page.locator('#kiln-ne-date').fill('2026-09-26');
    await shot('entries-new');
    await press(page.locator('#kiln-ne-go'));
    await page.waitForTimeout(900);
    const made = worker.created[0];
    check(scope, 'the entry is made under a name from its title that is not taken, as a draft', made?.file === `${DIR}/autumn-fair-crafts-2.md` && made.fields.title === 'Autumn fair: crafts' && made.fields.date === '2026-09-26' && made.fields.draft === true, JSON.stringify(made));
    check(scope, 'and the line says where to find it', /as a draft/.test(await statusLine()), await statusLine());

    // Remove one, asked in the editor's own box.
    await press(items.nth(0).locator('.kiln-entry-ctl'));
    await button('Remove').waitFor({ state: 'visible', timeout: 5000 });
    await press(button('Remove'));
    await page.waitForTimeout(300);
    const asked = await modalText();
    check(scope, 'removing asks first, in the editor\'s own box, and says History brings it back', /Remove “Summer fete”\?/.test(asked) && /History can bring it back/.test(asked), asked.replace(/\s+/g, ' ').slice(0, 160));
    await press(page.locator('#kiln-modal button', { hasText: /^Remove$/ }));
    await page.waitForTimeout(700);
    check(scope, 'it is removed in one commit, and dimmed on the page until the site has rebuilt', JSON.stringify(worker.removed) === JSON.stringify([`${DIR}/summer-fete.md`]) && await items.nth(0).evaluate(el => el.classList.contains('kiln-entry-removed')));
    check(scope, 'and the entry\'s box is put away', await page.locator('#kiln-modal').count() === 0);

    // The draft the list does not show, from Entries & drafts; scheduled.
    await menuItem('kiln-entries');
    await page.locator('#kiln-el-list .kiln-inv-row').first().waitFor({ state: 'visible', timeout: 5000 });
    const listed = await page.locator('#kiln-el-list').innerText();
    await shot('entries-list');
    check(scope, 'Entries & drafts lists the collection with its draft first', /^Autumn walk\s+Draft/.test(listed.trim()) && /Spring fair/.test(listed), listed.replace(/\s+/g, ' ').slice(0, 120));
    await press(page.locator('#kiln-el-list .kiln-inv-row').first().locator('button'));
    await button('Put it on the site later').waitFor({ state: 'visible', timeout: 5000 });
    check(scope, 'the draft\'s box says it is a draft', /A draft: it is not on the site\./.test(await modalText()));
    await press(button('Put it on the site later'));
    await page.locator('#kiln-es-at').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('#kiln-es-at').fill(inDays(-1, '09:00'));
    await press(page.locator('#kiln-es-go'));
    await page.waitForTimeout(250);
    check(scope, 'a time that has passed is not sent, and the box says which times can be picked', worker.schedules.length === 0 && /Pick a time from now on, up to a year ahead\./.test(await modalText()), (await modalText()).replace(/\s+/g, ' ').slice(-120));
    const entryAt = inDays(20, '09:00');
    await page.locator('#kiln-es-at').fill(entryAt);
    await press(page.locator('#kiln-es-go'));
    await page.waitForTimeout(500);
    const sched = worker.schedules[0];
    check(scope, 'scheduling hands the worker the draft mark to take off, at that time', sched?.source?.file === `${DIR}/autumn-walk.md` && sched.source.edits[0].pointer === '/frontmatter/draft' && sched.source.edits[0].value === false && sched.at === new Date(entryAt).toISOString() && /Scheduled/.test(await modalText()), JSON.stringify(sched).slice(0, 200));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Edits to content files can wait for a time of their own.
    await menuItem('kiln-schedule');
    await page.waitForTimeout(250);
    const later = await modalText();
    check(scope, '"Schedule for later…" is in the menu while edits to content files wait', /Publish (?:this edit|these \d+ edits) later/.test(later), later.replace(/\s+/g, ' ').slice(0, 160));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    // Publish the new order.
    await press(page.locator('#kiln-publish-quick'));
    await page.waitForTimeout(450);
    const sheet = await page.locator('.kiln-pubsheet').innerText().catch(() => '');
    check(scope, 'the publish sheet says the entry moved, in words, and nothing of the one that was removed', (sheet.match(/Moved in the list\./g) || []).length === 1, sheet.replace(/\s+/g, ' ').slice(0, 160));
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1200);
    const orders = Object.fromEntries(worker.commits.map(c => [c.file.split('/').pop(), c.edits.map(e => [e.pointer, e.value])]));
    check(scope, 'one commit, with the new order of the entry that is still there', JSON.stringify(orders) === JSON.stringify({ 'spring-fair.md': [['/frontmatter/order', 2]] }), JSON.stringify(orders));

    // The entry's own page: History and Page settings.
    worker.commits.length = 0;
    await page.goto(`${ORIGIN}${AT}posts/spring-fair/`, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);
    check(scope, 'on its own page the entry has its Entry button too', await page.locator('article > .kiln-entry-ctl').count() === 1);
    await menuItem('kiln-history');
    await page.locator('#kiln-sh-list .kiln-hist-row').first().waitFor({ state: 'visible', timeout: 5000 });
    const hist = await page.locator('#kiln-sh-list').innerText();
    await shot('entries-history');
    check(scope, 'History lists the versions of the page\'s file, newest first, with who made them', /now/.test(hist) && /Sam/.test(hist) && /Site Owner/.test(hist), hist.replace(/\s+/g, ' ').slice(0, 160));
    await press(page.locator('#kiln-sh-list .kiln-hist-row').nth(1).locator('button', { hasText: 'Preview' }));
    await page.locator('#kiln-pv .kiln-pv-fields').waitFor({ state: 'visible', timeout: 5000 });
    check(scope, 'Preview shows that version\'s fields and text', /The spring fair, from ten until four/.test(await page.locator('#kiln-pv').innerText()));
    await press(page.locator('#kiln-pv-back'));
    await page.waitForTimeout(300);
    check(scope, 'going back asks first, in the editor\'s own box', /Go back to this version\?/.test(await modalText()));
    await press(page.locator('#kiln-modal button', { hasText: /^Go back to this$/ }));
    await page.waitForTimeout(600);
    check(scope, 'and puts the file back as it was at that version', worker.reverts[0]?.file === `${DIR}/spring-fair.md` && worker.reverts[0]?.toSha === 'a0'.padEnd(40, '0'), JSON.stringify(worker.reverts[0]));

    await menuItem('kiln-pagesettings');
    await page.locator('#kiln-sp-title').waitFor({ state: 'visible', timeout: 5000 });
    check(scope, 'Page settings shows the entry\'s title, description and social picture', await page.locator('#kiln-sp-title').inputValue() === 'Spring fair' && /from ten until four/.test(await page.locator('#kiln-sp-desc').inputValue()) && /social\.png/.test(await page.locator('#kiln-sp-picname').innerText()));
    await page.locator('#kiln-sp-desc').fill('x'.repeat(170));
    await press(page.locator('#kiln-sp-go'));
    await page.waitForTimeout(250);
    check(scope, 'a description longer than the schema takes is not published, and that is said', /at most 160 characters/.test(await page.locator('#kiln-sp-said').innerText()) && worker.commits.length === 0);
    await page.locator('#kiln-sp-desc').fill('The village spring fair, with stalls from ten until four.');
    await shot('entries-settings');
    await press(page.locator('#kiln-sp-go'));
    await page.waitForTimeout(1200);
    const sent = worker.commits[0]?.edits || [];
    check(scope, 'Publish sends the new description, and only that, to the entry\'s file', worker.commits.length === 1 && worker.commits[0].file === `${DIR}/spring-fair.md` && sent.length === 1 && sent[0].pointer === '/frontmatter/description' && sent[0].value === 'The village spring fair, with stalls from ten until four.', JSON.stringify(worker.commits).slice(0, 200));
  } finally {
    check(scope, 'no script errors, no browser box, nothing outside the local server', errors.length === 0 && boxes.length === 0 && blocked.length === 0, [...errors, ...boxes, ...blocked].join(' | ').slice(0, 200));
    await context.close();
  }
}

/**
 * The site owner with an owner session ("owner"): the GitHub token stays on
 * the worker, played here by this script as the owner-sessions contract says.
 * The owner arrives with #kiln-owner=…; the browser keeps a session and no
 * token; nothing is asked of api.github.com, every GitHub call goes to the
 * worker's /gh/ with X-Kiln-Session; an edit is published, People & access
 * opens, Sign out ends the session on the worker. A session the worker has
 * ended says so, while editing and on page load, and "Sign in again" asks
 * the worker to keep the token. An owner signed in the old way is moved
 * over with one /auth/adopt when the worker keeps owner sessions, and keeps
 * working the old way, straight to GitHub, with a worker that does not.
 */
const SHOTS_ASK = process.env.SHOTS_ASK || '';   // a folder for a picture of the question
async function runOwner(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} owner       `;
  const WORKER = 'https://worker.invalid';
  const GITHUB = 'https://api.github.com';
  const REPO = 'acme/site';
  const S1 = '1'.repeat(64), S2 = '2'.repeat(64), S3 = '3'.repeat(64), S4 = '4'.repeat(64);
  const DAY = 24 * 3600 * 1000;
  const source = await (await fetch(URL_ARG)).text();
  const file = new URL(URL_ARG).pathname.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html');
  const words = async (locator) => ((await locator.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

  /** One browser, with the worker this script plays. `seed`: kiln_admin as stored before the first page. */
  async function open({ seed = null, ownerSessions = true } = {}) {
    const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
    await context.addInitScript(([seed]) => {
      try {
        if (sessionStorage.getItem('ui_check_seeded')) return;
        sessionStorage.setItem('ui_check_seeded', '1');
        localStorage.setItem('kiln_guide', '1');
        if (seed) localStorage.setItem('kiln_admin', JSON.stringify(seed));
      } catch { /* ignore */ }
    }, [seed]);
    const w = { known: new Set([S1]), puts: [], github: [], gh: [], bearer: [], adopt: [], logout: [], people: [], logins: [], blocked: [], release: [], current: source, sha: 'sha0' };
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const h = req.headers();
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
      if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
      }
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (req.method() === 'OPTIONS' && (u.origin === WORKER || u.origin === GITHUB)) {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session, Accept', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS' } });
      }
      let p = decodeURIComponent(u.pathname);
      if (u.origin === GITHUB) {
        // Every request the page makes to GitHub itself is counted. Only the old way answers it.
        w.github.push(`${req.method()} ${p}`);
        if (ownerSessions || h.authorization !== 'Bearer ghu_old') return json({ message: 'Bad credentials' }, 401);
        p = `/gh${p}`;
      } else if (u.origin === 'https://raw.githubusercontent.com' && /^\/kilncms\/kiln\/release\//.test(p)) {
        // The owner's check for a newer Kiln release: a public file, read with no sign-in.
        w.release.push(h.authorization || h['x-kiln-session'] || '');
        return route.abort();
      } else if (u.origin !== WORKER) return refuse(route, w.blocked);
      else if (h.authorization) w.bearer.push(`${req.method()} ${p}`);   // a GitHub token sent to the worker
      const session = h['x-kiln-session'] || '';
      const signedIn = u.origin === GITHUB || w.known.has(session);
      if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'], ...(ownerSessions && { ownerSessions: true }) });
      if (p === '/auth/login') {
        w.logins.push(Object.fromEntries(u.searchParams));
        w.known.add(S4);
        return route.fulfill({ status: 302, headers: { Location: `${ORIGIN}${u.searchParams.get('return_to') || '/'}#${new URLSearchParams({ 'kiln-owner': S4, 'kiln-login': 'robin', 'kiln-exp': String(Date.now() + 180 * DAY) })}` } });
      }
      if (p === '/auth/adopt') {
        w.adopt.push(JSON.parse(req.postData() || '{}'));
        if (!ownerSessions) return json({ error: 'Not Found' }, 404);
        w.known.add(S2);
        return json({ ok: true, session: S2, login: 'robin', exp: Date.now() + 180 * DAY });
      }
      if (p === '/auth/logout') { w.logout.push(session); w.known.delete(session); return json({ ok: true }); }
      if (p === '/auth/session' && w.sessionAnswer) return json(w.sessionAnswer.body, w.sessionAnswer.status);
      if (p === '/auth/session') return signedIn ? json({ ok: true, role: 'owner', login: 'robin', repo: REPO, exp: Date.now() + 180 * DAY }) : json({ code: 'signin_ended' }, 401);
      if (!signedIn && !(u.origin === WORKER && h.authorization === 'Bearer ghu_old')) return json({ code: 'signin_ended' }, 401);
      if (p === '/presence') return json({ ok: true, others: [], online: [], scope: null });
      if (p === '/admin/people') { w.people.push(session); return json({ ok: true, googleConfigured: true, people: [] }); }
      if (!p.startsWith('/gh/')) return json({ ok: true, items: [], comments: [], suggestions: [], schedules: [] });
      if (u.origin === WORKER) w.gh.push({ path: p, session });
      if (p === '/gh/user') return json({ login: 'robin' });
      if (p === `/gh/repos/${REPO}/contents/${file}`) {
        if (req.method() === 'GET') return json({ sha: w.sha, content: Buffer.from(w.current).toString('base64') });
        const body = JSON.parse(req.postData());
        w.puts.push(body);
        w.current = Buffer.from(body.content, 'base64').toString();
        w.sha = `sha${w.puts.length}`;
        return json({ commit: { sha: `commit${w.puts.length}` }, content: {} });
      }
      if (p === `/gh/repos/${REPO}/git/ref/heads/main`) return json({ object: { sha: 'head' } });
      if (p.includes('/deployments')) return json([]);
      if (p.endsWith('/status')) return json({ total_count: 0 });
      return json({ message: 'Not Found' }, 404);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('dialog', (d) => d.accept());
    return { context, page, w, errors };
  }
  const press = (page, locator) => (phone ? locator.tap() : locator.click());
  const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('kiln_admin') || 'null'));
  const tokenAnywhere = (page) => page.evaluate(() => {
    const all = [location.href, ...Object.keys(localStorage).map(k => localStorage.getItem(k)), ...Object.keys(sessionStorage).map(k => sessionStorage.getItem(k))].join('\n');
    return /ghu_|kiln-token|"token"/.test(all);
  });
  const started = async (page) => { await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(700); };
  const menu = async (page, id) => {
    const bar = page.locator(`#${id}`).filter({ visible: true }).first();
    if (!(await bar.count())) { await press(page, page.locator('#kiln-fab')); await page.waitForTimeout(300); }
    await press(page, page.locator(`#${id}`).filter({ visible: true }).first());
  };
  const editAndPublish = async (page, typed) => {
    const heading = page.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first();
    await heading.scrollIntoViewIfNeeded();
    await press(page, heading);
    await page.keyboard.type(typed);
    await press(page, page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page, page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.waitForTimeout(500);
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page, page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1800);
    return heading;
  };

  // ── a new sign-in: the worker comes back with a session ────────────────────
  {
    const { context, page, w, errors } = await open();
    await page.goto(`${URL_ARG}#${new URLSearchParams({ 'kiln-owner': S1, 'kiln-login': 'robin', 'kiln-exp': String(Date.now() + 180 * DAY) })}`, { waitUntil: 'load' });
    // Nobody pressed a sign-in button in this browser: the page asks, and holds nothing until it is told yes.
    const ask = page.locator('#kiln-entry');
    check(scope, 'a sign-in nobody asked for here is asked about first', /Sign in to edit\?/.test(await words(ask)) && (await stored(page)) === null && (await page.locator('#kiln-fab').count()) === 0, await words(ask));
    if (SHOTS_ASK) await page.screenshot({ path: `${SHOTS_ASK}/ask-${size.width}.png` });
    await press(page, ask.getByRole('button', { name: 'Not now' }));
    await ask.waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});   // the page loads again
    check(scope, 'Not now leaves the page as a visitor sees it', (await ask.count()) === 0 && (await stored(page)) === null);
    await page.goto('about:blank');
    await page.goto(`${URL_ARG}#${new URLSearchParams({ 'kiln-owner': S1, 'kiln-login': 'robin', 'kiln-exp': String(Date.now() + 180 * DAY) })}`, { waitUntil: 'load' });
    await press(page, ask.getByRole('button', { name: /^Sign in/ }));
    await started(page);
    const kept = await stored(page);
    check(scope, 'the editor starts for the owner signed in with a session', (await page.locator('#kiln-fab').count()) === 1);
    check(scope, 'the browser keeps the session, the name and the repository, and no GitHub token', JSON.stringify(Object.keys(kept || {}).sort()) === '["exp","login","repo","session"]' && kept.session === S1 && kept.repo === REPO && kept.login === 'robin', JSON.stringify(kept));
    check(scope, 'no token in the address, in localStorage or in sessionStorage, and the address is cleaned', !(await tokenAnywhere(page)) && !/kiln-/.test(page.url()), page.url());
    await editAndPublish(page, ' Owner words');
    check(scope, 'an edit is published through the worker', w.puts.length === 1 && Buffer.from(w.puts[0].content, 'base64').toString().includes('Owner words'), `${w.puts.length} writes`);
    await menu(page, 'kiln-invite');
    await page.waitForTimeout(900);
    const list = await words(page.locator('#kiln-people-list'));
    check(scope, 'People & access opens with the session', w.people.length >= 1 && w.people.every(s => s === S1) && /Nobody yet/.test(list), `${w.people.join(',').slice(0, 20)} ${list}`);
    if (await page.locator('#kiln-modal').count()) await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check(scope, 'every GitHub call went to the worker with the session', w.gh.length > 0 && w.gh.every(g => g.session === S1), `${w.gh.length} calls`);
    check(scope, 'nothing was asked of api.github.com, and no GitHub token was sent to the worker', w.github.length === 0 && w.bearer.length === 0, [...w.github, ...w.bearer].slice(0, 3).join(', '));
    await menu(page, 'kiln-signout');
    await page.waitForTimeout(1200);
    check(scope, 'Sign out ends the session on the worker and forgets it here', JSON.stringify(w.logout) === JSON.stringify([S1]) && (await stored(page)) === null && !w.known.has(S1), JSON.stringify(w.logout));

    // signed in again by address; the worker ends the session while an edit is unpublished
    w.known.add(S3);
    await page.evaluate(() => localStorage.setItem('kiln_began', Date.now()));   // as a press on a sign-in button leaves it
    await page.goto('about:blank');
    await page.goto(`${URL_ARG}#${new URLSearchParams({ 'kiln-owner': S3, 'kiln-login': 'robin', 'kiln-exp': String(Date.now() + 180 * DAY) })}`, { waitUntil: 'load' });
    await started(page);
    w.known.delete(S3);
    const heading = await editAndPublish(page, ' Kept words');
    const dialog = await words(page.locator('#kiln-modal .kiln-modal-card'));
    const line = await words(page.locator('#kiln-status'));
    check(scope, 'a session the worker ended: Publish says the sign-in has ended, and the edit stays', (/Your sign-in has ended/.test(line) || /sign-in has ended|Sign in again/.test(dialog)) && (await words(heading)).includes('Kept words') && w.puts.length === 1, `${line} | ${dialog.slice(0, 120)}`);
    if (await page.locator('#kiln-modal').count()) await page.keyboard.press('Escape');
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server and the worker was needed, but the public release check, which is sent no sign-in', w.blocked.length === 0 && w.github.length === 0 && w.release.every(x => x === ''), w.blocked.slice(0, 3).join(', '));
    await context.close();
  }

  // ── page load with a session the worker no longer has ──────────────────────
  {
    const { context, page, w } = await open({ seed: { session: '9'.repeat(64), login: 'robin', repo: REPO, exp: Date.now() + DAY } });
    await page.goto(URL_ARG, { waitUntil: 'load' });
    const notice = page.locator('#kiln-notice');
    await notice.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(scope, 'page load: an ended session says so, as for an editor, and is dropped', (await words(notice.locator('p').first())) === 'Your sign-in to edit this site has ended, so please sign in again with GitHub.' && (await stored(page)) === null && (await page.locator('#kiln-fab').count()) === 0, await words(notice));
    if (await notice.count()) {
      await press(page, notice.getByRole('button', { name: 'Sign in again' }));
      await page.waitForTimeout(400);
      await started(page).catch(() => {});
      const asked = w.logins[0] || {};
      check(scope, '"Sign in again" asks the worker to keep the token, for this repository, and comes back signed in', asked.keep === 'server' && asked.repo === REPO && (await stored(page))?.session === S4 && (await page.locator('#kiln-fab').count()) === 1, JSON.stringify(asked));
    }
    await context.close();
  }

  // ── page load while GitHub is out of the worker's reach, or this address is refused: the session is kept ──
  for (const [status, code] of [[503, 'github_unreachable'], [403, 'owner_origin']]) {
    const { context, page, w } = await open({ seed: { session: S1, login: 'robin', repo: REPO, exp: Date.now() + DAY } });
    w.sessionAnswer = { status, body: { code, error: 'Not now.' } };
    await page.goto(URL_ARG, { waitUntil: 'load' });
    const notice = page.locator('#kiln-notice');
    await notice.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    const said = await words(notice);
    check(scope, `page load answered ${status} ${code}: the session is kept and nothing says the sign-in has ended`, (await stored(page))?.session === S1 && !/has ended/.test(said) && said.length > 0, said.slice(0, 120));
    await context.close();
  }

  // ── signed in the old way, and the worker keeps owner sessions ─────────────
  {
    const { context, page, w, errors } = await open({ seed: { token: 'ghu_old', sid: 's1', exp: Date.now() + 8 * 3600 * 1000 } });
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await started(page);
    const kept = await stored(page);
    check(scope, 'the old sign-in is moved over with one /auth/adopt, which is sent the token, the renewal id and the repository', w.adopt.length === 1 && w.adopt[0].token === 'ghu_old' && w.adopt[0].sid === 's1' && w.adopt[0].repo === REPO, JSON.stringify(w.adopt));
    check(scope, 'afterwards the browser keeps the session and no token', kept?.session === S2 && !('token' in (kept || {})) && !('sid' in (kept || {})) && !(await tokenAnywhere(page)), JSON.stringify(kept));
    check(scope, 'after moving over, nothing is asked of api.github.com', w.github.length === 0 && w.gh.length > 0 && w.gh.every(g => g.session === S2), w.github.slice(0, 3).join(', '));
    await page.reload({ waitUntil: 'load' });
    await started(page);
    check(scope, 'the next page asks nothing more of /auth/adopt', w.adopt.length === 1);
    check(scope, 'no script errors (moved over)', errors.length === 0, errors.join(' | ').slice(0, 200));
    await context.close();
  }

  // ── signed in the old way, and the worker keeps no owner sessions ──────────
  {
    const { context, page, w, errors } = await open({ seed: { token: 'ghu_old', sid: 's1', exp: Date.now() + 8 * 3600 * 1000 }, ownerSessions: false });
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await started(page);
    const kept = await stored(page);
    check(scope, 'with an older worker nothing is moved, and the editor works the old way, straight to GitHub', w.adopt.length === 0 && kept?.token === 'ghu_old' && w.github.some(g => g === 'GET /user') && w.gh.length === 0, JSON.stringify({ adopt: w.adopt.length, github: w.github.length }));
    await editAndPublish(page, ' Old way');
    check(scope, 'an edit is published the old way', w.puts.length === 1, `${w.puts.length} writes`);
    check(scope, 'no script errors (the old way)', errors.length === 0, errors.join(' | ').slice(0, 200));
    await context.close();
  }
}

/** The width and height a JPEG says it has, read from its own header. */
function jpegSize(b) {
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1])) return { height: b[i + 5] * 256 + b[i + 6], width: b[i + 7] * 256 + b[i + 8] };
    i += 2 + b[i + 2] * 256 + b[i + 3];
  }
  return null;
}

/**
 * The page opened by an invited editor on a real (not sandbox) site, or with
 * `sandbox` by a visitor of the demo. The worker is played here: `w.current`
 * is the page's file, `w.puts` every write of it, `w.files` the other files.
 */
async function asInvited(browser, size, source, { keys = [], scopeMode = null, sandbox = false, owner = false, site = null } = {}) {
  const phone = size.width < 600, WORKER = 'https://worker.invalid', REPO = 'acme/site';
  const pagePath = new URL(URL_ARG).pathname, file = pagePath.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html');
  const b64 = (text) => Buffer.from(text).toString('base64');
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
  // `owner`: signed in as the site's owner. `site`: its other pages, path → text, for what reads them all.
  await context.addInitScript(([repo, signedIn, owner]) => { try { if (owner) localStorage.setItem('kiln_admin', JSON.stringify({ session: 'a'.repeat(64), login: 'robin', repo, exp: Date.now() + 9e9 })); else if (signedIn) localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' })); localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } }, [REPO, !sandbox, owner]);
  const w = { puts: [], current: source, files: new Map(Object.entries(site || {}).map(([p, t]) => [p, Buffer.from(t)])), blobs: [], tree: [], commits: [] };
  await context.route('**/*', async (route) => {
    const req = route.request(), u = new URL(req.url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
    if (!sandbox && u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
    if (u.origin === ORIGIN && u.pathname === pagePath && req.method() === 'GET') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: w.current });
    if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    // the player and the map, played here: a page that says which one it is
    if (/youtube|vimeo|google|openstreetmap|calendly/.test(u.hostname) && req.frame().parentFrame()) return route.fulfill({ contentType: 'text/html', body: `<body style="margin:0;background:#223;color:#fff;font:600 16px sans-serif;display:grid;place-items:center;height:100vh">${u.hostname}</body>` });
    if (u.origin !== WORKER) return route.abort();
    const p = decodeURIComponent(u.pathname);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE' } });
    if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys, features: ['pagesettings', 'history', 'draft', 'makeeditable'], mode: scopeMode } });
    if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'], ...(owner && { ownerSessions: true }) });
    if (owner && p === '/auth/session') return json({ ok: true, login: 'robin', exp: Date.now() + 9e9 });
    if (site && req.method() === 'GET' && p.startsWith(`/gh/repos/${REPO}/git/trees/`)) return json({ tree: [{ type: 'blob', path: file, sha: `sha${w.puts.length}` }, ...[...w.files].map(([path, b]) => ({ type: 'blob', path, sha: `f${path}${b.length}` }))] });
    if (site && req.method() === 'GET' && w.files.has(p.slice(`/gh/repos/${REPO}/contents/`.length))) { const path = p.slice(`/gh/repos/${REPO}/contents/`.length), b = w.files.get(path); return json({ sha: `f${path}${b.length}`, content: b.toString('base64') }); }
    if (p === `/gh/repos/${REPO}/contents/${file}`) {
      if (req.method() === 'GET') return json({ sha: `sha${w.puts.length}`, content: b64(w.current) });
      const body = JSON.parse(req.postData());
      w.puts.push(body);
      w.current = Buffer.from(body.content, 'base64').toString();
      return json({ commit: { sha: `commit${w.puts.length}` }, content: {} });
    }
    // Several files in one commit: the blobs, the tree that names them, the commit, and the branch moved to it.
    const at = `/gh/repos/${REPO}/git`, said = () => JSON.parse(req.postData() || '{}');
    if (p.startsWith(`${at}/ref/`)) return json({ object: { sha: 'head' } });
    if (p.startsWith(`${at}/commits/`)) return json({ sha: 'head', tree: { sha: 'tree' } });
    if (p === `${at}/blobs`) { const b = said(); w.blobs.push(Buffer.from(b.content, b.encoding === 'base64' ? 'base64' : 'utf8')); return json({ sha: `blob${w.blobs.length - 1}` }, 201); }
    if (p === `${at}/trees`) { w.tree.push(...said().tree); return json({ sha: 'tree1' }, 201); }
    if (p === `${at}/commits`) { w.commits.push(said().message); return json({ sha: 'commit1', tree: { sha: 'tree1' } }, 201); }
    if (p.startsWith(`${at}/refs/`)) {
      for (const t of w.tree.splice(0)) { const bytes = t.sha ? w.blobs[Number(t.sha.slice(4))] : Buffer.from(t.content); if (t.path === file) { w.current = bytes.toString(); w.puts.push(t); } else w.files.set(t.path, bytes); }
      return json({ object: { sha: 'commit1' } });
    }
  const other = p.startsWith(`/gh/repos/${REPO}/contents/`) ? p.slice(`/gh/repos/${REPO}/contents/`.length) : '';
    if (other && req.method() === 'PUT') { w.files.set(other, Buffer.from(JSON.parse(req.postData()).content, 'base64')); return json({ commit: { sha: `file${w.files.size}` }, content: {} }); }
    if (p.includes('/deployments')) return json([]);
    if (p.endsWith('/status')) return json({ total_count: 0 });
    return json({ message: 'Not Found' }, 404);
  });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL_ARG, { waitUntil: 'load' });
  await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(700);
  return { context, page, w, errors };
}

/**
 * Videos and maps ("videos and maps"): a video that was on the page before
 * Kiln is changed, a video and a map are added, one is taken away, everything
 * goes back and forth with Undo, and what is written to the file is that and
 * nothing else, and is taken by the service from an invited editor.
 */
async function runVideosMaps(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} videos and maps  `;
  const OLD = '<div class="old-video"><iframe width="560" height="315" src="https://www.youtube.com/embed/aaaaaaaaaaa?si=x&amp;rel=0" title="Our tour" frameborder="0" style="max-width:100%" allowfullscreen></iframe></div>';
  const source = (await (await fetch(URL_ARG)).text()).replace(/(<main\b[^>]*>)/, `$1\n<section style="padding:90px 20px 20px">${OLD}</section>\n`);
  check(scope, 'the page this is run on has a <main> to put a video in', source.includes(OLD));
  const NEW = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ';
  const press = async (page, l) => { await l.scrollIntoViewIfNeeded(); await (phone ? l.tap() : l.click()); };
  const card = (page) => page.locator('#kiln-modal .kiln-modal-card');
  const shot = async (page, step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `frames-${step}-${size.width}.png`) }); };
  const open = (how) => asInvited(browser, size, source, how);
  const change = (page) => page.locator('.kiln-frame-change').filter({ visible: true });
  const sources = (page) => page.evaluate(() => [...document.querySelectorAll('iframe')].filter(f => !f.closest('#kiln-modal, .kiln-blk-card')).map(f => f.getAttribute('src')));
  const said = async (page) => ((await page.locator('#kiln-frame-say').innerText().catch(() => '')) || '').trim();
  const undo = async (page, back = true) => { await page.evaluate((b) => document.getElementById(b ? 'kiln-undo-btn' : 'kiln-redo-btn').click(), back); await page.waitForTimeout(200); };
  /** "Add a section", one kind of it, at the end of the page. */
  let asked = '';
  const add = async (page, kind) => {
    if (!(await page.locator('#kiln-addsection').filter({ visible: true }).count())) { await press(page, page.locator('#kiln-fab')); await page.waitForTimeout(300); }
    await press(page, page.locator('#kiln-addsection').filter({ visible: true }).first());
    await press(page, card(page).locator('label.kiln-role', { has: page.locator(`input[value="${kind}"]`) }));
    if (kind === 'video') await shot(page, '3-kinds');
    asked = await page.locator('input[name="kiln-add-kind"]').evaluateAll(xs => xs.map(x => x.value).join());
    await press(page, page.locator('#kiln-add-go'));
    await press(page, page.locator('#kiln-spot-end'));
    await page.locator('#kiln-frame-link').waitFor({ state: 'visible', timeout: 5000 });
  };

  {
    const { context, page, w, errors } = await open();
    const first = change(page).first();
    check(scope, 'a video that was there before Kiln has "Change video" on it', (await change(page).count()) === 1 && (await first.innerText()) === 'Change video');
    await first.scrollIntoViewIfNeeded();
    const b = await box(first), h = await hit(first), f = await box(page.locator('.old-video iframe'));
    check(scope, 'the button is on the video, can be pressed, and is large enough for a finger', h.ok && b.left >= f.left - 1 && b.top >= f.top - 1 && b.bottom <= f.bottom && (!phone || b.height >= 44), `${h.why || ''} ${JSON.stringify(b)}`);
    await shot(page, '1-button');
    await press(page, first);
    const link = page.locator('#kiln-frame-link');
    check(scope, 'the dialog holds the link a person knows, and what the video is called', (await link.inputValue()) === 'https://www.youtube.com/watch?v=aaaaaaaaaaa' && (await page.locator('#kiln-frame-name').inputValue()) === 'Our tour', await link.inputValue());
    check(scope, 'the keyboard is in the link', await link.evaluate(e => document.activeElement === e));
    await link.fill('https://example.com/a-film');
    await press(page, page.locator('#kiln-frame-go'));
    check(scope, 'a link that is no video is refused where it was typed, and the dialog stays', /not a link to a video/.test(await said(page)) && (await link.count()) === 1, await said(page));
    await link.fill('https://youtu.be/dQw4w9WgXcQ?si=abc');
    await page.waitForTimeout(900);
    check(scope, 'the video is shown in the dialog before it goes on the page', (await page.locator('.kiln-frame-see iframe').getAttribute('src')) === NEW && (await said(page)) === '');
    const fit = await sideways(page), in44 = await card(page).locator('button, input').evaluateAll(xs => xs.filter(x => x.getBoundingClientRect().height && x.getBoundingClientRect().height < 40).map(x => x.id || x.textContent));
    check(scope, 'the dialog fits the screen', fit.sw === fit.cw && (!phone || !in44.length), `${fit.who} ${in44}`);
    await shot(page, '2-change');
    await press(page, page.locator('#kiln-frame-go'));
    check(scope, 'the page shows the other video', (await sources(page))[0] === NEW, (await sources(page)).join(' '));
    await undo(page);
    check(scope, 'Undo shows the first one again, with its name', (await sources(page))[0].includes('aaaaaaaaaaa') && (await page.locator('.old-video iframe').getAttribute('title')) === 'Our tour');
    await undo(page, false);
    check(scope, 'and Redo the other', (await sources(page))[0] === NEW);

    await add(page, 'video');
    await link.fill('https://vimeo.com/123456789');
    await page.locator('#kiln-frame-name').fill('A tour of our kitchen');
    await page.waitForTimeout(800);
    await shot(page, '4-add-video');
    await press(page, page.locator('#kiln-frame-go'));
    await page.waitForTimeout(500);
    check(scope, 'the new video is on the page under its heading, with its own button', (await sources(page)).at(-1) === 'https://player.vimeo.com/video/123456789?dnt=1' && (await page.locator('.kiln-added h2').last().innerText()).toLowerCase() === 'a tour of our kitchen' && (await change(page).count()) === 2, (await sources(page)).join(' '));
    await page.locator('.kiln-added').last().scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
    await shot(page, '5-video-on-page');
    await add(page, 'map');
    check(scope, 'an invited editor is not offered a booking page', asked === 'gallery,events,video,map', asked);
    check(scope, 'the map asks for an address', /Address/.test(await card(page).innerText()));
    await link.fill('12 Main St, Atlanta');
    await page.waitForTimeout(800);
    await shot(page, '6-add-map');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    const MAP = 'https://www.google.com/maps?q=12%20Main%20St%2C%20Atlanta&output=embed';
    check(scope, 'Enter adds the map', (await sources(page)).at(-1) === MAP);
    await page.locator('.kiln-added').last().scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
    await shot(page, '7-map-on-page');
    // One that waits for Publish itself is changed in its own text.
    await press(page, page.locator('.kiln-frame-change', { hasText: 'Change map' }));
    await link.fill('34 Oak Ave, Atlanta');
    await press(page, page.locator('#kiln-frame-go'));
    check(scope, 'a map that is not published yet can be changed too', (await sources(page)).at(-1).includes('34%20Oak'));

    await page.waitForTimeout(300);
    await press(page, page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    const sheet = page.locator('.kiln-ps, #kiln-modal').filter({ visible: true }).first();
    await sheet.waitFor({ state: 'visible', timeout: 5000 });
    const words = (await sheet.innerText()).replace(/\s+/g, ' ');
    check(scope, 'Publish lists the changed video by the links a person knows, and the two that are new', /watch\?v=aaaaaaaaaaa/.test(words) && /watch\?v=dQw4w9WgXcQ/.test(words) && (words.match(/Added:/g) || []).length === 2, words.slice(0, 400));
    await shot(page, '8-publish');
    await press(page, sheet.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).last());
    await page.waitForTimeout(1800);
    check(scope, 'one write', w.puts.length === 1, `${w.puts.length}`);
    const out = w.current, want = source.replace('https://www.youtube.com/embed/aaaaaaaaaaa?si=x&amp;rel=0', NEW);
    const added = out.length - want.length;
    check(scope, 'the file has the other video where the first was, the two new parts, and nothing else is different', out.includes(OLD.replace(/src="[^"]*"/, `src="${NEW}"`)) && out.includes('data-cms="video_') && out.includes('34%20Oak%20Ave%2C%20Atlanta') && !out.includes('12%20Main')
      && out.replace(/\n<section class="kiln-added[\s\S]*?<\/section>\n/g, '') === want, `${added} characters more`);
    check(scope, 'the service takes it from an invited editor', checkDocumentWrite(source, out) === null, String(checkDocumentWrite(source, out)));

    await page.reload({ waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(900);
    check(scope, 'after a reload each of the three can be changed', (await change(page).count()) === 3, `${await change(page).count()}`);
    await press(page, change(page).first());
    await press(page, page.locator('.kiln-frame-gone'));
    await page.waitForTimeout(300);
    check(scope, 'Remove takes the video and the empty box around it off the page', (await page.locator('.old-video').count()) === 0 && (await change(page).count()) === 2);
    await undo(page);
    check(scope, 'Undo brings it back where it was', (await sources(page))[0] === NEW && (await page.locator('section > .old-video').count()) === 1);
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 300));
    await context.close();
  }
  for (const [who, how] of [['somebody kept to some parts of pages', { keys: ['hero'] }], ['somebody who suggests', { scopeMode: 'suggest' }], ['somebody who only comments', { scopeMode: 'review' }]]) {
    const { context, page } = await open(how);
    check(scope, `${who} is not offered it: the service would refuse the write`, (await change(page).count()) === 0);
    await context.close();
  }
  {
    const { context, page, w, errors } = await open({ sandbox: true });
    await add(page, 'video');
    await page.locator('#kiln-frame-link').fill('https://www.youtube.com/shorts/dQw4w9WgXcQ');
    await press(page, page.locator('#kiln-frame-go'));
    await page.waitForTimeout(400);
    const b = await box(page.locator('.kiln-added iframe').last());
    check(scope, 'the demo: a tall video is added in a tall shape, and nothing is sent', b.height > b.width * 1.6 && w.puts.length === 0 && errors.length === 0, `${JSON.stringify(b)} ${errors.join(' | ')}`);
    await add(page, 'booking');
    await page.locator('#kiln-frame-link').fill('https://youtu.be/dQw4w9WgXcQ');
    await press(page, page.locator('#kiln-frame-go'));
    check(scope, 'a booking page: a link to something else is refused where it was typed', /not a link to a booking page/.test(await said(page)));
    await page.locator('#kiln-frame-link').fill('https://calendly.com/rosa-mill/tour');
    await page.waitForTimeout(800);
    await shot(page, '9-booking');
    await press(page, page.locator('#kiln-frame-go'));
    await page.waitForTimeout(400);
    check(scope, 'its calendar is on the page, with a button of its own', (await sources(page)).at(-1) === 'https://calendly.com/rosa-mill/tour?embed_type=Inline&embed_domain=1' && (await page.locator('.kiln-frame-change', { hasText: 'Change booking page' }).count()) === 1, (await sources(page)).join(' '));
    await context.close();
  }
}

/**
 * Cropping ("cropping"): the part of a picture that stays, chosen by finger,
 * mouse or keyboard; for a picture of its own, for one whose place on the page
 * cuts it, and for one inside a text. What is uploaded has the shape chosen.
 */
async function runCropping(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} cropping  `;
  // A picture whose four quarters are four colors, so that what stays can be told: 800 by 600.
  const quarters = await (async () => {
    const page = await browser.newPage();
    const url = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d'); [['#d22', 0, 0], ['#2a2', 400, 0], ['#22d', 0, 300], ['#dd2', 400, 300]].forEach(([f, x, y]) => { g.fillStyle = f; g.fillRect(x, y, 400, 300); }); return c.toDataURL('image/png'); });
    await page.close();
    return url;
  })();
  const PARTS = `\n<section style="padding:90px 20px 20px"><img data-cms="crop_plain" data-cms-attr="src" id="plain" src="${quarters}" alt="Four colors" style="width:300px;max-width:100%;height:auto"><img data-cms="crop_cover" data-cms-attr="src" id="cover" src="${quarters}" alt="" style="display:block;width:200px;height:200px;object-fit:cover"><div data-cms="crop_text"><p>Words before the picture.</p><p><img src="${quarters}" alt="In a text" style="width:200px"></p></div><img data-cms="crop_svg" data-cms-attr="src" id="svg" src="assets/drawing.svg" alt="A drawing" width="80" height="80"></section>\n`;
  const source = (await (await fetch(URL_ARG)).text()).replace(/(<main\b[^>]*>)/, `$1${PARTS}`);
  const press = async (l) => { await l.scrollIntoViewIfNeeded(); await (phone ? l.tap() : l.click()); };
  const shot = async (page, step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `crop-${step}-${size.width}.png`) }); };
  /** Pulled by a finger or the mouse from the middle of `l`, by fractions of the picture shown. */
  const drag = async (page, l, dx, dy) => {
    const b = await box(l), s = await box(page.locator('.kiln-crop')), x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2, to = [x + dx * s.width, y + dy * s.height];
    if (phone) {
      const c = await page.context().newCDPSession(page), t = (type, p) => c.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
      await t('touchStart', [x, y]); await t('touchMove', [(x + to[0]) / 2, (y + to[1]) / 2]); await t('touchMove', to); await t('touchEnd');
    } else { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + to[0]) / 2, (y + to[1]) / 2, { steps: 4 }); await page.mouse.move(...to, { steps: 4 }); await page.mouse.up(); }
  };
  /** The size of a picture on the page and the color of its four corners. */
  const seen = (page, sel) => page.evaluate(async (q) => {
    const i = document.querySelector(q); await i.decode().catch(() => {});
    const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
    const at = (x, y) => { const [r, gr, b] = g.getImageData(Math.round(x * (c.width - 1)), Math.round(y * (c.height - 1)), 1, 1).data; return r > 150 && gr > 150 ? 'yellow' : r > 150 ? 'red' : gr > 110 ? 'green' : b > 150 ? 'blue' : `${r},${gr},${b}`; };
    return { w: c.width, h: c.height, ratio: c.width / c.height, corners: [at(0.05, 0.05), at(0.95, 0.05), at(0.05, 0.95), at(0.95, 0.95)].join(' ') };
  }, sel);
  const near = (a, b, by = 0.03) => Math.abs(a - b) <= by;
  const { context, page, w, errors } = await asInvited(browser, size, source);
  const crop = page.locator('#kiln-toolbar [data-act="crop"]'), keep = page.locator('.kiln-crop-keep'), go = page.locator('#kiln-crop-go'), shape = (name) => page.locator('.kiln-crop-shapes button', { hasText: name });
  /** Presses the dialog's button and waits until the cut picture is on the page: a slow computer needed more than a fixed 600 ms (2026-12-28). */
  const cutOf = async (sel) => {
    const old = await page.locator(sel).getAttribute('src');
    await press(go);
    await page.waitForFunction(([q, was]) => document.querySelector(q).getAttribute('src') !== was && !document.querySelector('.kiln-crop'), [sel, old], { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(250);
  };
  const undo = async (b = true) => { await page.evaluate((x) => document.getElementById(x ? 'kiln-undo-btn' : 'kiln-redo-btn').click(), b); await page.waitForTimeout(250); };

  await press(page.locator('#plain'));
  check(scope, 'a picture has Crop beside Replace', await crop.isVisible());
  await shot(page, '1-toolbar');
  await press(crop);
  await keep.waitFor({ state: 'visible', timeout: 5000 });
  const whole = await box(page.locator('.kiln-crop')), k0 = await box(keep);
  check(scope, 'the frame begins around the whole picture, whose place on the page follows it', near(k0.width, whole.width, 1.5) && near(k0.height, whole.height, 1.5) && (await page.locator('.kiln-crop-shapes button').count()) === 4);
  await drag(page, page.locator('[data-corner="se"]'), -0.5, -0.5);
  const k1 = await box(keep);
  check(scope, 'a corner pulled in makes the frame half as wide and half as high', near(k1.width / whole.width, 0.5) && near(k1.height / whole.height, 0.5), `${k1.width / whole.width} ${k1.height / whole.height}`);
  await drag(page, keep, 0.5, 0);
  const k2 = await box(keep);
  check(scope, 'the frame dragged goes to the other side and stops at the edge', near(k2.right, whole.right, 1.5) && near(k2.width, k1.width, 1.5));
  const fit = await sideways(page), small = await page.locator('#kiln-modal button').evaluateAll(xs => xs.filter(x => x.getBoundingClientRect().height && x.getBoundingClientRect().height < 40).map(x => x.textContent));
  check(scope, 'the dialog fits the screen and its buttons a finger', fit.sw === fit.cw && (!phone || !small.length) && (await hit(go)).ok, `${fit.who} ${small}`);
  await shot(page, '2-dialog');
  await cutOf('#plain');
  const a = await seen(page, '#plain');
  check(scope, 'what stays is what was in the frame: the green quarter', a.corners === 'green green green green' && near(a.ratio, 4 / 3), JSON.stringify(a));
  await undo();
  check(scope, 'one Undo brings the whole picture back', (await seen(page, '#plain')).corners === 'red green blue yellow');
  await undo(false);
  const again = await seen(page, '#plain').catch((e) => ({ corners: String(e).slice(0, 80) }));
  check(scope, 'and Redo the crop', again.corners === 'green green green green', `${JSON.stringify(again)} ${(await page.locator('#plain').getAttribute('src')).slice(0, 60)}`);
  if (await page.locator('#kiln-toolbar [data-act="done"]').count()) await press(page.locator('#kiln-toolbar [data-act="done"]'));

  // A picture its place cuts: the frame has the shape of that place. By keyboard.
  await press(page.locator('#cover'));
  await press(crop);
  await keep.waitFor({ state: 'visible', timeout: 5000 });
  const c0 = await box(keep);
  check(scope, 'a picture its place on the page cuts begins with that shape', near(c0.width / c0.height, 1) && /As the page shows it/.test(await page.locator('.kiln-crop-shapes [aria-pressed="true"]').innerText()));
  check(scope, 'the frame has the keyboard, and says what stays', await keep.evaluate(e => document.activeElement === e && /What stays: 600 by 600 of 800 by 600/.test(e.getAttribute('aria-label'))));
  for (let i = 0; i < 9; i++) await page.keyboard.press('-');
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowUp');
  await cutOf('#cover');
  const b = await seen(page, '#cover');
  check(scope, 'with the keys alone the red quarter is what stays, in the shape of its place', b.corners === 'red red red red' && near(b.ratio, 1), JSON.stringify(b));
  if (await page.locator('#kiln-toolbar [data-act="done"]').count()) await press(page.locator('#kiln-toolbar [data-act="done"]'));

  // One inside a text, while the text is being edited.
  await press(page.locator('[data-cms="crop_text"] p').first());
  await press(page.locator('[data-cms="crop_text"] img'));
  await press(page.locator('#kiln-imgpop [data-crop]'));
  await keep.waitFor({ state: 'visible', timeout: 5000 });
  await press(shape('Square'));
  await cutOf('[data-cms="crop_text"] img');
  const t = await seen(page, '[data-cms="crop_text"] img');
  check(scope, 'a picture inside a text is cropped where it stands', near(t.ratio, 1) && (await page.locator('[data-cms="crop_text"] img').getAttribute('alt')) === 'In a text', JSON.stringify(t));
  const saveText = page.locator('#kiln-toolbar').getByRole('button', { name: /^(Done|Save)/ });
  if (await saveText.count()) await press(saveText.first());

  await press(page.locator('#svg'));
  check(scope, 'a drawing (SVG) is not offered it', !(await crop.count()) && (await page.locator('#kiln-toolbar').count()) === 1);
  await press(page.locator('#kiln-toolbar [data-act="done"]'));

  await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
  const sheet = page.locator('#kiln-modal').filter({ visible: true });
  await sheet.waitFor({ state: 'visible', timeout: 5000 });
  await shot(page, '3-publish');
  await press(sheet.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).last());
  await page.waitForTimeout(2500);
  await shot(page, '4-after');
  const names = [...w.files.keys()], src = (key) => new RegExp(`data-cms="${key}"[^>]*? src="([^"]*)"|src="([^"]*)"[^>]*data-cms="${key}"`).exec(w.current)?.slice(1).find(Boolean) || '';
  const inText = /data-cms="crop_text"[\s\S]*?<img[^>]*src="([^"]*)"/.exec(w.current)?.[1] || '';
  check(scope, 'the page names the cropped files, and each of them was uploaded', w.puts.length === 1 && [src('crop_plain'), src('crop_cover'), inText].every(u => /^\/assets\/uploads\//.test(u) && names.includes(u.slice(1))), `${[src('crop_plain'), src('crop_cover'), inText].map(u => u.slice(0, 60)).join(' ')} | ${names.join(' ')} | ${w.puts.length}`);
  check(scope, 'the service takes it from an invited editor', checkDocumentWrite(source, w.current) === null, String(checkDocumentWrite(source, w.current)));
  check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  await context.close();
}

/**
 * "Notice on every page": the owner writes it, sees it, and one change puts it
 * on every page; visitors see it with scripts and without, under no header,
 * and not after its last day; an invited editor's publish leaves it alone;
 * taken off, every file is what it was.
 */
async function runSiteNotice(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} site notice  `;
  const source = await (await fetch(URL_ARG)).text();
  const other = '<!doctype html>\r\n<html><head><title>Hours</title></head>\r\n<body><a href="#main">Skip to content</a>\r\n<main id="main"><h1>Hours</h1></main></body></html>';
  const SITE = { 'hours.html': other, '_templates/page.html': source, 'kiln.html': '<!doctype html><title>Sign in</title><body></body>' };
  const press = async (l) => { await l.scrollIntoViewIfNeeded(); await (phone ? l.tap() : l.click()); };
  const shot = async (page, step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `notice-${step}-${size.width}.png`) }); };
  const item = async (page, id) => { if (!(await page.locator('#kiln-fab-menu').isVisible())) { await press(page.locator('#kiln-fab')); await page.waitForTimeout(350); } await press(page.locator(`#${id}`)); await page.waitForTimeout(300); };
  const say = async (page) => (await page.locator('#kiln-nt-status').innerText()).trim();
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const raw = (html) => /<div data-kiln-notice[\s\S]*?<\/div>/.exec(html)?.[0] || '';
  const LINE = 'Closed December 24 to January 2. Orders placed by December 20 arrive in time, and all others leave in January.';

  const { context, page, w, errors } = await asInvited(browser, size, source, { owner: true, site: SITE });
  await item(page, 'kiln-sitenotice');
  const go = page.locator('#kiln-nt-go'), card = page.locator('#kiln-modal .kiln-modal-card'), bar = page.locator('.kiln-nt-see > div');
  check(scope, 'the owner\'s panel opens, with no way to take off what is not there', (await card.isVisible()) && !(await page.locator('#kiln-nt-off').count()));
  await press(go);
  check(scope, 'with nothing written it says so', /^Write what the notice says/.test(await say(page)), await say(page));
  await page.locator('#kiln-nt-text').fill(LINE);
  await page.locator('#kiln-nt-link').fill('contact us');
  await press(go);
  check(scope, 'a link that is none is refused in words', /^That link does not lead anywhere/.test(await say(page)) && !w.commits.length);
  await page.locator('#kiln-nt-link').fill('hours.html');
  await page.locator('#kiln-nt-until').fill(day(-1));
  await press(go);
  check(scope, 'and so is a last day that is over', /over, so nobody would see/.test(await say(page)) && !w.commits.length, await say(page));
  await page.locator('#kiln-nt-until').fill(day(7));
  const swatches = page.locator('.kiln-nt-colors label');
  check(scope, 'the site\'s own color is offered beside dark and light', (await swatches.count()) === 3 && /The site’s color/.test(await swatches.last().innerText()), await swatches.allInnerTexts().then(x => x.join(', ')));
  await press(swatches.last());
  const ratio = await bar.evaluate((el) => { const c = (v) => { const [r, g, b] = v.match(/\d+/g).map(Number).map(x => x / 255).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }; const s = getComputedStyle(el), [a, b] = [c(s.color), c(s.backgroundColor)].sort((m, n) => n - m); return (a + 0.05) / (b + 0.05); });
  check(scope, 'the picture of it has the words, the link and a color they can be read on', (await bar.innerText()).trim() === LINE && (await bar.locator('a').getAttribute('href')) === '/hours.html' && ratio >= 4.5, String(ratio));
  const fit = await sideways(page), small = await page.locator('#kiln-modal button, .kiln-nt-colors label').evaluateAll(xs => xs.filter(x => x.getBoundingClientRect().height && x.getBoundingClientRect().height < 44).map(x => x.textContent));
  await go.scrollIntoViewIfNeeded();
  check(scope, 'the panel fits the screen, and its buttons a finger', fit.sw === fit.cw && (!phone || !small.length) && (await hit(go)).ok, `${fit.who} ${small}`);
  await page.locator('#kiln-nt-text').scrollIntoViewIfNeeded();
  await shot(page, '1-panel');
  await go.scrollIntoViewIfNeeded();
  await shot(page, '2-panel-end');
  await press(go);
  await page.locator('#kiln-nt-status', { hasText: /Live/ }).waitFor({ timeout: 9000 }).catch(() => {});
  const pages = () => [w.current, String(w.files.get('hours.html')), String(w.files.get('_templates/page.html'))];
  const piece = raw(w.current);
  check(scope, 'one change puts it on every page, first or after a skip link, and nothing else changes', w.commits.length === 1 && w.commits[0].startsWith('Put a notice on 3 pages') && pages().every(t => t.split(piece).length === 2)
    && w.current.replace(`\n${piece}`, '') === source && pages()[1] === other.replace('content</a>', `content</a>\r\n${piece}`) && !String(w.files.get('kiln.html')).includes('notice'), w.commits.join(' | '));
  check(scope, 'it says when the page has it', /^Live ✓ The notice is on 3 pages/.test(await say(page)), await say(page));
  await shot(page, '3-live');
  await press(page.locator('.kiln-nt-acts button'));
  await page.waitForTimeout(1800);
  await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
  await shot(page, '4-owner');
  const mine = await page.evaluate(() => { const n = document.querySelector('body > [data-kiln-notice]').getBoundingClientRect(), s = document.getElementById('kiln-status').getBoundingClientRect(); return { y: scrollY, top: n.top, bottom: n.bottom, said: s.height ? s.top : null }; });
  check(scope, 'loaded again, the page begins at its top with the bar in sight, and Kiln\'s line of words is not on it', mine.y === 0 && mine.top === 0 && (mine.said === null || mine.said >= mine.bottom), JSON.stringify(mine));
  await press(page.locator('body > [data-kiln-notice] a'));
  await page.waitForTimeout(400);
  check(scope, 'pressed by its owner it opens the panel, with what it says now', page.url().replace(/#.*$/, '') === URL_ARG && (await page.locator('#kiln-nt-text').inputValue()) === LINE && (await page.locator('#kiln-nt-link').inputValue()) === '/hours.html' && (await page.locator('#kiln-nt-until').inputValue()) === day(7), page.url());

  // Visitors. The page as it is now, with this site's header as it is, pinned to the screen, and laid over the page.
  const visit = async (html, how = {}) => {
    const c = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone, ...how });
    await c.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) return r.fulfill({ contentType: 'text/javascript', body: "window.KILN = { repo: 'acme/site', branch: 'main', worker: 'https://worker.invalid', styles: [] };" }); return u.origin === ORIGIN && u.pathname === new URL(URL_ARG).pathname ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : u.origin === ORIGIN || u.protocol === 'data:' ? r.continue() : r.abort(); });
    const p = await c.newPage(), wrong = [];
    p.on('pageerror', (e) => wrong.push(String(e)));
    await p.goto(URL_ARG, { waitUntil: 'load' });
    await p.waitForTimeout(500);
    return { p, wrong, done: () => c.close() };
  };
  const seen = (p) => p.evaluate(() => { const n = document.querySelector('[data-kiln-notice]'), b = n.getBoundingClientRect(), h = document.querySelector('.site-header').getBoundingClientRect(), on = (y) => n.contains(document.elementFromPoint(innerWidth / 2, y));
    return { top: b.top, bottom: b.bottom, width: b.width, wide: innerWidth, clear: b.height > 0 && [b.top + 3, (b.top + b.bottom) / 2, b.bottom - 3].every(on), header: h.top, sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
  const styled = (css) => w.current.replace('</head>', `<style>.site-header{${css}}</style></head>`);
  for (const [name, html] of [['as it is', w.current], ['pinned', styled('position:fixed!important;top:0;left:0;right:0')], ['over the page', styled('position:absolute!important;top:0;left:0;right:0')], ['pinned, above everything', styled('position:fixed!important;top:0!important;left:0;right:0;z-index:99999')]]) {
    const { p, wrong, done } = await visit(html);
    const s = await seen(p);
    check(scope, `a visitor sees the whole bar at the top, the header (${name}) under it`, s.clear && s.top === 0 && s.width === s.wide && Math.abs(s.header - s.bottom) <= 1 && s.sideways <= 0 && !wrong.length, JSON.stringify(s) + wrong.join(' '));
    if (name === 'pinned') await shot(p, '5-visitor-pinned');
    if (name === 'as it is') await shot(p, '5-visitor');
    await p.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }));
    await p.waitForTimeout(500);
    const after = await p.evaluate(() => document.querySelector('.site-header').getBoundingClientRect().top);
    if (/pinned/.test(name)) check(scope, `scrolled past it, the header (${name}) is at its own place again`, after === 0, String(after));
    await done();
  }
  {
    const { p, done } = await visit(w.current, { javaScriptEnabled: false });
    check(scope, 'without scripts it is there too', await p.locator('[data-kiln-notice]').isVisible());
    await done();
    for (const [n, shows] of [[0, true], [-1, false]]) {
      const v = await visit(w.current.replace(/data-until="[^"]*"/, `data-until="${day(n)}"`));
      check(scope, shows ? 'on its last day it still shows' : 'the day after it is gone, and the header is where it was', (await v.p.locator('[data-kiln-notice]').count()) === (shows ? 1 : 0) && (shows || (await v.p.evaluate(() => document.querySelector('.site-header').getBoundingClientRect().top)) === 0));
      await v.done();
    }
  }

  // An invited editor: no such item, and a publish of theirs leaves it byte for byte.
  {
    const e = await asInvited(browser, size, w.current);
    await press(e.page.locator('#kiln-fab'));
    await e.page.waitForTimeout(350);
    check(scope, 'an invited editor is not offered it', !(await e.page.locator('#kiln-sitenotice').count()));
    await e.page.keyboard.press('Escape');
    const field = e.page.locator('h1[data-cms], h1 [data-cms]').first(), key = await field.getAttribute('data-cms');
    await press(field);
    await e.page.keyboard.press('End');
    await e.page.keyboard.type(' today');
    const done = e.page.locator('#kiln-toolbar').getByRole('button', { name: /^(Done|Save)/ });
    if (await done.count()) await press(done.first());
    await e.page.waitForTimeout(400);
    await press(e.page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    const sheet = e.page.locator('#kiln-modal').filter({ visible: true });
    await sheet.waitFor({ state: 'visible', timeout: 5000 });
    await press(sheet.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).last());
    await e.page.waitForTimeout(2000);
    check(scope, 'a publish of theirs leaves it byte for byte, and the service takes the page', e.w.puts.length === 1 && e.w.current !== w.current && e.w.current.split(`\n${piece}`).length === 2 && checkDocumentWrite(w.current, e.w.current) === null, `${key} ${e.w.puts.length} ${checkDocumentWrite(w.current, e.w.current)}`);
    check(scope, 'no script errors for them', !e.errors.length, e.errors.join(' | ').slice(0, 300));
    await e.context.close();
  }

  // Search & jump has it, and it is taken off again.
  await page.evaluate(() => document.getElementById('kiln-modal')._kilnClose());
  await item(page, 'kiln-palette-btn');
  await page.locator('.kiln-pal-input').fill('notice');
  await page.waitForTimeout(500);
  const found = page.locator('.kiln-pal-item', { hasText: 'Notice on every page' });
  check(scope, 'Search & jump has it', (await found.count()) === 1);
  await press(found.first());
  await page.waitForTimeout(400);
  await shot(page, '6-change');
  await press(page.locator('#kiln-nt-off'));
  await page.locator('#kiln-nt-status', { hasText: /Live|not/ }).waitFor({ timeout: 9000 }).catch(() => {});
  check(scope, 'taken off, every file is what it was', w.commits.length === 2 && w.commits[1] === 'Take the notice off 3 pages (via Kiln)' && pages()[0] === source && pages()[1] === other && pages()[2] === source, `${w.commits[1]} ${await say(page)}`);
  check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  await context.close();
}

/**
 * "Make this whole page editable": the second button in the bar of
 * make-editable mode, as an invited editor on a real (not sandbox) site. The
 * worker is played here as in runSignedIn, and so is the site's host: once
 * the page's file has been written, the page is served as that file.
 */
async function runWholePage(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} whole page  `;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  const GRANTED = ['pagesettings', 'history', 'draft', 'makeeditable'];
  const source = await (await fetch(URL_ARG)).text();
  const pagePath = new URL(URL_ARG).pathname;
  const file = pagePath.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html');
  const b64 = (text) => Buffer.from(text).toString('base64');
  const plan = wholePagePass(source);
  check(scope, 'the page this is run on has something a first pass would mark', plan.state === 'ready', plan.state);
  if (plan.state !== 'ready') return;
  const press = (locator) => (phone ? locator.tap() : locator.click());

  const open = async ({ features = null, keys = [], sandbox = false } = {}) => {
    const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
    await context.addInitScript(([repo, signedIn]) => {
      try {
        if (signedIn) localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' }));
        localStorage.setItem('kiln_guide', '1');
      } catch { /* ignore */ }
    }, [REPO, !sandbox]);
    // `behind`: how many reads of the file, counted from a write, are still answered with the
    // file as it was before it. GitHub does that for a moment after a write, and a fast host has
    // the page out sooner. (The first of them is the editor's own read straight after the write.)
    const w = { puts: [], reads: 0, current: source, sha: 'sha0', boxes: 0, behind: 0, was: null };
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
      if (!sandbox && u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
      }
      // the site as its host serves it: once the page's file has been written, the page is that file
      if (u.origin === ORIGIN && u.pathname === pagePath && req.method() === 'GET' && w.puts.length) {
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: w.current });
      }
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (u.origin !== WORKER) return route.abort();
      const p = decodeURIComponent(u.pathname);
      if (req.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
      }
      if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys, features, mode: null } });
      if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'] });
      if (p === `/gh/repos/${REPO}/contents/${file}`) {
        if (req.method() === 'GET') {
          w.reads++;
          if (w.behind > 0 && w.was) { w.behind--; return json({ sha: w.was.sha, content: b64(w.was.text) }); }
          return json({ sha: w.sha, content: b64(w.current) });
        }
        const body = JSON.parse(req.postData());
        w.puts.push(body);
        w.was = { text: w.current, sha: w.sha };
        w.behind = 3;
        w.current = Buffer.from(body.content, 'base64').toString();
        w.sha = `sha${w.puts.length}`;
        return json({ commit: { sha: `commit${w.puts.length}` }, content: {} });
      }
      if (p.includes('/deployments')) return json([]);
      if (p.endsWith('/status')) return json({ total_count: 0 });
      return json({ message: 'Not Found' }, 404);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('dialog', (d) => { w.boxes++; d.accept().catch(() => {}); });
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);
    return { context, page, w, errors };
  };
  /** The Kiln menu, then "Make text/images editable". False when the tool is not in the menu. */
  const startMode = async (page) => {
    await press(page.locator('#kiln-fab'));
    await page.waitForTimeout(300);
    const make = page.locator('#kiln-makeblock');
    if (!(await make.count())) return false;
    await press(make);
    await page.waitForTimeout(300);
    return true;
  };
  const words = async (page) => ((await page.locator('#kiln-modal .kiln-modal-card').innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const asks = (page) => page.locator('#kiln-modal.kiln-ask').waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  const shot = async (page, step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };

  // ── with the grant: offered, asked about, one write, and the page loads again ──
  {
    const { context, page, w, errors } = await open({ features: GRANTED });
    const fieldsBefore = await page.evaluate(() => document.querySelectorAll('.kiln-field').length);
    check(scope, 'the tool starts for an editor with the grant', await startMode(page));
    const btn = page.locator('#kiln-pick-all');
    check(scope, 'the bar offers "Make this whole page editable"', (await btn.count()) === 1 && ((await btn.innerText().catch(() => '')) || '').trim() === 'Make this whole page editable');
    if (!(await btn.count())) { await context.close(); return; }
    const bar = await page.locator('#kiln-pickbar').boundingBox();
    const hb = await hit(btn), hd = await hit(page.locator('#kiln-pick-exit'));
    check(scope, 'the bar is on the screen, and both of its buttons can be pressed', !!bar && bar.x >= 0 && bar.x + bar.width <= size.width + 0.5 && hb.ok && hd.ok, `${JSON.stringify(bar)} ${hb.why || ''} ${hd.why || ''}`);
    await shot(page, 'whole-page-bar');
    if (!phone) {
      // from the keyboard: Enter on the button asks, and the keyboard starts on the button that changes nothing
      await btn.focus();
      await page.keyboard.press('Enter');
      await asks(page);
      const on = await page.evaluate(() => (document.activeElement?.textContent || '').trim());
      check(scope, 'Enter on the button asks, and the keyboard starts on "Cancel"', /Make this whole page editable\?/.test(await words(page)) && on === 'Cancel', on);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      check(scope, 'Enter on "Cancel" puts the question away, writes nothing and leaves the bar', (await page.locator('#kiln-modal').count()) === 0 && w.puts.length === 0 && (await btn.count()) === 1);
    }
    await press(btn);
    await asks(page);
    const asked = await words(page);
    check(scope, 'pressing it asks in the editor\'s own dialog, with what it would mark', asked.includes(`Kiln will mark ${markedWords(plan.counts)} on this page.`), asked.slice(0, 200));
    check(scope, 'the question says what is left alone, that visitors see no difference, and how it is saved',
      /leaves forms alone, and anything that is already marked\. In a table it marks the words of each cell, not the rows/.test(asked) && /A visitor sees no difference\./.test(asked)
      && /made plain again/.test(asked) && /saved at once as one change to this page, in your name/.test(asked), asked.slice(-260));
    const go = page.locator('#kiln-ask-go'), cancel = page.locator('#kiln-modal .kiln-modal-actions [data-close]');
    const hg = (await go.count()) ? await hit(go) : { ok: false, why: 'no button' }, hc = (await cancel.count()) ? await hit(cancel) : { ok: false, why: 'no button' };
    check(scope, 'its buttons are "Make them editable" and "Cancel", and both can be pressed',
      ((await go.innerText().catch(() => '')) || '').trim() === 'Make them editable' && ((await cancel.innerText().catch(() => '')) || '').trim() === 'Cancel' && hg.ok && hc.ok, `${hg.why || ''} ${hc.why || ''}`);
    await shot(page, 'whole-page-ask');
    await press(cancel);
    await page.waitForTimeout(300);
    check(scope, '"Cancel" writes nothing', w.puts.length === 0 && (await page.locator('#kiln-modal').count()) === 0);
    await press(btn);
    await asks(page);
    await page.evaluate(() => { window.__uiCheckSamePage = true; });
    await press(go);
    // saved, and then the page loads again by itself once the site serves it with the marks
    let reloaded = false;
    for (let t = 0; t < 60 && !reloaded; t++) {
      await page.waitForTimeout(500);
      reloaded = await page.evaluate(() => document.readyState === 'complete' && !window.__uiCheckSamePage).catch(() => false);
    }
    check(scope, 'the page loads again by itself once the site has the marks', reloaded);
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(700);
    const sent = w.puts.length ? Buffer.from(w.puts[0].content, 'base64').toString() : '';
    check(scope, 'confirming makes exactly one write of the page\'s file', w.puts.length === 1, `${w.puts.length} writes`);
    check(scope, 'what is written is the old file with only data-cms marks added', sent !== source && onlyAddsMarks(source, sent) && sent === plan.html, `${sent.length - source.length} characters longer`);
    check(scope, 'the commit says a first pass was marked on this page, against the file as it was read',
      w.puts[0]?.message === `Mark a first pass of what can be edited on ${file}: ${markedWords(plan.counts)} (via Kiln)` && w.puts[0]?.branch === 'main' && w.puts[0]?.sha === 'sha0', `${w.puts[0]?.message} ${w.puts[0]?.sha}`);
    check(scope, 'nothing was asked in a box of the browser\'s', w.boxes === 0, `${w.boxes}`);
    const fieldsAfter = await page.evaluate(() => document.querySelectorAll('.kiln-field').length);
    check(scope, 'after the reload more of the page can be edited', fieldsAfter > fieldsBefore, `${fieldsBefore} → ${fieldsAfter}`);
    // Each part the pass marked is editable now, although the first reads of the file after the
    // write were answered with the file as it was: the editor read it again until it had the marks.
    const keysOf = (text) => new Set([...text.matchAll(/\sdata-cms="([^"]+)"/g)].map(m => m[1]));
    const had = keysOf(source);
    const fresh = [...keysOf(plan.html)].filter(k => !had.has(k));
    const dead = await page.evaluate((keys) => keys.filter(k => { const all = [...document.querySelectorAll(`[data-cms="${k}"]`)]; return !all.length || all.some(n => !n.classList.contains('kiln-field')); }), fresh);
    check(scope, 'every part it marked can be edited after the reload, though the file was first read as it had been', fresh.length > 0 && dead.length === 0 && w.behind === 0, `${fresh.length} new, not editable: ${dead.join(', ') || 'none'}; reads still behind: ${w.behind}`);
    check(scope, 'and nothing is left behind in the browser for the next reload', (await page.evaluate(() => sessionStorage.getItem('kiln_whole_page'))) === null);
    await shot(page, 'whole-page-after');
    // pressed again: nothing more to mark, said in the editor's own dialog, and nothing written
    await startMode(page);
    if (await btn.count()) await press(btn);
    await asks(page);
    check(scope, 'pressed again, it says there is nothing more to mark, and writes nothing', /There is nothing more to mark on this page/.test(await words(page)) && w.puts.length === 1, (await words(page)).slice(0, 120));
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    await context.close();
  }
  // ── a part marked by clicking is still waiting for Publish: said, and nothing read or written ──
  {
    const { context, page, w } = await open({ features: GRANTED });
    await startMode(page);
    const found = await page.evaluate(() => {
      for (const el of document.querySelectorAll('main p, main li, main span, footer p, footer span, footer li')) {
        if (el.closest('[data-cms],[data-cms-repeat],[data-cms-menu],[id^="kiln-"]') || el.querySelector('[data-cms],[data-cms-repeat]')) continue;
        if (el.children.length || (el.textContent || '').trim().length < 8 || !el.getClientRects().length) continue;
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 };
      }
      return null;
    });
    if (found) {
      await page.waitForTimeout(400);
      await page.mouse.click(found.x, found.y);
      await page.waitForTimeout(400);
      if (await page.locator('#kiln-mk-go').count()) await press(page.locator('#kiln-mk-go'));
      await page.waitForTimeout(700);
    }
    const waiting = await page.evaluate(() => /Publish to save it/.test(document.getElementById('kiln-status')?.textContent || ''));
    check(scope, 'a part is marked by clicking and waits for Publish', !!found && waiting);
    const reads = w.reads;
    await press(page.locator('#kiln-pick-all'));
    await asks(page);
    const told = await words(page);
    check(scope, 'with that waiting, it says to publish or discard first', /Publish or discard your changes first/.test(told) && /saves the page at once/.test(told), told.slice(0, 160));
    check(scope, 'and it reads and writes nothing', w.puts.length === 0 && w.reads === reads, `${w.puts.length} writes, ${w.reads - reads} reads`);
    await context.close();
  }
  // ── where it is not offered ──
  {
    const { context, page } = await open({ features: null });
    const started = await startMode(page);
    check(scope, 'without the grant there is no bar and no such button', !started && (await page.locator('#kiln-pickbar, #kiln-pick-all').count()) === 0);
    await context.close();
  }
  {
    const { context, page } = await open({ features: GRANTED, keys: ['hero'] });
    const started = await startMode(page);
    check(scope, 'an editor limited to parts of a page gets the bar without the button', started && (await page.locator('#kiln-pickbar').count()) === 1 && (await page.locator('#kiln-pick-all').count()) === 0);
    await context.close();
  }
  {
    const { context, page } = await open({ sandbox: true });
    const started = await startMode(page);
    const bar = ((await page.locator('#kiln-pickbar').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    check(scope, 'in the demo the bar is as it was, without the button', started && /anything to make it editable/.test(bar) && /Done/.test(bar) && (await page.locator('#kiln-pick-all').count()) === 0, bar.slice(0, 120));
    await context.close();
  }
}

/**
 * "Waiting on other pages": an invited editor edits page A, goes to page B and
 * edits there, and publishes both from the menu as one change. The worker and
 * GitHub are played by this script, so every write can be counted: one tree
 * holding both files, one commit, one branch move. Then, each from a fresh
 * browser: a page's changes are dropped from the sheet; the same part changed
 * on GitHub asks "Keep theirs / Use mine" before anything is written; a saved
 * value holding a script is held back and not sent; and someone with nothing
 * waiting elsewhere sees no menu item. A is the site's about page, B its home.
 */
async function runWaiting(browser, size, which = 'waiting') {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} ${which === 'together' ? 'several pages together' : 'waiting on other pages'}`;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/site';
  const B_URL = URL_ARG, A_URL = new URL('about.html', URL_ARG).href;
  const b64 = (text) => Buffer.from(text).toString('base64');
  const fresh = async () => ({
    'index.html': { text: await (await fetch(B_URL)).text(), sha: 'b0' },
    'about.html': { text: await (await fetch(A_URL)).text(), sha: 'a0' },
  });
  const press = (locator) => (phone ? locator.tap() : locator.click());

  /** A fresh browser, signed in as an invited editor, on page A, with the stand-in for the worker and GitHub. */
  async function start(name, opts = {}) {
    const files = await fresh();
    const w = { files, trees: [], commits: [], moves: [], blobs: 0, blocked: [], errors: [], leaves: 0, slow: 0 };
    const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
    await context.addInitScript(({ repo, way, full }) => {
      try {
        if (!sessionStorage.getItem('uicheck_set')) {
          sessionStorage.setItem('uicheck_set', '1');
          localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' }));
          localStorage.setItem('kiln_guide', '1');
          if (way) localStorage.setItem('kiln_way', way);
        }
      } catch { /* ignore */ }
      // A browser with no room left: every saved copy of a page is refused.
      if (full) {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (String(k).startsWith('kiln_pending:')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
          return set.call(this, k, v);
        };
      }
      // Every line the status bar shows, from the first.
      window.__statusSeen = [];
      setInterval(() => {
        const t = document.getElementById('kiln-status')?.innerText.trim();
        if (t && window.__statusSeen.at(-1) !== t) window.__statusSeen.push(t);
      }, 100);
    }, { repo: REPO, way: opts.way || '', full: !!opts.full });
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
      if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
      }
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (u.origin !== WORKER) return refuse(route, w.blocked);
      const p = decodeURIComponent(u.pathname);
      const m = req.method();
      if (m === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
      }
      if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: null, mode: null } });
      if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'] });
      const at = `/gh/repos/${REPO}`;
      if (p === `${at}/contents`) return json(Object.keys(w.files).map(path => ({ path, type: 'file' })).concat([{ path: 'assets', type: 'dir' }]));
      if (p.startsWith(`${at}/contents/`)) {
        const f = w.files[p.slice(`${at}/contents/`.length)];
        if (m !== 'GET') return json({ message: 'not here' }, 405);
        return f ? json({ sha: f.sha, content: b64(f.text), encoding: 'base64' }) : json({ message: 'Not Found' }, 404);
      }
      if (p === `${at}/git/ref/heads/main`) return json({ object: { sha: 'head' } });
      if (p.startsWith(`${at}/git/commits/`) && m === 'GET') return json({ sha: 'head', tree: { sha: 'tree' } });
      if (p.startsWith(`${at}/git/trees`) && m === 'GET') {
        return json({ sha: 'tree', truncated: false, tree: Object.entries(w.files).map(([path, f]) => ({ path, type: 'blob', sha: f.sha, size: f.text.length })).concat([{ path: 'assets/site.css', type: 'blob', sha: 'css', size: 900 }]) });
      }
      if (p === `${at}/git/blobs` && m === 'POST') { w.blobs++; return json({ sha: `blob${w.blobs}` }, 201); }
      if (p === `${at}/git/trees` && m === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        w.trees.push(body);
        return json({ sha: `tree${w.trees.length}` }, 201);
      }
      if (p === `${at}/git/commits` && m === 'POST') {
        if (w.slow) await new Promise(r => setTimeout(r, w.slow));
        w.commits.push(JSON.parse(req.postData() || '{}'));
        return json({ sha: `commit${w.commits.length}`, tree: { sha: `tree${w.trees.length}` } }, 201);
      }
      if (p.startsWith(`${at}/git/refs/`) && m === 'PATCH') {
        w.moves.push(JSON.parse(req.postData() || '{}'));
        // what was written is what GitHub now holds
        for (const t of w.trees[w.trees.length - 1]?.tree || []) if (w.files[t.path] && typeof t.content === 'string') w.files[t.path] = { text: t.content, sha: `${t.path}-${w.moves.length}` };
        return json({ object: { sha: `commit${w.commits.length}` } });
      }
      if (p.includes('/deployments')) return json([]);
      if (p.endsWith('/status')) return json({ total_count: 0 });
      return json({ message: 'Not Found' }, 404);
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => w.errors.push(String(e)));
    page.on('dialog', (d) => { if (d.type() === 'beforeunload') w.leaves++; d.accept().catch(() => {}); });
    const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${step}-${size.width}.png`) }); };
    const ready = async () => { await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(700); };
    await page.goto(A_URL, { waitUntil: 'load' });
    await ready();
    /** Type into the page's first heading and keep it. Returns its key. */
    const edit = async (words) => {
      const heading = page.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first();
      const key = await heading.getAttribute('data-cms');
      await heading.scrollIntoViewIfNeeded();
      await press(heading);
      await page.keyboard.type(words);
      await press(page.locator('#kiln-toolbar .kiln-tb-save'));
      await page.waitForTimeout(400);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      return key;
    };
    /** Go to the other page the way a person does, from the page itself (the browser asks "Leave site?"). */
    const goTo = async (url) => {
      await Promise.all([page.waitForURL(url, { timeout: 15000 }), page.evaluate((to) => { setTimeout(() => { location.href = to; }, 0); }, url)]);
      await ready();
    };
    const copies = () => page.evaluate((mine) => Object.keys(localStorage).filter(n => n.startsWith(mine)).map(n => n.slice(mine.length)), `kiln_pending:${REPO}:`);
    const menuItem = async () => {
      await press(page.locator('#kiln-fab'));
      await page.waitForTimeout(350);
      const item = page.locator('#kiln-waiting');
      const shown = await item.isVisible().catch(() => false);
      return { item, shown, words: shown ? (await item.innerText()).trim() : '' };
    };
    const closeMenu = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(200); };
    const sheet = page.locator('#kiln-modal.kiln-setsheet, #kiln-modal-under.kiln-setsheet');
    const openSheet = async () => {
      const m = await menuItem();
      if (m.shown) { await press(m.item); await page.waitForTimeout(500); }
      return m;
    };
    const sections = () => sheet.locator('.kiln-ss-page').evaluateAll((els) => els.map((s) => ({
      id: s.dataset.page, title: s.querySelector('.kiln-ss-who strong')?.textContent || '',
      rows: s.querySelectorAll('.kiln-ps-item').length,
      beforeAfter: [...s.querySelectorAll('.kiln-ps-item')].every(r => r.querySelector('.kiln-ps-before') && r.querySelector('.kiln-ps-after')),
      text: s.innerText.replace(/\s+/g, ' '),
    })));
    /** Nothing in the sheet runs past its card, and the two main buttons do not overlap. */
    const fits = () => sheet.evaluate((m) => {
      const card = m.querySelector('.kiln-modal-card').getBoundingClientRect();
      const out = [...m.querySelectorAll('.kiln-modal-card *')].filter(e => e.getClientRects().length && e.getBoundingClientRect().right > card.right + 1).map(e => e.id || e.className || e.tagName);
      const a = m.querySelector('#kiln-ss-go')?.getBoundingClientRect(), b = m.querySelector('#kiln-ss-only')?.getBoundingClientRect();
      const overlap = a && b && b.width && !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      return { out: out.slice(0, 4), overlap: !!overlap, wide: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    const status = page.locator('#kiln-status');
    const end = async () => {
      check(scope, `${name}: no script errors`, w.errors.length === 0, w.errors.join(' | ').slice(0, 200));
      check(scope, `${name}: nothing outside the local server was needed`, w.blocked.length === 0, w.blocked.slice(0, 3).join(', '));
      await context.close();
    };
    return { w, page, context, ready, shot, edit, goTo, copies, menuItem, closeMenu, sheet, openSheet, sections, fits, status, end };
  }

  if (which === 'together') return together();

  // ── a, b, c: two pages, one change ─────────────────────────────────────────
  {
    const s = await start('two pages');
    const { w, page } = s;
    await s.edit(' and more');
    check(scope, 'page A\'s edit is kept in this browser under its own file', (await s.copies()).includes('about.html'), (await s.copies()).join());
    await s.goTo(B_URL);
    check(scope, 'going to page B leaves A (the browser\'s "Leave site?" is answered)', new URL(page.url()).pathname === '/', `${page.url()}, ${w.leaves} leave question(s)`);
    check(scope, 'on B, "Pick up where you left off?" is not shown (B has nothing saved)', (await page.getByText('Pick up where you left off?').count()) === 0);
    const before = await s.menuItem();
    check(scope, 'with nothing typed on B yet, the menu already offers "Waiting on other pages (1)"', before.words === 'Waiting on other pages (1)', before.words || 'not shown');
    await s.closeMenu();
    await s.edit(' Hello');
    const m = await s.openSheet();
    check(scope, 'after an edit on B the menu item reads "Waiting on other pages (1)"', m.words === 'Waiting on other pages (1)', m.words || 'not shown');
    const list = await s.sections();
    check(scope, 'the sheet lists two pages, this page first', list.length === 2 && list[0].id === 'here' && /about\.html$/.test(list[1].id), JSON.stringify(list.map(g => [g.id, g.title])));
    check(scope, 'each page shows its change as before and after', list.length === 2 && list.every(g => g.rows >= 1 && g.beforeAfter), JSON.stringify(list.map(g => [g.rows, g.beforeAfter])));
    check(scope, 'A\'s row says what the part read and reads now', /and more/.test(list[1]?.text || ''), (list[1]?.text || '').slice(0, 160));
    const goWords = (await s.sheet.locator('#kiln-ss-go').innerText()).trim();
    check(scope, 'the main button reads "Publish 2 edits on 2 pages"', goWords === 'Publish 2 edits on 2 pages', goWords);
    check(scope, '"Only this page" is there', (await s.sheet.locator('#kiln-ss-only').isVisible()) && (await s.sheet.locator('#kiln-ss-only').innerText()).trim() === 'Only this page');
    const lay = await s.fits();
    check(scope, 'nothing in the sheet runs past its card, and its buttons do not overlap', !lay.out.length && !lay.overlap && !lay.wide, JSON.stringify(lay));
    await s.shot('set-sheet-two-pages');
    w.slow = 1500;
    // Every line the status bar shows from here on (the deploy's own lines follow the done line).
    await page.evaluate(() => {
      window.__statusSeen = [];
      const el = document.getElementById('kiln-status');
      if (el) new MutationObserver(() => { const t = el.innerText.trim(); if (t && window.__statusSeen.at(-1) !== t) window.__statusSeen.push(t); }).observe(el, { childList: true, subtree: true, characterData: true });
    });
    await press(s.sheet.locator('#kiln-ss-go'));
    await page.waitForTimeout(700);
    const step = ((await s.sheet.locator('#kiln-ss-say').innerText().catch(() => '')) || '').trim();
    check(scope, 'while it is sent, the sheet says where it is', !!step, step || 'no line');
    const shut = await s.sheet.evaluate((m) => [m.querySelector('.kiln-modal-actions [data-close]'), m.querySelector('.kiln-modal-x')].map(b => !!b && b.disabled && getComputedStyle(b).opacity < 1));
    check(scope, 'while it is sent, Cancel and the close button are dimmed and cannot be pressed', shut.every(Boolean), JSON.stringify(shut));
    await page.keyboard.press('Escape');
    await page.mouse.click(4, 4);
    await page.waitForTimeout(150);
    check(scope, 'while it is sent, Escape and a click outside leave the sheet open', (await s.sheet.count()) === 1);
    await s.shot('set-sheet-progress');
    await page.waitForFunction(() => /^Published 2 pages as one change\./.test(document.getElementById('kiln-status')?.innerText.trim() || ''), null, { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(2000);
    const still = (await s.status.innerText().catch(() => '')).trim();
    check(scope, 'two seconds after the publish the done line is still shown', /^Published 2 pages as one change\./.test(still), still);
    await s.shot('set-done-line');
    const paths = (w.trees[0]?.tree || []).map(t => t.path).sort();
    check(scope, 'GitHub receives ONE tree holding both pages\' files', w.trees.length === 1 && JSON.stringify(paths) === JSON.stringify(['about.html', 'index.html']), `${w.trees.length} tree(s): ${paths.join(', ')}`);
    check(scope, 'ONE commit and ONE branch move', w.commits.length === 1 && w.moves.length === 1, `${w.commits.length} commit(s), ${w.moves.length} move(s)`);
    const sent = Object.fromEntries((w.trees[0]?.tree || []).map(t => [t.path, t.content || '']));
    check(scope, 'each file holds its own page\'s edit', /and more/.test(sent['about.html'] || '') && /Hello/.test(sent['index.html'] || ''));
    const seen = await page.evaluate(() => window.__statusSeen || []);
    check(scope, 'the status line says the pages were published as one change', seen.some(t => /^Published 2 pages as one change\./.test(t)), seen.join(' → ').slice(0, 300));
    await page.waitForFunction(() => /going live/.test(document.getElementById('kiln-status')?.innerText || ''), null, { timeout: 12000 }).catch(() => {});
    const going = (await page.evaluate(() => window.__statusSeen || [])).filter(t => /going live/.test(t));
    check(scope, 'the going-live line names the pages: "Your 2 pages are going live…"', going.length > 0 && going.every(t => /^Your 2 pages are going live…/.test(t)), going.join(' | ') || 'none seen');
    await s.shot('set-going-live');
    check(scope, 'the sheet has closed', (await s.sheet.count()) === 0);
    check(scope, 'this page\'s published part is no longer marked as changed', (await page.locator('.kiln-modified').count()) === 0, `${await page.locator('.kiln-modified').count()} marked`);
    const after = await s.menuItem();
    check(scope, 'the menu item is gone', !after.shown, after.words);
    await s.closeMenu();
    const left = await s.copies();
    check(scope, 'page A\'s saved copy is gone from this browser', !left.includes('about.html'), left.join() || 'none left');
    await s.end();
  }

  // ── d: a page's changes are discarded from the sheet ───────────────────────
  {
    const s = await start('discard a page');
    const { page } = s;
    await s.edit(' and more');
    await s.goTo(B_URL);
    await s.edit(' Hello');
    await s.openSheet();
    // The page-level control that drops the page is the last of its controls (its words are changing).
    const other = s.sheet.locator('.kiln-ss-page:not([data-page="here"])');
    const drop = other.locator('.kiln-ss-ctl button').last();
    check(scope, 'the other page has its own controls, a way to open it and one to drop it', (await other.locator('.kiln-ss-ctl button').count()) === 2);
    await press(drop);
    await page.waitForTimeout(400);
    const ask = page.locator('#kiln-modal.kiln-ask');
    const asked = ((await ask.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    check(scope, 'Kiln asks first, in its own dialog, naming the page', (await ask.count()) === 1 && /not been published/.test(asked) && /Our story/.test(asked), asked.slice(0, 160));
    check(scope, 'nothing is dropped before the answer', (await s.copies()).includes('about.html'));
    await s.shot('set-discard-question');
    await press(page.locator('#kiln-ask-go'));
    await page.waitForTimeout(500);
    check(scope, 'after the answer, that page\'s copy is gone', !(await s.copies()).includes('about.html'), (await s.copies()).join());
    const list = await s.sections();
    const title = ((await s.sheet.locator('#kiln-ss-title').innerText().catch(() => '')) || '').trim();
    const goWords = ((await s.sheet.locator('#kiln-ss-go').innerText().catch(() => '')) || '').trim();
    check(scope, 'the count drops: one page and one change left', list.length === 1 && list[0].id === 'here' && title === '1 change on 1 page' && goWords === 'Publish 1 edit', `${list.length} page(s), "${title}", "${goWords}"`);
    await s.shot('set-after-discard');
    await s.end();
  }

  // ── e: the same part changed on GitHub ─────────────────────────────────────
  {
    const s = await start('conflict');
    const { w, page } = s;
    await s.edit(' and more');
    await s.goTo(B_URL);
    await s.edit(' Hello');
    // On GitHub someone changes the same part of A's file.
    const was = await page.evaluate((name) => { try { const c = JSON.parse(localStorage.getItem(name)); return Object.values(c.more || {})[0]?.was || ''; } catch { return ''; } }, `kiln_pending:${REPO}:about.html`);
    const a = w.files['about.html'];
    const changed = !!was && a.text.includes(`>${was}<`);
    w.files['about.html'] = { text: a.text.replace(`>${was}<`, '>Their own heading<'), sha: 'a-theirs' };
    check(scope, 'the stand-in\'s copy of A now differs in the same part', changed, was.slice(0, 60));
    await s.openSheet();
    await press(s.sheet.locator('#kiln-ss-go'));
    const which = page.locator('#kiln-which-theirs');
    await which.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    const dialog = ((await page.locator('#kiln-modal.kiln-ask-which').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    check(scope, 'the "Keep theirs / Use mine" question shows, with both texts', (await which.count()) === 1 && (await page.locator('#kiln-which-mine').count()) === 1 && /Their own heading/.test(dialog) && /and more/.test(dialog), dialog.slice(0, 200));
    check(scope, 'the question says someone else changed it since you edited it', /on “Our story[^”]*” was changed by someone else since you edited it\./.test(dialog) && !/after this page was made/.test(dialog), dialog.slice(0, 200));
    check(scope, 'its small line says "discards", never "drops"', /Keep theirs discards your edit\. Use mine publishes yours in its place\./.test(dialog) && !/drops/.test(dialog) && /Theirs/.test(dialog) && /Yours/.test(dialog));
    check(scope, 'NO tree and NO branch move was sent before an answer', w.trees.length === 0 && w.moves.length === 0 && w.commits.length === 0, `${w.trees.length} tree(s), ${w.moves.length} move(s)`);
    await s.shot('set-conflict');
    await press(page.locator('#kiln-which-mine'));
    await page.waitForTimeout(2500);
    const paths = (w.trees[0]?.tree || []).map(t => t.path).sort();
    check(scope, 'after "Use mine", one tree with both files and one branch move', w.trees.length === 1 && w.moves.length === 1 && JSON.stringify(paths) === JSON.stringify(['about.html', 'index.html']) && /and more/.test(w.trees[0].tree.find(t => t.path === 'about.html')?.content || ''), `${w.trees.length} tree(s): ${paths.join(', ')}`);
    await s.end();
  }

  // ── f: a saved value holding a script is held back ─────────────────────────
  {
    const s = await start('held back');
    const { w, page } = s;
    await s.edit(' and more');
    await s.goTo(B_URL);
    // What this browser keeps for A is changed behind Kiln's back: its HTML holds a script tag, and its title is long.
    const tampered = await page.evaluate((name) => {
      try {
        const c = JSON.parse(localStorage.getItem(name));
        const k = Object.keys(c.edits)[0];
        c.edits[k].html = 'Our story<script>alert(1)</script>';
        c.page.title = 'Our story, from the first jar in a borrowed kitchen to the shop on the corner, with every recipe we kept and the ones we threw away';
        localStorage.setItem(name, JSON.stringify(c));
        return true;
      } catch { return false; }
    }, `kiln_pending:${REPO}:about.html`);
    check(scope, 'a saved copy for A holding a script tag is put in this browser', tampered);
    await s.edit(' Hello');
    await s.openSheet();
    const list = await s.sections();
    const held = list.find(g => g.id !== 'here');
    check(scope, 'that change\'s row says it holds code Kiln does not publish from here', !!held && held.text.includes('This change holds code Kiln does not publish from here.'), (held?.text || 'no such page').slice(0, 200));
    const goWords = ((await s.sheet.locator('#kiln-ss-go').innerText().catch(() => '')) || '').trim();
    check(scope, 'the held change is not counted on the button', goWords === 'Publish 1 edit', goWords);
    const title = ((await s.sheet.locator('#kiln-ss-title').innerText().catch(() => '')) || '').trim();
    check(scope, 'the title counts each waiting change once: "2 changes on 2 pages"', title === '2 changes on 2 pages', title);
    const heldRow = await s.sheet.locator('.kiln-ss-page:not([data-page="here"]) .kiln-ps-item').evaluateAll((els) => els.map(r => ({ ba: !!(r.querySelector('.kiln-ps-before') || r.querySelector('.kiln-ps-after')), text: r.innerText })));
    check(scope, 'the held row has no before or after, and shows none of the code', heldRow.length === 1 && !heldRow[0].ba && !/alert/.test(heldRow[0].text), JSON.stringify(heldRow).slice(0, 200));
    const lay = await s.fits();
    check(scope, 'a long page title wraps inside the card', !lay.out.length && !lay.overlap && !lay.wide, JSON.stringify(lay));
    await s.shot('set-held-back');
    await press(s.sheet.locator('#kiln-ss-go'));
    await page.waitForTimeout(2500);
    const paths = (w.trees[0]?.tree || []).map(t => t.path);
    const sentA = (w.trees[0]?.tree || []).find(t => t.path === 'about.html');
    check(scope, 'after "Publish all" the tree does not carry A\'s held value', w.trees.length === 1 && (!sentA || !/<script>alert/.test(sentA.content || '')), `${w.trees.length} tree(s): ${paths.join(', ')}`);
    check(scope, 'the held copy is still waiting in this browser', (await s.copies()).includes('about.html'), (await s.copies()).join());
    await s.end();
  }

  // ── h: two tabs: the set is published from the second, the first is told ───
  {
    const s = await start('two tabs');
    const { w, page, context } = s;
    await s.edit(' and more');
    const tab = await context.newPage();
    tab.on('pageerror', (e) => w.errors.push(String(e)));
    tab.on('dialog', (d) => d.accept().catch(() => {}));
    await tab.goto(B_URL, { waitUntil: 'load' });
    await tab.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await tab.waitForTimeout(700);
    const heading = tab.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first();
    await heading.scrollIntoViewIfNeeded();
    await (phone ? heading.tap() : heading.click());
    await tab.keyboard.type(' Hello');
    await (phone ? tab.locator('#kiln-toolbar .kiln-tb-save').tap() : tab.locator('#kiln-toolbar .kiln-tb-save').click());
    await tab.waitForTimeout(400);
    await (phone ? tab.locator('#kiln-fab').tap() : tab.locator('#kiln-fab').click());
    await tab.waitForTimeout(350);
    await (phone ? tab.locator('#kiln-waiting').tap() : tab.locator('#kiln-waiting').click());
    await tab.waitForTimeout(500);
    await (phone ? tab.locator('#kiln-ss-go').tap() : tab.locator('#kiln-ss-go').click());
    await tab.waitForFunction(() => !document.querySelector('.kiln-setsheet'), null, { timeout: 8000 }).catch(() => {});
    check(scope, 'the second tab publishes both pages as one tree', w.trees.length === 1 && (w.trees[0].tree || []).some(t => t.path === 'about.html'), `${w.trees.length} tree(s)`);
    await page.bringToFront();
    await page.waitForFunction(() => (window.__statusSeen || []).some(t => t === 'These were published from another tab.'), null, { timeout: 6000 }).catch(() => {});
    const seen = await page.evaluate(() => window.__statusSeen || []);
    check(scope, 'the first tab says "These were published from another tab."', seen.includes('These were published from another tab.'), seen.slice(-4).join(' → ').slice(0, 200));
    check(scope, 'and its edit no longer waits there', (await page.locator('.kiln-modified').count()) === 0, `${await page.locator('.kiln-modified').count()} marked`);
    await s.shot('set-other-tab');
    await tab.close();
    await s.end();
  }

  // ── g: nothing waiting elsewhere ───────────────────────────────────────────
  {
    const s = await start('nothing elsewhere');
    await s.edit(' Hello');
    const m = await s.menuItem();
    check(scope, 'someone with edits on this page only sees no "Waiting on other pages"', !m.shown && (await s.page.locator('#kiln-waiting').count()) <= 1, m.words);
    await s.closeMenu();
    await s.end();
  }

  // ── "Several pages together" (Settings): its own pass ──────────────────────
  async function together() {
    const BACK = /^Your (1 )?waiting edit on this page is back\. Not published yet\./;
    const NO_ROOM = 'This browser has no room to keep these edits. Publish this page before you leave it.';
    /** Settings, from the menu. Returns the dialog. */
    const settings = async (s) => {
      await s.menuItem();
      const item = s.page.locator('#kiln-settings');
      if (!(await item.isVisible().catch(() => false))) { await s.closeMenu(); return null; }
      await press(item);
      await s.page.waitForTimeout(400);
      return s.page.locator('#kiln-modal');
    };
    /** Choose a way of working (and the preview box) in Settings, Save, and close. */
    const choose = async (s, value, noPreview = null) => {
      const m = await settings(s);
      await press(m.locator(`input[name="kiln-way"][value="${value}"]`));
      if (noPreview !== null && (await m.locator('#kiln-set-nopreview').isChecked()) !== noPreview) await press(m.locator('#kiln-set-nopreview'));
      await press(m.locator('#kiln-set-save'));
      await s.page.waitForTimeout(300);
      await press(m.getByRole('button', { name: 'Close' }).last());
      await s.page.waitForTimeout(300);
    };
    const quick = async (s) => {
      const q = s.page.locator('#kiln-publish-quick');
      const shown = await q.isVisible().catch(() => false);
      const fit = shown ? await q.evaluate((b) => { const r = b.getBoundingClientRect(); return b.scrollWidth <= b.clientWidth + 1 && b.scrollHeight <= b.clientHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1; }) : false;
      return { q, shown, fit, words: shown ? (await q.innerText()).trim() : '' };
    };
    const seen = (s) => s.page.evaluate(() => window.__statusSeen || []);

    // 1. In the demo the choice is not offered.
    {
      const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
      await context.addInitScript(() => { try { localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ } });
      const page = await context.newPage();
      await page.goto(A_URL, { waitUntil: 'load' });
      await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(700);
      await press(page.locator('#kiln-fab'));
      await page.waitForTimeout(350);
      const item = page.locator('#kiln-settings');
      if (await item.isVisible().catch(() => false)) { await press(item); await page.waitForTimeout(400); }
      check(scope, 'in the demo Settings opens and offers no way of working', (await page.locator('#kiln-modal').isVisible().catch(() => false)) && (await page.locator('input[name="kiln-way"]').count()) === 0);
      await context.close();
    }

    // 2. The choice is off: leaving an edited page still asks.
    {
      const s = await start('choice off');
      await s.edit(' and more');
      await s.goTo(B_URL);
      check(scope, 'with "One page at a time", going from an edited page asks "Leave site?"', s.w.leaves === 1, `${s.w.leaves} leave question(s)`);
      await s.end();
    }

    // 3 to 8. The choice in Settings, then a set made across pages.
    {
      const s = await start('choice on');
      const { w, page } = s;
      const m = await settings(s);
      const opts = m ? await m.locator('input[name="kiln-way"]').evaluateAll((els) => els.map(i => ({ value: i.value, checked: i.checked, text: i.closest('label').innerText.replace(/\s+/g, ' ').trim() }))) : [];
      check(scope, 'Settings offers two ways of working, "One page at a time" chosen', opts.length === 2 && opts[0].checked && /^One page at a time/.test(opts[0].text) && /^Several pages together/.test(opts[1].text), JSON.stringify(opts).slice(0, 200));
      const lay = m ? await m.evaluate((el) => {
        const card = el.querySelector('.kiln-modal-card').getBoundingClientRect();
        const roles = [...el.querySelectorAll('.kiln-role')].map(r => r.getBoundingClientRect());
        return { out: roles.filter(r => r.right > card.right + 1 || r.left < card.left - 1).length, wide: document.documentElement.scrollWidth > innerWidth + 1 };
      }) : { out: -1 };
      check(scope, 'the two options fit the card as the other options do', lay.out === 0 && !lay.wide, JSON.stringify(lay));
      if (m) await m.locator('input[name="kiln-way"]').last().scrollIntoViewIfNeeded();
      await s.shot('together-settings');
      if (m) { await press(m.getByRole('button', { name: 'Close' }).last()); await page.waitForTimeout(300); }
      await choose(s, 'together');
      check(scope, 'the choice is kept in this browser', (await page.evaluate(() => localStorage.getItem('kiln_way'))) === 'together');
      await s.edit(' and more');
      await s.goTo(B_URL);
      check(scope, 'with "Several pages together", going from an edited page asks nothing', w.leaves === 0, `${w.leaves} leave question(s)`);
      const one = await quick(s);
      check(scope, 'on B the Publish button reads "Publish 1 edit on 1 other page"', one.words === 'Publish 1 edit on 1 other page' && one.fit, `${one.words || 'not shown'}${one.fit ? '' : ' (cut off)'}`);
      await s.shot('together-button-other');
      await s.edit(' Hello');
      const two = await quick(s);
      check(scope, 'after an edit on B it reads "Publish 2 edits on 2 pages"', two.words === 'Publish 2 edits on 2 pages' && two.fit, `${two.words || 'not shown'}${two.fit ? '' : ' (cut off)'}`);
      await s.shot('together-button-two');
      await s.goTo(A_URL);
      check(scope, 'going back to A asks nothing either', w.leaves === 0, `${w.leaves} leave question(s)`);
      check(scope, 'on A "Pick up where you left off?" is not asked', (await page.getByText('Pick up where you left off?').count()) === 0);
      check(scope, 'A\'s edit is back on the page', (await page.locator('.kiln-modified').count()) >= 1 && /and more/.test(await page.locator('h1.kiln-field, h2.kiln-field, h3.kiln-field').first().innerText()));
      const back = await seen(s);
      check(scope, 'the status line says the waiting edit is back, not published yet', back.some(t => BACK.test(t)), back.join(' → ').slice(0, 240));
      const onA = await quick(s);
      await press(onA.q);
      await page.waitForTimeout(600);
      const goWords = ((await s.sheet.locator('#kiln-ss-go').innerText().catch(() => '')) || '').trim();
      check(scope, 'Publish opens the set sheet with "Publish 2 edits on 2 pages"', (await s.sheet.count()) === 1 && goWords === 'Publish 2 edits on 2 pages', goWords || 'no sheet');
      await press(s.sheet.locator('#kiln-ss-go'));
      await page.waitForFunction(() => !document.querySelector('.kiln-setsheet'), null, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(500);
      const paths = (w.trees[0]?.tree || []).map(t => t.path).sort();
      check(scope, '"Publish all" sends ONE tree with both files, ONE commit, ONE branch move', w.trees.length === 1 && w.commits.length === 1 && w.moves.length === 1 && JSON.stringify(paths) === JSON.stringify(['about.html', 'index.html']), `${w.trees.length} tree(s): ${paths.join(', ')}; ${w.commits.length} commit(s), ${w.moves.length} move(s)`);

      // Without the preview: the set goes at once.
      await choose(s, 'together', true);
      await s.edit(' again');
      await s.goTo(B_URL);
      await s.edit(' there');
      const pre = await quick(s);
      await press(pre.q);
      await page.waitForTimeout(400);
      check(scope, 'with "Publish without the preview" ticked no sheet opens', (await s.sheet.count()) === 0);
      await page.waitForFunction(() => (window.__statusSeen || []).some(t => /^Published 2 pages as one change\./.test(t)), null, { timeout: 8000 }).catch(() => {});
      const paths2 = (w.trees[1]?.tree || []).map(t => t.path).sort();
      check(scope, 'and the set is sent as one tree and one branch move', w.trees.length === 2 && w.moves.length === 2 && JSON.stringify(paths2) === JSON.stringify(['about.html', 'index.html']), `${w.trees.length} tree(s): ${paths2.join(', ')}`);
      check(scope, 'the status line says "Published 2 pages as one change."', (await seen(s)).some(t => /^Published 2 pages as one change\./.test(t)));

      // Back to one page at a time: the button reads as before, at once.
      await choose(s, 'together', false);
      await s.goTo(A_URL);
      await s.edit(' once more');
      await s.goTo(B_URL);
      await s.edit(' too');
      const before = await quick(s);
      await choose(s, 'one');
      const after = await quick(s);
      check(scope, 'switched back to "One page at a time", the button reads as before at once', /on 2 pages/.test(before.words) && after.shown && after.words === 'Publish 1 edit', `"${before.words}" → "${after.words}"`);
      await s.shot('together-switched-back');
      await s.end();
    }

    // 9. No room left in this browser.
    {
      const s = await start('no room', { way: 'together', full: true });
      await s.edit(' and more');
      await s.page.waitForTimeout(500);
      await s.edit(' more');
      await s.edit(' and more');
      await s.page.waitForTimeout(500);
      const said = (await seen(s)).filter(t => t === NO_ROOM).length;
      check(scope, 'with no room to keep the edits the status line says so, once', said === 1, `${said} time(s): ${(await seen(s)).join(' → ').slice(0, 240)}`);
      await s.goTo(B_URL);
      check(scope, 'and leaving the page asks "Leave site?"', s.w.leaves === 1, `${s.w.leaves} leave question(s)`);
      await s.end();
    }
  }
}

/**
 * Forms ("forms"): the site's owner, signed in with a session on a real site,
 * the worker and the forms service played by this script. With forms off (a
 * 404, or `on: false`) Add a section offers no Form. With forms on it does;
 * Form and a place open the panel; each starting point shows its fields; a
 * label changed, a field made required, a dropdown with choices added and
 * moved, the button's words and the thank-you message set, Save asks the
 * service once with exactly those fields; the page then holds the plain form
 * (the service's address, real labels, native inputs, the honeypot, a button)
 * and Publish commits it. Pressing the form while editing opens the same panel
 * and sends nothing; a refusal is said in the panel, never in a browser box.
 * On a phone: nothing of the panel off the screen sideways, every press target
 * 44 px, the panel scrolls, and with the keyboard up (laid over the page, as
 * iOS does) Save is still above it. Words only on a control, a row's label or
 * the dialog: none under the form on the page.
 */
async function runForms(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} forms       `;
  const WORKER = 'https://worker.invalid';
  const FORMS = 'https://forms.invalid';
  const REPO = 'acme/site';
  const S1 = '1'.repeat(64);
  const ID = 'k3m9q2x7p4w8r1t6y5z0';
  const DAY = 24 * 3600 * 1000;
  const KEYBOARD = 336;   // a phone keyboard's height
  const THANKS = 'Thank you. Your message has been sent.';
  const source = await (await fetch(URL_ARG)).text();
  const file = new URL(URL_ARG).pathname.replace(/^\/+/, '').replace(/(^|\/)$/, '$1index.html');
  const words = async (locator) => ((await locator.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const press = (page, locator) => (phone ? locator.tap() : locator.click());
  const card = (page) => page.locator('#kiln-modal .kiln-modal-card');
  const shot = async (page, step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `forms-${step}-${size.width}.png`) }); };

  /** One browser, signed in as the owner, with the worker this script plays answering GET /editor/forms with `answer`. `start`: the page's HTML, shown and on file, in place of the local one. */
  async function open(answer, start = null) {
    const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
    await context.addInitScript(([seed, phone]) => {
      try {
        localStorage.setItem('kiln_guide', '1');
        if (!localStorage.getItem('kiln_admin')) localStorage.setItem('kiln_admin', JSON.stringify(seed));
      } catch { /* ignore */ }
      if (!phone || !window.visualViewport) return;
      // The keyboard as iOS has it: laid over the page, so the layout viewport stays and the visual one is shorter.
      const real = window.visualViewport, kb = new EventTarget();
      let up = 0;
      for (const k of ['width', 'offsetLeft', 'offsetTop', 'pageLeft', 'pageTop', 'scale']) Object.defineProperty(kb, k, { get: () => real[k] });
      Object.defineProperty(kb, 'height', { get: () => real.height - up });
      real.addEventListener('resize', () => kb.dispatchEvent(new Event('resize')));
      real.addEventListener('scroll', () => kb.dispatchEvent(new Event('scroll')));
      Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => kb });
      window.__uiKeyboard = (px) => { up = px; kb.dispatchEvent(new Event('resize')); };
    }, [{ session: S1, login: 'robin', repo: REPO, exp: Date.now() + 180 * DAY }, phone]);
    const w = { answer, gets: 0, posts: [], backs: [], checks: [], kept: [], told: [], conflicts: [], elsewhere: null, failPut: false, failOff: 0, clock: 100, refusal: null, formsHost: [], puts: [], blocked: [], dialogs: [], current: start || source, sha: 'sha0' };
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
      if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
      }
      if (start && u.origin === ORIGIN && req.resourceType() === 'document' && u.pathname === new URL(URL_ARG).pathname) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: start });
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      // The forms service: whatever reaches it is counted (an entry sent is a POST).
      if (u.origin === FORMS) { w.formsHost.push(`${req.method()} ${u.pathname}`); return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not here' }); }
      if (u.origin === 'https://raw.githubusercontent.com') return route.abort();   // the owner's public release check
      if (u.origin !== WORKER) return refuse(route, w.blocked);
      if (req.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session, Accept', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS' } });
      }
      const p = decodeURIComponent(u.pathname);
      if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'], ownerSessions: true });
      if (req.headers()['x-kiln-session'] !== S1) return json({ code: 'signin_ended' }, 401);
      // The service says forms are on in its answer about the session, and says nothing of them when they are off.
      const formsOn = w.answer.status === 200 && w.answer.body.on === true;
      if (p === '/auth/session') return json({ ok: true, role: 'owner', login: 'robin', repo: REPO, exp: Date.now() + 180 * DAY, ...(formsOn ? { forms: true } : {}) });
      if (p === '/editor/forms' && req.method() === 'GET') { w.gets++; return json(formsOn ? { ...w.answer.body, forms: [...(w.answer.body.forms || []), ...w.kept] } : w.answer.body, w.answer.status); }
      if (p === '/editor/forms' && req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        // The editor's own three: a form taken off its page (told after the commit, so `after` is the commits made by then), opened again, or unmade.
        for (const verb of ['off', 'on', 'unmake']) {
          if (typeof body[verb] !== 'string') continue;
          w.told.push({ [verb]: body[verb], after: w.puts.length });
          if (verb === 'off' && w.failOff > 0) { w.failOff--; return json({ error: 'busy' }, 503); }
          if (verb === 'unmake') { w.kept = w.kept.filter(x => x.id !== body[verb]); return json({ ok: true, id: body[verb], unmade: true }); }
          const wasOff = !!w.kept.find(x => x.id === body[verb])?.off;
          w.kept = w.kept.map(x => (x.id === body[verb] ? { ...x, off: verb === 'off', updated_at: w.clock + 1 } : x));
          return json({ ok: true, id: body[verb], off: verb === 'off', was_off: wasOff, updated_at: ++w.clock });
        }
        // The editor's rollback (`back`): the form as it was before the save whose page was then not published.
        if (typeof body.back === 'string') {
          w.backs.push(body);
          const old = body.form || {};
          const again = { id: body.back, name: old.name, fields: old.fields, thanks: old.thanks || THANKS, redirect: '', off: false, action: `${FORMS}/f/${body.back}`, updated_at: ++w.clock };
          w.kept = [...w.kept.filter(x => x.id !== body.back), again];
          return json({ ok: true, form: again });
        }
        const f = body.form || {};
        // Changed in another tab since this one read it (w.elsewhere: when): refused, with that time, until the editor names it.
        if (w.elsewhere && f.id && body.was !== w.elsewhere) {
          w.conflicts.push(body);
          return json({ code: 'changed_elsewhere', error: 'This form was changed somewhere else after you opened it here: in another tab, in the editor or in the dashboard.', updated_at: w.elsewhere }, 409);
        }
        if (body.check) {   // "Add the form" and "Save the form": checked, and not kept
          w.checks.push({ form: f, was: body.was });
          if (w.refusal) return json(w.refusal.body, w.refusal.status);
          return json({ ok: true, checked: true, form: { id: f.id || '', name: f.name, fields: f.fields, thanks: f.thanks || THANKS, action: f.id ? `${FORMS}/f/${f.id}` : '' } });
        }
        w.posts.push(body);   // Publish: kept
        if (w.refusal) return json(w.refusal.body, w.refusal.status);
        const id = f.id || ID, kept = { id, name: f.name, fields: f.fields, thanks: f.thanks || THANKS, redirect: '', off: false, action: `${FORMS}/f/${id}`, updated_at: ++w.clock };
        const had = f.id ? w.kept.find(x => x.id === id) : null;   // what a change replaces, answered with it as the service does
        w.kept = [...w.kept.filter(x => x.id !== id), kept];
        return json({ ok: true, form: kept, ...(had ? { replaced: { name: had.name, fields: had.fields, thanks: had.thanks, updated_at: had.updated_at } } : {}) });
      }
      if (p === '/presence') return json({ ok: true, others: [], online: [], scope: null });
      if (!p.startsWith('/gh/')) return json({ ok: true, items: [], comments: [], suggestions: [], schedules: [] });
      if (p === '/gh/user') return json({ login: 'robin' });
      if (p === `/gh/repos/${REPO}/contents/${file}`) {
        if (req.method() === 'GET') return json({ sha: w.sha, content: Buffer.from(w.current).toString('base64') });
        if (w.failPut) return json({ message: 'Server Error' }, 500);   // the page's own save fails
        const body = JSON.parse(req.postData());
        w.puts.push(body);
        w.current = Buffer.from(body.content, 'base64').toString();
        w.sha = `sha${w.puts.length}`;
        return json({ commit: { sha: `commit${w.puts.length}` }, content: {} });
      }
      if (p === `/gh/repos/${REPO}/git/ref/heads/main`) return json({ object: { sha: 'head' } });
      if (p.includes('/deployments')) return json([]);
      if (p.endsWith('/status')) return json({ total_count: 0 });
      return json({ message: 'Not Found' }, 404);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('dialog', (d) => { w.dialogs.push(d.message()); d.dismiss().catch(() => {}); });
    await page.goto(URL_ARG, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);
    return { context, page, w, errors };
  }
  const addSection = async (page) => {
    if (!(await page.locator('#kiln-addsection').filter({ visible: true }).count())) { await press(page, page.locator('#kiln-fab')); await page.waitForTimeout(300); }
    await press(page, page.locator('#kiln-addsection').filter({ visible: true }).first());
    await card(page).waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(250);
  };
  const kinds = (page) => card(page).locator('input[name="kiln-add-kind"]').evaluateAll(xs => xs.map(x => x.value));
  /** Run in the page: what of the open panel lies off the screen sideways, the press targets under 44 px, and whether it scrolls. */
  const panelFits = (page) => page.evaluate(() => {
    const c = document.querySelector('#kiln-modal .kiln-modal-card');
    const name = (n) => `${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}${n.dataset.k ? `[${n.dataset.k}]` : ''}${n.dataset.do ? `[${n.dataset.do}]` : ''}${n.dataset.close !== undefined ? '[close]' : ''} "${(n.textContent || n.value || '').trim().slice(0, 16)}"`;
    const off = [], small = [], targets = new Set();
    for (const n of c.querySelectorAll('*')) {
      const r = n.getBoundingClientRect();
      if (r.width && r.height && (r.left < -0.5 || r.right > innerWidth + 0.5)) off.push(name(n));
    }
    for (const n of c.querySelectorAll('button, select, textarea, input')) {
      if (n.type === 'hidden' || n.closest('[hidden]')) continue;
      targets.add(n.type === 'radio' || n.type === 'checkbox' ? (n.closest('label') || n) : n);
    }
    for (const n of targets) { const r = n.getBoundingClientRect(); if (r.width && (r.height < 44 || r.width < 44)) small.push(`${name(n)} ${Math.round(r.width)}x${Math.round(r.height)}`); }
    const body = c.querySelector('.kiln-modal-body');
    const was = body.scrollTop;
    body.scrollTop = 0;
    body.scrollTop = 120;
    const scrolls = body.scrollTop > 0 && getComputedStyle(body).overflowY === 'auto';
    body.scrollTop = was;
    return { off, small, scrolls };
  });
  /** Run in the page: whether Save can be seen and pressed above the keyboard (the visual viewport's bottom). */
  const saveInSight = (page) => page.evaluate(() => {
    const b = document.getElementById('kiln-form-save');
    const r = b.getBoundingClientRect();
    const vv = window.visualViewport, bottom = vv ? vv.offsetTop + vv.height : innerHeight;
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: r.top >= 0 && r.bottom <= bottom + 0.5 && !!at && (at === b || b.contains(at)), why: `Save at ${Math.round(r.top)} to ${Math.round(r.bottom)}, the screen above the keyboard ends at ${Math.round(bottom)}` };
  });
  /** Run in the page: words in the panel that are not on a control, a row's label, the heading or the panel's alert line. */
  const looseWords = (page) => page.evaluate(() => {
    const body = document.querySelector('#kiln-modal .kiln-modal-body');
    const out = [];
    const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (!t.textContent.trim()) continue;
      if (!t.parentElement.closest('label, legend, h3, button, option, select, textarea, [role="alert"]')) out.push(t.textContent.trim().slice(0, 40));
    }
    return out;
  });

  // ── 1. forms off: no Form among the choices ────────────────────────────────
  for (const [why, answer] of [['a 404', { status: 404, body: { code: 'off', error: 'Not Found' } }], ['on: false', { status: 200, body: { on: false, forms: [] } }]]) {
    const { context, page, w, errors } = await open(answer);
    const item = `${await words(page.locator('#kiln-addsection').first())} ${(await page.locator('#kiln-addsection').first().getAttribute('title')) || ''}`;
    await addSection(page);
    const k = await kinds(page);
    check(scope, `forms off (${why}): Add a section asks the service nothing about forms and offers no Form`, w.gets === 0 && !k.includes('form') && k.join() === 'gallery,events,video,map,booking', `${w.gets} ask(s); ${k.join(', ')}`);
    check(scope, `forms off (${why}): its menu item says what it opens, with no word of a form`, /Add a section/.test(item) && /a map/.test(item) && !/form/i.test(item), `"${item}"`);
    if (why === 'a 404') await shot(page, '1-off-add-a-section');
    check(scope, `forms off (${why}): no script errors and nothing sent`, errors.length === 0 && w.posts.length === 0 && w.blocked.length === 0, [...errors, ...w.blocked].join(' | ').slice(0, 200));
    await context.close();
  }

  // ── 2. forms on: add one, edit it, save it, publish it ─────────────────────
  const { context, page, w, errors } = await open({ status: 200, body: { on: true, most_forms: 20, most_fields: 30, types: ['text', 'email', 'tel', 'textarea', 'select', 'checkbox', 'date'], default_thanks: THANKS, forms: [] } });
  try {
    const menuItem = await words(page.locator('#kiln-addsection').first());
    await addSection(page);
    const k = await kinds(page);
    const formChoice = card(page).locator('label.kiln-role', { has: page.locator('input[value="form"]') });
    check(scope, 'forms on: Add a section offers Form, said on the choice itself', k.includes('form') && /^Form\b/.test(await words(formChoice)), `${k.join(', ')}; "${await words(formChoice)}"`);
    const itemTitle = (await page.locator('#kiln-addsection').first().getAttribute('title')) || '';
    check(scope, 'the menu item that opens it is called what the dialog is, "Add a section", not only a gallery or events', /Add a section/.test(`${menuItem} ${itemTitle}`) && (await words(card(page).locator('h3'))) === 'Add a section', `"${menuItem}" "${itemTitle}"`);
    await shot(page, '2-add-a-section');
    await press(page, formChoice);
    await press(page, page.locator('#kiln-add-go'));
    await page.locator('#kiln-pickbar').waitFor({ state: 'visible', timeout: 5000 });
    await shot(page, '3-choose-where');
    await press(page, page.locator('#kiln-spot-end'));
    await card(page).waitFor({ state: 'visible', timeout: 5000 });
    check(scope, 'Form and a place open the form panel', (await words(card(page).locator('h3'))) === 'Add a form');
    const row = (i) => card(page).locator('#kiln-form-fields .kiln-form-row').nth(i);
    const shown = () => card(page).locator('#kiln-form-fields .kiln-form-row').evaluateAll(rs => rs.map(r => `${r.querySelector('[data-k="label"]').value}:${r.querySelector('[data-k="type"]').value}${r.querySelector('[data-k="required"]').checked ? '*' : ''}`));
    for (const [key, t] of Object.entries(FORM_TEMPLATES)) {
      await press(page, card(page).locator('label.kiln-role', { has: page.locator(`input[value="${key}"]`) }));
      await page.waitForTimeout(150);
      const got = await shown();
      const want = t.fields.map(f => `${f.label}:${f.type}${f.required ? '*' : ''}`);
      check(scope, `the ${t.title} starting point shows its fields and its button's words`, JSON.stringify(got) === JSON.stringify(want) && (await card(page).locator('#kiln-form-button').inputValue()) === t.button, got.join(', '));
      await shot(page, `4-start-${key}`);
    }
    await press(page, card(page).locator('label.kiln-role', { has: page.locator('input[value="contact"]') }));
    await row(0).locator('input[data-k="label"]').fill('Your name');
    await press(page, row(2).locator('label', { has: page.locator('input[data-k="required"]') }));
    await press(page, card(page).locator('#kiln-form-addfield'));
    await row(4).locator('input[data-k="label"]').fill('Topic');
    await row(4).locator('select[data-k="type"]').selectOption('select');
    await row(4).locator('textarea[data-k="options"]').fill('Garden\nKitchen\nOther');
    await row(4).scrollIntoViewIfNeeded();
    await shot(page, '5-a-dropdown');
    await press(page, row(4).locator('button[data-do="up"]'));
    await card(page).locator('#kiln-form-button').fill('Send it');
    await card(page).locator('#kiln-form-thanks').fill('Thanks, we will write back soon.');
    check(scope, 'the field moved up is now fourth, before Message', JSON.stringify(await shown()) === JSON.stringify(['Your name:text*', 'Email:email*', 'Phone:tel*', 'Topic:select', 'Message:textarea*']), (await shown()).join(', '));
    const loose = await looseWords(page);
    check(scope, 'every word in the panel is on a control, a row\'s label or its heading', loose.length === 0, loose.slice(0, 4).join(' | '));
    const fit = await panelFits(page);
    check(scope, 'nothing of the panel is off the screen sideways', fit.off.length === 0, fit.off.slice(0, 4).join(', '));
    check(scope, 'the panel scrolls', fit.scrolls);
    if (phone) {
      check(scope, 'phone: every press target in the panel is at least 44 px', fit.small.length === 0, fit.small.slice(0, 8).join(', '));
      const s0 = await saveInSight(page);
      check(scope, 'phone: Save can be seen and pressed', s0.ok, s0.why);
      await press(page, card(page).locator('#kiln-form-button'));
      await page.evaluate((px) => window.__uiKeyboard?.(px), KEYBOARD);
      await page.waitForTimeout(300);
      const s1 = await saveInSight(page);
      check(scope, 'phone: with the keyboard up, Save is still above it', s1.ok, s1.why);
      const typing = await hit(card(page).locator('#kiln-form-button'));
      check(scope, 'phone: and the field being typed in can be seen above the keyboard', typing.ok && (await card(page).locator('#kiln-form-button').evaluate((el) => el.getBoundingClientRect().bottom <= window.visualViewport.height)), typing.why);
      await shot(page, '6-keyboard-up');
      await page.evaluate(() => window.__uiKeyboard?.(0));
      await page.waitForTimeout(200);
    }
    await shot(page, '6-filled-in');
    const fields = [
      { name: 'name', label: 'Your name', type: 'text', required: true }, { name: 'email', label: 'Email', type: 'email', required: true },
      { name: 'phone', label: 'Phone', type: 'tel', required: true }, { name: 'topic', label: 'Topic', type: 'select', required: false, options: ['Garden', 'Kitchen', 'Other'] },
      { name: 'message', label: 'Message', type: 'textarea', required: true },
    ];
    const expected = { form: { name: 'Contact', fields, thanks: 'Thanks, we will write back soon.' } };
    await press(page, card(page).locator('#kiln-form-save'));
    await page.locator('#kiln-modal').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    check(scope, 'Add the form has the service check exactly those fields, once, and keeps nothing there yet', w.checks.length === 1 && JSON.stringify(w.checks[0]) === JSON.stringify(expected) && w.posts.length === 0, JSON.stringify([w.checks, w.posts]).slice(0, 300));
    const onPage = await page.evaluate(() => {
      const f = document.querySelector('form.kiln-form[data-kiln-form]');
      if (!f) return null;
      const hp = f.querySelector('input[name="_kiln_hp"]');
      const sec = f.closest('section');
      return {
        id: f.getAttribute('data-kiln-form'), action: f.getAttribute('action'), method: f.getAttribute('method'),
        labels: [...f.querySelectorAll('label[for]')].map(l => `${l.textContent.trim()}${f.querySelector('#' + CSS.escape(l.htmlFor)) ? '' : ' (no input)'}`),
        controls: [...f.querySelectorAll('input, select, textarea')].filter(c => c !== hp).map(c => `${c.tagName === 'INPUT' ? c.type : c.tagName.toLowerCase()}${c.required ? '*' : ''}`),
        options: [...f.querySelectorAll('select option')].map(o => o.textContent),
        honeypot: !!hp && hp.tabIndex === -1 && !!hp.closest('[aria-hidden="true"]'),
        button: f.querySelector('button[type="submit"]')?.textContent || '',
        besides: sec ? sec.innerText.replace(f.innerText, '').trim() : '(no section)',
      };
    });
    check(scope, 'the page shows the form, which has no address to post to until it is published', onPage && onPage.action === '' && onPage.method === 'post' && onPage.id !== ID, JSON.stringify(onPage)?.slice(0, 200));
    check(scope, 'with its real labels, native inputs, the choices, the mark of its field list, the honeypot and a submit button with its words', onPage
      && JSON.stringify(onPage.labels) === JSON.stringify(['Your name', 'Email', 'Phone', 'Topic', 'Message'])
      && JSON.stringify(onPage.controls) === JSON.stringify(['text*', 'email*', 'tel*', 'select', 'textarea*', 'hidden'])
      && JSON.stringify(onPage.options) === JSON.stringify(['Choose one', 'Garden', 'Kitchen', 'Other']) && onPage.honeypot && onPage.button === 'Send it', JSON.stringify(onPage)?.slice(0, 300));
    check(scope, 'no words of Kiln\'s under or around the form on the page', onPage && onPage.besides === '', onPage?.besides.slice(0, 80));
    await page.locator('form.kiln-form[data-kiln-form]').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot(page, '7-on-the-page');
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page, page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.waitForTimeout(600);
    await shot(page, '8-publish-sheet');
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page, page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1800);
    const sent = w.puts.length ? Buffer.from(w.puts[0].content, 'base64').toString() : '';
    const markup = kilnFormHtml({ id: ID, fields, button: 'Send it' }, `${FORMS}/f/${ID}`);
    check(scope, 'Publish sends one commit holding the form\'s plain HTML in its own section', w.puts.length === 1 && sent.includes(markup) && sent.includes('kiln-form-section') && sent.replace(markup, '').length === sent.length - markup.length, `${w.puts.length} commit(s)`);

    // ── 3. the form on the page, pressed while editing ───────────────────────
    check(scope, 'Publish has the service keep the form first, once, with exactly those fields', w.posts.length === 1 && JSON.stringify(w.posts[0]) === JSON.stringify(expected) && w.checks.length === 1, JSON.stringify(w.posts).slice(0, 300));
    const formEl = page.locator(`form.kiln-form[data-kiln-form="${ID}"]`);
    check(scope, 'and the form on the page now posts to the address the service gave', (await formEl.count()) === 1 && (await formEl.getAttribute('action')) === `${FORMS}/f/${ID}`, `${await formEl.count()} form(s) with the id`);
    const at = page.url();
    await formEl.scrollIntoViewIfNeeded();
    await press(page, formEl.locator('button[type="submit"]'));
    await card(page).waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
    check(scope, 'pressing the form\'s button opens "Change this form" with its fields, words and message', (await words(card(page).locator('h3'))) === 'Change this form'
      && JSON.stringify(await shown()) === JSON.stringify(['Your name:text*', 'Email:email*', 'Phone:tel*', 'Topic:select', 'Message:textarea*'])
      && (await card(page).locator('#kiln-form-button').inputValue()) === 'Send it' && (await card(page).locator('#kiln-form-thanks').inputValue()) === 'Thanks, we will write back soon.'
      && (await row(3).locator('textarea[data-k="options"]').inputValue()) === 'Garden\nKitchen\nOther', (await shown()).join(', '));
    check(scope, 'and sends nothing: no entry posted, the page not left', !w.formsHost.some(x => x.startsWith('POST')) && page.url() === at, `${w.formsHost.join(', ') || 'nothing'} reached the forms address`);
    await shot(page, '9-change-this-form');

    // ── 4. a refusal, said in the panel ──────────────────────────────────────
    w.refusal = { status: 403, body: { code: 'no_plan', error: 'Forms come with a plan. Choose one in the dashboard, then save again.' } };
    await card(page).locator('#kiln-form-thanks').fill('Thank you!');
    await press(page, card(page).locator('#kiln-form-save'));
    await page.waitForTimeout(900);
    const problem = card(page).locator('#kiln-form-problem');
    const seen = await problem.isVisible() ? await hit(problem) : { ok: false, why: 'not shown' };
    check(scope, 'a refusal is said in the panel, in the service\'s words, where it can be seen, with no browser box', (await words(problem)) === w.refusal.body.error && seen.ok && w.dialogs.length === 0 && (await page.locator('#kiln-modal').count()) === 1 && w.checks.length === 2 && w.posts.length === 1,
      `"${await words(problem)}" ${seen.why}; ${w.dialogs.length} browser box(es); ${w.checks.length} check(s), ${w.posts.length} kept`);
    check(scope, 'and Save can be pressed again', !(await card(page).locator('#kiln-form-save').isDisabled()) && (await words(card(page).locator('#kiln-form-save'))) === 'Save the form');
    await shot(page, '10-refused');

    // ── 5. a change to the published form: checked, shown, undone, done again, and kept at Publish ──
    w.refusal = null;
    await card(page).locator('#kiln-form-button').fill('Send now');
    await press(page, card(page).locator('#kiln-form-save'));
    await page.locator('#kiln-modal').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    const buttonWords = async () => words(page.locator(`form.kiln-form[data-kiln-form="${ID}"] button[type="submit"]`));
    check(scope, 'Save the form has the change checked, and the service keeps nothing yet', w.checks.length === 3 && w.checks[2].form.id === ID && w.checks[2].form.thanks === 'Thank you!' && w.posts.length === 1, `${w.checks.length} check(s), ${w.posts.length} kept`);
    check(scope, 'the page shows the changed form', (await buttonWords()) === 'Send now', await buttonWords());
    await page.evaluate(() => document.getElementById('kiln-undo-btn')?.click());
    await page.waitForTimeout(300);
    check(scope, 'Undo puts the form back as it was', (await buttonWords()) === 'Send it', await buttonWords());
    await page.evaluate(() => document.getElementById('kiln-redo-btn')?.click());
    await page.waitForTimeout(300);
    check(scope, 'and Redo brings the change back', (await buttonWords()) === 'Send now', await buttonWords());
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page, page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.waitForTimeout(600);
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page, page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1800);
    const sent2 = w.puts.length > 1 ? Buffer.from(w.puts[1].content, 'base64').toString() : '';
    const markup2 = kilnFormHtml({ id: ID, fields, button: 'Send now' }, `${FORMS}/f/${ID}`);
    check(scope, 'Publish has the service keep the change first, then commits the one form changed in place', w.posts.length === 2 && w.posts[1].form.id === ID && w.posts[1].form.thanks === 'Thank you!'
      && w.puts.length === 2 && sent2.includes(markup2) && sent2.split('data-kiln-form=').length === 2, `${w.posts.length} kept, ${w.puts.length} commit(s), ${sent2.split('data-kiln-form=').length - 1} form(s) in the file`);

    // ── 6. two tabs: the form was changed somewhere else since this tab read it ──
    const openForm = async () => {
      const f = page.locator(`form.kiln-form[data-kiln-form="${ID}"]`);
      await f.scrollIntoViewIfNeeded();
      await press(page, f.locator('button[type="submit"]'));
      await card(page).waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(400);
    };
    const publish = async () => {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await press(page, page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
      await page.waitForTimeout(600);
      if (await page.locator('#kiln-pubsheet-go').count()) await press(page, page.locator('#kiln-pubsheet-go'));
      await page.waitForTimeout(1800);
    };
    const until = async (fn, ms = 15000) => { const t = Date.now(); while (!fn() && Date.now() - t < ms) await page.waitForTimeout(200); };
    const keptNow = () => w.kept.find(x => x.id === ID) || {};
    const formsShown = () => page.locator('form.kiln-form[data-kiln-form]').count();
    w.elsewhere = 777;
    await openForm();
    const mine = async () => {
      await card(page).locator('#kiln-form-thanks').fill('See you soon.');
      await card(page).locator('#kiln-form-button').fill('Send today');   // on the page too, so that Publish has a commit to make
      await press(page, card(page).locator('#kiln-form-save'));
      await page.waitForTimeout(900);
    };
    w.kept = w.kept.map(x => (x.id === ID ? { ...x, off: true } : x));   // and switched off there, too: read when the editor reads the form again
    await mine();
    const said = await words(card(page).locator('#kiln-form-problem'));
    const saidSeen = await card(page).locator('#kiln-form-problem').isVisible() ? await hit(card(page).locator('#kiln-form-problem')) : { ok: false, why: 'not shown' };
    check(scope, 'two tabs: a form changed somewhere else is said in the panel, where it can be seen, and nothing is written over it', /^This form was changed somewhere else/.test(said) && !/press/i.test(said) && (await words(card(page).locator('#kiln-form-newer'))) === 'Show the newer one' && saidSeen.ok
      && (await words(card(page).locator('#kiln-form-save'))) === 'Save mine over it' && w.conflicts.length === 1 && w.posts.length === 2 && w.dialogs.length === 0, `"${said}" ${saidSeen.why || ''}; ${w.conflicts.length} refusal(s), ${w.posts.length} kept`);
    await shot(page, '11-changed-elsewhere');
    // "Show the newer one": the form as the service has it now. Here it has been switched off, which is said before anything else.
    await press(page, card(page).locator('#kiln-form-newer'));
    await page.waitForTimeout(700);
    const offTitle = await words(card(page).locator('h3'));
    const offBoxes = await card(page).locator('.kiln-modal-actions button').evaluateAll(bs => bs.map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), l: r.left, r: r.right, top: r.top, b: r.bottom, h: r.height }; }));
    const offApart = offBoxes.every((a, i) => offBoxes.every((c, j) => i === j || a.r <= c.l + 1 || c.r <= a.l + 1 || a.b <= c.top + 1 || c.b <= a.top + 1));
    const closeBox = await page.locator('#kiln-modal .kiln-modal-x').evaluate((b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; }).catch(() => ({ w: 0, h: 0 }));
    const onSeen = await card(page).locator('#kiln-form-on').count() ? await hit(card(page).locator('#kiln-form-on')) : { ok: false, why: 'not there' };
    check(scope, 'a form that is switched off says so when it is opened, and offers to take entries again', offTitle === 'This form is switched off' && offBoxes.map(b => b.t).join('|') === 'Close|Remove it from the page|Change the form|Take entries again'
      && offApart && offBoxes.every(b => b.l >= 0 && b.r <= size.width) && onSeen.ok && (await card(page).locator('#kiln-form-save').count()) === 0 && w.dialogs.length === 0,
      `"${offTitle}"; ${offBoxes.map(b => `${b.t} ${Math.round(b.l)}-${Math.round(b.r)}@${Math.round(b.top)}`).join(' | ')} ${onSeen.why || ''}`);
    if (size.width <= 700) check(scope, 'on a phone the dialog’s buttons and its close button are 44px to press', offBoxes.every(b => b.h >= 44) && closeBox.w >= 44 && closeBox.h >= 44, `buttons ${offBoxes.map(b => Math.round(b.h)).join(', ')}; close ${Math.round(closeBox.w)}x${Math.round(closeBox.h)}`);
    await shot(page, '16-switched-off');
    await press(page, card(page).locator('#kiln-form-on'));
    await page.waitForTimeout(800);
    // Said in the dialog itself: just after a publish the status line is taken by the Undo offer and the site going live.
    const onTitle = await words(card(page).locator('h3'));
    const onButtons = await card(page).locator('.kiln-modal-actions button').evaluateAll(bs => bs.map(b => b.textContent.trim()));
    check(scope, '"Take entries again" switches the form on at the service, and the dialog says so', JSON.stringify(w.told) === JSON.stringify([{ on: ID, after: w.puts.length }]) && w.kept.find(x => x.id === ID)?.off === false
      && onTitle === 'This form takes entries again' && onButtons.join('|') === 'Done' && w.dialogs.length === 0, `told ${JSON.stringify(w.told)}; "${onTitle}"; ${onButtons.join(', ')}`);
    await shot(page, '17-takes-entries-again');
    await press(page, card(page).locator('.kiln-modal-actions [data-close]'));
    await page.locator('#kiln-modal').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    w.told = [];
    // Opened again it is the ordinary panel; what was typed is typed again, refused again, and saved over on the owner's word.
    await openForm();
    check(scope, 'and opened again it is the ordinary panel', (await words(card(page).locator('h3'))) === 'Change this form' && (await card(page).locator('#kiln-form-save').count()) === 1, await words(card(page).locator('h3')));
    await mine();
    await press(page, card(page).locator('#kiln-form-save'));
    await page.locator('#kiln-modal').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    check(scope, '"Save mine over it" has the form checked with the time the service named, and the panel closes', w.checks.at(-1)?.was === 777 && w.conflicts.length === 2 && (await page.locator('#kiln-modal').count()) === 0, `was ${w.checks.at(-1)?.was}, ${w.conflicts.length} refusal(s)`);
    w.elsewhere = null;

    // ── 7. the page's own save fails after the service kept the form: the service's form goes back ──
    w.failPut = true;
    await publish();
    await until(() => w.backs.length >= 1);
    await page.waitForTimeout(600);
    check(scope, 'the page could not be saved: the service’s form goes back to what the page carries, by the verb that forgets the list no page had', keptNow().thanks === 'Thank you!' && w.posts.length === 3 && w.posts[2].form.thanks === 'See you soon.'
      && w.backs.length === 1 && w.backs[0].back === ID && w.backs[0].form.thanks === 'Thank you!' && w.backs[0].was === w.clock - 1 && w.puts.length === 2, `kept "${keptNow().thanks}", ${w.posts.length} sent to be kept, ${w.puts.length} commit(s)`);
    await shot(page, '12-page-not-saved');
    w.failPut = false;
    await page.keyboard.press('Escape');
    await publish();
    await until(() => w.puts.length >= 3);
    check(scope, 'Publish pressed again keeps the change and commits the page', keptNow().thanks === 'See you soon.' && w.posts.length === 4 && w.puts.length === 3, `kept "${keptNow().thanks}", ${w.posts.length} sent to be kept, ${w.puts.length} commit(s)`);

    // ── 8. Undo of that publish: the page goes back, and the service's form with it ──
    const undo = page.locator('#kiln-status').getByRole('button', { name: 'Undo' });
    const offered = await undo.count();
    if (offered) await press(page, undo);
    await until(() => w.posts.length >= 5);
    await page.waitForTimeout(800);
    check(scope, 'Undo of a publish puts the page back, and the service’s form with it', offered === 1 && w.puts.length === 4 && keptNow().thanks === 'Thank you!' && w.posts.length === 5 && w.posts[4].form.thanks === 'Thank you!' && w.backs.length === 1,
      `${offered} offer(s), ${w.puts.length} commit(s), kept "${keptNow().thanks}", ${w.posts.length} sent to be kept`);

    // ── 9. "Remove the form": off the page at Publish, the service told only after ──
    await openForm();
    const remove = card(page).locator('#kiln-form-remove');
    if (await remove.count()) await remove.scrollIntoViewIfNeeded();
    const boxes = await card(page).locator('.kiln-modal-actions button').evaluateAll(bs => bs.map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), l: r.left, r: r.right, top: r.top, b: r.bottom }; }));
    const apart = boxes.every((a, i) => boxes.every((c, j) => i === j || a.r <= c.l + 1 || c.r <= a.l + 1 || a.b <= c.top + 1 || c.b <= a.top + 1));
    const inside = boxes.every(b => b.l >= 0 && b.r <= size.width);
    const removeSeen = await remove.count() ? await hit(remove) : { ok: false, why: 'not there' };
    check(scope, 'the panel of a published form offers "Remove the form", clear of Cancel and Save and inside the screen', boxes.length === 3 && boxes[0].t === 'Remove the form' && apart && inside && removeSeen.ok,
      `${boxes.map(b => `${b.t} ${Math.round(b.l)}-${Math.round(b.r)}@${Math.round(b.top)}`).join(' | ')} ${removeSeen.why || ''}`);
    await shot(page, '13-remove-the-form');
    if (await remove.count()) await press(page, remove);
    await page.locator('#kiln-modal').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    const status = await words(page.locator('#kiln-status'));
    check(scope, 'pressing it takes the form and its section off the page shown, says what Publish will do, and tells the service nothing yet', (await formsShown()) === 0 && (await page.locator('section.kiln-form-section').count()) === 0
      && /The form is removed, and we keep its entries\. Publish to take it off the page\./.test(status) && w.told.length === 0 && w.dialogs.length === 0, `${await formsShown()} form(s); "${status.slice(0, 140)}"; told ${JSON.stringify(w.told)}`);
    await shot(page, '14-form-removed');
    await page.evaluate(() => document.getElementById('kiln-undo-btn')?.click());
    await page.waitForTimeout(300);
    const back = await formsShown();
    await page.evaluate(() => document.getElementById('kiln-redo-btn')?.click());
    await page.waitForTimeout(300);
    check(scope, 'Undo brings the form back, and Redo removes it again', back === 1 && (await formsShown()) === 0, `${back} after Undo, ${await formsShown()} after Redo`);
    const putsBefore = w.puts.length;
    w.failOff = 2;   // the service does not answer the first two times it is told
    await publish();
    await until(() => w.told.length >= 1);
    const sent3 = w.puts.length > putsBefore ? Buffer.from(w.puts.at(-1).content, 'base64').toString() : 'data-kiln-form (no commit)';
    check(scope, 'Publish commits the page without the form or its section, and only then tells the service, which closes the form', w.puts.length === putsBefore + 1 && !sent3.includes('data-kiln-form') && !sent3.includes('kiln-form-section')
      && JSON.stringify(w.told) === JSON.stringify([{ off: ID, after: putsBefore + 1 }]), `${w.puts.length - putsBefore} commit(s); told ${JSON.stringify(w.told)}`);
    const settled = async (fn, ms = 8000) => { const t = Date.now(); while (!(await fn()) && Date.now() - t < ms) await page.waitForTimeout(150); };
    await settled(async () => (await page.locator('#kiln-modal #kiln-form-off').count()) > 0);
    await page.waitForTimeout(400);
    const stillOn = [await words(card(page).locator('h3')), await words(card(page).locator('.kiln-modal-actions'))];
    check(scope, 'a form that could not be switched off is said, with a way to try again', stillOn[0] === 'The form you removed still takes entries' && stillOn[1] === 'Close Try again' && !w.kept.find(x => x.id === ID)?.off, stillOn.join(' | '));
    await shot(page, '15-still-takes-entries');
    const tryAgain = card(page).locator('#kiln-form-off');
    if (await tryAgain.count()) await press(page, tryAgain);
    await settled(async () => (await card(page).locator('#kiln-form-problem').isVisible().catch(() => false)));
    check(scope, 'tried again and failed again: the dialog says so and keeps the button', /^We could not switch it off just now\./.test(await words(card(page).locator('#kiln-form-problem'))) && (await tryAgain.count()) === 1 && await tryAgain.isEnabled());
    await shot(page, '15b-still-takes-entries-again');
    if (await tryAgain.count()) await press(page, tryAgain);
    await settled(async () => (await words(card(page).locator('h3'))) === 'The form is switched off');
    check(scope, 'tried once more: the form is off at the service, and the dialog says so', (await words(card(page).locator('h3'))) === 'The form is switched off' && (await words(card(page).locator('.kiln-modal-actions'))) === 'Done'
      && w.told.length === 3 && w.told.every(t => t.off === ID) && w.kept.find(x => x.id === ID)?.off === true, `"${await words(card(page).locator('h3'))}"; told ${JSON.stringify(w.told)}`);
    await shot(page, '15c-removed-and-published');
    await page.keyboard.press('Escape');
    check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server, the worker and the forms address was needed', w.blocked.length === 0, w.blocked.slice(0, 3).join(', '));
  } finally { await context.close(); }

  // A page that already carries a Kiln form as it opens: the local page with one written into it, as the editor writes it.
  const panel = await import('../src/editor/forms-panel.js');
  const OLDER = [{ name: 'name', label: 'Your name', type: 'text', required: true }, { name: 'email', label: 'Email', type: 'email', required: true }];
  const NEWER = [...OLDER, { name: 'phone', label: 'Phone', type: 'tel', required: true }];
  const withForm = (fields) => source.replace(/<\/main>/i, `${panel.formSection(panel.formHtml({ id: ID, fields, button: 'Send it' }, `${FORMS}/f/${ID}`))}</main>`);
  const service = (off) => ({ status: 200, body: { on: true, most_forms: 20, most_fields: 30, types: ['text', 'email', 'tel', 'textarea', 'select', 'checkbox', 'date'], default_thanks: THANKS,
    forms: [{ id: ID, name: 'Contact', fields: NEWER, thanks: THANKS, redirect: '', off, action: `${FORMS}/f/${ID}`, updated_at: 50 }] } });
  const publishOn = async (page) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await press(page, page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first());
    await page.waitForTimeout(600);
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page, page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(1800);
  };
  const untilOn = async (page, fn, ms = 15000) => { const t = Date.now(); while (!fn() && Date.now() - t < ms) await page.waitForTimeout(200); };
  const buttonBoxes = (page) => card(page).locator('.kiln-modal-actions button').evaluateAll(bs => bs.map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), l: r.left, r: r.right, top: r.top, b: r.bottom, h: r.height }; }));
  const apartAndInside = (boxes) => boxes.every((a, i) => boxes.every((c, j) => i === j || a.r <= c.l + 1 || c.r <= a.l + 1 || a.b <= c.top + 1 || c.b <= a.top + 1)) && boxes.every(b => b.l >= 0 && b.r <= size.width);
  const places = (boxes) => boxes.map(b => `${b.t} ${Math.round(b.l)}-${Math.round(b.r)}@${Math.round(b.top)}`).join(' | ');
  /** How far the dialog's title stays from its close button, on the lines the button is on. */
  const titleGap = (page) => page.evaluate(() => {
    const h = document.querySelector('#kiln-modal .kiln-modal-body h3'), x = document.querySelector('#kiln-modal .kiln-modal-x').getBoundingClientRect();
    const r = document.createRange(); r.selectNodeContents(h);
    const lines = [...r.getClientRects()].filter(t => t.width > 0);
    return { lines: lines.length, gap: Math.min(999, ...lines.filter(t => t.bottom > x.top && t.top < x.bottom).map(t => x.left - t.right)) };
  });

  // ── 10. a page with an older copy of a form: said as the page opens, and brought up to date ──
  {
    const { context, page, w, errors } = await open(service(false), withForm(OLDER));
    try {
      await card(page).waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(300);
      const title = await words(card(page).locator('h3'));
      const boxes = await buttonBoxes(page);
      check(scope, 'a page with an older copy of a form says so as it opens, and offers to update the form on this page', title === 'This page has an older copy of this form' && boxes.map(b => b.t).join('|') === 'Close|Change the form|Update the form on this page'
        && apartAndInside(boxes) && w.gets === 1 && w.dialogs.length === 0, `"${title}"; ${places(boxes)}; ${w.gets} ask(s)`);
      const clear = (await page.locator('#kiln-modal .kiln-modal-x').count()) ? await titleGap(page) : { lines: 0, gap: -1 };
      check(scope, 'the dialog’s title keeps clear of its close button', clear.lines >= 1 && clear.gap >= 2, `${clear.lines} line(s), ${Math.round(clear.gap)}px from the close button`);
      if (size.width <= 700) check(scope, 'on a phone its buttons are 44px to press', boxes.length === 3 && boxes.every(b => b.h >= 44), `buttons ${boxes.map(b => Math.round(b.h)).join(', ')}`);
      await shot(page, '19-older-copy');
      if (await card(page).locator('#kiln-form-update').count()) await press(page, card(page).locator('#kiln-form-update'));
      await page.locator('#kiln-modal').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(300);
      const f = page.locator(`form.kiln-form[data-kiln-form="${ID}"]`);
      const shownMark = await f.locator('input[name="_kiln_v"]').getAttribute('value').catch(() => '');
      const status = await words(page.locator('#kiln-status'));
      check(scope, '"Update the form on this page" writes the form again from the service’s list, keeps the button’s words, and saves nothing at the service', (await f.count()) === 1 && shownMark === panel.fieldsStamp(NEWER) && (await f.locator('input[name="phone"]').count()) === 1
        && (await words(f.locator('button[type="submit"]'))) === 'Send it' && /The form is up to date\. Publish to put it on the page\./.test(status) && w.posts.length === 0 && w.checks.length === 0,
        `mark ${shownMark}, wanted ${panel.fieldsStamp(NEWER)}; "${status.slice(0, 100)}"; ${w.posts.length + w.checks.length} sent to the service`);
      await f.scrollIntoViewIfNeeded().catch(() => {});
      await shot(page, '20-form-updated');
      await publishOn(page);
      await untilOn(page, () => w.puts.length >= 1);
      await page.waitForTimeout(1200);
      const sent = w.puts.length ? Buffer.from(w.puts.at(-1).content, 'base64').toString() : '';
      check(scope, 'Publish commits the page with the form as the service has it, keeps nothing new at the service, and says nothing more', w.puts.length === 1 && sent.includes(`name="_kiln_v" value="${panel.fieldsStamp(NEWER)}"`) && sent.includes('name="phone"')
        && !sent.includes(panel.fieldsStamp(OLDER)) && w.posts.length === 0 && (await page.locator('#kiln-modal').count()) === 0 && w.dialogs.length === 0, `${w.puts.length} commit(s), ${w.posts.length} kept, ${await page.locator('#kiln-modal').count()} dialog(s)`);
      check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    } finally { await context.close(); }
  }

  // ── 11. a form switched off on purpose, left on its page: not said at every turn, and its panel can be opened ──
  {
    const { context, page, w, errors } = await open(service(true), withForm(NEWER));
    try {
      await page.waitForTimeout(1500);
      check(scope, 'a form that was switched off on purpose is not said as its page opens', (await page.locator('#kiln-modal').count()) === 0 && w.dialogs.length === 0, `${await page.locator('#kiln-modal').count()} dialog(s)`);
      const f = page.locator(`form.kiln-form[data-kiln-form="${ID}"]`);
      await f.scrollIntoViewIfNeeded();
      await press(page, f.locator('button[type="submit"]'));
      await card(page).waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(400);
      const offTitle = await words(card(page).locator('h3'));
      const offBoxes = await buttonBoxes(page);
      check(scope, 'pressed, it says it is switched off, with "Change the form" among the ways on', offTitle === 'This form is switched off' && offBoxes.map(b => b.t).join('|') === 'Close|Remove it from the page|Change the form|Take entries again'
        && apartAndInside(offBoxes) && (size.width > 700 || offBoxes.every(b => b.h >= 44)), `"${offTitle}"; ${places(offBoxes)}`);
      await shot(page, '21-switched-off-change');
      if (await card(page).locator('#kiln-form-change').count()) await press(page, card(page).locator('#kiln-form-change'));
      await page.waitForTimeout(500);
      const panelTitle = await words(card(page).locator('h3'));
      check(scope, '"Change the form" opens the panel of a form that is switched off', panelTitle === 'Change this form' && (await card(page).locator('#kiln-form-save').count()) === 1 && (await card(page).locator('.kiln-form-row').count()) === 3, `"${panelTitle}", ${await card(page).locator('.kiln-form-row').count()} field(s)`);
      if (await card(page).locator('#kiln-form-button').count()) {
        await card(page).locator('#kiln-form-button').fill('Ask us');
        await press(page, card(page).locator('#kiln-form-save'));
      }
      await page.locator('#kiln-modal').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      await publishOn(page);
      await untilOn(page, () => w.puts.length >= 1);
      await page.waitForTimeout(1500);
      const sent = w.puts.length ? Buffer.from(w.puts.at(-1).content, 'base64').toString() : '';
      check(scope, 'published, the reworded form is on the page, the service is not told to take entries, and "This form is switched off" does not open by itself', w.puts.length === 1 && sent.includes('>Ask us</button>') && w.told.length === 0
        && w.posts.length === 1 && w.posts[0].form.off === undefined && (await page.locator('#kiln-modal').count()) === 0 && w.dialogs.length === 0,
        `${w.puts.length} commit(s), told ${JSON.stringify(w.told)}, ${w.posts.length} kept, ${await page.locator('#kiln-modal').count()} dialog(s) "${await words(card(page).locator('h3'))}"`);
      await shot(page, '22-switched-off-and-published');
      check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    } finally { await context.close(); }
  }

  // ── 12. a form pasted without its </form>, with more of the page after it: removing it takes the form alone ──
  {
    const pasted = panel.formHtml({ id: ID, fields: NEWER, button: 'Send it' }, `${FORMS}/f/${ID}`).replace(/\s*<\/form>\s*$/, '');
    const start = source.replace(/<\/main>/i, `<section><div>${pasted}<h2 id="after-form">Opening hours</h2><p>Monday to Friday</p></div></section></main>`);
    const { context, page, w, errors } = await open(service(false), start);
    try {
      await page.waitForTimeout(1500);
      const f = page.locator(`form.kiln-form[data-kiln-form="${ID}"]`), after = page.locator('#after-form');
      check(scope, 'a form that is never closed holds what follows it, as the browser reads the page', (await f.locator('#after-form').count()) === 1);
      await f.locator('button[type="submit"]').scrollIntoViewIfNeeded();
      await press(page, f.locator('button[type="submit"]'));
      await card(page).waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(400);
      const gone = card(page).locator('#kiln-form-remove');
      if (await gone.count()) { await gone.scrollIntoViewIfNeeded(); await press(page, gone); }
      await page.locator('#kiln-modal').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(300);
      check(scope, 'removed, the form goes and what follows it stays on screen', (await f.count()) === 0 && (await after.count()) === 1 && await after.isVisible(), `${await f.count()} form(s), ${await after.count()} heading(s) after it`);
      await shot(page, '23-never-closed-removed');
      await publishOn(page);
      await untilOn(page, () => w.puts.length >= 1);
      const sent = w.puts.length ? Buffer.from(w.puts.at(-1).content, 'base64').toString() : '';
      check(scope, 'published, the file has lost the form and nothing else', !!sent && sent.replace(/\s+/g, '') === start.replace(pasted, '').replace(/\s+/g, ''), `${start.length - pasted.length} characters expected, ${sent.length} sent`);
      check(scope, 'no script errors', errors.length === 0, errors.join(' | ').slice(0, 200));
    } finally { await context.close(); }
  }
}

/**
 * A site of a page or a few, made up by the pass that asks for it, open for its owner, with the worker and GitHub
 * played here: `files` are its pages, `css` its stylesheet (/mill.css), `name` begins the names of its pictures, and
 * `more({ p, m, req, at, json, w })` answers a call first when the pass wants its own answer. What was written is in
 * `w.puts` (one file) and `w.trees` (several at once); `w.site` lists what was asked of the site itself.
 */
async function ownSite(browser, size, { files, css = '', name = 'own', more = null, service = null, invited = false }) {
  const phone = size.width < 600;
  const WORKER = 'https://worker.invalid', REPO = 'acme/site', S = '1'.repeat(64);
  const w = { files, trees: [], puts: [], site: [], blocked: [], errors: [] };
  const context = await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
  if (invited) await context.addInitScript((repo) => { try { localStorage.setItem('kiln_guide', '1'); localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' })); } catch { /* ignore */ } }, REPO);
  else await context.addInitScript(([S, repo]) => { try { localStorage.setItem('kiln_guide', '1'); localStorage.setItem('kiln_admin', JSON.stringify({ session: S, login: 'robin', repo, exp: Date.now() + 9e9 })); } catch { /* ignore */ } }, [S, REPO]);
  await context.route('**/*', async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), p = decodeURIComponent(u.pathname);
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
    if (u.origin === ORIGIN) {
      if (p.endsWith('kiln-config.js')) return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', styles: [] };` });
      if (p === '/mill.css') return route.fulfill({ contentType: 'text/css', body: css });
      w.site.push(`${m} ${p}`);
      const f = w.files[p === '/' ? 'index.html' : p.slice(1)];
      const clean = !f && w.files[`${p.replace(/^\/|\/$/g, '')}.html`];   // the host answers /menu with menu.html, as most do
      if (f || clean) return route.fulfill({ contentType: 'text/html', headers: w.headers || {}, body: f || clean });
      return /^\/assets\/kiln/.test(p) ? route.continue() : route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' });
    }
    if (u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (u.origin === 'https://raw.githubusercontent.com') return route.abort();
    if (u.origin !== WORKER) return refuse(route, w.blocked);
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session, Accept', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
    const told = await service?.({ p, m, req, json, w, WORKER });   // what this pass has the service answer for itself
    if (told) return told;
    if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro'], ownerSessions: true });
    if (p === '/auth/session') return json({ ok: true, role: 'owner', login: 'robin', repo: REPO, exp: Date.now() + 9e9 });
    if (p === '/presence') return json({ ok: true, others: [], online: [], scope: null });
    if (!p.startsWith('/gh/')) return json({ ok: true, items: [], comments: [], suggestions: [], schedules: [], people: [] });
    const at = `/gh/repos/${REPO}`;
    const own = await more?.({ p, m, req, at, json, w });
    if (own?.r) return route.fulfill({ status: own.r.status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: own.r.status === 204 ? '' : await own.r.text() });
    if (own) return own;
    if (m === 'PUT' && p.startsWith(`${at}/contents/`)) {
      const f = p.slice(`${at}/contents/`.length), body = JSON.parse(req.postData() || '{}');
      w.files[f] = Buffer.from(body.content, 'base64').toString();
      w.puts.push({ path: f, message: body.message, text: w.files[f] });
      return json({ commit: { sha: `put${w.puts.length}` }, content: { sha: `s${w.files[f].length}` } });
    }
    if (p === '/gh/user') return json({ login: 'robin' });
    if (p.startsWith(`${at}/contents/`)) { const f = w.files[p.slice(`${at}/contents/`.length)]; return f ? json({ sha: `s${f.length}`, content: Buffer.from(f).toString('base64'), encoding: 'base64' }) : json({ message: 'Not Found' }, 404); }
    if (p === `${at}/git/ref/heads/main`) return json({ object: { sha: 'head' } });
    if (p.startsWith(`${at}/git/commits/`) && m === 'GET') return json({ sha: 'head', tree: { sha: 'tree' } });
    if (p.startsWith(`${at}/git/trees`) && m === 'GET') return json({ sha: 'tree', truncated: false, tree: Object.entries(w.files).map(([path, f]) => ({ path, type: 'blob', sha: `s${f.length}`, size: f.length })) });
    if (p === `${at}/git/trees`) { w.trees.push(JSON.parse(req.postData() || '{}')); return json({ sha: 'tree2' }, 201); }
    if (p === `${at}/git/commits`) return json({ sha: 'commit1', tree: { sha: 'tree2' } }, 201);
    if (p.startsWith(`${at}/git/refs/`)) { for (const t of w.trees.at(-1)?.tree || []) if (typeof t.content === 'string') w.files[t.path] = t.content; return json({ object: { sha: 'commit1' } }); }
    if (p.includes('/deployments')) return json([]);
    if (p.endsWith('/status')) return json({ total_count: 0 });
    return json({ message: 'Not Found' }, 404);
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => w.errors.push(String(e)));
  page.on('dialog', (d) => d.accept().catch(() => {}));
  const press = (l) => (phone ? l.tap() : l.click());
  const shot = async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${step}-${size.width}.png`) }); };
  const go = async (file) => { await page.goto(new URL(`/${file}`, ORIGIN).href, { waitUntil: 'load' }); await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(700); };
  return { context, page, w, press, go, shot, phone };
}

/**
 * What a visitor gets after Publish ("what is published"): on the page every one of these looked done, and what was
 * written was something else. An event moved to another day, a picture with several sizes replaced, a picture made
 * smaller twice and taken back once, a link's new address looked at again, two documents whose names hold no Latin
 * letter, and, with a mouse, a card let go in the gap between two others.
 */
async function runPublished(browser, size) {
  const scope = `${size.width}x${size.height} what is published`;
  const PIC = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#b44"/></svg>').toString('base64')}`;
  const wrap = (main) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mill</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/mill.css"></head><body><main>${main}<p id="foot">The end.</p></main><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body></html>`;
  const own = await ownSite(browser, size, { name: 'published', css: 'body{margin:0;font:18px/1.6 Georgia,serif}main{padding:90px 6vw 260px}img{max-width:100%;height:auto}.card{min-height:100px;margin:0 0 60px;border:1px solid #ccc}', files: {
    // events in the site's own markup, whose days its own script writes anew while the page is read
    'own-event.html': wrap(`<div data-cms-repeat="ev" data-kiln-events><article><h3><a href="/fair">Spring fair</a></h3><p><time datetime="2027-03-05T10:00">5 March</time></p></article>
      <article><h3>Harvest</h3><p><time datetime="2027-09-05T10:00">5 September</time></p></article></div>
      <script>document.querySelectorAll('time').forEach(t => { t.textContent = 'soon'; });<\/script>`),
    'event.html': wrap(`<div data-cms-repeat="ev" data-kiln-events><article class="kiln-event"><h3 class="kiln-ev-title" data-cms="ev_title">Spring fair</h3>
      <p class="kiln-ev-when"><time datetime="2027-03-05T10:00">Fri, Mar 5, 2027 · 10:00 AM</time></p><p><img src="${PIC}" alt="poster" width="100"></p></article></div>`),
    'picture.html': wrap(`<p><img data-cms="hero" data-cms-attr="src" src="/a.png" srcset="/a.png 800w, /a2x.png 1600w" sizes="100vw" alt="Old" width="300" height="200"></p>`),
    'link.html': wrap(`<p><a data-cms="cta" href="/old">Book now</a></p><h2 data-cms="h">Hello</h2>`),
    'cards.html': wrap(`<div data-cms-repeat="cards">${['One', 'Two', 'Three'].map(t => `<div class="card"><p data-cms="t">${t}</p></div>`).join('')}</div>`),
    'papers.html': wrap(`<p data-cms="papers">Here is </p>`),
  }, more: async ({ p, m, at, json, w }) => m === 'POST' && p === `${at}/git/blobs` && (await json({ sha: `blob${(w.blobs = (w.blobs || 0) + 1)}` }, 201), true) });
  const { context, page, w, press, go, shot, phone } = own;
  const bar = (sel) => page.locator(`#kiln-toolbar ${sel}`);
  const rest = async () => { const done = bar('.kiln-tb-save'); if (await done.isVisible().catch(() => false)) await press(done); await page.waitForTimeout(250); };
  const publish = async () => {
    await page.evaluate(() => (document.getElementById('kiln-publish-quick') || document.getElementById('kiln-publish')).click());
    await page.locator('#kiln-pubsheet-go').click({ timeout: 5000 });
    for (let i = 0, n = w.puts.length; i < 60 && w.puts.length === n; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(400);
  };
  /** The files of the site this page names that no publish has sent. */
  const lost = (file) => [...w.files[file].matchAll(/\/(assets\/(?:uploads|files)\/[\w.-]+)/g)].map(x => x[1]).filter(f => !w.trees.some(t => t.tree.some(x => x.path === f)));
  try {
    const png = await (async () => { await go('link.html'); return page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } }); })();
    // ── a link's address, and the link looked at again ──
    const cta = page.locator('[data-cms="cta"]');
    await press(cta); await bar('.kiln-href-input').fill('/new'); await press(bar('.kiln-tb-save')); await page.waitForTimeout(250);
    await press(cta); await page.waitForTimeout(200); await press(bar('.kiln-tb-save')); await page.waitForTimeout(250);
    await publish();
    check(scope, 'a link\'s new address is published after the link was looked at once more', /href="\/new">Book now/.test(w.files['link.html']), /<a [^>]*>/.exec(w.files['link.html'])[0]);
    // ── an event moved to another day ──
    await go('event.html');
    const details = async (fill) => {
      await page.evaluate(() => [...document.querySelectorAll('.kiln-item-ctl button')].find(b => /event details/.test(b.title)).click());
      for (const [k, v] of Object.entries(fill)) await page.locator(`#kiln-ev-${k}`).fill(v);
      await press(page.locator('#kiln-ev-go')); await page.waitForTimeout(300);
    };
    await details({ date: '2027-04-10' });
    await publish();
    check(scope, 'an event moved to another day is on that day in what is published, and keeps its poster', /datetime="2027-04-10T10:00">Sat, Apr 10/.test(w.files['event.html']) && /alt="poster"/.test(w.files['event.html']), /<article[\s\S]*<\/article>/.exec(w.files['event.html'])[0].slice(0, 300));
    await details({ start: '22:00', end: '02:00', link: 'tickets.example/fair' });
    await publish();
    check(scope, 'one that ends after midnight ends the next day, and its link goes to the other site', /datetime="2027-04-11T02:00"/.test(w.files['event.html']) && /href="https:\/\/tickets\.example\/fair"/.test(w.files['event.html']), /<article[\s\S]*<\/article>/.exec(w.files['event.html'])[0].slice(0, 500));
    await go('own-event.html');
    await details({ title: 'Summer fair', date: '2027-04-10' });
    await publish();
    check(scope, 'an event in the site\'s own words: its title and its day are published, its link kept, and the other one left as it was', /<a href="\/fair">Summer fair<\/a><\/h3><p><time datetime="2027-04-10T10:00">10 April<\/time>/.test(w.files['own-event.html']) && w.files['own-event.html'].includes('<article><h3>Harvest</h3><p><time datetime="2027-09-05T10:00">5 September</time></p></article>'), /<article[\s\S]*<\/article>/.exec(w.files['own-event.html'])[0].slice(0, 500));
    // ── a picture with several sizes ──
    await go('picture.html');
    const hero = page.locator('[data-cms="hero"]');
    await press(hero); await press(bar('[data-act="replace"]'));
    const [chosen] = await Promise.all([page.waitForEvent('filechooser', { timeout: 6000 }), press(page.locator('#kiln-pick-upload'))]);
    await chosen.setFiles({ name: 'New.png', mimeType: 'image/png', buffer: png });
    for (let i = 0; i < 50 && !(await hero.getAttribute('data-kiln-src')); i++) await page.waitForTimeout(100);
    await page.waitForTimeout(500);
    check(scope, 'the page shows the new picture', /^blob:/.test(await hero.evaluate(el => el.currentSrc)), await hero.evaluate(el => el.currentSrc));
    await shot('picture');
    await page.evaluate(() => document.querySelector('#kiln-modal')?._kilnClose?.());
    await press(bar('[data-act="done"]')); await page.waitForTimeout(250); await publish();
    const tag = () => /<img[^>]*data-cms="hero"[^>]*>/.exec(w.files['picture.html'])[0];
    check(scope, 'and what is published holds the new picture alone, not the old one in other sizes', /src="\/assets\/uploads\//.test(tag()) && !/srcset|sizes=/.test(tag()) && !lost('picture.html').length, `${tag()} missing: ${lost('picture.html')}`);
    // ── made smaller twice, and one of the two taken back ──
    if (!phone) {
      const smaller = async (by) => {
        await press(hero); await page.waitForTimeout(200);
        const b = await page.locator('.kiln-img-handle').boundingBox(), was = await hero.getAttribute('data-kiln-src');
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 - by, b.y + b.height / 2, { steps: 4 }); await page.mouse.up();
        for (let i = 0; i < 50 && (await hero.getAttribute('data-kiln-src')) === was; i++) await page.waitForTimeout(100);
        await page.waitForTimeout(200); await press(bar('[data-act="done"]')); await page.waitForTimeout(200);
      };
      await smaller(60); await smaller(60);
      await page.keyboard.press('ControlOrMeta+z'); await page.waitForTimeout(400);
      check(scope, 'a picture made smaller twice is still there after one Undo', await hero.evaluate(el => el.complete && el.naturalWidth > 0));
      const trees = w.trees.length;
      await publish();
      check(scope, 'and the file it names is sent with it', w.trees.length > trees && !lost('picture.html').length, lost('picture.html').join(', '));
      // ── a card let go in the gap ──
      await go('cards.html');
      const box = await page.locator('.card').nth(0).boundingBox(), to = await page.locator('.card').nth(1).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + 85); await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 6 }); await page.mouse.move(to.x + to.width / 2, to.y + 95, { steps: 4 });
      await page.mouse.move(to.x + to.width / 2, to.y + to.height + 24, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(400);
      const order = (html) => [...html.matchAll(/data-cms="t"[^>]*>(\w+)/g)].map(x => x[1]).join(' ');
      const seen = order(await page.locator('[data-cms-repeat="cards"]').innerHTML());
      check(scope, 'a card is moved with the mouse', seen === 'Two One Three', seen);
      await publish();
      check(scope, 'and is published where it was let go, in the gap between two others', order(w.files['cards.html']) === seen, order(w.files['cards.html']));
    }
    // ── two documents ──
    await go('papers.html');
    const papers = page.locator('[data-cms="papers"]');
    for (const [name, words] of [['меню.pdf', '%PDF-1.4 the menu'], ['прайс.pdf', '%PDF-1.4 the prices']]) {
      await press(papers); await page.waitForTimeout(200);
      const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 6000 }), press(bar('[data-cmd="doc"]'))]);
      await fc.setFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(words) });
      await press(page.locator('#kiln-doc-go')); await page.waitForTimeout(300); await rest();
    }
    await publish();
    const links = [...w.files['papers.html'].matchAll(/href="\/(assets\/files\/[^"]+)"/g)].map(x => x[1]);
    check(scope, 'two documents with names in another alphabet are two files', links.length === 2 && links[0] !== links[1] && !lost('papers.html').length, links.join(' '));
    check(scope, 'no script errors', w.errors.length === 0, w.errors.join(' | ').slice(0, 200));
  } finally { await context.close(); }
}

/**
 * What is made from a site's own pages ("made from own pages"), on a stand-in for a copied site: every page starts
 * with a small label in capitals, and the home page has reviews that lie over each other, one of them up.
 *   - New post or page: the new page's text is in the style of the running text, and looks the same while it is typed
 *     and once it is kept, a list and a heading made in a paragraph too;
 *   - + Add section: the small picture shows the one review a visitor sees, and what waits to fade in.
 */
async function runFromOwnPages(browser, size) {
  const scope = `${size.width}x${size.height} made from own pages`;
  const CSS = `body{margin:0;font:18px/1.6 Georgia,serif;color:#222}header,main,footer{padding:24px 6vw}nav a{margin-right:16px}h1{font-size:2.2em}h2{font-size:1.5em}
    .tx-1{font:600 12px/1.4 Arial,sans-serif;letter-spacing:.3em;text-transform:uppercase;color:#a67c00}.tx-2{font-size:15px;color:#777}.copy{color:#234;max-width:34em}
    .stage{position:relative;min-height:220px}.review{position:absolute;inset:0;opacity:0;transform:translateY(14px)}.review.on{opacity:1;transform:none}
    .fade{opacity:0;transform:translateY(28px)}`;
  const SAY = 'We keep the house open all year, and the fire is lit from the first cold evening until the spring comes round again.';
  const wrap = (title, main) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} | Mill</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/mill.css"></head><body><header><nav data-cms-menu="main"><a href="/">Home</a><a href="/house.html">The house</a><a href="/rules.html">Rules</a><a href="/food.html">Food</a></nav></header><main>${main}</main><footer><p>The Mill, 1 River Road</p></footer><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body></html>`;
  const reviews = ['one', 'two', 'three', 'four', 'five'].map((n, i) => `<div class="review${i === 1 ? ' on' : ''}"><blockquote>Guest ${n} says that it was the best stay of the year.</blockquote><cite>Guest ${n}</cite></div>`).join('');
  const text = (t, more = '') => wrap(t, `<p class="tx-1">Good to know</p><h1>${t}</h1><p class="tx-2">Last updated in July</p><h2>First</h2><p class="copy">${SAY} ${SAY}</p><h2>Second</h2><p class="copy">${SAY}</p>${more}<div data-cms="note"><p class="tx-1">Before you come</p></div>`);
  const own = await ownSite(browser, size, { css: CSS, files: {
    'index.html': wrap('Home', `<section><p class="tx-1">Welcome</p><h1>The Mill</h1><p class="copy">${SAY}</p></section><section><h2>What guests say</h2><div class="stage">${reviews}</div></section><section><h2 class="fade">Come and see</h2><p class="copy fade">${SAY}</p></section>`),
    'house.html': text('The house'), 'rules.html': text('Rules', `<p class="lede fade">${SAY} ${SAY} ${SAY} ${SAY}</p>`), 'food.html': text('Food'),
  } });
  const { context, page, w, press, go, shot } = own;
  /** How each line of a part is drawn: its words, capitals, letters, color and size. */
  const looks = (part) => part.evaluate((el) => [...el.querySelectorAll('p, li, h2, h3')].filter(n => n.textContent.trim() && ![...n.children].some(c => /^(P|LI|UL|OL|H2|H3)$/.test(c.tagName))).map(n => { const c = getComputedStyle(n); return [n.textContent.trim(), c.textTransform, c.letterSpacing, c.color, c.fontSize, c.fontFamily, c.marginTop].join(' '); }));
  try {
    // ── a new page ──
    await go('rules.html');
    await press(page.locator('#kiln-fab'));
    await page.waitForTimeout(300);
    await press(page.locator('#kiln-newpost').filter({ visible: true }).first());
    await page.locator('#kiln-np-title').waitFor({ state: 'visible', timeout: 5000 });
    await press(page.locator('label.kiln-role', { has: page.locator('input[name="kiln-new-kind"][value="page"]') }));   // its label, as a person does: it waits until the sheet has stopped moving
    await page.locator('#kiln-np-start').waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('#kiln-np-title').fill('Getting here');
    await press(page.locator('#kiln-np-go'));
    for (let i = 0; i < 80 && !w.trees.length; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(500);
    const file = Object.keys(w.files).find(f => /getting-here/.test(f)), body = /data-cms="page_body"[^>]*>([\s\S]*?)<\/div>/.exec(w.files[file] || '')?.[1] || '';
    check(scope, 'a new page\'s text is in the style of the page\'s running text, not in that of the small label at its top or of words that wait to fade in', body.trim() === '<p class="copy"><br></p>', body.trim());
    if (file) {
      await go(file);
      const part = page.locator('[data-cms="page_body"]');
      await press(part);
      await page.waitForTimeout(400);
      await page.keyboard.type('We are a short walk from the station.');
      const line = await looks(part);
      check(scope, 'and what is typed there is no line in capitals', line.length === 1 && / none normal rgb\(34, 51, 68\) 18px /.test(line[0]), line.join(' | '));
      await shot('new-page');
      await press(page.locator('#kiln-toolbar .kiln-tb-save'));
      await page.waitForTimeout(300);
    }
    // ── a list under a label ──
    await go('house.html');
    const note = page.locator('[data-cms="note"]');
    await note.scrollIntoViewIfNeeded();
    await press(note);
    await page.waitForTimeout(400);
    await note.evaluate((el) => { const t = el.querySelector('p').firstChild, s = getSelection(); s.setBaseAndExtent(t, t.length, t, t.length); });
    await page.keyboard.press('Enter');
    await page.keyboard.type('Bring boots');
    await press(page.locator('#kiln-toolbar [data-cmd="insertUnorderedList"]'));
    await page.keyboard.press('Enter');
    await page.keyboard.type('Bring a torch');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('See you soon');
    await page.waitForTimeout(200);
    const typed = await looks(note);
    await shot('list-typed');
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(400);
    const kept = await looks(note);
    await shot('list-kept');
    check(scope, 'a list looks the same while it is typed and once it is kept', kept.length === 4 && JSON.stringify(typed) === JSON.stringify(kept), `${typed.join(' | ')} THEN ${kept.join(' | ')}`);
    check(scope, 'nothing of how it was drawn is kept', !/style=|<font/.test(await note.innerHTML()), await note.innerHTML());
    check(scope, 'and is not in the capitals of the label it was made under', kept.filter(l => /^Bring/.test(l)).every(l => / none normal /.test(l)), kept.join(' | '));
    // ── a section with slides ──
    await go('index.html');
    await page.locator('.kiln-block-gap button').first().evaluate(b => b.click());
    const cards = page.locator('.kiln-own-sec');
    await cards.first().waitFor({ state: 'visible', timeout: 8000 });
    const pictureOf = async (words) => {
      const c = cards.filter({ hasText: words }).first();
      await c.scrollIntoViewIfNeeded();
      await page.waitForTimeout(900);
      return c.evaluate((el) => { const d = el.querySelector('iframe')?.contentDocument; return !d ? null : [...d.querySelectorAll('.kiln-added .review, .kiln-added .fade')].filter(n => Number(getComputedStyle(n).opacity) > 0.05).map(n => n.textContent.trim().slice(0, 12)); });
    };
    const guests = await pictureOf('What guests say');
    await shot('sections');
    check(scope, 'the small picture of slides that lie over each other shows the one that is up', JSON.stringify(guests) === '["Guest two sa"]', JSON.stringify(guests));
    check(scope, 'and the picture of a section that waits to fade in shows it all', (await pictureOf('Come and see'))?.length === 2);
    await cards.filter({ hasText: 'What guests say' }).first().click({ force: true });
    await page.waitForTimeout(500);
    const added = await page.locator('main .kiln-added .review').evaluateAll(els => els.filter(n => Number(getComputedStyle(n).opacity) > 0.05).length);
    await page.locator('main .kiln-added').first().scrollIntoViewIfNeeded().catch(() => {});
    await shot('section-added');
    check(scope, 'and so does the copy that was added', added === 1, `${added} shown`);
    check(scope, 'no script errors', w.errors.length === 0, w.errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed', w.blocked.length === 0, w.blocked.slice(0, 3).join(', '));
  } finally { await context.close(); }
}

/**
 * The warnings in the publish sheet that put themselves right ("warnings"): a link to a page that is not there is
 * pointed at the page that was meant, one that goes nowhere is taken off, a picture without a description gets one,
 * an emptied heading gets its words back; each is in the sheet's own before and after, in what is published, and is
 * taken back by Undo.
 */
async function runWarnings(browser, size) {
  const scope = `${size.width}x${size.height} warnings`;
  const page0 = (title, main) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/mill.css"></head><body><main>${main}</main><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body></html>`;
  const own = await ownSite(browser, size, { name: 'warnings', css: 'body{margin:0;font:18px/1.6 system-ui}main{padding:24px 6vw 240px}img{width:200px;height:120px;background:#ddd}',
    files: {
      'index.html': page0('Mill', `<h1 data-cms="title">The Mill</h1><div data-cms="intro"><p>Come and eat with us.</p></div><h2 data-cms="sub">Opening hours</h2><section id="contact"><p data-cms="call">Call us.</p></section>`),
      'menu.html': page0('Menu', '<h1 data-cms="title">Menu</h1>'),
    } });
  const { page, w, press, shot } = own;
  const sheet = page.locator('#kiln-modal.kiln-pubsheet');
  const row = (text) => sheet.locator('.kiln-ps-warn', { hasText: text });
  const publishBtn = () => page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first();
  const html = (key) => page.locator(`[data-cms="${key}"]`).evaluate(el => el.innerHTML);
  /** Put this in a part as if a person had written it, and leave the part. */
  const write = async (key, inner) => {
    const el = page.locator(`[data-cms="${key}"]`);
    await el.scrollIntoViewIfNeeded();
    await press(el);
    await page.waitForTimeout(250);
    await el.evaluate((n, inner) => { n.innerHTML = inner; n.dispatchEvent(new InputEvent('input', { bubbles: true })); }, inner);
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(250);
  };
  try {
    await own.go('');
    await write('intro', `<p>See <a href="/menuu">our menu</a>, <a href="#contakt">call</a> or <a href="#">write</a>.</p><p><img src="/loaf.jpg"></p>`);
    await write('sub', '');
    await press(publishBtn());
    await sheet.waitFor({ state: 'visible', timeout: 5000 });
    await row('which is not on this site').waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    const said = (await sheet.locator('.kiln-ps-warn-text').allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
    check(scope, 'the sheet names all five: the picture, two dead links, a missing part of the page, the empty heading', said.length === 5 && ['no description', '“our menu” goes to /menuu', '“call” points to a part', '“write” goes nowhere', 'heading is empty'].every(t => said.some(x => x.includes(t))), said.join(' | '));
    await shot('sheet');
    const wide = await sideways(page);
    const small = await sheet.locator('.kiln-ps-warn-go').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { h: Math.round(r.height), out: r.left < 0 || r.right > innerWidth }; }));
    check(scope, 'every control in the warnings is on the screen, and nothing goes sideways', small.every(x => !x.out) && wide.sw === wide.cw, `${JSON.stringify(small)} ${wide.sw}/${wide.cw} ${wide.who}`);
    if (own.phone) check(scope, 'on a phone they are at least 40 px tall', small.every(x => x.h >= 40), JSON.stringify(small));

    await press(row('/menuu').getByRole('button', { name: 'Link to /menu', exact: true }));
    await page.waitForTimeout(500);
    check(scope, '"Link to /menu" points the link at the page that was meant, on the page too, and the warning goes', (await html('intro')).includes('href="/menu"') && (await row('/menuu').count()) === 0, await html('intro'));
    await press(row('“call”').getByRole('button', { name: 'Link to #contact' }));
    await page.waitForTimeout(300);
    check(scope, '"Link to #contact" the same for a part of the page', (await html('intro')).includes('href="#contact"') && (await row('“call”').count()) === 0);
    await press(row('“write”').getByRole('button', { name: 'Take the link off' }));
    await page.waitForTimeout(300);
    check(scope, '"Take the link off" leaves the words', /<\/a> or write\./.test(await html('intro')) && (await row('“write”').count()) === 0, await html('intro'));

    await press(row('no description').getByRole('button', { name: 'Describe it' }));
    const input = row('no description').locator('input');
    check(scope, '"Describe it" opens a box with a label, and the cursor is in it', (await input.count()) === 1 && await input.evaluate(n => n === document.activeElement && !!n.closest('label').textContent.trim()));
    await shot('describe');
    await page.keyboard.press('Enter');
    check(scope, 'Enter in an empty box does nothing', (await input.count()) === 1 && w.puts.length === 0);
    await page.keyboard.type('A loaf "fresh" from the oven');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    check(scope, 'the keyboard goes on from the next warning', await page.evaluate(() => document.activeElement?.className === 'kiln-ps-warn-go'));
    check(scope, 'the description is on the picture, and the warning goes', (await page.locator('[data-cms="intro"] img').getAttribute('alt')) === 'A loaf "fresh" from the oven' && (await row('no description').count()) === 0 && (await sheet.count()) === 1);
    await press(row('heading is empty').getByRole('button', { name: 'Put its words back' }));
    await page.waitForTimeout(300);
    check(scope, '"Put its words back" brings the heading back, and nothing is left to warn about', (await html('sub')) === 'Opening hours' && (await sheet.locator('.kiln-ps-warn').count()) === 0, await html('sub'));
    await shot('settled');

    // Undo takes the last ones back, one at a time
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const undo = page.locator('#kiln-undo-btn').filter({ visible: true }).first();
    if (await undo.count()) {
      await press(undo); await page.waitForTimeout(250);
      const altNow = async () => (await page.locator('[data-cms="intro"] img').getAttribute('alt')) || '';
      check(scope, 'one Undo takes back the heading only', (await html('sub')).replace(/<br>/g, '').trim() === '' && (await altNow()) !== '', `${await html('sub')} / ${await altNow()}`);
      await press(undo); await page.waitForTimeout(250);
      check(scope, 'Undo takes back one of these at a time', (await html('sub')).replace(/<br>/g, '').trim() === '' && ((await page.locator('[data-cms="intro"] img').getAttribute('alt')) || '') === '', `${await html('sub')} / ${await html('intro')}`);
      const redo = page.locator('#kiln-redo-btn').filter({ visible: true }).first();
      await press(redo); await page.waitForTimeout(250);
      await press(redo); await page.waitForTimeout(250);
    } else check(scope, 'Undo is there', false);
    await press(publishBtn());
    await sheet.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(500);
    check(scope, 'after Redo there is nothing to warn about', (await sheet.locator('.kiln-ps-warn').count()) === 0, (await sheet.locator('.kiln-ps-warn-text').allInnerTexts()).join(' | '));
    await press(page.locator('#kiln-pubsheet-go'));
    for (let i = 0; i < 60 && !w.puts.length; i++) await page.waitForTimeout(100);
    const sent = w.puts[0]?.text || '';
    check(scope, 'and what was put right is what is published', w.puts.length === 1 && sent.includes('<a href="/menu">our menu</a>') && sent.includes('<a href="#contact">call</a> or write.') && /<img[^>]*alt="A loaf &quot;fresh&quot; from the oven"/.test(sent) && sent.includes('<h2 data-cms="sub">Opening hours</h2>'), sent.slice(sent.indexOf('<main>'), sent.indexOf('</main>')));
    check(scope, 'no script errors', w.errors.length === 0, w.errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed', w.blocked.length === 0, w.blocked.slice(0, 3).join(', '));
  } finally { await own.context.close(); }
}

/**
 * What an owner does to a whole site ("the whole site"), against the tests' own in-memory GitHub, so its history is a real one:
 *   - a page is deleted, and the question lets its old address lead to another page; "Bring it back" takes that away again;
 *   - the whole site is checked: a dead link of the menu is one line, and one press points it at the right page everywhere;
 *   - the site goes back to an earlier day: the days, what would change, the change, and Undo.
 */
async function runWholeSite(browser, size) {
  const scope = `${size.width}x${size.height} the whole site`;
  const nav = '<nav data-cms-menu="nav"><a href="/">Home</a> <a href="/about.html">About</a> <a href="/menus.html">Our menu</a></nav>';
  const page0 = (title, main, more = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="description" content="${title} of the mill"><meta name="viewport" content="width=device-width,initial-scale=1">${more}<link rel="stylesheet" href="/mill.css"></head><body>${nav}<main>${main}</main><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js"></script></body></html>`;
  const by = (day, name = 'Rosa') => ({ name: `${name} (via Kiln)`, email: 'a@b.c', date: day });
  const first = { 'index.html': page0('Mill', '<h1 data-cms="title">The Mill</h1><p data-cms="intro">Bread since 1902.</p>'), 'about.html': page0('About', '<h1 data-cms="title">About us</h1>'),
    'menu.html': page0('Menu', '<h1 data-cms="title">Menu</h1><img src="/loaf.jpg"><img src="/gone.jpg" alt="Rye">'), 'loaf.jpg': 'x', 'mill.css': 'body{}', _redirects: '/old / 301\n', 'assets/kiln-config.js': 'one',
    'sitemap.xml': '<?xml version="1.0"?><urlset><url><loc>http://mill.example/</loc></url><url><loc>http://mill.example/about.html</loc></url></urlset>' };
  const asked = by('2026-12-01T10:00:00');
  const g = fakeGitHub({ repo: 'acme/site', files: first, author: asked });
  const seed = g.commits.get(g.head()), today = by(new Date().toISOString(), 'Erik');
  seed.author = { ...seed.author };
  Object.assign(asked, today);   // what is written from here on is written today
  g.commit({ 'index.html': first['index.html'].replace('Bread since', 'Bread and cake since') }, { by: by('2026-12-03T09:15:00'), message: 'Edit index.html: intro (via Kiln)' });
  g.commit({ 'news.html': page0('News', '<h1 data-cms="title">News</h1>') }, { by: by('2026-12-03T16:40:00'), message: 'New page: News (via Kiln)' });
  g.commit({ 'index.html': first['index.html'].replace('Bread since 1902', 'Closed'), 'assets/kiln-config.js': 'two' }, { by: by('2026-12-05T11:00:00', 'Ben'), message: 'Edit index.html: intro (via Kiln)' });
  const text = () => Object.fromEntries(g.paths().map(f => [f, g.read(f)]));
  const own = await ownSite(browser, size, { name: 'whole', css: 'body{margin:0;font:18px/1.6 system-ui}nav,main{padding:24px 6vw}main{padding-bottom:240px}nav a{margin-right:12px}img{width:200px;height:120px;background:#ddd}', files: text(),
    more: async ({ p, m, req, w }) => {
      if (p === '/schedule' || !p.startsWith('/gh/repos/')) return null;
      const u = new URL(req.url()), r = await g.handler(`https://api.github.com${u.pathname.slice(3)}${u.search}`, { method: m, body: req.postData() || undefined });
      if (!r) return null;
      if (m !== 'GET') w.files = text();
      return { r };
    } });
  const { page, w, press, shot, phone } = own;
  const modal = page.locator('#kiln-modal'), last = modal.last();
  const inside = async (what) => {
    const bad = await modal.last().locator('button:visible, input:not([type=checkbox]):visible, select:visible, summary:visible').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { t: (e.innerText || e.getAttribute('aria-label') || e.tagName).slice(0, 24), h: Math.round(r.height), out: r.left < 0 || r.right > innerWidth + 1 }; }));
    const wide = await sideways(page);
    if (phone) check(scope, `${what}: every control is at least 40 px tall on a phone`, bad.every(x => x.h >= 40), JSON.stringify(bad.filter(x => x.h < 40)));
    check(scope, `${what}: every control is on the screen and nothing goes sideways`, bad.every(x => !x.out) && wide.sw === wide.cw, `${JSON.stringify(bad.filter(x => x.out))} ${wide.sw}/${wide.cw} ${wide.who}`);
  };
  /** Search & jump, a word, and the entry with this name. */
  const jump = async (word, name) => {
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
    const input = page.locator('.kiln-pal-input, #kiln-pal input').first();
    await input.waitFor({ state: 'visible', timeout: 5000 });
    await input.fill(word);
    await press(page.locator('.kiln-pal-item', { hasText: name }).first());
    await modal.last().waitFor({ state: 'visible', timeout: 5000 });
  };
  const until = async (fn, ms = 6000) => { for (let i = 0; i < ms / 100; i++) { if (await fn()) return true; await page.waitForTimeout(100); } return false; };
  try {
    // ── the check of the whole site
    await own.go('');
    await jump('broken links', 'Check the whole site');
    await until(() => last.locator('.kiln-sc-kind').count());
    const heads = await last.locator('.kiln-sc-kind h4').allInnerTexts();
    check(scope, 'the check finds the dead link, the missing picture and the picture with no description, and nothing else', heads.join('|') === 'A link leads to a page that is not there|A picture is missing|A picture has no description', heads.join('|'));
    const dead = last.locator('[data-kind="dead"] li');
    check(scope, 'the menu\'s dead link is one line, for all four pages', (await dead.count()) === 1 && (await dead.locator('.kiln-sc-page').allInnerTexts()).join() === 'the home page,/about.html,/menu.html,/news.html', (await dead.innerText()).replace(/\s+/g, ' '));
    await shot('check');
    await inside('the check');
    const before = g.head();
    await press(dead.locator('.kiln-sc-fix'));
    await until(() => dead.locator('.kiln-sc-ok').count());
    check(scope, 'one press points it at the right page on all four, as one change', g.commits.get(g.head()).parents[0] === before && ['index', 'about', 'menu', 'news'].every(f => g.read(`${f}.html`).includes('<a href="/menu.html">Our menu</a>')) && /on 4 pages/.test(await dead.innerText()), (await dead.innerText()).replace(/\s+/g, ' '));
    await shot('check-fixed');
    await press(last.locator('[data-kind="bare"] .kiln-sc-page').first());
    await page.waitForURL(/menu\.html$/, { timeout: 8000 }).catch(() => {});
    check(scope, 'a page\'s name opens it', /\/menu\.html$/.test(page.url()), page.url());

    // ── a page deleted, its address leading on
    await own.go('about.html');
    await jump('page settings', 'Page settings');
    await press(page.locator('#kiln-ps-del'));
    const pick = last.locator('select');
    await pick.waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
    check(scope, 'the question before a delete asks where visitors go who still have the address', /Visitors who still have its address go to/.test(await last.innerText()), (await last.innerText()).slice(0, 300));
    await shot('delete');
    await inside('the question');
    await pick.selectOption({ value: '/menu.html' }).catch(async () => check(scope, 'the menu is among the choices', false, await pick.innerHTML()));
    await last.locator('input[type="text"]').fill('about.html');
    await press(last.locator('.kiln-btn-risky'));
    await until(() => g.read('about.html') === null);
    await until(async () => /leads? to|goes to/.test(await last.innerText().catch(() => '')));
    check(scope, 'the page, its links and its address change in one go', g.read('about.html') === null && /\/about\S* \/menu\.html 30[12]/.test(g.read('_redirects')) && g.read('_redirects').includes('/old / 301') && !g.read('index.html').includes('about.html') && !g.read('sitemap.xml').includes('about.html'), g.read('_redirects'));
    check(scope, 'and it is said where the address leads', /goes to/.test(await last.innerText()), (await last.innerText()).slice(0, 600));
    await shot('deleted');
    await press(last.getByRole('button', { name: /Bring it back/ }));
    await until(() => g.read('about.html') !== null);
    await page.waitForTimeout(600);
    check(scope, '"Bring it back" brings the links and the sitemap line back and the address is the page\'s own again', g.read('about.html') !== null && g.read('_redirects') === '/old / 301\n' && g.read('index.html').includes('about.html') && g.read('sitemap.xml').includes('about.html'), g.read('_redirects'));

    // ── the whole site, back to an earlier day
    await own.go('');
    await jump('history', 'History');
    await press(last.getByRole('button', { name: 'The whole site…' }));
    await until(() => page.locator('.kiln-ws-day').count());
    const days = (await page.locator('.kiln-ws-day strong').allInnerTexts());
    check(scope, 'the days are listed, the newest first', days.some(d => /December 5\b/.test(d)) && days.findIndex(d => /December 5\b/.test(d)) < days.findIndex(d => /December 3\b/.test(d)) && days.findIndex(d => /December 3\b/.test(d)) < days.findIndex(d => /December 1$|December 1,/.test(d)), days.join(' | '));
    const told = (await page.locator('.kiln-ws-day small').allInnerTexts()).join(' | ');
    check(scope, 'each day says what was changed, of the whole site', /Brought back|Deleted \/about\.html/.test(told) && told.includes('New page: News, and 1 change before it') && told.includes('Edited the home page: intro'), told);
    const dec3 = page.locator('.kiln-ws-day', { hasText: /December 3(?!\d)/ });
    await press(dec3.locator('summary'));
    await shot('days');
    await inside('the days');
    await press(dec3.locator('.kiln-ws-time button').first());
    await page.locator('#kiln-ws-go').waitFor({ state: 'visible', timeout: 5000 });
    const what = (await page.locator('.kiln-ws-what').innerText()).replace(/\s+/g, ' ');
    check(scope, 'what would change is said before anything does', /pages go back to how they were/.test(what) && /1 page made since comes off the site ?\/news\.html/.test(what), what);
    await shot('look');
    await inside('the look');
    const was = text(), at = g.head();
    await press(page.locator('#kiln-ws-go'));
    await until(() => g.head() !== at);
    const now = text();
    check(scope, 'the site is as it was that morning, in one change, and its workings are today\'s', now['index.html'].includes('Bread and cake since 1902') && now['news.html'] === undefined && now['about.html'] === first['about.html'] && now['assets/kiln-config.js'] === 'two' && g.commits.get(g.head()).parents[0] === at, g.commits.get(g.head()).message);
    await until(async () => /was taken back/.test(await last.innerText().catch(() => '')));
    await shot('done');
    await press(last.getByRole('button', { name: 'Undo', exact: true }));
    await until(() => JSON.stringify(text()) === JSON.stringify(was));
    check(scope, 'Undo puts every file back to a moment before', JSON.stringify(text()) === JSON.stringify(was), g.commits.get(g.head()).message);
    await until(async () => (await page.locator('#kiln-modal').count()) === 0, 3000);

    check(scope, 'no script errors', w.errors.length === 0, w.errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed', w.blocked.length === 0, w.blocked.slice(0, 3).join(', '));
  } finally { await own.context.close(); }
}

/**
 * Page settings ("page settings"): how the page looks in a search and as a
 * shared link while it is typed, the picture of the link chosen on its card,
 * and the page kept out of search engines and shown to them again.
 */
async function runLook(browser, size) {
  const scope = `${size.width}x${size.height} page settings`;
  const head = '<meta charset="utf-8"><title>About the mill | The Mill</title>\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<link rel="canonical" href="https://mill.example/about.html">\n<meta property="og:site_name" content="The Mill">\n<link rel="stylesheet" href="/mill.css">';
  const page0 = (h, main) => `<!doctype html>\n<html lang="en"><head>\n${h}\n</head><body><main>${main}</main><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body></html>\n`;
  const first = { 'index.html': page0(head.replace('About the mill | ', '').replace('about.html', ''), '<h1 data-cms="t">The Mill</h1>'), 'about.html': page0(head, '<h1 data-cms="title">About us</h1><img src="/assets/four.png" alt="Four colors" width="200">'),
    'assets/four.png': 'not read from here', 'sitemap.xml': '<?xml version="1.0"?>\n<urlset>\n<url><loc>https://mill.example/</loc></url>\n<url><loc>https://mill.example/about.html</loc></url>\n</urlset>\n' };
  const shape = await (async () => {
    const page = await browser.newPage();
    const url = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1600; const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 1600, 1600); g.fillStyle = '#393'; g.fillRect(0, 500, 1600, 600); return c.toDataURL('image/png'); });
    await page.close();
    return Buffer.from(url.split(',')[1], 'base64');
  })();
  for (const invited of [false, true]) {
    const g = fakeGitHub({ repo: 'acme/site', files: first, author: { name: 'Rosa (via Kiln)', email: 'a@b.c', date: '2026-12-01T10:00:00' } });
    const text = () => Object.fromEntries(g.paths().map(f => [f, g.read(f)]));
    const own = await ownSite(browser, size, { name: invited ? 'look-editor' : 'look', css: 'body{margin:0;font:18px/1.6 system-ui}main{padding:80px 6vw 240px}', invited, files: text(),
      more: async ({ p, m, req, w }) => {
        if (!p.startsWith('/gh/repos/')) return null;
        const u = new URL(req.url()), r = await g.handler(`https://api.github.com${u.pathname.slice(3)}${u.search}`, { method: m, body: req.postData() || undefined });
        if (r && m !== 'GET') w.files = text();
        return r ? { r } : null;
      } });
    const { page, press, shot, w } = own, who = invited ? 'an editor' : 'the owner', m = page.locator('#kiln-modal').last();
    await own.context.route('**/assets/four.png', (route) => route.fulfill({ contentType: 'image/png', body: shape }));
    const card = (name) => page.locator(`#kiln-modal [data-look="${name}"]`).innerText();
    const until = async (fn, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await fn()) return true; await page.waitForTimeout(100); } return false; };
    const open = async () => {
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
      const input = page.locator('.kiln-pal-input, #kiln-pal input').first();
      await input.waitFor({ state: 'visible', timeout: 5000 });
      await input.fill('page settings');
      await press(page.locator('.kiln-pal-item', { hasText: 'Page settings' }).first());
      await page.locator('#kiln-ps-title').waitFor({ state: 'visible', timeout: 5000 });
    };
    const fits = async (what) => {
      const bad = await m.locator('button:visible, input:visible').evaluateAll(els => els.filter(e => { const r = e.getBoundingClientRect(); return r.left < -0.5 || r.right > innerWidth + 0.5; }).map(e => e.innerText || e.id)), wide = await sideways(page);
      check(scope, `${who}, ${what}: nothing goes sideways`, !bad.length && wide.sw === wide.cw, `${bad} ${wide.who}`);
    };
    try {
      await own.go('about.html');
      await open();
      check(scope, `${who} sees the page as a search and as a shared link`, (await card('title')) === 'About the mill | The Mill' && (await card('site')) === 'The Mill' && (await card('crumbs')) === 'mill.example › about'
        && /picks some words/.test(await card('words')) && (await m.innerText()).includes('No picture yet'), `${await card('title')} / ${await card('crumbs')}`);
      await page.locator('#kiln-ps-title').fill('Our mill since 1890 | The Mill');
      await page.locator('#kiln-ps-desc').fill('Flour, bread and a waterwheel that still turns.');
      check(scope, `${who}: what is typed is on both cards at once`, (await card('title')) === 'Our mill since 1890 | The Mill' && (await card('sharetitle')) === 'Our mill since 1890 | The Mill' && (await card('sharewords')).startsWith('Flour'));
      await fits('Page settings');
      await shot('open');
      await press(page.locator('[data-look-pick]'));
      check(scope, `${who}: the chooser says what the picture is for`, /The picture for shared links/.test(await m.innerText()));
      await press(page.locator('#kiln-pick-tab-site'));
      await press(page.locator('.kiln-pick-tile').first());
      await page.locator('.kiln-crop-keep').waitFor({ state: 'visible', timeout: 6000 });
      const f = await box(page.locator('.kiln-crop-keep'));
      check(scope, `${who}: the part that shows begins in the shape of a shared link`, Math.abs(f.width / f.height - 1200 / 630) < 0.03 && /For a shared link/.test(await page.locator('.kiln-crop-shapes [aria-pressed="true"]').innerText()));
      await fits('the part that shows');
      await shot('part');
      await press(page.locator('#kiln-crop-go'));
      await until(async () => page.locator('.kiln-look-pic img').isVisible());
      check(scope, `${who}: back in Page settings, with what was typed and the picture on the card`, (await page.locator('#kiln-ps-title').inputValue()) === 'Our mill since 1890 | The Mill' && await page.locator('.kiln-look-pic img').isVisible() && await page.locator('[data-look-off]').isVisible());
      const tick = page.locator('#kiln-ps-hidden');
      check(scope, invited ? 'an editor is not asked about search engines' : 'the owner can keep the page out of search engines', (await tick.count()) === (invited ? 0 : 1));
      if (!invited) {
        await tick.check();
        check(scope, 'then the search card says so', /Search engines leave this page out/.test(await m.innerText()) && !(await page.locator('.kiln-look-search').isVisible()));
      }
      await page.locator('[data-look-off]').scrollIntoViewIfNeeded();
      const pale = await page.locator('.kiln-look-acts button:visible').evaluateAll(els => els.map(e => getComputedStyle(e).color.match(/\d+/g).slice(0, 3).map(Number)).filter(c => c.reduce((a, b) => a + b) > 330));
      check(scope, `${who}: the buttons under the card can be read`, !pale.length, JSON.stringify(pale));
      await shot('picture');
      const was = new Map(g.paths().map(x => [x, g.read(x)]));
      await press(page.locator('#kiln-ps-go'));
      check(scope, `${who}: Publish says it is saved`, await until(async () => /Saved/.test(await page.locator('#kiln-ps-status').innerText())), await page.locator('#kiln-ps-status').innerText());
      const now = g.read('about.html'), changed = g.paths().filter(x => g.read(x) !== was.get(x)), pic = changed.find(x => /^assets\/uploads\/shared-about-\w+\.jpg$/.test(x));
      check(scope, `${who}: one change with the page${invited ? '' : ', the sitemap'} and the picture, and nothing else`, changed.length === (invited ? 2 : 3) && !!pic && g.commits.size === 2, `${changed.join(' ')} ${g.commits.size}`);
      check(scope, `${who}: the page names the picture by its whole address`, now.includes(`<meta property="og:image" content="https://mill.example/${pic}" />`) && now.includes('summary_large_image'), now.slice(0, 900));
      const bytes = [...g.blobs.values()].find(b => b[0] === 0xff && b[1] === 0xd8);
      const shape = bytes ? jpegSize(bytes) : null;
      check(scope, `${who}: the picture is a JPEG of the right shape and a light one`, !!bytes && bytes.length < 200000 && shape?.width === 1200 && shape?.height === 630, `${bytes?.length} ${JSON.stringify(shape)}`);
      check(scope, `${who}: the service takes the page`, checkDocumentWrite(first['about.html'], now) === null, String(checkDocumentWrite(first['about.html'], now)));
      if (!invited) {
        check(scope, 'the page tells search engines to leave it out, and the sitemap does not name it', /<meta name="robots" content="noindex" \/>/.test(now) && !g.read('sitemap.xml').includes('about.html'));
        await own.go('about.html');
        await open();
        check(scope, 'opened again, it knows', await tick.isChecked() && await page.locator('[data-look-off]').isVisible());
        await tick.uncheck();
        await press(page.locator('[data-look-off]'));
        check(scope, 'the picture is off the card again', !(await page.locator('.kiln-look-pic img').isVisible()) && /No picture yet/.test(await m.innerText()));
        await page.locator('#kiln-ps-title').fill('About the mill | The Mill');
        await press(page.locator('#kiln-ps-go'));
        await until(async () => /Saved/.test(await page.locator('#kiln-ps-status').innerText()));
        const back = g.read('about.html').replace(/\n  <meta name="description"[^>]*>/, '');
        check(scope, 'shown again and without its picture, the page is as it was, and it is in the sitemap', back === first['about.html'] && /mill\.example\/about\.html/.test(g.read('sitemap.xml')), back.slice(0, 700));
      }
      check(scope, `${who}: no script errors`, w.errors.length === 0, w.errors.join(' | ').slice(0, 300));
    } finally { await own.context.close(); }
  }
}

/**
 * The site's icon ("site icon"): chosen from the site's own pictures, cut to a square or kept whole, shown in its three
 * places, and written on every page in one change. An invited editor is not offered it.
 */
async function runIcon(browser, size) {
  const scope = `${size.width}x${size.height} site icon`;
  const page0 = (title, up, icon) => `<!doctype html>\n<html lang="en"><head>\n  <meta charset="utf-8">\n  <title>${title}</title>${icon}\n  <meta name="viewport" content="width=device-width,initial-scale=1">\n</head><body><main><h1 data-cms="t">${title}</h1><img src="${up}assets/mark.png" alt="" data-cms="pic" width="120"></main><script src="${up}assets/kiln-config.js"></script><script src="${up}assets/kiln.js" defer></script></body></html>\n`;
  const old = '\n  <link rel="icon" type="image/svg+xml" href="/vite.svg">';
  const first = { 'index.html': page0('The Mill', '/', old), 'about.html': page0('About', '/', ''), 'news/one.html': page0('One', '../', old), 'assets/mark.png': 'not read from here' };
  const shape = await (async () => {
    const page = await browser.newPage();
    const url = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#c2410c'; g.beginPath(); g.arc(450, 150, 140, 0, 7); g.fill(); g.fillStyle = '#1e3a8a'; g.fillRect(0, 130, 260, 40); return c.toDataURL('image/png'); });
    await page.close();
    return Buffer.from(url.split(',')[1], 'base64');
  })();
  for (const invited of [false, true]) {
    const g = fakeGitHub({ repo: 'acme/site', files: first, author: { name: 'Rosa (via Kiln)', email: 'a@b.c', date: '2026-12-01T10:00:00' } });
    const text = () => Object.fromEntries(g.paths().map(f => [f, g.read(f)]));
    const own = await ownSite(browser, size, { name: invited ? 'icon-editor' : 'icon', css: 'body{margin:0;font:18px/1.6 system-ui}main{padding:80px 6vw 240px}', invited, files: text(),
      more: async ({ p, m, req, w }) => {
        if (!p.startsWith('/gh/repos/')) return null;
        const u = new URL(req.url()), r = await g.handler(`https://api.github.com${u.pathname.slice(3)}${u.search}`, { method: m, body: req.postData() || undefined });
        if (r && m !== 'GET') w.files = text();
        return r ? { r } : null;
      } });
    const { page, press, shot, w } = own, m = page.locator('#kiln-modal').last();
    await own.context.route('**/assets/mark.png', (route) => route.fulfill({ contentType: 'image/png', body: shape }));
    await own.context.route('**/vite.svg', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#646cff"/></svg>' }));
    const until = async (fn, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await fn()) return true; await page.waitForTimeout(100); } return false; };
    const words = async (id) => page.locator(id).innerText();
    try {
      await own.go('index.html');
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
      const input = page.locator('.kiln-pal-input, #kiln-pal input').first();
      await input.waitFor({ state: 'visible', timeout: 5000 });
      await input.fill('site icon');
      const row = page.locator('.kiln-pal-item', { hasText: 'Site icon' });
      if (invited) { check(scope, 'an invited editor is not offered the site’s icon', !(await row.count()) && !(await page.locator('#kiln-siteicon').count()), `${JSON.stringify(await page.locator('.kiln-pal-item').allInnerTexts()).slice(0, 300)} ${await page.locator('#kiln-siteicon').count()}`); continue; }
      await press(row.first());
      await page.locator('#kiln-icon-pick').waitFor({ state: 'visible', timeout: 5000 });
      const shown = () => page.locator('#kiln-modal [data-icon="48"]').first().evaluate(e => e.style.backgroundImage);
      check(scope, 'the icon the site has is in all three places, and there is nothing to save yet', /vite\.svg/.test(await shown()) && await page.locator('#kiln-icon-go').isDisabled() && (await words('[data-icon-title]')) === 'The Mill');
      await press(page.locator('#kiln-icon-pick'));
      await press(page.locator('#kiln-pick-tab-site'));
      await press(page.locator('.kiln-pick-tile').first());
      await page.locator('.kiln-crop-keep').waitFor({ state: 'visible', timeout: 6000 });
      const f = await box(page.locator('.kiln-crop-keep'));
      check(scope, 'a wide picture is cut to a square, and can be kept whole', Math.abs(f.width / f.height - 1) < 0.03 && /For an icon[\s\S]*The whole picture/.test(await m.innerText()), JSON.stringify(f));
      await press(page.locator('.kiln-crop-shapes button', { hasText: 'The whole picture' }));
      await press(page.locator('#kiln-crop-go'));
      const wholeOne = await until(async () => /^url\("data:image\/png/.test(await shown())) && await shown();
      await press(page.locator('#kiln-icon-pick'));
      await press(page.locator('#kiln-pick-tab-site'));
      await press(page.locator('.kiln-pick-tile').first());
      await page.locator('.kiln-crop-keep').waitFor({ state: 'visible', timeout: 6000 });
      await press(page.locator('#kiln-crop-go'));
      check(scope, 'both ways it is shown at once', !!wholeOne && await until(async () => { const now = await shown(); return /^url\("data:image\/png/.test(now) && now !== wholeOne; }));
      const wide = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      check(scope, 'nothing goes sideways', wide.sw === wide.cw, JSON.stringify(wide));
      const low = size.width < 500 ? await m.locator('button:visible').evaluateAll(els => els.filter(e => e.getBoundingClientRect().height < 43.5).map(e => e.innerText)) : [];
      check(scope, 'its buttons are large enough for a finger', !low.length, low.join());
      await shot('chosen');
      const was = new Map(g.paths().map(x => [x, g.read(x)]));
      await press(page.locator('#kiln-icon-go'));
      check(scope, 'Save says on how many pages it is', await until(async () => /Saved on 3 pages ✓/.test(await words('#kiln-icon-status'))), await words('#kiln-icon-status'));
      const changed = g.paths().filter(x => g.read(x) !== was.get(x)), pngs = changed.filter(x => /^assets\/uploads\/site-icon-\w+-(?:48|180|192)\.png$/.test(x));
      check(scope, 'one change: the three pages and three small files', changed.length === 6 && pngs.length === 3 && g.commits.size === 2, changed.join(' '));
      check(scope, 'each page names it the way it finds its own files, and the old one is gone', /href="\/assets\/uploads\/site-icon-/.test(g.read('index.html')) && /href="\.\.\/assets\/uploads\/site-icon-/.test(g.read('news/one.html')) && !/vite\.svg/.test(g.read('index.html') + g.read('news/one.html')) && /<title>About<\/title>\n  <link rel="icon"/.test(g.read('about.html')));
      const head = [...g.blobs.values()].filter(b => b[0] === 0x89 && b[1] === 0x50).map(b => [b.readUInt32BE(16), b.readUInt32BE(20)]).sort((a, b) => a[0] - b[0]);
      check(scope, 'the files are pictures of 48, 180 and 192 pixels', JSON.stringify(head) === '[[48,48],[180,180],[192,192]]', JSON.stringify(head));
      check(scope, 'this tab shows it at once', await page.evaluate(() => [...document.querySelectorAll('head link[rel~="icon"]')].map(l => l.href.slice(0, 15)).join()) === 'data:image/png;');
      check(scope, 'no script errors', w.errors.length === 0, w.errors.join(' | ').slice(0, 300));
    } finally { await own.context.close(); }
  }
}

/**
 * A page gets another address ("an address"): Page settings, the question, the change of the site, the way to the page
 * once it is live, and its History, which goes on at the old address. The wide pass is on a host that reads
 * `_redirects`, the narrow one on a host that does not. Then a page made from the site's own template goes into the
 * sitemap, for the owner and for an invited editor.
 */
async function runAddress(browser, size) {
  const scope = `${size.width}x${size.height} an address`;
  const page0 = (title, main) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/mill.css"></head><body><nav data-cms-menu="nav"><a href="/">Home</a> <a href="/about.html">About</a></nav><main>${main}</main><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js"></script></body></html>`;
  const css = 'body{margin:0;font:18px/1.6 system-ui}nav,main{padding:24px 6vw}main{padding-bottom:240px}nav a{margin-right:12px}';
  const first = { 'index.html': page0('Mill', '<h1 data-cms="title">The Mill</h1><p data-cms="intro">Read <a href="about.html#team">about us</a>.</p>'), 'about.html': page0('About the mill', '<h1 data-cms="title">About us</h1>'), 'mill.css': 'x', 'menu.html': page0('Menu', '<h1 data-cms="title">Menu</h1>'),
    '_templates/page.html': page0('{{title}}', '<h1 data-cms="page_title">{{title}}</h1>'), 'sitemap.xml': '<?xml version="1.0"?>\n<urlset>\n<url><loc>https://mill.example/</loc></url>\n<url><loc>https://mill.example/about.html</loc></url>\n</urlset>\n' };
  const start = async (invited) => {
    const g = fakeGitHub({ repo: 'acme/site', files: first, author: { name: 'Rosa (via Kiln)', email: 'a@b.c', date: '2026-12-01T10:00:00' } });
    g.commit({ 'about.html': first['about.html'].replace('About us', 'About all of us') }, { by: { name: 'Rosa (via Kiln)', email: 'a@b.c', date: '2026-12-03T10:00:00' }, message: 'Edit about.html: title (via Kiln)' });
    const text = () => Object.fromEntries(g.paths().map(f => [f, g.read(f)])), asked = [];
    const own = await ownSite(browser, size, { name: invited ? 'address-editor' : 'address', css, invited, files: text(),
      service: async ({ p, req, json }) => { if (p === '/page/moved') { const b = JSON.parse(req.postData() || '{}'); asked.push(b.ask ? 'ask' : `${b.part} ${b.from} ${b.to}`); await json(b.ask ? { ok: true } : { ok: true, moved: 0, next: { people: { part: 'comments' }, comments: { part: 'suggestions', skip: 0 }, suggestions: { part: 'schedules' } }[b.part] || null }); return true; } if (invited && p === '/presence') { await json({ ok: true, others: [], online: [], scope: { paths: [''], features: ['newpost', 'images'] } }); return true; } if (!invited || p !== '/auth/session') return null; await json({ ok: true, role: 'editor', name: 'Sam', repo: 'acme/site', paths: [''], features: ['newpost', 'images'], exp: Date.now() + 9e9 }); return true; },
      more: async ({ p, m, req, w }) => {
        if (!p.startsWith('/gh/repos/')) return null;
        const u = new URL(req.url()), r = await g.handler(`https://api.github.com${u.pathname.slice(3)}${u.search}`, { method: m, body: req.postData() || undefined });
        if (r && m !== 'GET') setTimeout(() => { w.files = text(); }, 1500);   // the host takes a moment
        return r ? { r } : null;
      } });
    own.w.headers = own.phone ? { 'x-github-request-id': '1' } : { Server: 'Netlify' };
    return { g, own, asked };
  };
  const tools = ({ page, press }) => ({
    last: page.locator('#kiln-modal').last(),
    until: async (fn, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (await fn()) return true; await page.waitForTimeout(100); } return false; },
    jump: async (word, name) => {
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
      const input = page.locator('.kiln-pal-input, #kiln-pal input').first();
      await input.waitFor({ state: 'visible', timeout: 5000 });
      await input.fill(word);
      await press(page.locator('.kiln-pal-item', { hasText: name }).first());
      await page.locator('#kiln-modal').last().waitFor({ state: 'visible', timeout: 5000 });
    },
    inside: async (what) => {
      const bad = await page.locator('#kiln-modal').last().locator('button:visible, .kiln-ps-addr-in:visible').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { t: (e.innerText || e.className).slice(0, 24), h: Math.round(r.height), out: r.left < 0 || r.right > innerWidth + 1 }; }));
      const wide = await sideways(page);
      if (size.width < 600) check(scope, `${what}: what is pressed is at least 40 px tall on a phone`, bad.every(x => x.h >= 40), JSON.stringify(bad.filter(x => x.h < 40)));
      check(scope, `${what}: every control is on the screen and nothing goes sideways`, bad.every(x => !x.out) && wide.sw === wide.cw, `${JSON.stringify(bad.filter(x => x.out))} ${wide.sw}/${wide.cw}`);
    },
  });
  {
    const { g, own, asked } = await start(false), { page, w, press, shot, phone } = own, { last, until, jump, inside } = tools(own);
    try {
      await own.go('');
      await jump('page settings', 'Page settings');
      check(scope, 'the home page has no address to change', (await page.locator('#kiln-ps-addr').count()) === 0);
      await own.go('about.html');
      if (phone) {
        // A long page: its last line has to come clear of the pencil and Publish, which float over the bottom.
        const clear = await page.evaluate(() => {
          const last = document.createElement('p'); last.textContent = 'The last line of a long page'; last.style.cssText = 'margin:1400px 0 0;text-align:right';
          document.body.append(last); scrollTo(0, 1e6);
          const r = last.getBoundingClientRect(), f = document.getElementById('kiln-fab').getBoundingClientRect();
          last.remove(); scrollTo(0, 0);
          return { end: Math.round(r.bottom), fab: Math.round(f.top) };
        });
        check(scope, 'the last line of a long page can be scrolled clear of the buttons', clear.end <= clear.fab, JSON.stringify(clear));
      }
      await jump('page settings', 'Page settings');
      const box = page.locator('#kiln-ps-addr'), go = page.locator('#kiln-ps-move');
      check(scope, 'Page settings shows the address, and the button waits for another one', (await box.inputValue()) === 'about' && await go.isDisabled());
      await box.scrollIntoViewIfNeeded();
      await box.fill('Menu');
      await press(go);
      await until(async () => /another page/.test(await page.locator('#kiln-ps-move-said').innerText()));
      check(scope, 'an address another page has is refused, in the line under the box', (await page.locator('#kiln-ps-move-said').innerText()) === '/menu.html is another page or folder of this site, so please pick another.', await page.locator('#kiln-ps-move-said').innerText());
      await shot('taken');
      await inside('page settings');
      await box.fill('Our Story!');
      await press(go);
      await page.locator('#kiln-ask-go').waitFor({ state: 'visible', timeout: 6000 });
      check(scope, 'the question names both addresses and what goes along', /\/about\.html becomes \/our-story\.html/.test(await last.innerText()) && /go along/.test(await last.innerText()), (await last.innerText()).slice(0, 400));
      await shot('question');
      await inside('the question');
      const before = g.head();
      await press(page.locator('#kiln-ask-go'));
      await until(() => g.read('our-story.html') !== null);
      check(scope, 'the page, its links and the sitemap change in one go', g.commits.get(g.head()).parents[0] === before && ['index.html', 'menu.html', '_templates/page.html', 'our-story.html'].every(f => g.read(f).includes('"/our-story.html"')) && g.read('index.html').includes('"our-story.html#team"') && g.read('sitemap.xml') === first['sitemap.xml'].replace('about', 'our-story'), g.read('index.html'));
      check(scope, phone ? 'the old address keeps a small page that leads on' : 'the old address leads on by _redirects', phone ? /kiln-moved/.test(g.read('about.html')) && g.read('_redirects') === null : g.read('about.html') === null && /^\/about \/our-story\.html 301$/m.test(g.read('_redirects')));
      await page.locator('#kiln-mv-open').waitFor({ state: 'visible', timeout: 6000 });
      check(scope, 'what people left on the page is moved by the service', asked.slice(-4).join() === ['people', 'comments', 'suggestions', 'schedules'].map(p => `${p} about.html our-story.html`).join(), asked.join());
      await shot('changed');
      await inside('what was done');
      await until(async () => !(await page.locator('#kiln-mv-open').isDisabled()), 15000);
      await shot('live');
      await press(page.locator('#kiln-mv-open'));
      await page.waitForURL(/our-story\.html$/, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1200);
      check(scope, 'the button opens the page at its new address', /\/our-story\.html$/.test(page.url()) && (await page.locator('h1').innerText()) === 'About all of us', page.url());
      if (phone) { await page.goto(new URL('/about.html?a=1#team', ORIGIN).href); await page.waitForURL(/our-story/, { timeout: 5000 }).catch(() => {}); check(scope, 'the old address leads there, with what stood behind it', /\/our-story\.html\?a=1#team$/.test(page.url()), page.url()); await own.go('our-story.html'); }
      await jump('history', 'History');
      await until(async () => (await last.locator('.kiln-hist-row').count()) > 0);
      const older = last.getByRole('button', { name: /older versions/i });
      if (await older.count()) { await press(older); await page.waitForTimeout(700); }
      const rows = await last.locator('.kiln-hist-row strong').allInnerTexts();
      check(scope, 'History says it, and goes on with the page as it was before', rows[0] === 'Changed this page’s address, which was /about.html' && rows.some(r => /^Edited title/.test(r)), rows.join(' | '));
      await shot('history');
      check(scope, 'no script errors', w.errors.length === 0, w.errors.join(' | ').slice(0, 300));
      check(scope, 'nothing outside the local server was needed', w.blocked.length === 0, w.blocked.slice(0, 3).join(', '));
    } finally { await own.context.close(); }
  }
  for (const invited of [false, true]) {
    const { g, own } = await start(invited), { page, w, press, shot } = own, { last, until, jump } = tools(own), who = invited ? 'an invited editor' : 'the owner';
    try {
      await own.go('');
      await jump('new page', /New (?:post|page)/);
      await last.locator('#kiln-np-title').waitFor({ state: 'visible', timeout: 6000 });
      const kind = last.locator('input[value="page"]');
      if (await kind.count()) await kind.check({ force: true }).catch(() => {});
      await last.locator('#kiln-np-title').fill('Opening hours');
      await page.waitForTimeout(500);
      await shot('new-page');
      await press(last.locator('#kiln-np-go'));
      await until(() => g.paths().some(p => /opening-hours/.test(p)));
      const made = g.paths().find(p => /opening-hours/.test(p));
      check(scope, `a page ${who} makes from the site's template goes into the sitemap in the same change`, !!made && /https:\/\/mill\.example\/opening-hours/.test(g.read('sitemap.xml')) && g.commits.get(g.head()).message.startsWith('New page: Opening hours'), `${made} ${g.read('sitemap.xml')} ${(await last.innerText()).slice(0, 200)}`);
      check(scope, `no script errors (${who})`, w.errors.length === 0, w.errors.join(' | ').slice(0, 300));
    } finally { await own.context.close(); }
  }
}

/**
 * The look on a phone from the publish sheet ("on a phone"), on a site that lets nobody frame its pages: a word too
 * long for a phone, words cut off by a box of a fixed height, and words that end up on others are said beside the edit
 * that did it; an edit that harms nothing, and what was wrong before, are not; the site's scripts do not run a second
 * time; "See it on a phone" shows the page with the edits; and on a phone there is none of it.
 */
async function runPhoneLook(browser, size) {
  const scope = `${size.width}x${size.height} on a phone`;
  const main = `<h1 data-cms="title">The Mill</h1><p data-cms="calm">We bake every morning.</p>
    <div class="card"><p data-cms="card">Rye bread</p></div><div class="stage"><p data-cms="below">Open today</p><p class="note">Ring the bell</p></div>
    ${size.width < 600 ? '' : '<p class="old" data-cms="old">Anoldwordthatwasalwaysmuchtoowideforanyphone</p>'}<p data-cms="photo"><img src="/loaf.svg" alt="Loaf"></p>`;
  const css = `body{margin:0;font:18px/1.6 system-ui}main{padding:24px 24px 240px}h1{font-size:44px}.card{border:1px solid #999;overflow:hidden}.stage{position:relative}
    .old{overflow-wrap:normal;font-size:24px;width:100px}img{max-width:100%}
    @media(max-width:700px){.card{height:58px}.stage{height:70px}.stage .note{position:absolute;top:48px;margin:0}.stage p{margin:0}}`;
  const file = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mill</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/mill.css"></head><body><main>${main}</main><noscript><img src="/count.gif?noscript"></noscript><script>fetch('/count').catch(() => {})</script><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body></html>`;
  const own = await ownSite(browser, size, { name: 'on-a-phone', css, files: { 'index.html': file } });
  const { page, w, press, shot } = own;
  w.headers = { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" };
  const sheet = page.locator('#kiln-modal.kiln-pubsheet');
  const write = async (key, text) => {
    const el = page.locator(`[data-cms="${key}"]`);
    await el.scrollIntoViewIfNeeded();
    await press(el);
    await page.waitForTimeout(200);
    await el.evaluate((n, text) => { n.textContent = text; n.dispatchEvent(new InputEvent('input', { bubbles: true })); }, text);
    await press(page.locator('#kiln-toolbar .kiln-tb-save'));
    await page.waitForTimeout(200);
  };
  const open = async () => { await press(page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first()); await sheet.waitFor({ state: 'visible', timeout: 5000 }); };
  const settled = async () => { await page.waitForTimeout(400); await page.waitForFunction(() => !document.querySelector('body > iframe[sandbox]'), null, { timeout: 12000 }).catch(() => {}); await page.waitForTimeout(150); };
  const said = () => sheet.locator('.kiln-ps-item').evaluateAll(els => Object.fromEntries(els.map(e => [e.dataset.id, [...e.querySelectorAll('.kiln-ps-warn-text')].map(t => t.textContent).join(' | ')])));
  try {
    await own.go('');
    await write('calm', 'We bake every morning at six.');
    await open();
    await settled();
    const calm = await said();
    if (own.phone) {
      check(scope, 'on a phone the sheet has no "See it on a phone", and the page is not read again for it', (await page.locator('#kiln-pubsheet-phone').count()) === 0 && w.site.filter(x => x === 'GET /').length === 1, w.site.join(' '));
      check(scope, 'no script errors', w.errors.length === 0, w.errors.join(' | ').slice(0, 200));
      return;
    }
    check(scope, 'an edit that harms nothing on a phone is said nothing about', calm.calm === '', JSON.stringify(calm));
    await page.keyboard.press('Escape');
    await write('title', 'Mehlspeisenspezialitätenhandlung');
    await write('card', 'Rye bread with caraway, baked slowly on a stone and best on the second day, with butter and a little salt on the top');
    await write('below', 'Open today and every other day of the week from seven in the morning until the last loaf of the day is gone');
    await write('old', 'Anoldwordthatwasalwaysmuchtoowideforanyphones');
    await open();
    await settled();
    const all = await said();
    check(scope, 'a word too long for a phone is said beside its own part', /wider than the screen/.test(all.title || ''), JSON.stringify(all));
    check(scope, 'so are words cut off by the box they are in', /cut off/.test(all.card || ''), all.card);
    check(scope, 'and words that come to lie on others', /on top of other words/.test(all.below || ''), all.below);
    check(scope, 'what harms nothing is said nothing about, and neither is a part that was too wide already', all.calm === '' && all.old === '', `${all.calm} / ${all.old}`);
    const runs = w.site.filter(x => /\/count/.test(x));
    check(scope, 'the site\'s own scripts and counters did not run again for it', runs.length === 1, runs.join(' '));
    check(scope, 'no frame is left behind', (await page.locator('body > iframe').count()) === 0);
    await shot('sheet');
    const row = sheet.locator('.kiln-ps-item[data-id="title"] .kiln-ps-warn');
    await press(row.getByRole('button', { name: 'See it on a phone' }));
    await row.locator('.kiln-ps-phone--there').waitFor({ state: 'visible', timeout: 9000 }).catch(() => {});
    const inside = await row.locator('.kiln-ps-phone iframe').evaluate(f => ({ width: f.clientWidth, words: f.contentDocument.querySelector('h1').textContent, card: f.contentDocument.querySelector('[data-cms="card"]').textContent, sandbox: f.getAttribute('sandbox') })).catch(e => String(e));
    await shot('shown');
    check(scope, '"See it on a phone" shows the page as wide as a phone, with every edit in it, and runs nothing', inside.width === 390 && inside.words === 'Mehlspeisenspezialitätenhandlung' && /caraway/.test(inside.card) && inside.sandbox === 'allow-same-origin', JSON.stringify(inside));
    const hide = row.getByRole('button', { name: 'Hide the phone' });
    await press(hide);
    check(scope, 'and "Hide the phone" puts it away', (await row.locator('.kiln-ps-phone').count()) === 0 && (await row.getByRole('button', { name: 'See it on a phone' }).count()) === 1);
    await press(page.locator('#kiln-pubsheet-phone'));
    await sheet.locator('#kiln-ps-whole .kiln-ps-phone--there').waitFor({ state: 'visible', timeout: 9000 }).catch(() => {});
    await shot('whole');
    check(scope, 'the sheet\'s own "See it on a phone" shows it whatever was edited, and Publish stays in reach', (await sheet.locator('#kiln-ps-whole iframe').count()) === 1 && (await hit(page.locator('#kiln-pubsheet-go'))).ok);
    await press(page.locator('#kiln-pubsheet-go'));
    for (let i = 0; i < 60 && !w.puts.length; i++) await page.waitForTimeout(100);
    check(scope, 'the warnings stop nobody: everything is published', w.puts.length === 1 && w.puts[0].text.includes('Mehlspeisenspezialitätenhandlung'), `${w.puts.length}`);
    check(scope, 'no script errors', w.errors.length === 0, w.errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed', w.blocked.length === 0, w.blocked.slice(0, 3).join(', '));
  } finally { await own.context.close(); }
}

/**
 * The form a copied site still shows, made to work where it stands ("old form"), on a page shaped like a Wix copy: the
 * form has its place and width by its own id, and a second one stands in the footer of every page.
 *   - a press on a box or on its button says that it sends nowhere, loads nothing again, and offers "Make it work"; a
 *     search box says nothing; an invited editor reads whom to ask, and is offered nothing;
 *   - the panel has the old form's questions, choices and button; nothing is kept by the service until Publish;
 *   - the new form stands where the old one stood, as wide; Undo, Redo, the publish sheet's Drop and "Put the old form
 *     back" bring back what was there;
 *   - in the page's file only that one form is another, and the other page is not written.
 */
async function runOldForm(browser, size) {
  const scope = `${size.width}x${size.height} old form`;
  const ID = 'k3m9q2x7p4w8r1t6y5z0';
  const box = (id, label, attrs) => `<div id="comp-${id}" class="wixui-text-input"><label for="input_comp-${id}">${label}</label><div><input id="input_comp-${id}" autocomplete="off" value="" ${attrs}></div></div>`;
  const form = (id, inner, words) => `<form id="comp-${id}" class="AY comp-${id} wixui-form"><div class="mesh">${inner}<div id="comp-${id}b" aria-disabled="false"><button aria-disabled="false" aria-label="${words}" class="wixui-button"><span>${words}</span></button></div></div></form>`;
  const contact = form('f1', '<div class="wixui-rich-text"><h3>Write to the bakery</h3></div>' + box('n', 'Name', 'name="name" type="text" required=""') + box('e', 'Email', 'name="email" type="email" required=""')
    + '<div><label for="about">What is it about?</label><select id="about" name="about"><option value="">Select</option><option>Cakes</option><option>Bread &amp; rolls</option></select></div>'
    + box('u', 'A picture', 'name="up" type="file"') + '<div class="trap"><input type="text" name="url2"></div>'
    + '<div class="wixui-text-box"><label for="m"></label><textarea id="m" placeholder="Type your message here..."></textarea></div>', 'Send');
  // The footer's form has the button of a WordPress theme, which is coloured as input[type=submit]; the other's words are coloured on their own.
  const news = form('f2', box('e2', 'Enter your email here', 'name="email" type="email" required=""'), 'Sign Up').replace(/<button.*?<\/button>/, '<input type="submit" value="Sign Up">');
  const page0 = (title, main) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} | Oak Bakery</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="canonical" href="https://oak.wixsite.example/oak"><link rel="stylesheet" href="/mill.css"></head><body><header><form role="search" id="find"><input name="q" aria-label="Search"><button>Find</button></form></header><main>${main}</main><footer><h2>Bread by email</h2>${news}</footer><script src="/assets/kiln-config.js"></script><script src="/assets/kiln.js" defer></script></body></html>`;
  const files = { 'index.html': page0('Home', '<h1 data-cms="title">Oak Bakery</h1>'),
    'contact.html': page0('Contact', `<h1 data-cms="title">Come and see us</h1><section id="comp-s"><div class="grid"><p id="comp-a" data-cms="where">1 Mill Lane</p>${contact}</div></section>`) };
  const css = `body{margin:0;font:18px/1.6 system-ui;color:#234}header,main,footer{padding:16px 6vw}footer{padding-bottom:240px}.grid{display:grid;grid-template-columns:${size.width < 600 ? '1fr' : '1fr 460px'};gap:24px}
    #comp-a{grid-area:1/1}#comp-f1{grid-area:${size.width < 600 ? '2/1' : '1/2'};background:#f4efe6;padding:16px;box-sizing:border-box}#comp-f2{max-width:420px}.trap{position:absolute;left:-9999px}form input,form textarea,form select{width:90%;padding:6px;font:inherit}
    .wixui-button{background:rgb(168,72,31);border:0;border-radius:20px;padding:0;width:140px;height:44px;transition:background-color .3s}.wixui-button span{color:rgb(255,250,240);font:700 16px/1.2 Georgia,serif}
    form input[type=submit]{width:auto;background:rgb(20,90,60);color:rgb(240,255,240);border:2px solid rgb(10,50,30);border-radius:0;padding:10px 30px;text-transform:uppercase}`;
  const before = { ...files };
  const kept = [], checks = [];
  const service = ({ p, m, req, json: answer, WORKER }) => {
    const json = (body) => answer(body).then(() => true);
    if (p === '/auth/session') return json({ ok: true, role: 'owner', login: 'robin', repo: 'acme/site', exp: Date.now() + 9e9, forms: true });
    if (p !== '/editor/forms') return null;
    if (m === 'GET') return json({ ok: true, on: true, forms: kept });
    const body = JSON.parse(req.postData() || '{}'), f = body.form || {};
    const as = { id: body.check ? f.id || '' : ID, name: f.name, fields: f.fields, thanks: f.thanks || 'Thank you.', redirect: '', off: false, action: body.check ? '' : `${WORKER}/f/${ID}`, updated_at: 101 };
    (body.check ? checks : kept).push(as);
    return json({ ok: true, ...(body.check ? { checked: true } : {}), form: as });
  };
  const own = await ownSite(browser, size, { name: 'old-form', css, files, service });
  const { page, w, press, shot, go } = own;
  const line = page.locator('#kiln-status'), act = line.locator('.kiln-status-act'), panel = page.locator('#kiln-modal .kiln-form-panel');
  const old = page.locator('form#comp-f1'), made = page.locator('#comp-f1 form.kiln-form');
  const says = async () => ((await line.isVisible()) ? (await line.innerText()).replace(/\s+/g, ' ').trim() : '');
  const dress = (at) => at.evaluate(b => { let t = b; while (t.firstElementChild) t = t.firstElementChild; const c = getComputedStyle(b), w = getComputedStyle(t), r = b.getBoundingClientRect(); return [c.backgroundColor, c.borderTopWidth, c.borderTopColor.replace(/.*/, x => (c.borderTopWidth === '0px' ? '' : x)), c.borderRadius, w.color, w.fontWeight, w.fontFamily, w.fontSize, w.textTransform, `${Math.round(r.width / 6)}`].join(' | '); });
  // The last number is a sixth of its width: it may round to its neighbor.
  const alike = (a, b) => { const [x, y] = [a, b].map(t => t.split(' | ')), [m, n] = [x.pop(), y.pop()]; return x.join() === y.join() && Math.abs(m - n) <= 1; };
  const spot = () => page.locator('#comp-f1').evaluate(n => { const r = n.getBoundingClientRect(); return `${Math.round(r.left)} ${Math.round(r.top + scrollY)} ${Math.round(r.width)}`; });
  const step = async (name) => { const b = page.locator(`#kiln-${name}-btn`).filter({ visible: true }).first(); if (!(await b.count())) return false; await press(b); await page.waitForTimeout(300); return true; };
  try {
    await go('contact.html');
    const loads = () => w.site.filter(x => x.endsWith('/contact.html')).length;
    await press(page.locator('#find button'));
    await page.waitForTimeout(500);
    check(scope, 'a search box is left alone: nothing is said of it', !(await says()).includes('does not send'), await says());
    await go('contact.html');
    const was = await spot(), first = loads(), dressed = await dress(old.locator('button'));
    await old.scrollIntoViewIfNeeded();
    await press(old.locator('input[name="name"]'));
    await page.waitForTimeout(300);
    check(scope, 'a press on a box of the old form says that it does not send anywhere, and offers to make it work', /^This form does not send anywhere\. ?Make it work$/.test(await says()), await says());
    await old.locator('input[name="name"]').fill('Ada');
    await old.locator('input[name="email"]').fill('ada@oak.example');
    await press(old.locator('button'));
    await page.waitForTimeout(500);
    check(scope, 'a press on its button says the same, and the page is not loaded again', loads() === first && /Make it work$/.test(await says()), `${loads()} ${await says()}`);
    const there = await hit(act), tall = await act.evaluate(n => Math.round(n.getBoundingClientRect().height));
    check(scope, 'the button in the line can be pressed', there.ok && (!own.phone || tall >= 32), `${JSON.stringify(there)} ${tall}px`);
    await shot('said');

    await press(act);
    await panel.waitFor({ state: 'visible', timeout: 5000 });
    const rows = () => panel.locator('.kiln-form-row').evaluateAll(els => els.map(r => { const v = (k) => r.querySelector(`[data-k="${k}"]`); return `${v('label').value}:${v('type').value}${v('required').checked ? '!' : ''}${v('options') ? `[${v('options').value.split('\n').join('|')}]` : ''}`; }).join(', '));
    check(scope, 'the panel has its questions in order, with what is required and the choices, and not the trap for robots', (await rows()) === 'Name:text!, Email:email!, What is it about?:select[Cakes|Bread & rolls], Message:textarea', await rows());
    const words = (await panel.innerText()).replace(/\s+/g, ' ');
    check(scope, 'its name and its button too, and one line names the question a form here cannot ask', (await panel.locator('#kiln-form-name').inputValue()) === 'Write to the bakery' && (await panel.locator('#kiln-form-button').inputValue()) === 'Send' && words.includes('The new form cannot ask for “A picture”.') && (await panel.locator('#kiln-form-start').count()) === 0, words.slice(0, 300));
    const wide = await sideways(page);
    check(scope, 'nothing goes sideways', wide.sw === wide.cw, `${wide.sw}/${wide.cw} ${wide.who}`);
    await shot('panel');
    await press(panel.locator('#kiln-form-save'));
    await made.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(400);
    check(scope, 'the new form stands where the old one stood, as wide, with the heading it had', (await spot()) === was && (await page.locator('#comp-f1 h3').innerText()) === 'Write to the bakery' && (await old.count()) === 0, `${was} / ${await spot()}`);
    check(scope, 'its button looks as the old one did, colour, corners, letters and size', alike(await dress(made.locator('button')), dressed) && /^rgb\(168, 72, 31\)/.test(dressed), `${dressed} / ${await dress(made.locator('button'))}`);
    check(scope, 'the service has checked it and keeps nothing yet', checks.length === 1 && kept.length === 0 && w.puts.length === 0, `${checks.length} ${kept.length}`);
    await shot('made');

    check(scope, 'Undo brings the old form back, with what was typed in it, and Redo the new one', (await step('undo')) && (await old.count()) === 1 && (await old.locator('input[name="name"]').inputValue()) === 'Ada' && (await step('redo')) && (await made.count()) === 1 && (await old.count()) === 0);
    await press(made.locator('button'));
    await panel.waitFor({ state: 'visible', timeout: 5000 });
    const back = panel.getByRole('button', { name: 'Put the old form back' });
    check(scope, 'pressed before it is published, it opens again, and can give its place back', (await back.count()) === 1);
    await press(back);
    await page.waitForTimeout(300);
    check(scope, '"Put the old form back" does that, and Undo takes it back', (await old.count()) === 1 && (await made.count()) === 0 && (await step('undo')) && (await made.count()) === 1);

    const publish = page.getByRole('button', { name: /^Publish/ }).filter({ visible: true }).first();
    const sheet = page.locator('#kiln-modal.kiln-pubsheet');
    await press(publish);
    await sheet.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(500);
    const listed = (await sheet.innerText()).replace(/\s+/g, ' ');
    check(scope, 'the publish sheet names it by its name', /Form Discard this edit Made to work: Write to the bakery/.test(listed) && !/new[a-z0-9]{17}/.test(listed), listed.slice(0, 400));
    await shot('sheet');
    await press(sheet.locator('button', { hasText: 'Discard this edit' }).first());
    await page.waitForTimeout(400);
    check(scope, '"Discard this edit" in the sheet brings the old form back, and nothing waits for Publish', (await old.count()) === 1 && (await made.count()) === 0 && (await publish.count()) === 0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    // made to work once more, and a question changed before it is published
    await press(old.locator('button'));
    await press(act);
    await press(panel.locator('#kiln-form-save'));
    await made.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(400);
    await press(made.locator('button'));
    await panel.locator('.kiln-form-row input[data-k="label"]').first().fill('Your name');
    await press(panel.locator('#kiln-form-save'));
    await made.getByText('Your name').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(400);
    await press(publish);
    await sheet.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(500);
    await press(page.locator('#kiln-pubsheet-go'));
    for (let i = 0; i < 80 && !w.puts.length; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(500);
    const file = before['contact.html'], from = file.indexOf('<form id="comp-f1"'), to = file.indexOf('</form>', from) + 7, sent = w.puts[0]?.text || '';
    const put = sent.slice(from, sent.length - (file.length - to));
    check(scope, 'in the file only that form is another: every byte before and after it is as it was', w.puts.length === 1 && w.puts[0].path === 'contact.html' && sent.startsWith(file.slice(0, from)) && sent.endsWith(file.slice(to)), w.puts.map(x => x.path).join());
    check(scope, 'the new one keeps the place\'s id and classes, posts to the service under the id it was kept by, and has no mark of the editor\'s left', put.startsWith('<div id="comp-f1" class="AY comp-f1 wixui-form">') && put.includes('<h3>Write to the bakery</h3>') && put.includes(`action="https://worker.invalid/f/${ID}" method="post" class="kiln-form" data-kiln-form="${ID}"`) && put.includes('>Your name</label>') && put.includes('<option>Bread &amp; rolls</option>') && !/data-kiln-form="new|name="url2"|type="file"/.test(put) && put.endsWith('</form>\n</div>'), put);
    check(scope, 'it was kept once, and the other page, with the same footer form, is as it was', kept.length === 1 && w.files['index.html'] === before['index.html'], `${kept.length}`);
    await go('contact.html');
    await press(made.locator('button'));
    await panel.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check(scope, 'the button keeps its look in the file, after a change of the form too', alike(await dress(made.locator('button')), dressed) && /<button type="submit" style="background-color:rgb\(168, 72, 31\);/.test(put), `${await dress(made.locator('button'))} ${put.slice(-200)}`);
    check(scope, 'from then on it is a form like any other', /Change this form/.test(await panel.innerText()) && (await panel.getByRole('button', { name: 'Remove the form' }).count()) === 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    // The one in the footer, whose button is an input.
    const other = page.locator('form#comp-f2 input[type="submit"]'), otherMade = page.locator('#comp-f2 form.kiln-form button');
    await other.scrollIntoViewIfNeeded();
    const theirs = await dress(other);
    await press(other);
    await press(act);
    await panel.waitFor({ state: 'visible', timeout: 5000 });
    await press(panel.locator('#kiln-form-save'));
    await otherMade.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(400);
    check(scope, 'a button that is an input, coloured by its kind, gives its look to the new one', (await dress(otherMade)) === theirs && /^rgb\(20, 90, 60\)/.test(theirs), `${theirs} / ${await dress(otherMade)}`);
    await shot('made-input');
    check(scope, 'no script errors', w.errors.length === 0, w.errors.join(' | ').slice(0, 200));
    check(scope, 'nothing outside the local server was needed', w.blocked.length === 0, w.blocked.slice(0, 3).join(', '));
  } finally { await own.context.close(); }

  const guest = await ownSite(browser, size, { name: 'old-form-invited', css, files: before, invited: true });
  try {
    await guest.go('contact.html');
    const el = guest.page.locator('form#comp-f1');
    await el.scrollIntoViewIfNeeded();
    await guest.press(el.locator('button'));
    await guest.page.waitForTimeout(500);
    const said = (await guest.page.locator('#kiln-status').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    check(scope, 'an invited editor reads whom to ask, and is offered nothing', said === 'This form does not send anywhere. Ask the site’s owner.', said);
    await guest.shot('said');
  } finally { await guest.context.close(); }
}

/**
 * An app React draws ("react"): the small app of test/fixtures/react-app,
 * built, on a site in source mode with the react adapter, and the worker
 * played here with the real adapter on the app's words files. The app draws
 * its page after the script ran and goes on drawing: while a text is typed
 * in, after it was changed, in one element for several texts (a row of tabs),
 * in parts that open and close, on another page with no load, and a page
 * drawn on a server that React takes over late. An unpublished change is
 * there through all of it; a publish is "Published" once the site names a
 * script that holds the words, and where nobody builds the site the line says
 * what to press. Pictures are replaced, cropped and described and links led
 * elsewhere the same way: with Undo, a reload, the publish sheet, somebody
 * else who was faster, and three people or services that are offered none of it.
 */
async function runReact(browser, size) {
  const phone = size.width < 600;
  const scope = `${size.width}x${size.height} react       `;
  const WORKER = 'https://worker.invalid';
  const REPO = 'acme/oven';
  const AT = '/uicheck-react/';
  const APP = new URL('../test/fixtures/react-app/', import.meta.url);
  const { default: adapter } = await import('../src/adapters/react.js');
  const { wordsPutBack } = await import('../worker/source.js');
  const { readFile, readdir } = await import('node:fs/promises');
  const press = (locator) => (phone ? locator.tap() : locator.click());
  const built = new Map();
  for (const n of await readdir(new URL('built/assets/', APP))) built.set(n, await readFile(new URL(`built/assets/${n}`, APP), /\.png$/.test(n) ? null : 'utf8'));
  const pictures = new Map();
  for (const n of await readdir(new URL('built/pictures/', APP))) pictures.set(n, await readFile(new URL(`built/pictures/${n}`, APP)));
  const html = { app: await readFile(new URL('built/index.html', APP), 'utf8'), served: await readFile(new URL('built/served.html', APP), 'utf8') };
  const HOME = 'src/kiln/pages/Home.json', NAV = 'src/kiln/components/Nav.json', ASKED = 'src/kiln/components/Questions.json', ABOUT = 'src/kiln/pages/About.json', ASK = 'src/kiln/components/Ask.json', PARTS = 'src/kiln/components/Parts.json';
  const words = {};
  for (const f of [HOME, NAV, ASKED, ABOUT, ASK, PARTS]) words[f] = await readFile(new URL(f, APP), 'utf8');

  const visit = async (start, fn, { signed = 'editor', keep = null, health = {}, may = {} } = {}) => {
    const context = keep || await browser.newContext({ viewport: size, isMobile: phone, hasTouch: phone });
    const worker = { uploads: {}, blobs: [], reads: 0, files: { ...words }, commits: [], next: [], status: { total_count: 0 }, reverts: [], schedules: [], past: {} };
    // Every version of a file, the newest first: two from before this visit, then what is published.
    const save = (file, text, what = `Kiln: update ${file}`) => {
      const sha = String(1000 + Object.values(worker.past).flat().length).padEnd(40, 'd');
      const all = (worker.past[file] = worker.past[file] || []);
      all.unshift({ sha, parent: all[0]?.sha || null, text, what, who: 'Sam', when: new Date(Date.now() - (9 - all.length) * 3600e3).toISOString() });
      worker.files[file] = text;
      return { sha, parent: all[0] === undefined ? null : all[1]?.sha || null };
    };
    save(HOME, words[HOME].replace('Bread worth getting up for', 'Bread for early birds').replace('Order a loaf', 'Order'), 'The words moved into files');
    for (const f of Object.keys(words)) save(f, words[f]);
    const blocked = [];
    await context.addInitScript(([repo]) => {
      try { localStorage.setItem('kiln_editor', JSON.stringify({ session: 'a'.repeat(64), name: 'Sam', repo, role: 'editor' })); localStorage.setItem('kiln_guide', '1'); } catch { /* ignore */ }
      window.__skew = 0; const now = Date.now.bind(Date); Date.now = () => now() + window.__skew;
    }, [REPO]);
    await context.route('**/*', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': ORIGIN }, body: JSON.stringify(body) });
      if (u.origin === ORIGIN && u.pathname.endsWith('kiln-config.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: `window.KILN = { repo: '${REPO}', branch: 'main', worker: '${WORKER}', mode: 'source', adapter: 'react', styles: [] };` });
      }
      if (u.origin === ORIGIN && u.pathname === '/sitemap.xml') return route.fulfill({ contentType: 'application/xml', body: `<urlset><url><loc>https://oven.example${AT}about</loc></url><url><loc>https://oven.example${AT}opening-hours</loc></url></urlset>` });
      if (u.origin === ORIGIN && u.pathname.startsWith(AT)) {
        // `worker.next`: [from, to] in the scripts of the build that is live by now, under new names.
        const swap = (t) => worker.next.reduce((x, [a, b]) => x.replaceAll(a, b), t);
        const name = (t) => (worker.next.length ? t.replace(/index-[\w-]{8}\.js/g, 'index-NEWbuild.js') : t);
        const m = /\/assets\/(.+)$/.exec(u.pathname);
        if (m) {
          const at = m[1] === 'index-NEWbuild.js' ? [...built.keys()].find(n => /^index-.*\.js$/.test(n)) : m[1];
          if (!built.has(at)) return route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' });
          return route.fulfill({ contentType: at.endsWith('.png') ? 'image/png' : at.endsWith('.css') ? 'text/css' : 'text/javascript', body: m[1] === 'index-NEWbuild.js' ? swap(built.get(at)) : built.get(at) });
        }
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: name(u.pathname === `${AT}served` ? swap(html.served) : html.app) });
      }
      const shelf = u.origin === ORIGIN && /^\/(pictures|images)\/(.+)$/.exec(decodeURIComponent(u.pathname));
      if (shelf) {
        const up = worker.live && worker.uploads[`public${decodeURIComponent(u.pathname)}`];
        if (up) return route.fulfill({ contentType: 'image/webp', body: Buffer.from(up, 'base64') });
        return pictures.has(shelf[2]) ? route.fulfill({ contentType: 'image/png', body: pictures.get(shelf[2]) }) : route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' });
      }
      if (u.origin === ORIGIN || u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (u.origin !== WORKER) return refuse(route, blocked);
      const p = decodeURIComponent(u.pathname);
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Kiln-Session', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS' } });
      if (p === '/presence') return json({ ok: true, others: [], online: [], scope: { paths: [''], keys: [], features: ['pagesettings', 'history', 'draft', 'schedule', 'findreplace', 'makeeditable', 'newpost'], mode: null, ...may } });
      if (p === '/healthz') return json({ ok: true, modes: ['html', 'source'], adapters: ['astro', 'react'], sourceWas: true, sourceMarkdown: true, sourceMedia: true, sourceEntries: true, sourceAddresses: true, ...health });
      if (p === '/source/read') {
        const b = JSON.parse(req.postData());
        worker.reads++;
        return json({ value: b.pointer.split('/').slice(1).reduce((o, k) => o?.[k], JSON.parse(worker.files[b.file])), sha: 'f'.repeat(40) });
      }
      const git = p.startsWith(`/gh/repos/${REPO}/`) ? p.slice(`/gh/repos/${REPO}/`.length) : '';
      if (git === 'git/ref/heads/main') return json({ object: { sha: 'a'.repeat(40) } });
      if (git.startsWith('git/commits/') && req.method() === 'GET') return json({ sha: 'a'.repeat(40), tree: { sha: 'b'.repeat(40) } });
      if (git === 'git/blobs') { worker.blobs.push(JSON.parse(req.postData()).content); return json({ sha: `blob${worker.blobs.length - 1}` }, 201); }
      if (git === 'git/trees') { for (const t of JSON.parse(req.postData()).tree) worker.uploads[t.path] = t.content ?? worker.blobs[Number(t.sha.slice(4))]; return json({ sha: 'c'.repeat(40) }, 201); }
      if (git === 'git/commits') return json({ sha: 'd'.repeat(40) }, 201);
      if (git.startsWith('git/refs/')) return json({ object: { sha: 'd'.repeat(40) } });
      if (git.startsWith('contents/public/')) { const at = git.slice('contents/'.length); return worker.uploads[at] ? json({ path: at, content: worker.uploads[at], encoding: 'base64' }) : json({ message: 'Not Found' }, 404); }
      if (p === '/source/commit') {
        const body = JSON.parse(req.postData());
        const at = (e) => e.pointer.split('/').slice(1).reduce((o, k) => o?.[k], JSON.parse(worker.files[body.file]));
        const moved = body.edits.filter(e => e.was !== undefined && e.was !== at(e)).map(e => ({ key: e.key, reason: 'changed since it was read', current: at(e) }));
        const r = adapter.applyEdits(worker.files[body.file], body.edits.filter(e => !moved.some(x => x.key === e.key)), body.file);
        r.skipped.push(...moved);
        if (r.applied.length) worker.commits.push({ ...body, was: worker.files[body.file], is: r.content, skipped: r.skipped });
        if (!r.applied.length) return json({ error: 'no edits could be applied', skipped: r.skipped }, 422);
        return json({ ok: true, file: body.file, commit: save(body.file, r.content), applied: r.applied, skipped: r.skipped });
      }
      if (p === '/source/history') return json({ versions: (worker.past[JSON.parse(req.postData()).file] || []).map(({ text, ...v }) => v) });
      if (p === '/source/fields') {
        const b = JSON.parse(req.postData());
        const text = b.at ? worker.past[b.file]?.find(v => v.sha === b.at)?.text : worker.files[b.file];
        return text === undefined ? json({ error: 'content file no longer exists' }, 404) : json({ ...adapter.fields(text), sha: 'f'.repeat(40) });
      }
      if (p === '/source/revert') {
        const b = JSON.parse(req.postData());
        const back = wordsPutBack(b.file, worker.files[b.file], worker.past[b.file].find(v => v.sha === b.toSha)?.text ?? '');
        worker.reverts.push({ ...b, error: back.error });
        if (back.error) return json({ error: back.error }, back.status);
        if (back.text === worker.files[b.file]) return json({ ok: true, file: b.file, unchanged: true });
        return json({ ok: true, file: b.file, commit: save(b.file, back.text, `Kiln: revert ${b.file}`) });
      }
      if (p === '/schedule' && req.method() === 'POST') { const b = JSON.parse(req.postData()); worker.schedules.push(b); return json({ ok: true, id: 'e'.repeat(32), at: Date.parse(b.at) }); }
      if (p === '/schedules') return json({ schedules: worker.schedules.map((s, i) => ({ id: String(i).repeat(32), at: Date.parse(s.at), desc: s.desc, by: 'Sam', kind: 'source', path: s.source.file })) });
      if (p.startsWith(`/gh/repos/${REPO}/git/trees/`)) return json({ tree: ['index.html', 'src/App.jsx', ...Object.keys(worker.files)].map(x => ({ path: x, type: 'blob' })), truncated: false });
      if (p.endsWith('/status')) return json(worker.status);
      if (p.includes('/deployments')) return json([]);
      return json({ message: 'Not Found' }, 404);
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200)); });
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.goto(`${ORIGIN}${start}`, { waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(500);
    try { await fn({ page, worker, shot: async (step) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `react-${step}-${size.width}.png`) }); } }); }
    finally {
      check(scope, `${start.slice(AT.length) || 'home'}: no script errors, and nothing outside the local server`, errors.length === 0 && blocked.length === 0, [...errors, ...blocked].join(' | ').slice(0, 300));
      await context.close();
    }
  };
  const part = (page, ref) => page.locator(`[data-kiln-source="${ref}"]`).first();
  const shows = (page, ref) => part(page, ref).evaluate(el => ({ text: el.textContent, staged: el.classList.contains('kiln-modified'), field: el.classList.contains('kiln-field'), typing: el.isContentEditable })).catch(() => null);
  const all = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';
  const open = async (page, ref) => { await part(page, ref).scrollIntoViewIfNeeded(); await press(part(page, ref)); await page.waitForTimeout(150); };
  const done = async (page) => { await press(page.locator('#kiln-toolbar .kiln-tb-save')); await page.waitForTimeout(150); };
  const retype = async (page, ref, text) => { await open(page, ref); await page.keyboard.press(all); await page.keyboard.type(text); await done(page); };
  const useIt = async (page, ref) => { await open(page, ref); await press(page.locator('#kiln-toolbar .kiln-src-press')); await page.waitForTimeout(300); };
  const statusLine = (page) => page.evaluate(() => { const el = document.getElementById('kiln-status'); return el && !el.hidden ? el.textContent.trim() : ''; });
  const publish = async (page) => {
    await press(page.locator('#kiln-publish-quick'));
    await page.waitForTimeout(450);
    if (await page.locator('#kiln-pubsheet-go').count()) await press(page.locator('#kiln-pubsheet-go'));
    await page.waitForTimeout(900);
  };
  const H1 = `${HOME}#/h1`;

  await visit(AT, async ({ page, worker, shot }) => {
    const first = await page.evaluate(() => ({ marked: document.querySelectorAll('[data-kiln-source]').length, open: document.querySelectorAll('.kiln-field[data-kiln-source]').length }));
    check(scope, 'every marked text the app drew can be edited', first.marked === 29 && first.open === 29, JSON.stringify(first));
    await shot('open');

    // ── typing while the app draws again ───────────────────────────────────
    await open(page, H1);
    await page.keyboard.press(all);
    await page.keyboard.type('Bread at');
    await page.evaluate(() => window.__app.again());
    await page.waitForTimeout(100);
    await page.keyboard.type(' six');
    let now = await shows(page, H1);
    check(scope, 'the app draws the element again while it is typed in: the typing goes on', now.text === 'Bread at six' && now.typing && now.field, JSON.stringify(now));
    await page.evaluate(() => window.__app.anew());
    await page.waitForTimeout(150);
    await page.keyboard.type(' sharp');
    now = await shows(page, H1);
    check(scope, 'the app puts a new element in its place: the typing goes on there, where the cursor was', now.text === 'Bread at six sharp' && now.typing, JSON.stringify(now));
    await shot('typing');
    await done(page);
    await page.evaluate(() => { window.__app.again(); window.__app.anew(); });
    await page.waitForTimeout(150);
    now = await shows(page, H1);
    check(scope, 'the change is there after the app drew the page anew, and marked as not published', now.text === 'Bread at six sharp' && now.staged && !now.typing, JSON.stringify(now));

    // ── a button: spaces are typed, nothing is pressed; Esc puts it back ───
    await retype(page, `${HOME}#/button`, 'Order two loaves');
    now = await shows(page, `${HOME}#/button`);
    const counted = await page.locator('.count').innerText();
    check(scope, 'words with spaces typed on a button, and the button is not pressed by them', now.text === 'Order two loaves' && now.staged && counted === '2 ordered', `${JSON.stringify(now)} ${counted}`);
    await useIt(page, `${HOME}#/button`);
    check(scope, '"Press the button" presses it', (await page.locator('.count').innerText()) === '3 ordered', await page.locator('.count').innerText());
    await open(page, `${HOME}#/p`); await page.keyboard.type('zzz'); await page.keyboard.press('Escape'); await page.waitForTimeout(120);
    now = await shows(page, `${HOME}#/p`);
    check(scope, 'Esc puts the words back', now.text.startsWith('Baked before') && !/zzz/.test(now.text) && !now.staged, JSON.stringify(now));

    // ── one element for two texts with the same words ──────────────────────
    const hours = (i) => `${HOME}#/days/${i}/hours`;
    await retype(page, hours(0), 'From 5 until noon');
    await open(page, `${HOME}#/days/1/day`); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    now = await shows(page, hours(1));
    check(scope, 'the next tab uses the same element: it shows its own words, not the change to the other', now?.text === 'From 6 until noon' && !now.staged, JSON.stringify(now));
    await open(page, `${HOME}#/days/0/day`); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    now = await shows(page, hours(0));
    check(scope, 'and back: the change is there', now?.text === 'From 5 until noon' && now.staged, JSON.stringify(now));

    // ── an answer that is only there while it is open ──────────────────────
    const answer = `${ASKED}#/questions/0/a`;
    await useIt(page, `${ASKED}#/questions/0/q`);
    check(scope, 'a question is opened from its toolbar, and its answer can be edited', (await shows(page, answer))?.field === true);
    await open(page, answer); await page.keyboard.press(all); await page.keyboard.type('Only by bicycle.');
    await press(page.locator('.question button i').first());      // closed while it is typed in
    await page.waitForTimeout(250);
    const closed = await part(page, answer).count();
    await press(page.locator('.question button i').first());
    await page.waitForTimeout(250);
    now = await shows(page, answer);
    check(scope, 'the answer is closed while it is typed in: what was typed is kept, and is there when it opens', closed === 0 && now?.text === 'Only by bicycle.' && now.staged, `${closed} ${JSON.stringify(now)}`);
    await shot('answer');

    // ── another page of the app, with no load, and back ────────────────────
    await page.evaluate(() => { window.__same = true; });
    await useIt(page, `${NAV}#/a_2`);
    await part(page, `${ABOUT}#/h1`).waitFor({ timeout: 5000 });
    await retype(page, `${ABOUT}#/h1`, 'One oven, three bakers');
    check(scope, '"Follow the link" goes to the other page without a load, and its words can be edited', (await page.evaluate(() => window.__same === true)) && (await shows(page, `${ABOUT}#/h1`)).staged);
    await shot('about');
    await press(page.locator('#kiln-undo-wrap button:first-of-type')); await page.waitForTimeout(150);
    const undone = await shows(page, `${ABOUT}#/h1`);
    await press(page.locator('#kiln-undo-wrap button:last-of-type')); await page.waitForTimeout(150);
    const redone = await shows(page, `${ABOUT}#/h1`);
    check(scope, 'Undo and Redo work on it', undone.text === 'One oven, two bakers' && !undone.staged && redone.text === 'One oven, three bakers' && redone.staged, JSON.stringify([undone, redone]));
    await useIt(page, `${NAV}#/a`);
    now = await shows(page, H1);
    check(scope, 'back on the first page the change is still there', now.text === 'Bread at six sharp' && now.staged, JSON.stringify(now));

    // ── a load in between: offered back, for this page and the others ──────
    await page.reload({ waitUntil: 'load' });
    await page.locator('#kiln-modal').waitFor({ timeout: 15000 });
    await press(page.locator('#kiln-modal .kiln-btn-publish'));
    await page.waitForTimeout(400);
    now = await shows(page, H1);
    check(scope, 'after a reload the changes are offered back', now.text === 'Bread at six sharp' && now.staged, JSON.stringify(now));

    // ── publish: all five, file by file, only the words changed ────────────
    await publish(page);
    const files = worker.commits.map(c => c.file).sort();
    check(scope, 'Publish sends every change, also those of the page and the answer that are not on screen', files.join() === [ASKED, ABOUT, HOME].sort().join() && worker.commits.reduce((n, c) => n + c.edits.length, 0) === 5, `${files.join()} ${worker.commits.map(c => c.edits.length)}`);
    const was = Object.fromEntries(worker.commits.flatMap(c => c.edits.map(e => [e.key, e.was])));
    check(scope, 'each says what the words were before', was[H1] === 'Bread worth getting up for' && was[answer] === 'Only by bicycle, and only when it is dry.' && was[`${ABOUT}#/h1`] === 'One oven, two bakers', JSON.stringify(was).slice(0, 200));
    const lines = (t) => t.split('\n').length;
    check(scope, 'the files keep their lines and their keys', worker.commits.every(c => lines(c.was) === lines(c.is) && !c.skipped.length));
    check(scope, 'the line says that the site is rebuilding', /Saved\. The site is rebuilding/.test(await statusLine(page)), await statusLine(page));

    // ── not live yet: a reload shows the saved words, also elsewhere ───────
    await page.reload({ waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(700);
    now = await shows(page, H1);
    check(scope, 'reloaded before the site is built: the saved words, nothing waiting', now.text === 'Bread at six sharp' && !now.staged, JSON.stringify(now));
    await useIt(page, `${NAV}#/a_2`);
    now = await shows(page, `${ABOUT}#/h1`);
    check(scope, 'and on the other page', now?.text === 'One oven, three bakers' && !now.staged, JSON.stringify(now));

    // ── nobody builds the site ─────────────────────────────────────────────
    await page.evaluate(() => { window.__skew = 4 * 60 * 1000; });
    await page.waitForFunction(() => /press Publish/.test(document.getElementById('kiln-status')?.textContent || ''), null, { timeout: 20000 }).catch(() => {});
    check(scope, 'no word of a build after minutes: the line says what to press, not "rebuilding"', /ask the site’s owner to press Publish there/.test(await statusLine(page)), await statusLine(page));
    await shot('press');

    // ── then it is live ────────────────────────────────────────────────────
    worker.next = [['One oven, two bakers', 'One oven, two bakers']];   // a new build without the changes
    await page.waitForTimeout(11000);
    check(scope, 'a new build that does not hold the change is not taken for it', !/Published/.test(await statusLine(page)), await statusLine(page));
    worker.next = [['Bread worth getting up for', 'Bread at six sharp'], ['Order a loaf', 'Order two loaves'], ['Only by bicycle, and only when it is dry.', 'Only by bicycle.']];
    // Both days had the same words: the first of them is the changed one.
    const text = built.get([...built.keys()].find(n => /^index-.*\.js$/.test(n)));
    const at = text.indexOf('From 6 until noon');
    const around = text.slice(at - 12, at + 'From 6 until noon'.length);
    worker.next.push([around, around.replace('From 6', 'From 5')]);
    const about = [...built.keys()].find(n => /^About-/.test(n));
    built.set('About-NEWbuild.js', built.get(about).replace('One oven, two bakers', 'One oven, three bakers'));
    worker.next.push([about, 'About-NEWbuild.js']);
    await page.waitForFunction(() => /Published ✓/.test(document.getElementById('kiln-status')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
    check(scope, 'the site names a script that holds the changes: "Published"', /Published ✓/.test(await statusLine(page)), await statusLine(page));
    await shot('live');
    built.delete('About-NEWbuild.js');
  });

  const menu = async (page, id) => { await press(page.locator('#kiln-fab')); await page.waitForTimeout(350); await press(page.locator(`#${id}`)); await page.waitForTimeout(350); };
  const box = (page) => page.locator('#kiln-modal');
  const inBox = (page, text) => box(page).locator('button', { hasText: text }).first();
  const said = (page) => box(page).innerText().catch(() => '');

  // ── the app's pages, and its earlier versions ─────────────────────────────
  await visit(AT, async ({ page, worker, shot }) => {
    await menu(page, 'kiln-palette-btn');
    await page.waitForFunction(() => /about/.test(document.getElementById('kiln-modal')?.innerText || ''), null, { timeout: 8000 }).catch(() => {});
    const names = await box(page).locator('.kiln-pal-item').evaluateAll(els => els.map(el => el.innerText.replace(/\s+/g, ' ').trim()));
    const pages = names.filter(n => n.includes('/uicheck-react/'));
    check(scope, 'Search & jump lists the pages the app links to and its sitemap names, each once and by its name', pages.length === 3 && /about.*About/.test(pages.join('|')) && /opening-hours.*Opening hours/.test(pages.join('|')), JSON.stringify(names).slice(0, 300));
    await shot('jump');
    await press(box(page).locator('.kiln-pal-item', { hasText: '/uicheck-react/about' }).first());
    await part(page, `${ABOUT}#/h1`).waitFor({ timeout: 10000 }).catch(() => {});
    check(scope, 'and goes to one', new URL(page.url()).pathname === `${AT}about` && (await part(page, `${ABOUT}#/h1`).count()) === 1, page.url());
    await page.goBack({ waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(600);

    // the text toolbar keeps to one row, also on a phone and with the most buttons it can have
    await open(page, `${HOME}#/button`);
    const tops = await page.locator('#kiln-toolbar button').evaluateAll(els => els.filter(el => el.getClientRects().length).map(el => { const r = el.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
    check(scope, 'the text toolbar is one row', tops.length > 1 && Math.max(...tops) - Math.min(...tops) < 8, tops.join());
    await shot('toolbar');
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);

    // one text
    await open(page, H1);
    await press(page.locator('#kiln-toolbar .kiln-src-history'));
    await page.waitForTimeout(500);
    const rows = await box(page).locator('.kiln-inv-row').allInnerTexts();
    check(scope, 'the history of one text holds the versions in which it changed', rows.length === 2 && /Bread worth getting up for/.test(rows[0]) && /now/.test(rows[0]) && /Bread for early birds/.test(rows[1]), JSON.stringify(rows));
    await shot('text-history');
    await press(inBox(page, 'Go back to this')); await page.waitForTimeout(250);
    let now = await shows(page, H1);
    check(scope, '"Go back to this" puts the earlier words on the page as an edit', now.text === 'Bread for early birds' && now.staged && !worker.commits.length && !worker.reverts.length, JSON.stringify(now));
    await press(page.locator('#kiln-undo-wrap button:first-of-type')); await page.waitForTimeout(150);
    now = await shows(page, H1);
    check(scope, 'and Undo takes them off again', now.text === 'Bread worth getting up for' && !now.staged, JSON.stringify(now));
    await open(page, H1); await page.keyboard.press(all); await page.keyboard.press('Backspace'); await done(page);
    now = await shows(page, H1);
    check(scope, 'a text is not left empty, and the line says so', now.text === 'Bread worth getting up for' && !now.staged && /can’t be left empty/.test(await statusLine(page)), `${JSON.stringify(now)} ${await statusLine(page)}`);

    // a whole file
    await menu(page, 'kiln-history');
    const files = await box(page).locator('#kiln-sh-file option').allInnerTexts();
    check(scope, 'History offers each part of the app on this page', files.length === 5 && files.includes('Home') && files.includes('Parts'), files.join());
    await box(page).locator('#kiln-sh-file').selectOption(HOME); await page.waitForTimeout(400);
    await press(box(page).locator('button', { hasText: 'Preview' }).nth(1)); await page.waitForTimeout(400);
    const preview = await said(page);
    check(scope, 'a version is shown in words', /Bread for early birds/.test(preview) && /Country loaf/.test(preview) && !/\(no text\)|undefined|\[object/.test(preview), preview.slice(0, 200));
    await shot('preview');
    await press(box(page).locator('#kiln-pv-back')); await page.waitForTimeout(300);
    check(scope, 'going back asks first', /Go back to this version\?/.test(await said(page)), (await said(page)).slice(0, 120));
    await press(inBox(page, /^Go back to this$/)); await page.waitForTimeout(600);
    const back = JSON.parse(worker.files[HOME]);
    check(scope, 'the earlier words are in the file, and every key is still there', worker.reverts.length === 1 && back.h1 === 'Bread for early birds' && back.button === 'Order' && Object.keys(back).join() === Object.keys(JSON.parse(words[HOME])).join(), JSON.stringify(worker.reverts));
    check(scope, 'the line says what happens next', /Saved\. The site is rebuilding/.test(await statusLine(page)), await statusLine(page));
  });

  // ── a build that fails, and a change for later ────────────────────────────
  await visit(AT, async ({ page, worker, shot }) => {
    await retype(page, H1, 'Bread at nine');
    worker.status = { state: 'failure', total_count: 1, statuses: [{ state: 'failure', context: 'netlify' }] };
    await publish(page);
    await page.locator('#kiln-srcfail').waitFor({ timeout: 25000 }).catch(() => {});
    check(scope, 'a build that failed is said, with the change it was', /Build failed/.test(await page.locator('#kiln-srcfail').innerText().catch(() => '')), await statusLine(page));
    await shot('failed');
    await press(page.locator('#kiln-srcfail button', { hasText: 'Undo this change' })); await page.waitForTimeout(500);
    const now = await shows(page, H1);
    check(scope, '"Undo this change" puts the file back and keeps the words as an edit', worker.reverts.length === 1 && !worker.reverts[0].error && worker.files[HOME] === words[HOME] && now.text === 'Bread at nine' && now.staged, `${JSON.stringify(worker.reverts)} ${JSON.stringify(now)}`);
    worker.status = { total_count: 0 };
    await press(page.locator('#kiln-srcfail-x')).catch(() => {});

    await retype(page, `${HOME}#/button`, 'Order two');
    await menu(page, 'kiln-schedule');
    check(scope, '"Schedule for later" takes an app’s edits', /Publish these 2 edits later/.test(await said(page)), (await said(page)).slice(0, 160));
    await shot('schedule');
    await press(box(page).locator('#kiln-ss-go')); await page.waitForTimeout(500);
    const s = worker.schedules[0];
    check(scope, 'both are scheduled for their file', worker.schedules.length === 1 && s.source.adapter === 'react' && s.source.file === HOME && s.source.edits.map(e => `${e.pointer} ${e.value}`).sort().join('|') === '/button Order two|/h1 Bread at nine', JSON.stringify(s).slice(0, 400));
    check(scope, 'and it is said', /Scheduled for/.test(await said(page)), (await said(page)).slice(0, 200));
    await press(box(page).locator('.kiln-modal-x')); await page.waitForTimeout(200);
    const later = [await shows(page, H1), await shows(page, `${HOME}#/button`)];
    check(scope, 'the page shows what is on the site until then', later[0].text === 'Bread worth getting up for' && later[1].text === 'Order a loaf' && !later.some(x => x.staged), JSON.stringify(later));
  });

  // ── a dialog of the app's own ─────────────────────────────────────────────
  await visit(AT, async ({ page, worker, shot }) => {
    const there = () => page.locator('.dialog').count();
    await useIt(page, `${ASK}#/button`);
    check(scope, 'the app’s dialog opens from the toolbar, and its words can be edited', (await there()) === 1 && (await shows(page, `${ASK}#/h2`))?.field === true);
    await open(page, `${ASK}#/h2`);
    await page.keyboard.press(all); await page.keyboard.type('A cake by Friday');
    let now = await shows(page, `${ASK}#/h2`);
    check(scope, 'a text in it is typed in', now?.text === 'A cake by Friday' && now.typing, JSON.stringify(now));
    await shot('dialog');
    await done(page);
    now = await shows(page, `${ASK}#/h2`);
    check(scope, 'Done keeps the edit, and the dialog stays', (await there()) === 1 && now?.staged && now.text === 'A cake by Friday', `${await there()} ${JSON.stringify(now)}`);
    await open(page, `${ASK}#/p`); await page.keyboard.type('zzz'); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    now = await shows(page, `${ASK}#/p`);
    check(scope, 'Esc puts the words back and leaves the dialog open', (await there()) === 1 && now && !/zzz/.test(now.text) && !now.typing, `${await there()} ${JSON.stringify(now)}`);
    await menu(page, 'kiln-palette-btn');
    await page.keyboard.type('hist'); await page.waitForTimeout(200);
    const typed = await box(page).locator('input').first().inputValue().catch(() => null);
    check(scope, 'Kiln’s menu and Search & jump work over it, and the keyboard stays in them', typed === 'hist' && (await there()) === 1, `${typed} ${await there()}`);
    await shot('dialog-jump');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    check(scope, 'Esc closes Kiln’s first', (await box(page).count()) === 0 && (await there()) === 1, `${await box(page).count()} ${await there()}`);
    await open(page, `${ASK}#/p`);
    await press(page.locator('#kiln-toolbar .kiln-src-history')); await page.waitForTimeout(400);
    check(scope, 'a text in it has its history', /Tell us by Wednesday/.test(await said(page)) && (await there()) === 1, (await said(page)).slice(0, 120));
    await press(box(page).locator('.kiln-modal-x')); await page.waitForTimeout(200);
    await publish(page);
    check(scope, 'and the change is published from there', worker.commits.length === 1 && worker.commits[0].file === ASK && JSON.parse(worker.files[ASK]).h2 === 'A cake by Friday' && (await there()) === 1, `${worker.commits.length} ${await there()}`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    check(scope, 'with nothing of Kiln’s open, Esc is the app’s', (await there()) === 0, String(await there()));
    now = await shows(page, `${ASK}#/button`);
    await open(page, `${ASK}#/button`);
    check(scope, 'the page is as it was: its texts can be edited again', (await shows(page, `${ASK}#/button`))?.typing === true, JSON.stringify(now));
  });

  // ── pictures, their descriptions, and where links lead ────────────────────
  const png = (await readFile(new URL('built/pictures/oven.png', APP)));
  const img = (page, at) => page.locator(`img[data-kiln-attrs*="${at}"]`).first();
  const look = (page, at) => img(page, at).evaluate(el => ({ src: el.getAttribute('src').replace(/^blob:.*/, 'blob'), alt: el.alt, there: el.complete && el.naturalWidth > 0, staged: el.classList.contains('kiln-modified'), field: el.classList.contains('kiln-field') }));
  const bar = (page, act) => page.locator(`#kiln-toolbar [data-act="${act}"]`);
  const openPicture = async (page, at) => { await img(page, at).scrollIntoViewIfNeeded(); await press(img(page, at)); await bar(page, 'done').waitFor({ timeout: 5000 }); await page.waitForTimeout(150); };
  const replace = async (page, name) => { const [chosen] = await Promise.all([page.waitForEvent('filechooser'), press(bar(page, 'replace'))]); await chosen.setFiles({ name, mimeType: 'image/png', buffer: png }); await page.waitForFunction(() => /Picture added/.test(document.getElementById('kiln-status')?.textContent || ''), null, { timeout: 8000 }); };
  const fits = (page) => page.evaluate(() => [...document.querySelectorAll('#kiln-toolbar button, #kiln-toolbar input')].filter(b => b.getClientRects().length).map(b => { const r = b.getBoundingClientRect(); return { what: b.textContent.trim() || b.getAttribute('aria-label'), left: r.left, right: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom, high: r.height }; }));
  const allFit = (list) => list.length > 1 && list.every(b => b.left >= 0 && b.right >= 0 && b.top >= 0 && b.bottom >= 0 && (!phone || b.high >= 43.5));
  const HERO = '#src=/img/src', PHOTO = '/photos/0/photo/src', FIRST = `${HOME}#/photos/0/name`, SEE = `${HOME}#/a`;
  await visit(AT, async ({ page, worker, shot }) => {
    let now = await look(page, HERO);
    check(scope, 'a picture of the app can be changed', now.field && now.there && /loaf-/.test(now.src), JSON.stringify(now));
    // The photograph lies under a shade: a press on the shade is meant for it.
    const box = await img(page, HERO).boundingBox();
    if (!phone) { await page.mouse.move(box.x + box.width / 2, box.y + 40); await page.waitForTimeout(120); check(scope, 'a picture under a shade is outlined when the mouse is on it', await img(page, HERO).evaluate(el => el.hasAttribute('data-kiln-under'))); }
    const openHero = async () => { await img(page, HERO).scrollIntoViewIfNeeded(); await page.waitForTimeout(100); const b = await img(page, HERO).boundingBox(); if (phone) await page.touchscreen.tap(b.x + b.width / 2, b.y + 40); else await page.mouse.click(b.x + b.width / 2, b.y + 40); await bar(page, 'done').waitFor({ timeout: 5000 }); await page.waitForTimeout(150); };
    await openHero();
    check(scope, 'its toolbar has Replace, Crop, the description from the file, and Done', (await bar(page, 'replace').count()) === 1 && (await bar(page, 'crop').count()) === 1 && (await bar(page, 'alt').inputValue()) === 'A round loaf on a board' && (await bar(page, 'href').count()) === 0 && (await bar(page, 'press').count()) === 0);
    let place = await fits(page);
    check(scope, 'all of it is on the screen, and high enough for a finger', allFit(place), JSON.stringify(place));
    await shot('picture');
    await replace(page, 'New loaf.png');
    now = await look(page, HERO);
    check(scope, 'the chosen picture is there at once, marked as not published', now.src === 'blob' && now.there && now.staged, JSON.stringify(now));
    const publishable = () => page.evaluate(() => { const b = document.getElementById('kiln-publish-quick'); return !!b && !b.hidden && b.getClientRects().length > 0; });
    await press(bar(page, 'done')); await page.waitForTimeout(150);
    await press(page.locator('#kiln-undo-wrap button:first-of-type')); await page.waitForTimeout(200);
    now = await look(page, HERO);
    check(scope, 'Undo: the app’s own picture again, and nothing left to publish', /loaf-/.test(now.src) && !now.staged && !(await publishable()), JSON.stringify(now));
    await press(page.locator('#kiln-undo-wrap button:last-of-type')); await page.waitForTimeout(200);
    now = await look(page, HERO);
    check(scope, 'Redo: the new one', now.src === 'blob' && now.there && now.staged && await publishable(), JSON.stringify(now));
    await openHero();
    await bar(page, 'alt').fill('A dark loaf');
    await press(bar(page, 'done')); await page.waitForTimeout(150);
    await page.evaluate(() => { window.__app.again(); window.__app.anew(); }); await page.waitForTimeout(250);
    now = await look(page, HERO);
    check(scope, 'the app draws the page anew: the picture and its description are there', now.src === 'blob' && now.there && now.staged && now.alt === 'A dark loaf', JSON.stringify(now));

    // ── a picture in a link, in a list ─────────────────────────────────────
    await openPicture(page, PHOTO);
    check(scope, 'a picture in a link has the link’s address too; one description for the whole list is not offered', (await bar(page, 'href').inputValue()) === 'https://example.com/rye' && (await bar(page, 'alt').count()) === 0 && (await bar(page, 'press').innerText()) === 'Follow the link');
    place = await fits(page);
    check(scope, 'and all of that is on the screen', allFit(place), JSON.stringify(place));
    await shot('picture-link');
    await press(bar(page, 'crop'));
    await page.locator('#kiln-modal .kiln-btn-publish').waitFor({ timeout: 6000 });
    await shot('picture-crop');
    const square = page.locator('#kiln-modal button', { hasText: /Square/ }).first();
    if (await square.count()) await press(square);
    await press(page.locator('#kiln-modal .kiln-btn-publish')); await page.waitForTimeout(700);
    now = await look(page, PHOTO);
    check(scope, 'the picture is cropped', now.src === 'blob' && now.there && now.staged && /cropped/.test(await statusLine(page)), `${JSON.stringify(now)} ${await statusLine(page)}`);
    if (await bar(page, 'href').count()) { await bar(page, 'href').fill('javascript:alert(1)'); await press(bar(page, 'done')); await page.waitForTimeout(150); }
    check(scope, 'an address that is none is not kept, and it is said', /was not kept\. This needs to be a web address/.test(await statusLine(page)), await statusLine(page));
    const lead = (sel) => page.locator(sel).evaluate(el => ({ href: el.getAttribute('href'), staged: el.classList.contains('kiln-modified') }));
    const link = 'a[data-kiln-attrs*="/photos/0/to/href"]';
    await open(page, FIRST);
    await page.waitForFunction(() => document.querySelector('#kiln-toolbar [data-act="href"]')?.disabled === false);
    await bar(page, 'href').fill('example.org/dark-rye'); await done(page);
    now = await lead(link);
    check(scope, 'words in a link: the address beside them, made whole', now.href === 'https://example.org/dark-rye' && now.staged, JSON.stringify(now));
    await press(page.locator('#kiln-undo-wrap button:first-of-type')); await page.waitForTimeout(150);
    const undone = await lead(link);
    await press(page.locator('#kiln-undo-wrap button:last-of-type')); await page.waitForTimeout(150);
    now = await lead(link);
    check(scope, 'Undo and Redo work on an address', undone.href === 'https://example.com/rye' && !undone.staged && now.href === 'https://example.org/dark-rye' && now.staged, JSON.stringify([undone, now]));
    await open(page, SEE); await page.waitForTimeout(250);
    place = await fits(page);
    check(scope, 'the toolbar of a link’s words is on the screen', allFit(place), JSON.stringify(place));
    await shot('link');
    await bar(page, 'href').fill('/uicheck-react/#breads'); await bar(page, 'href').press('Enter'); await page.waitForTimeout(150);
    check(scope, 'Enter keeps it', (await lead('.over a')).href === '/uicheck-react/#breads');
    // ── a link with no words ───────────────────────────────────────────────
    await page.locator('.icon').scrollIntoViewIfNeeded(); await press(page.locator('.icon')); await page.waitForTimeout(300);
    check(scope, 'a link that is only an icon: its address is typed in the toolbar', (await bar(page, 'href').inputValue()) === 'https://instagram.com/littleoven');
    await shot('icon-link');
    await bar(page, 'href').fill('https://instagram.com/oven'); await done(page);
    now = await lead('.icon');
    check(scope, 'and is kept', now.href === 'https://instagram.com/oven' && now.staged, JSON.stringify(now));

    // ── a load in between, and the sheet ───────────────────────────────────
    await page.reload({ waitUntil: 'load' });
    await page.locator('#kiln-modal').waitFor({ timeout: 15000 });
    await press(page.locator('#kiln-modal .kiln-btn-publish')); await page.waitForTimeout(500);
    now = [await look(page, HERO), await look(page, PHOTO), await lead(link), await lead('.icon')];
    check(scope, 'after a reload all of it is offered back, the pictures too', now.every(x => x.staged) && now[0].src === 'blob' && now[0].there && now[0].alt === 'A dark loaf' && now[1].src === 'blob' && now[2].href === 'https://example.org/dark-rye', JSON.stringify(now));
    await press(page.locator('#kiln-publish-quick')); await page.waitForTimeout(500);
    const sheet = await page.locator('#kiln-modal').innerText();
    check(scope, 'the publish sheet names each: pictures, the description, where links go', /Picture · Home/.test(sheet) && /6 changes to publish/.test(sheet) && /New picture: new-loaf-/.test(sheet) && /Link goes to/i.test(sheet) && /https:\/\/example\.org\/dark-rye/.test(sheet) && /Picture description/i.test(sheet), sheet.slice(0, 700));
    check(scope, 'with the picture from before and the new one', (await page.locator('#kiln-modal img').evaluateAll(l => l.map(i => i.complete && i.naturalWidth > 0))).join() === 'true,true,true,true', JSON.stringify(await page.locator('#kiln-modal img').evaluateAll(l => l.map(i => i.src))));
    await shot('sheet');
    await press(page.locator('#kiln-pubsheet-go')); await page.waitForTimeout(1200);
    const edits = worker.commits.flatMap(c => c.edits), sent = Object.fromEntries(edits.map(e => [e.pointer, e]));
    const up = Object.keys(worker.uploads), src = sent['/img/src']?.value, crop = sent['/photos/0/photo/src']?.value;
    check(scope, 'the pictures go to the site’s files first, one in images and one beside the picture it was', up.length === 2 && up.includes(`public${src}`) && /^\/images\/new-loaf-\w+\.\w+$/.test(src) && up.includes(`public${crop}`) && /^\/pictures\/rye/.test(crop), `${up} ${src} ${crop}`);
    check(scope, 'the words file gets all six in their places, with what stood there', edits.length === 6 && worker.commits.length === 1 && !worker.commits[0].skipped.length && sent['/img/src'].was === '' && sent['/photos/0/to/href'].was === 'https://example.com/rye' && sent['/img/alt'].value === 'A dark loaf', JSON.stringify(edits).slice(0, 700));
    check(scope, 'the line says that the site is rebuilding', /Saved\. The site is rebuilding/.test(await statusLine(page)), await statusLine(page));
    // ── not live yet: a reload shows what was published, out of the files ──
    await page.reload({ waitUntil: 'load' }); await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(1200);
    now = [await look(page, HERO), await look(page, PHOTO), await lead(link), await lead('.icon')];
    check(scope, 'a reload before the site is built shows the new pictures and addresses, not as edits', now.every(x => !x.staged) && now[0].src === 'blob' && now[0].there && now[0].alt === 'A dark loaf' && now[1].there && now[1].src === 'blob' && now[2].href === 'https://example.org/dark-rye' && now[3].href === 'https://instagram.com/oven', JSON.stringify(now));
    check(scope, 'and goes on waiting', /Saved\. The site is rebuilding/.test(await statusLine(page)), await statusLine(page));
    await page.waitForTimeout(3000);
    check(scope, 'the old build is not taken for the new one', !/Published/.test(await statusLine(page)), await statusLine(page));
    worker.live = true;
    worker.next = [['"/pictures/rye.png"', `"${crop}"`], ['https://example.com/rye', 'https://example.org/dark-rye'], ['https://instagram.com/littleoven', 'https://instagram.com/oven'], ['A round loaf on a board', 'A dark loaf'], [/className:"cover",src:[\w$.]+/g, `className:"cover",src:"${src}"`], ['{href:"/uicheck-react/about"}', '{href:"/uicheck-react/#breads"}']];
    await page.waitForFunction(() => /Published ✓/.test(document.getElementById('kiln-status')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
    check(scope, '"Published" once the site has them', /Published ✓/.test(await statusLine(page)), await statusLine(page));
    await page.reload({ waitUntil: 'load' }); await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 }); await page.waitForTimeout(900);
    now = [await look(page, HERO), await look(page, PHOTO), await lead(link)];
    check(scope, 'loaded again: the app’s own, with nothing waiting', now[0].src === src && now[1].src === crop && now.every(x => !x.staged) && (await page.evaluate(() => localStorage.getItem('kiln_building:acme/oven'))) === null, JSON.stringify(now));
  });

  // ── somebody else was faster; the Discard; a schedule ─────────────────────
  await visit(AT, async ({ page, worker, shot }) => {
    await open(page, SEE); await page.waitForFunction(() => document.querySelector('#kiln-toolbar [data-act="href"]')?.disabled === false);
    await bar(page, 'href').fill('/uicheck-react/menu'); await done(page);
    worker.files[HOME] = worker.files[HOME].replace('"linkTo": { "href": "/uicheck-react/about" }', '"linkTo": { "href": "https://example.net/theirs" }');
    await publish(page);
    const asked = await page.locator('#kiln-modal').innerText().catch(() => '');
    check(scope, 'an address somebody else changed is asked about, with both', /Someone else changed this/.test(asked) && /example\.net\/theirs/.test(asked) && /uicheck-react\/menu/.test(asked) && /Link was changed|Link · Home/.test(asked), asked.slice(0, 300));
    await shot('theirs');
    await press(page.locator('#kiln-modal button', { hasText: 'Keep theirs' })); await page.waitForTimeout(300);
    check(scope, '"Keep theirs" shows theirs', (await page.locator('.over a').getAttribute('href')) === 'https://example.net/theirs');
    await openPicture(page, PHOTO); await bar(page, 'href').fill('https://example.org/x'); await press(bar(page, 'done')); await page.waitForTimeout(200);
    await menu(page, 'kiln-schedule');
    await press(page.locator('#kiln-modal #kiln-ss-go')); await page.waitForTimeout(500);
    check(scope, 'an address is scheduled like words', worker.schedules.length === 1 && worker.schedules[0].source.edits[0].pointer === '/photos/0/to/href' && worker.schedules[0].source.edits[0].value === 'https://example.org/x', JSON.stringify(worker.schedules).slice(0, 300));
  });

  // ── who is offered none of this ───────────────────────────────────────────
  for (const [who, opts] of [['a service that does not know pictures', { health: { sourceAddresses: false } }], ['an editor kept to parts of pages', { may: { keys: ['hero.'] } }], ['an editor who only suggests', { may: { mode: 'suggest' } }]]) await visit(AT, async ({ page, worker }) => {
    const seen = await page.evaluate(() => ({ pics: document.querySelectorAll('img.kiln-field').length, links: document.querySelectorAll('a.kiln-app-link').length }));
    await img(page, PHOTO).scrollIntoViewIfNeeded(); await img(page, '/photos/1/photo/src').evaluate(el => el.addEventListener('click', e => e.preventDefault()));
    await press(img(page, '/photos/1/photo/src')); await page.waitForTimeout(250);
    const said = await statusLine(page);
    check(scope, `${who}: no picture and no link is offered`, seen.pics === 0 && seen.links === 0 && (await page.locator('#kiln-toolbar').count()) === 0 && worker.reads === 0 && (opts.health || /can’t be made to this picture yet|Your access covers only some parts of pages, and this is kept/.test(said)), `${JSON.stringify(seen)} ${said}`);
  }, opts);

  // ── a page drawn on a server, taken over late ────────────────────────────
  // ── words with a colored word, a number or a picture beside them ─────────
  for (const start of [AT, `${AT}served`]) await visit(start, async ({ page, worker, shot }) => {
    const at = (i) => `${PARTS}#/${i}`;
    const said = (q) => page.locator(`.parts ${q}`).evaluate(el => ({ text: el.textContent, tags: [...el.children].filter(c => c.localName !== 'kiln-text').map(c => c.localName).join() }));
    await part(page, at('h2/0')).waitFor({ timeout: 15000 });
    let now = await said('h2');
    check(scope, 'words around a colored word: the line reads as before, and each part can be edited', now.text === 'Bread for slow mornings' && now.tags === 'em' && (await shows(page, at('h2/0'))).field && (await shows(page, at('em'))).field && (await shows(page, at('h2/1'))).field, JSON.stringify(now));
    await retype(page, at('h2/0'), 'Loaves for');
    now = await said('h2');
    check(scope, 'the part before it is typed: the space towards the colored word stays', now.text === 'Loaves for slow mornings' && now.tags === 'em' && (await shows(page, at('h2/0'))).staged, JSON.stringify(now));
    await retype(page, at('em'), 'quiet');
    await open(page, at('h2/1')); await page.keyboard.press(all); await page.keyboard.press('Backspace'); await page.keyboard.type('Sundays'); await page.evaluate(() => window.__app.again()); await page.waitForTimeout(80); await page.keyboard.type(' at home');
    await done(page);
    now = await said('h2');
    check(scope, 'all of it deleted and typed anew, while the app draws again', now.text === 'Loaves for quiet Sundays at home' && now.tags === 'em', JSON.stringify(now));
    await shot('parts');
    // The app puts a part before the words, changes the number between them, and takes the part away again.
    await retype(page, at('p/1'), 'days every week');
    await useIt(page, at('key/0'));
    now = await said('.week');
    check(scope, 'the app puts a word in front and changes the number: both stand where they belong, beside the change', now.text === 'Now: Open 7 days every week' && now.tags === 'b' && (await shows(page, at('b'))).field, JSON.stringify(now));
    await useIt(page, at('key/0'));
    now = await said('.week');
    check(scope, 'and takes it away again', now.text === ' Open 6 days every week' && now.tags === '', JSON.stringify(now));
    await page.evaluate(() => window.__app.anew()); await page.waitForTimeout(200);
    now = [await said('h2'), await said('.week'), await said('.key')];
    check(scope, 'the changes are there after the app drew the page anew', now.map(n => n.text).join('|') === 'Loaves for quiet Sundays at home| Open 6 days every week| Show the holidays' && now[2].tags === 'svg', JSON.stringify(now));
    await open(page, at('h2/0')); await page.keyboard.press(all); await page.keyboard.press('Backspace'); await done(page);
    now = await said('h2');
    check(scope, 'a part cannot be left empty', now.text === 'Loaves for quiet Sundays at home' && /was not kept/.test(await statusLine(page)), `${JSON.stringify(now)} ${await statusLine(page)}`);
    await publish(page);
    const is = JSON.parse(worker.files[PARTS]);
    check(scope, 'Publish writes each part in its place', worker.commits.length === 1 && worker.commits[0].edits.length === 4 && !worker.commits[0].skipped.length && JSON.stringify(is) === JSON.stringify({ h2: ['Loaves for ', ' Sundays at home'], em: 'quiet', p: [' Open ', ' days every week'], b: 'Now:', key: [' Show the holidays'], foldTrigger: 'How long does a loaf keep?', foldContent: 'Three days, in a cloth.' }), JSON.stringify(is));
  });

  // ── a question and its answer, whose parts show the words somewhere inside themselves ──
  for (const start of [AT, `${AT}served`]) await visit(start, async ({ page, worker, shot }) => {
    const Q = `${PARTS}#/foldTrigger`, A = `${PARTS}#/foldContent`;
    const arrow = page.locator('.fold-key svg'), inFold = () => page.locator('.fold').evaluate(el => ({ text: el.textContent, marks: el.querySelectorAll('[data-kiln-source], .kiln-field, .kiln-source-field').length, seen: !el.hidden }));
    await part(page, Q).waitFor({ timeout: 15000 });
    check(scope, 'an answer that is shut has nothing to edit yet', (await part(page, A).count()) === 0 && !(await inFold()).seen);
    await open(page, Q); await page.keyboard.press(all); await page.keyboard.type('Does it keep for a week or for less than that?');
    let now = [await shows(page, Q), await inFold()];
    check(scope, 'a question’s words are typed, spaces too, and it stays shut', now[0]?.typing && now[0].text === 'Does it keep for a week or for less than that?' && !now[1].seen && await arrow.isVisible(), JSON.stringify(now));
    await press(arrow); await page.waitForTimeout(200);
    now = [await shows(page, Q), await inFold()];
    check(scope, 'its arrow keeps the words and opens the answer', now[0]?.staged && !now[0].typing && now[1].seen && now[1].text === 'Three days, in a cloth.', JSON.stringify(now));
    await retype(page, A, 'Four days, in a cloth.');
    await shot('question');
    await press(arrow); await page.waitForTimeout(150); await press(arrow); await page.waitForTimeout(200);
    now = [await shows(page, A), await inFold()];
    check(scope, 'the answer’s words are there when it is opened again', now[0]?.staged && now[0].text === 'Four days, in a cloth.' && now[1].marks === 1, JSON.stringify(now));
    await useIt(page, `${PARTS}#/key/0`);
    now = await inFold();
    check(scope, 'words of the app’s own in the same place are not taken for the answer', now.text === '1970' && now.marks === 0, JSON.stringify(now));
    await useIt(page, `${PARTS}#/key/0`);
    now = [await shows(page, A), await inFold()];
    check(scope, 'and the answer comes back with its edit', now[0]?.staged && now[0].text === 'Four days, in a cloth.', JSON.stringify(now));
    if (size.width >= 1000) {
      await press(page.locator('#kiln-publish-quick')); await press(page.locator('#kiln-pubsheet-phone'));
      await page.locator('.kiln-ps-phone--there iframe').waitFor({ timeout: 8000 }).catch(() => {});
      const seen = await page.locator('.kiln-ps-phone iframe').evaluate(f => f.contentDocument.body.innerText).catch(String);
      check(scope, '“See it on a phone” shows the app as it is drawn, with the edits', /Four days, in a cloth\./.test(seen) && /Does it keep for a week/.test(seen) && /slow/.test(seen), seen.slice(0, 300));
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    }
    await publish(page);
    const is = JSON.parse(worker.files[PARTS]);
    check(scope, 'Publish writes the question and the answer', is.foldTrigger === 'Does it keep for a week or for less than that?' && is.foldContent === 'Four days, in a cloth.' && worker.commits[0].edits.length === 2 && !worker.commits[0].skipped.length, JSON.stringify(worker.commits));
  });

  await visit(`${AT}served`, async ({ page, worker, shot }) => {
    check(scope, 'React takes the page over and finds nothing changed in it', (await page.evaluate(() => Array.isArray(window.__mismatch) && window.__mismatch.length === 0)), JSON.stringify(await page.evaluate(() => window.__mismatch)));
    await retype(page, H1, 'Bread at seven');
    await page.evaluate(() => window.__app.anew());
    await page.waitForTimeout(150);
    const now = await shows(page, H1);
    check(scope, 'and its words can be edited like any other', now.text === 'Bread at seven' && now.staged, JSON.stringify(now));
    await publish(page);
    worker.next = [['Bread worth getting up for', 'Bread at seven']];
    await page.waitForFunction(() => /Published ✓/.test(document.getElementById('kiln-status')?.textContent || ''), null, { timeout: 30000 }).catch(() => {});
    check(scope, 'live is read from the page itself, which holds the words', /Published ✓/.test(await statusLine(page)), await statusLine(page));
    // ── published, and the tab closed before it was live: the next visit finds it there ──
    await page.waitForTimeout(4500);
    await retype(page, H1, 'Bread at eight');
    await publish(page);
    worker.next = [['Bread worth getting up for', 'Bread at eight']];
    await page.reload({ waitUntil: 'load' });
    await page.locator('#kiln-fab').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(1500);
    const after = await page.evaluate(() => localStorage.getItem('kiln_building:acme/oven'));
    check(scope, 'opened again once the change is on the site: nothing is waited for', after === null && !/Saved/.test(await statusLine(page)) && (await shows(page, H1)).text === 'Bread at eight', `${after} ${await statusLine(page)}`);
    // what an app cannot take is said when it is asked for
    await press(page.locator('#kiln-fab')); await page.waitForTimeout(350);
    await press(page.locator('#kiln-findreplace')); await page.waitForTimeout(250);
    check(scope, 'Find & replace says that it does not reach an app’s words', /can’t look through an app’s words yet/.test(await statusLine(page)), await statusLine(page));
    await press(page.locator('#kiln-fab')); await page.waitForTimeout(350);
    check(scope, 'the menu offers nothing that writes marks or sections into the app', (await page.locator('#kiln-makeblock, #kiln-addsection').count()) === 0);
    await shot('menu');
  });
}

const browser = await engine.launch();
// Whatever a pass does about it itself: no browser of any pass gets outside the local server, and what one asked for
// there is counted at the end of the pass. Names that lead nowhere (.invalid, .example) are the passes' own stand-ins,
// and the hosts named here are answered by a pass or are what it puts on the page to look at.
const outside = [];
const ANSWERED_HERE = /(^|\.)(invalid|example|example\.(com|org|net)|api\.github\.com|raw\.githubusercontent\.com|youtube\.com|youtube-nocookie\.com|vimeo\.com|google\.com|calendly\.com|instagram\.com)$/;
const openContext = browser.newContext.bind(browser);
browser.newContext = async (options, ...more) => {
  const context = await openContext({ locale: 'en-US', ...options }, ...more);   // Firefox writes dates as this computer does otherwise
  const local = (u) => u.startsWith(ORIGIN) || /^(data|blob|about):/.test(u);
  await context.route('**/*', (route) => (local(route.request().url()) ? route.continue() : route.abort()));   // a pass's own rule is asked first
  const guide = (request) => request.isNavigationRequest() && request.url().startsWith('https://kilncms.com/');   // Help, pressed: the guide in a tab of its own
  context.on('request', (request) => { if (!local(request.url()) && !guide(request)) outside.push(sitesOwnStylesheet(request).then(own => (own ? null : request.url()), () => request.url())); });
  return context;
};
const guarded = async (label, fn) => {
  if (ONLY && !label.includes(ONLY)) return;
  // What stopped it, and on what: Playwright names the element it was waiting for on a later line.
  try { await fn(); } catch (err) {
    const said = String(err.message || err).split('\n');
    const waiting = said.find(l => /waiting for (locator|getBy|selector)/.test(l));
    check(label, 'ran to the end', false, `${said[0].slice(0, 700)}${waiting ? `; ${waiting.trim().slice(0, 200)}` : ''}`);
  }
  const asked = (await Promise.all(outside.splice(0))).filter(u => { try { return u && !ANSWERED_HERE.test(new URL(u).hostname); } catch { return false; } });
  check(label, 'nothing on the internet was asked for', !asked.length, [...new Set(asked)].slice(0, 3).join(', '));
};
try {
  for (const size of SIZES) {
    for (const firstVisit of [false, true]) {
      await guarded(`${size.width}x${size.height} ${firstVisit ? 'first visit ' : 'returning   '}`, () => run(browser, size, firstVisit));
    }
  }
  // what a person tries after a first edit: Undo in a list, and the rest of the safety net
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} safety net  `, () => runSafetyNet(browser, size));
  // Undo, Redo, Esc, Drop and History show the heading as it looked, and nothing of an animation is published
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} undo shows  `, () => runUndoShows(browser, size));
  // the rest of what a first-time client met: the publish sheet, taps that did nothing, the menu, pictures, questions
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} first edits `, () => runFirstEdits(browser, size));
  // the demo's own way to get Kiln stays in sight once the card that offered it has gone
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} get Kiln    `, () => runGetKiln(browser, size));
  // lists and block styles only where they fit, the cursor kept after a list, a link typed without https://
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} lists and links`, () => runListsAndLinks(browser, size));
  // lists made, left, taken back and undone in rich parts of several shapes, the cursor where it was
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} writing`, () => runWriting(browser, size));
  // what other programs put on the clipboard, pasted into a rich part
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} pasting`, () => runPasting(browser, size));
  // no mouse: Tab, Enter, Esc and the arrow keys reach and edit every part, the toolbar, the dialogs and the menu
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} keyboard`, () => runKeyboard(browser, size));
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} signed in   `, () => runSignedIn(browser, size));
  // edits waiting on other pages, published together as one change
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} waiting on other pages`, () => runWaiting(browser, size));
  // "Several pages together" chosen in Settings: no "Leave site?", the button counts every page, the edits come back, one change
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} several pages together`, () => runWaiting(browser, size, 'together'));
  // an invited editor granted "Make things editable" on top of the defaults
  await guarded(`${SIZES[0].width}x${SIZES[0].height} granted     `, () => runSignedIn(browser, SIZES[0], { features: ['pagesettings', 'history', 'draft', 'makeeditable'] }));
  // "Make this whole page editable": offered with the grant, asked about, one write of only marks, and where it is not offered
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} cropping  `, () => runCropping(browser, size));
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} site notice  `, () => runSiteNotice(browser, size));
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} videos and maps  `, () => runVideosMaps(browser, size));
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} whole page  `, () => runWholePage(browser, size));
  // what only shows on a real site: a bar pinned to the top, blocks its own scripts change, History's way back, the editor's own questions
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} real sites  `, () => runRealSites(browser, size));
  // a page a generator built: a field someone else changed, the site's real pages, and what a suggest-only or comment-only editor is offered
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} generated   `, () => runGenerated(browser, size));
  // an app React draws: typing while it draws, parts that come and go, pages with no load, and when a change is on the site
  for (const size of SIZES.slice(0, 3).filter(z => !process.env.UI_CHECK_WIDTH || z.width === Number(process.env.UI_CHECK_WIDTH))) await guarded(`${size.width}x${size.height} react       `, () => runReact(browser, size));   // UI_CHECK_WIDTH=390: one of them, so that three can run side by side
  // formatted text from a content file: the toolbar, a bold word, a new item, a table that takes no typing, the file's own Markdown
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} formatted   `, () => runFormatted(browser, size));
  // pictures and link addresses from a content file: replaced, described, checked against the site's schema, the pictures committed first
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} media       `, () => runMedia(browser, size));
  // entries of a collection: move, add from the schema, remove, a draft scheduled, the new order published, History and Page settings
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} entries     `, () => runEntries(browser, size));
  // the worker ends an invited editor's sign-in
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} sign-in ended`, () => runSignInEnded(browser, size));
  // …and they find out anywhere else in the editor
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} ended elsewhere`, () => runSignInEverywhere(browser, size));
  // the site owner with an owner session: no GitHub token in the browser, everything through the worker, and the old way moved over
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} owner       `, () => runOwner(browser, size));
  // forms: Add a section offers Form only when the service says forms are on; the panel, the page's plain form, Publish, a refusal, a phone
  for (const size of SIZES.slice(0, 3)) await guarded(`${size.width}x${size.height} forms       `, () => runForms(browser, size));
  // a new page's text, a list under a small label, and the pictures in "Add a section", on a site whose pages start with a label in capitals
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} made from own pages`, () => runFromOwnPages(browser, size));
  // what a visitor gets after Publish: an event's day, a picture's sizes, a file taken back by Undo, a card let go in a gap
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} what is published`, () => runPublished(browser, size));
  // the page as a phone shows it, looked at before publishing
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} on a phone`, () => runPhoneLook(browser, size));
  // a page deleted with its address leading on, the check of the whole site, and the whole site back to an earlier day
  for (const size of [SIZES[0], SIZES[1]]) await guarded(`${size.width}x${size.height} the whole site`, () => runWholeSite(browser, size));
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) await guarded(`${size.width}x${size.height} page settings`, () => runLook(browser, size));
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) await guarded(`${size.width}x${size.height} site icon`, () => runIcon(browser, size));
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) await guarded(`${size.width}x${size.height} an address`, () => runAddress(browser, size));
  // the form a copied site still shows, made to work where it stands
  for (const size of [SIZES[0], SIZES[2]]) await guarded(`${size.width}x${size.height} old form`, () => runOldForm(browser, size));
  // the publish sheet's warnings, each put right where it is said
  for (const size of [SIZES[0], SIZES[2]]) await guarded(`${size.width}x${size.height} warnings`, () => runWarnings(browser, size));
} finally { await browser.close(); }

console.log(lines.join('\n'));
const total = lines.length;
console.log(`\nui-check: ${total - failed}/${total} checks passed at ${SIZES.map(s => `${s.width}x${s.height}`).join(', ')}${failed ? ` — ${failed} FAILED` : ''}`);
if (!total) console.log('Nothing was looked at: --only names no pass.');
process.exit(failed || !total ? 1 : 0);
