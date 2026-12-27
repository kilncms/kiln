// "Site menu" writes every page's menu from what the dialog holds. A link the dialog never showed is nobody's to take out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menuLinks, rewriteMenu } from '../src/editor/menu-links.js';

const here = '\n  <a href="/">Home</a>\n  <a href="/about.html">About</a>\n';
const there = '\n  <a href="/">Home</a>\n  <a class="new" href="/services.html">Services</a>\n  <a href="/about.html">About</a>\n  <a href="/shop">Shop</a>\n';
const origin = menuLinks(here);
const rows = (...more) => [...origin.map((l, i) => ({ label: l.label, href: l.href, from: i })), ...more];
const labels = (html) => menuLinks(html).map(l => l.label);

test('a link that only this page has stays where it stood, with its own attributes', () => {
  assert.equal(rewriteMenu(there, origin, rows()), there, 'nothing changed in the dialog: the page is as it was');
  assert.deepEqual(labels(rewriteMenu(there, origin, rows({ label: 'Contact', href: '/contact' }))), ['Home', 'Services', 'About', 'Shop', 'Contact']);
  assert.match(rewriteMenu(there, origin, rows({ label: 'Contact', href: '/contact' })), /<a class="new" href="\/services\.html">Services<\/a>/);
});

test('a link taken out in the dialog goes, and the unknown one behind it stays', () => {
  assert.deepEqual(labels(rewriteMenu(there, origin, [rows()[0]])), ['Home', 'Services', 'Shop']);
  assert.deepEqual(labels(rewriteMenu(there, origin, [rows()[1]])), ['Services', 'About', 'Shop']);
  assert.deepEqual(labels(rewriteMenu(there, origin, [{ ...rows()[0], label: '' }, rows()[1]])), ['Services', 'About', 'Shop']);
});

test('moved links keep the unknown ones behind them, each once', () => {
  assert.deepEqual(labels(rewriteMenu(there, origin, [rows()[1], rows()[0]])).sort(), ['About', 'Home', 'Services', 'Shop']);
});

test('where a link of the dialog is not on this page, the unknown one may be that very link: it is written as the dialog has it', () => {
  const other = '<a href="/">Home</a> <a href="/ueber.html">Über uns</a> <a href="/x">X</a>';
  assert.deepEqual(labels(rewriteMenu(other, origin, rows())), ['Home', 'About']);
});
