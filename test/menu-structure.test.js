// "Site menu" on menus that are more than a row of links: a list that opens under one, a button beside the list.
// Whatever is removed, moved or added in the dialog, the lists stay lists and every link is there once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFragment } from 'parse5';
import { menuLinks, rewriteMenu, placeForNew, placeInRows } from '../src/editor/menu-links.js';

const DROP = '<ul><li><a href="/">Home</a></li><li><a href="/services">Services</a><ul><li><a href="/wash">Wash</a></li><li><a href="/cut">Cut</a></li></ul></li><li><a href="/about">About</a></li><li><a href="/contact">Contact</a></li></ul>';
const MENUS = {
  drop: DROP,
  dropLast: '<ul>\n  <li><a href="/">Home</a></li>\n  <li class="sub"><a href="/work">Work</a>\n    <ul class="under">\n      <li><a href="/a">A</a></li>\n      <li><a href="/b">B</a></li>\n    </ul>\n  </li>\n</ul>',
  button: '<ul><li><a href="/">Home</a></li><li><a href="/about">About</a></li><li><a href="/shop">Shop</a></li></ul><a class="btn" href="/book">Book now</a>',
  both: '<ul><li><a href="/">Home</a></li><li><a href="/s">Services</a><ul><li><a href="/w">Wash</a></li></ul></li></ul>\n<a class="nav-cta" href="/book">Book now</a>',
  plain: '\n  <a href="/">Home</a>\n  <a href="/about">About</a>\n  <a href="/shop">Shop</a>\n',
  list: '<ul>\n  <li class="i"><a href="/">Home</a></li>\n  <li class="i"><a href="/about">About</a></li>\n  <li class="i"><a href="/shop">Shop</a></li>\n</ul>',
  mega: '<ul><li><a href="/">Home</a></li><li><button>More</button><div class="mega"><a href="/x">X</a><a href="/y">Y</a></div></li><li><a href="/c">C</a></li></ul>',
  deep: '<ul><li><a href="/1">1</a><ul><li><a href="/2">2</a><ul><li><a href="/3">3</a></li></ul></li><li><a href="/4">4</a></li></ul></li><li><a href="/5">5</a></li></ul>',
};
const rowsOf = (menu) => menuLinks(menu).map((l, i) => ({ label: l.label, href: l.href, from: i }));
const labels = (html) => menuLinks(html).map(l => l.label);

/** Tags that open and close as written, list items only in lists, lists only holding list items. */
function sound(html) {
  const open = [];
  for (const [, end, tag] of html.matchAll(/<(\/?)([a-z]+)[^>]*>/g)) { if (!end) open.push(tag); else if (open.pop() !== tag) return `a </${tag}> that closes nothing`; }
  if (open.length) return `<${open.pop()}> left open`;
  const look = (n, up) => {
    for (const c of n.childNodes || []) {
      if (c.tagName === 'li' && !/^[uo]l$/.test(up?.tagName || '')) return 'a list item outside a list';
      if (/^[uo]l$/.test(n.tagName || '') && c.tagName && c.tagName !== 'li') return `<${c.tagName}> loose in a list`;
      const bad = look(c, c); if (bad) return bad;
    }
    return '';
  };
  return look(parseFragment(html), null);
}

test('removing a link leaves the lists as they are', () => {
  const out = (menu, ...gone) => rewriteMenu(menu, menuLinks(menu), rowsOf(menu).filter(r => !gone.includes(r.label)));
  assert.equal(out(DROP, 'Wash'), DROP.replace('<li><a href="/wash">Wash</a></li>', ''));
  assert.equal(out(DROP, 'Home'), DROP.replace('<li><a href="/">Home</a></li>', ''));
  assert.equal(out(DROP, 'About'), DROP.replace('<li><a href="/about">About</a></li>', ''));
  assert.equal(out(MENUS.button, 'Shop'), MENUS.button.replace('<li><a href="/shop">Shop</a></li>', ''));
  assert.equal(out(DROP, 'Services', 'Wash', 'Cut'), '<ul><li><a href="/">Home</a></li><li><a href="/about">About</a></li><li><a href="/contact">Contact</a></li></ul>');
  // The links that opened under one that is gone take its place.
  assert.equal(out(DROP, 'Services'), '<ul><li><a href="/">Home</a></li><li><a href="/wash">Wash</a></li><li><a href="/cut">Cut</a></li><li><a href="/about">About</a></li><li><a href="/contact">Contact</a></li></ul>');
});

test('a moved link takes along what opens under it, and passes a list whole', () => {
  const move = (menu, names) => rewriteMenu(menu, menuLinks(menu), names.map(n => rowsOf(menu).find(r => r.label === n)));
  assert.equal(move(DROP, ['About', 'Home', 'Services', 'Wash', 'Cut', 'Contact']),
    '<ul><li><a href="/about">About</a></li><li><a href="/">Home</a></li><li><a href="/services">Services</a><ul><li><a href="/wash">Wash</a></li><li><a href="/cut">Cut</a></li></ul></li><li><a href="/contact">Contact</a></li></ul>');
  assert.deepEqual(labels(move(DROP, ['Services', 'Wash', 'Cut', 'Home', 'About', 'Contact'])), ['Services', 'Wash', 'Cut', 'Home', 'About', 'Contact']);
  assert.deepEqual(labels(move(DROP, ['Home', 'Services', 'Cut', 'Wash', 'About', 'Contact'])), ['Home', 'Services', 'Cut', 'Wash', 'About', 'Contact']);
});

test('an added link is a link like those beside it', () => {
  const add = (menu, at) => { const rows = rowsOf(menu); rows.splice(at ?? placeInRows(rows, placeForNew(menu)), 0, { label: 'New', href: '/new', from: null }); return rewriteMenu(menu, menuLinks(menu), rows); };
  assert.equal(add(DROP), DROP.replace(/<\/ul>$/, '<li><a href="/new">New</a></li></ul>'));
  assert.equal(add(MENUS.dropLast).endsWith('</li>\n  <li><a href="/new">New</a></li>\n</ul>'), true, add(MENUS.dropLast));
  assert.equal(add(MENUS.button), MENUS.button.replace('Shop</a></li>', 'Shop</a></li><li><a href="/new">New</a></li>'));
  assert.equal(add(DROP, 2), DROP.replace('<ul><li><a href="/wash">', '<ul><li><a href="/new">New</a></li><li><a href="/wash">'));
  assert.equal(add(DROP, 0), DROP.replace('<ul>', '<ul><li><a href="/new">New</a></li>'));
});

test('any mix of the three, two thousand times: sound lists, each link once, new words and addresses kept', () => {
  let seed = 7;
  const chance = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
  const names = Object.keys(MENUS);
  for (let t = 0; t < 2000; t++) {
    const menu = MENUS[names[t % names.length]], rows = rowsOf(menu);
    for (let k = 0, n = 1 + chance(4); k < n; k++) {
      const what = chance(5), i = chance(rows.length);
      if (what === 0 && rows.length > 1) rows.splice(i, 1);
      else if (what === 1) rows.splice(chance(rows.length + 1), 0, { label: `New ${t}-${k}`, href: `/new${k}`, from: null });
      else if (what === 2 && rows.length) rows[i] = { ...rows[i], label: `Other ${k}` };
      else if (what === 3 && rows.length) rows[i] = { ...rows[i], href: `/other${k}` };
      else if (rows.length > 1) { const [r] = rows.splice(i, 1); rows.splice(chance(rows.length + 1), 0, r); }
    }
    const out = rewriteMenu(menu, menuLinks(menu), rows), told = `${menu}\n${JSON.stringify(rows)}\n${out}`;
    assert.equal(sound(out), '', told);
    const key = (l) => `${l.label} ${l.href}`;
    assert.deepEqual(menuLinks(out).map(key).sort(), rows.map(key).sort(), told);
  }
});
