// One word changed in a rich part takes nothing else out of it: tables, films, drawings, boxes and the names links lead to
// are the file's, and stay (src/editor/own-parts.js). Until 0.22.5 the cleaning took them out and nothing said so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { page, all } from './tiny-dom.js';
import { standIn, cleaningTakes, isBox } from '../src/editor/own-parts.js';
import { tidyTyped } from '../src/editor/list-button.js';
import { SANITIZE } from '../src/editor/sanitize.js';

const TAGS = new Set(SANITIZE.ALLOWED_TAGS), ATTRS = new Set(SANITIZE.ALLOWED_ATTR);
/** What DOMPurify does with SANITIZE, for markup as plain as this: a tag it does not know goes and its words stay, a script or frame goes whole. */
function purify(root) {
  for (const el of [...root.children]) {
    purify(el);
    if (!TAGS.has(el.localName)) { if (!/^(script|style|iframe|svg|video)$/.test(el.localName)) for (const c of [...el.childNodes]) root.insertBefore(c, el); el.remove(); continue; }
    for (const a of el.attributes) if (!ATTRS.has(a.name) && !/^(data|aria)-/.test(a.name)) el.removeAttribute(a.name);
  }
  return root;
}
/** As main.js does it: held as the part can hold it, then cleaned. */
function kept(now, file) {
  const el = page(`<div>${now}</div>`);
  const first = standIn(el, file, isBox), held = tidyTyped(el, {});
  const html = (first ? first(held) : held).innerHTML;
  const box = page(`<div>${html}</div>`), back = standIn(box, file);
  purify(box);
  return (back ? back(box) : box).innerHTML;
}

const FILE = '<h2 id="hours" itemprop="name">Hours</h2><p>We open early.</p>'
  + '<table class="t"><tbody><tr><th scope="row">Mon</th><td>9 to 5</td></tr></tbody></table>'
  + '<iframe src="https://www.youtube.com/embed/x" allowfullscreen=""></iframe>'
  + '<div class="btns"><a href="/book" onclick="track()">Book</a></div>'
  + '<div class="box"><p>Boxed words.</p><svg viewBox="0 0 1 1"><path d="M0 0"></path></svg></div>'
  + '<p>The end<svg class="i"><use href="#a"></use></svg></p>';

test('a word changed beside them leaves every element of the file as it is', () => {
  assert.equal(kept(FILE, FILE), FILE, 'opened and closed again: the very same');
  assert.equal(kept(FILE.replace('early.', 'early. More.'), FILE), FILE.replace('early.', 'early. More.'));
});

test('a word changed inside one is kept, in the element the file has', () => {
  for (const [a, b] of [['9 to 5', '9 to 6'], ['Boxed words.', 'Boxed <b>new</b> words.'], ['>Book<', '>Book a table<'], ['>Hours<', '>Opening hours<']]) assert.equal(kept(FILE.replace(a, b), FILE), FILE.replace(a, b), b);
});

test('what was taken out on purpose stays out, and nothing that is not the file\'s comes in', () => {
  const less = FILE.replace(/<iframe.*<\/iframe>/, '');
  assert.equal(kept(less, FILE), less);
  // Pasted, or kept in a browser by somebody else: cleaned as ever.
  const evil = '<iframe src="https://evil.example"></iframe><script>x()</script><table class="other"><tbody><tr><td>cell</td></tr></tbody></table><p onclick="x()">Hi</p>';
  assert.equal(kept(FILE + evil, FILE), `${FILE}cell<p>Hi</p>`);
  // The file's own frame counts as often as the file has it.
  const frame = FILE.match(/<iframe.*<\/iframe>/)[0];
  assert.equal(kept(FILE + frame, FILE), FILE);
  assert.equal(kept('<p>Hi <span data-kiln-source="own1-0">x</span></p>', FILE), '<p>Hi <span data-kiln-source="own1-0">x</span></p>', 'a stand-in nobody put there is only a span');
});

test('a heading given another look keeps the name links lead to; a made-up name does not come in', () => {
  assert.equal(kept('<h2 id="hours" itemprop="name" style="color: red">Hours</h2>', FILE), '<h2 style="color: red" id="hours">Hours</h2>');
  assert.equal(kept('<h2 id="other">Hours</h2>', FILE), '<h2>Hours</h2>');
});

test('a line somebody typed is still a paragraph, and a part of plain paragraphs goes the way it went', () => {
  assert.equal(kept('<p>One</p><div>Two</div>', '<p>One</p>'), '<p>One</p><p>Two</p>');
  assert.equal(standIn(page('<div><p>One</p></div>'), '<p>One</p>'), null);
  assert.equal(standIn(page('<div><p>One</p></div>'), null), null);
  assert.ok(!cleaningTakes(page('<p class="a" data-x="1" aria-label="b">x</p>')) && cleaningTakes(page('<p id="a">x</p>')) && cleaningTakes(page('<table></table>')));
  assert.equal(all(page('<div><div>x</div></div>')).length, 1);
});

test('the editor uses it wherever a rich part is cleaned', () => {
  const main = readFileSync(new URL('../src/editor/main.js', import.meta.url), 'utf8');
  assert.equal((main.match(/DOMPurify\.sanitize\([^\n]*\bSANITIZE\b/g) || []).filter(l => !/_SANITIZE/.test(l)).length, 5, 'two pastes, and three in cleaned()');
  assert.ok(main.includes('standIn(box, inFile(el), isBox)') && main.includes('el.isConnected ? inFile(el) : null;\n  if (filed !== null) standIn(box, filed, undefined, undefined, true);'));
});

test('a film inside a paragraph keeps its paragraph, and the words after it', () => {
  for (const file of ['<p>Open early.</p><p><iframe src="https://www.youtube.com/embed/x"></iframe></p>', '<p>See <video src="/a.mp4"></video> here.</p>']) assert.equal(kept(file, file), file);
});

test('kept words: a drawing counts as the site’s only when it is the file’s to the letter', () => {
  const file = '<p>A <svg viewBox="0 0 1 1"><path d="M0 0"></path></svg></p>', other = file.replace('<path d="M0 0"></path>', '<image href="x" onerror="go()"></image>');
  const look = (now) => { const box = page(`<div>${now}</div>`); standIn(box, file, undefined, undefined, true); return all(box).filter(e => e.localName === 'svg').length; };
  assert.equal(look(file), 0, 'the site’s own is set aside');
  assert.equal(look(other), 1, 'another one is left for the check');
  // It is left whole, also what it shares with the file's: a stand-in inside a drawing is taken out by the cleaning.
  const two = '<p><svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="none"></path><path d="M1 1"></path></svg></p>', now = two.replace('M1 1', 'M2 2');
  const box = page(`<div>${now}</div>`); standIn(box, two, undefined, undefined, true);
  assert.equal(box.innerHTML, now);
});
