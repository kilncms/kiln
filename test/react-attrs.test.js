// Pictures and links of a React app in the editor (src/editor/react-attrs.js), and whether they are on the site yet (react-live.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asDrawn, isShown, isFromBefore, linkProblem, typedAddress, newPicturePlace, sharedDescription, placesOf, kindOfPlace, placeSays, sheetParts } from '../src/editor/react-attrs.js';
import { readAppPage, lookLive, savedStands, keepSaved, standsAt } from '../src/editor/react-live.js';
import { sourceLabel, parseSourceCapabilities } from '../src/editor/source-fields.js';
import { readDraft } from '../src/editor/saved-edits.js';
import { countChanges } from '../src/editor/publish-sheet.js';
import { parseSourceRef } from '../src/adapters/pointer.js';

const FILE = 'src/kiln/components/Hero.json';
const element = (tagName, mark) => ({ tagName, getAttribute: () => mark });

test('one form for an address, however a build wrote it', () => {
  assert.equal(asDrawn('src', '/_next/image?url=%2Fpictures%2Fnew%2520one.png&w=256&q=75&dpl=dpl_9'), '/pictures/new%20one.png');
  assert.equal(asDrawn('src', '/_next/static/media/loaf.1a2b.png?dpl=dpl_9'), '/_next/static/media/loaf.1a2b.png');
  assert.equal(asDrawn('src', 'https://cdn.example/a.jpg?w=1&dpl=2&h=3'), 'https://cdn.example/a.jpg?w=1&h=3');
  assert.equal(asDrawn('href', '/about/?a=1'), '/about?a=1');
  assert.equal(asDrawn('href', '/'), '/');
  assert.equal(asDrawn('href', 'https://example.com/'), 'https://example.com');
  assert.equal(asDrawn('alt', ' A \n loaf '), 'A loaf');
});

test('an address of the words file, known again on the page', () => {
  assert.ok(isShown('src', '/images/a.webp', '/_next/image?url=%2Fimages%2Fa.webp&w=640&q=75'));
  assert.ok(!isShown('src', '/images/a.webp', '/assets/hero-Ab12.png'));
  // the picture the code brings: only by not being the one from before
  assert.ok(isShown('src', '', '/assets/hero-Ab12.png', { was: '/images/a.webp', drawn: '/images/a.webp' }));
  assert.ok(!isShown('src', '', '/images/a.webp', { was: '/images/a.webp', drawn: '/images/a.webp' }));
  // an app that lives in a folder of its site
  assert.ok(isShown('href', '/', '/shop', { was: '/about', drawn: '/shop/about' }));
  assert.ok(isShown('href', '/menu', '/shop/menu/', { was: '/', drawn: '/shop' }));
  assert.ok(!isShown('href', '/', '/about', { was: '/about', drawn: '/about' }));
  assert.ok(isShown('href', '/menu', '/shop/menu'), 'nothing known from before');
  assert.ok(!isShown('href', '/', '/shop'));
  assert.ok(isFromBefore('src', '/assets/hero-Ab12.png', { was: '', drawn: '/assets/hero-Ab12.png' }));
  assert.ok(isFromBefore('src', '/assets/hero-Ab12.png', { was: '' }), 'not to be told: it is waited for');
  assert.ok(!isFromBefore('href', '/c', { was: '/a', drawn: '/a' }));
});

test('where a link may lead', () => {
  for (const v of ['/about', '#top', '?x=1', 'https://example.com', 'mailto:a@b.c', 'tel:+1404']) assert.equal(linkProblem('href', v), null, v);
  for (const v of ['', 'about', '//evil.example', 'javascript:alert(1)', 'https://a:b@c.d']) assert.match(linkProblem('href', v), /web address/, v);
  assert.equal(linkProblem('page', '/about'), null);
  for (const v of ['', 'https://example.com', '/about#x', '/about?x=1', '//x', 'tel:1', '#x']) assert.match(linkProblem('page', v), /only lead to a page of this site/, v);
  assert.equal(typedAddress('href', ' example.com '), 'https://example.com');
  assert.equal(typedAddress('page', ' example.com '), 'example.com');
});

test('where a new picture goes: beside the one that is there, else in images', () => {
  const at = (file, value, paths) => newPicturePlace(file, value, paths);
  assert.deepEqual(at(FILE, '/lovable-uploads/a.png').place, { kind: 'public', folder: 'public/lovable-uploads', style: 'root', publicDir: 'public' });
  assert.equal(at(FILE, '/a.png?v=2').place.folder, 'public');
  assert.equal(at(FILE, '').place.folder, 'public/images');
  assert.equal(at(FILE, 'https://images.example/x.jpg').place.folder, 'public/images');
  assert.deepEqual(at('apps/web/src/kiln/App.json', '/img/a.png').place, { kind: 'public', folder: 'apps/web/public/img', style: 'root', publicDir: 'apps/web/public' });
  assert.equal(at(FILE, '', ['src/kiln']).why, 'scope');
  assert.match(at(FILE, '', ['src/kiln']).sentence, /public\/images/);
  assert.ok(at(FILE, '', ['src/kiln', 'public']).place);
});

test('what a mark names, on the element it can belong to', () => {
  assert.deepEqual(placesOf(element('IMG', `${FILE}#src=/img/src alt=/img/alt`)).map(p => [p.name, p.kind, p.ref]), [['src', 'src', `${FILE}#/img/src`], ['alt', 'alt', `${FILE}#/img/alt`]]);
  assert.deepEqual(placesOf(element('A', `${FILE}#page=/linkTo/href`)).map(p => [p.name, p.kind]), [['page', 'href']]);
  assert.deepEqual(placesOf(element('DIV', `${FILE}#href=/linkTo/href`)), []);
  assert.deepEqual(placesOf(element('A', 'package.json#href=/linkTo/href')), [], 'no words file');
  assert.equal(kindOfPlace(parseSourceRef(`${FILE}#/img/src`)), 'src');
  assert.equal(kindOfPlace(parseSourceRef('src/content/a.md#/frontmatter/src')), null);
  const [src, alt] = placesOf(element('IMG', `${FILE}#src=/shelf/0/photo/src alt=/img_3/alt`));
  assert.ok(sharedDescription(alt, src));
  const [own, words] = placesOf(element('IMG', `${FILE}#src=/shelf/0/photo/src alt=/shelf/0/photo/alt`));
  assert.ok(!sharedDescription(words, own));
  assert.ok(sharedDescription(words, null, ['/a.png', '/b.png']) && !sharedDescription(words, null, ['/a.png', '/a.png']));
});

test('their names and rows', () => {
  const name = (p) => sourceLabel(parseSourceRef(`${FILE}#${p}`));
  assert.deepEqual(['/img/src', '/img/alt', '/linkTo/href', '/links/2/url/href'].map(name), ['Picture · Hero', 'Picture description · Hero', 'Link · Hero', 'Link 3 · Hero']);
  assert.equal(placeSays('src', ''), 'The picture in the app itself');
  assert.equal(countChanges([{ parts: sheetParts('src', { was: '', value: '/images/a.webp' }) }, { parts: sheetParts('href', { was: '/', value: '/a' }) }]), 2);
  assert.equal(parseSourceCapabilities({ modes: ['source'], sourceAddresses: true }).addresses, true);
  assert.equal(parseSourceCapabilities({ modes: ['source'] }).addresses, false);
  const ref = `${FILE}#/img/src`;
  assert.equal(readDraft({ ts: Date.now(), edits: {}, source: { [ref]: { value: '/a.webp', was: '', drawn: '/assets/h.png' } } }).source[ref].drawn, '/assets/h.png');
});

const here = 'https://oven.example/';
const page = (body) => `<html><head><script type="module" src="/assets/index-AAAAAAAA.js"></script></head><body>${body}</body></html>`;
const only = (html) => ({ here, getPage: async () => html, getScript: async () => null, before: new Map() });

test('a page drawn on a server says where its pictures and links are', async () => {
  const html = (src, alt, href) => page(`<img data-kiln-attrs="${FILE}#src=/img/src alt=/img/alt" src="${src}" alt="${alt}"><a data-kiln-attrs="${FILE}#href=/linkTo/href" href="${href}">x</a>`);
  const edits = [{ ref: `${FILE}#/img/src`, value: '/images/a.webp', was: '', drawn: '/assets/hero-Ab12.png' }, { ref: `${FILE}#/img/alt`, value: '', was: 'A loaf', drawn: 'A loaf' }, { ref: `${FILE}#/linkTo/href`, value: '/', was: '/about', drawn: '/about' }];
  assert.equal(await lookLive({ edits, ...only(html('/assets/hero-Ab12.png', 'A loaf', '/about')) }), false);
  assert.equal(await lookLive({ edits, ...only(html('/images/a.webp', '', '/about')) }), false, 'one of them is not there yet');
  assert.equal(await lookLive({ edits, ...only(html('/images/a.webp', '', '/')) }), true);
  assert.equal(await lookLive({ edits: edits.slice(2), ...only(html('/images/a.webp', '', '/other')) }), 'over');
});

test('Next.js: a picture and a link that are only in the page’s own data', () => {
  const row = `5:["$","div",null,{"title":"a \\"quoted} [brace","children":["$","img",null,{"alt":"Oven","src":"/pictures/oven.png","data-kiln-attrs":"${FILE}#src=/img/src alt=/img/alt","style":{"color":"transparent"}}]}]\n6:["$","a",null,{"data-kiln-source":"${FILE}#/a","data-kiln-attrs":"${FILE}#href=/linkTo/href","href":"/about","children":"Read"}]\n`;
  const { parts } = readAppPage(page(`<script>self.__next_f.push(${JSON.stringify([1, row]).replace(/</g, '\\u003c')})</script>`), here);
  assert.deepEqual([...parts].sort(), [[`${FILE}#/img/alt`, ['Oven']], [`${FILE}#/img/src`, ['/pictures/oven.png']], [`${FILE}#/linkTo/href`, ['/about']]].concat([]).sort());
});

test('an app drawn in the browser: short addresses that stand in a script many times', async () => {
  const script = (a, b, c = '/') => `const w={linkTo:{href:"${a}"},linkTo_2:{href:"${b}"},home:"/",root:"/",x:"/about",z:${JSON.stringify(c)}}`;
  const site = (now) => ({ here, before: new Map([[`${here}assets/index-AAAAAAAA.js`, script('/about', 'tel:1')]]),
    getPage: async () => page('<div id="root"></div>').replace('AAAAAAAA', now ? 'BBBBBBBB' : 'AAAAAAAA'), getScript: async () => now });
  const one = [{ ref: `${FILE}#/linkTo/href`, value: '/', was: '/about', drawn: '/about' }];
  assert.equal(await lookLive({ edits: one, ...site(null) }), false);
  assert.equal(await lookLive({ edits: one, ...site(script('/about', 'tel:2')) }), false, 'a build of something else');
  assert.equal(await lookLive({ edits: one, ...site(script('/', 'tel:1')) }), true);
  // two that changed places: each address is there as often as before
  const both = [{ ref: `${FILE}#/linkTo/href`, value: 'tel:1', was: '/about' }, { ref: `${FILE}#/linkTo_2/href`, value: '/about', was: 'tel:1' }];
  assert.equal(await lookLive({ edits: both, ...site(null) }), false);
  assert.equal(await lookLive({ edits: both, ...site(script('tel:1', '/about')) }), true);
});

test('published, and opened again before it is built', () => {
  const ref = `${FILE}#/img/src`, r = { ref, value: '/images/a.webp', was: '', drawn: '/assets/hero-Ab12.png' }, rec = { files: [{ refs: [r] }] };
  const saved = new Map();
  keepSaved(saved, rec.files);
  assert.equal(standsAt(saved.get(ref), '/assets/hero-Ab12.png'), '/images/a.webp');
  assert.equal(savedStands(rec, () => '/assets/hero-Ab12.png'), 'waiting');
  assert.equal(savedStands(rec, () => '/images/a.webp'), 'live');
  assert.equal(savedStands(rec, () => '/images/b.webp'), 'over');
  assert.equal(savedStands(rec, () => undefined), null);
});
