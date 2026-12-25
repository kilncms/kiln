/**
 * The files a page links to or plays come along (cli/rescue.mjs): a menu as a
 * PDF, a form as a Word file, a film and its first picture. Whole runs over a
 * small server on this machine, and the pure parts by themselves.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as R from '../cli/rescue.mjs';

const { extractRefs, cleanPage, rewriteCssUrls } = R;
const CLI = fileURLToPath(new URL('../cli/index.mjs', import.meta.url));
const pdf = (n = 40) => Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(n, 0x20)]);
const page = (body) => ['text/html; charset=utf-8', `<!doctype html><html><head><title>Oak</title></head><body><h1>The Oak</h1><p>Bread and soup, every day but Monday.</p>${body}</body></html>`];

/** A site from a table: path with its query → [type, body, headers]. Runs the copier over it. */
async function copy(t, files, args = []) {
  const asked = [];
  const server = createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    const f = files[req.url];
    if (!f) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('no'); }
    const body = Buffer.from(f[1]);
    res.writeHead(200, { 'content-type': f[0], 'content-length': body.length, ...(f[2] || {}) });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => { server.closeAllConnections?.(); server.close(r); }));
  const dir = mkdtempSync(path.join(tmpdir(), 'kiln-rescue-files-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const url = `http://127.0.0.1:${server.address().port}`, out = path.join(dir, 'copy');
  const { code, stdout } = await new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, 'rescue', url, `--out=${out}`, '--delay=0', '--no-tag', '--no-check', ...args], { env: { ...process.env, NO_COLOR: '1', KILN_TELEMETRY: '0' } });
    let stdout = '';
    child.stdout.on('data', d => { stdout += d; }); child.stderr.on('data', d => { stdout += d; });
    child.on('close', code => resolve({ code, stdout }));
  });
  assert.equal(code, 0, stdout);
  const read = (f) => readFileSync(path.join(out, f), 'utf8');
  const kept = existsSync(path.join(out, 'assets/rescued/files')) ? readdirSync(path.join(out, 'assets/rescued/files')).sort() : [];
  return { url, out, asked, stdout, read, kept, report: read('RESCUE-REPORT.md') };
}
const times = (list, what) => list.filter(a => a === what).length;

test('linked files: a PDF, a Word file, a calendar and a film with its picture come along under names a visitor can read', async (t) => {
  const c = await copy(t, {
    '/': page('<a href="/files/Dinner%20Menu.pdf#page=2" download="Menu.pdf">Menu</a><a href="/files/form.docx">Form</a><a href="/open.ics">Days</a><a href="/about">About</a>'
      + '<video src="/film.mp4" poster="/first.jpg"></video><audio><source src="/song.m4a"></audio><iframe src="/files/Dinner%20Menu.pdf"></iframe><img src="/a.jpg"><a href="/files/kit.zip">Kit</a>'),
    '/about': page('<a href="/files/Dinner%20Menu.pdf">The same menu</a><a href="/files/Men%C3%BC%20f%C3%BCr%20Mai.PDF?v=2">Mai</a><a href="/old/form.docx">Another form</a>'),
    '/files/Dinner%20Menu.pdf': ['application/pdf', pdf()], '/files/Men%C3%BC%20f%C3%BCr%20Mai.PDF?v=2': ['application/pdf', pdf()],
    '/files/form.docx': ['application/octet-stream', 'PK one'], '/old/form.docx': ['application/octet-stream', 'PK two'], '/open.ics': ['text/calendar', 'BEGIN:VCALENDAR'],
    '/film.mp4': ['video/mp4', 'film'], '/song.m4a': ['audio/mp4', 'song'], '/first.jpg': ['image/jpeg', 'jpg'], '/a.jpg': ['image/jpeg', 'jpg'], '/files/kit.zip': ['application/zip', 'PK'],
  });
  assert.deepEqual(c.kept, ['Dinner-Menu.pdf', 'Menu-fur-Mai.pdf', 'film.mp4', 'form-2.docx', 'form.docx', 'open.ics', 'song.m4a'].sort());
  const home = c.read('index.html'), about = c.read('about/index.html');
  assert.ok(home.includes('<a href="/assets/rescued/files/Dinner-Menu.pdf#page=2" download="Menu.pdf">'), 'the page of the PDF and the name for saving are kept');
  for (const want of ['href="/assets/rescued/files/form.docx"', 'href="/assets/rescued/files/open.ics"', 'src="/assets/rescued/files/film.mp4"', 'src="/assets/rescued/files/song.m4a"', '<iframe src="/assets/rescued/files/Dinner-Menu.pdf"']) assert.ok(home.includes(want), want);
  assert.match(home, /poster="\/assets\/rescued\/[0-9a-f]{8}-first\.jpg"/, 'the film\'s first picture is a picture like any other');
  assert.ok(about.includes('href="/assets/rescued/files/Dinner-Menu.pdf"') && about.includes('href="/assets/rescued/files/Menu-fur-Mai.pdf"') && about.includes('href="/assets/rescued/files/form-2.docx"'));
  assert.equal(readFileSync(path.join(c.out, 'assets/rescued/files/form-2.docx'), 'utf8'), 'PK two', 'two files of one name stay two files');
  assert.equal(times(c.asked, 'GET /files/Dinner%20Menu.pdf'), 1, 'a file linked from two pages is fetched once');
  assert.equal(times(c.asked, 'GET /files/form.docx'), 1, 'and never tried as a page');
  const at = (p) => c.asked.indexOf(`GET ${p}`);
  assert.ok(at('/a.jpg') < at('/files/form.docx') && at('/first.jpg') < at('/files/form.docx') && at('/old/form.docx') < at('/song.m4a') && at('/song.m4a') < at('/film.mp4'), 'pictures first, then documents, a film last');
  assert.match(c.report, /copied under their own names: 7/);
  assert.ok(home.includes(`href="${c.url}/files/kit.zip"`), 'an archive stays where it is, at its full address');
  assert.equal(times(c.asked, 'GET /files/kit.zip'), 0);
  assert.match(c.report, /kit\.zip, size not known: a kind of file that is not copied/);
});

test('linked files: a page or an error in place of a file is not saved as one, and the link goes to the old site', async (t) => {
  const c = await copy(t, {
    '/': page('<a href="/menu.pdf">Menu</a><a href="/wine.pdf">Wine</a><a href="/gone.pdf">Gone</a><a href="/list.docx">List</a>'),
    '/menu.pdf': page('Not found'), '/wine.pdf': ['application/pdf', '<!DOCTYPE html><p>Sorry</p>'], '/list.docx': ['application/octet-stream', ''],
  });
  assert.deepEqual(c.kept, []);
  const home = c.read('index.html');
  for (const f of ['menu.pdf', 'wine.pdf', 'gone.pdf', 'list.docx']) assert.ok(home.includes(`href="${c.url}/${f}"`), f);
  assert.match(c.report, /menu\.pdf, size not known: the old site answered with a page and not with the file/);
  assert.match(c.report, /wine\.pdf, size not known: the old site answered with a page/);
  assert.match(c.report, /gone\.pdf: http/, 'one that was missing before is said to be so');
});

test('linked files: one that is too big, or does not fit any more, stays on the old site by its full address and is named', async (t) => {
  const files = { '/': page('<a href="/big.pdf">Big</a><a href="/small.pdf">Small</a><img src="/a.jpg">'), '/big.pdf': ['application/pdf', pdf(5000)], '/small.pdf': ['application/pdf', pdf(100)], '/a.jpg': ['image/jpeg', Buffer.alloc(200)] };
  const one = await copy(t, files, ['--max-asset-mb=0.002']);
  assert.deepEqual(one.kept, ['small.pdf']);
  assert.ok(one.read('index.html').includes(`href="${one.url}/big.pdf"`));
  assert.match(one.report, /big\.pdf, 5 KB: bigger than the limit for one file/);
  const all = await copy(t, files, ['--max-total-mb=0.002']);
  assert.deepEqual(all.kept, ['small.pdf'], 'a file that does not fit does not keep a smaller one out');
  assert.ok(all.read('index.html').includes(`href="${all.url}/big.pdf"`));
  assert.match(all.report, /big\.pdf, 5 KB: the limit for the whole run was reached/);
  assert.match(all.report, /--max-total-mb=\d+/, 'with the command that copies it');
});

test('linked files: an address that shows no ending and answers with a file is a file', async (t) => {
  const c = await copy(t, {
    '/': page('<a href="/download/12/">Menu</a><a href="/download/13">Kit</a>'),
    '/download/12': ['application/pdf', pdf(), { 'content-disposition': 'attachment; filename="Lunch menu.pdf"' }], '/download/13': ['application/zip', 'PK'],
  });
  assert.deepEqual(c.kept, ['Lunch-menu.pdf']);
  assert.ok(c.read('index.html').includes('href="/assets/rescued/files/Lunch-menu.pdf"'));
  assert.ok(c.read('index.html').includes(`href="${c.url}/download/13"`), 'one that is not copied does not become a dead address');
});

test('linked files: a file of another website stays a link to it, however many there are', async (t) => {
  const links = [1, 2, 3, 4, 5].map(n => `<a href="http://127.0.0.2:9/form-${n}.pdf">Form ${n}</a>`).join('');
  const c = await copy(t, { '/': page(links) });
  assert.deepEqual(c.kept, []);
  for (const n of [1, 5]) assert.ok(c.read('index.html').includes(`href="http://127.0.0.2:9/form-${n}.pdf"`));
  assert.doesNotMatch(c.report, /form-1\.pdf/, 'and the report has nothing to say about it');
});

test('linked files: extractRefs keeps them apart from pictures and pages, on the builder\'s own hosts too', () => {
  const r = extractRefs(`<a href="/a.docx">a</a><a href="https://static1.squarespace.com/static/5/Menu.pdf?x=1#page=3">m</a><a href="https://irs.gov/w9.pdf">w9</a>
    <a href="/big.jpg"><img src="/small.jpg"></a><a href="/map.png">The map</a><object data="/wine.pdf"></object><embed src="/list.pdf"><picture><source src="/p.webp"></picture>
    <video poster="/first.jpg"><source src="/film.webm"></video><a href="/logo.svg">svg</a><a href="/setup.exe">exe</a><a href="/feed.xml">xml</a><a href="mailto:a@b.co">m</a>`, 'https://site.com/');
  assert.deepEqual(r.files, ['https://site.com/a.docx', 'https://static1.squarespace.com/static/5/Menu.pdf?x=1', 'https://irs.gov/w9.pdf', 'https://site.com/map.png', 'https://site.com/wine.pdf', 'https://site.com/list.pdf']);
  assert.deepEqual(r.played, ['https://site.com/film.webm']);
  assert.deepEqual(r.linked, ['https://site.com/big.jpg']);
  assert.deepEqual(r.assets.sort(), ['https://site.com/first.jpg', 'https://site.com/p.webp', 'https://site.com/small.jpg']);
  assert.deepEqual(r.pages, [], 'none of them is tried as a page');
});

test('linked files: a frame or an object that was not copied keeps its full address, and a style sheet finds a file one folder down', () => {
  const { html } = cleanPage('<object data="/wine.pdf"></object><embed src="list.pdf"><area href="/map.pdf"><a href="/form.xlsx">x</a>', { baseUrl: 'https://site.com/' });
  for (const want of ['data="https://site.com/wine.pdf"', 'src="https://site.com/list.pdf"', '<area href="https://site.com/map.pdf"', 'href="https://site.com/form.xlsx"']) assert.ok(html.includes(want), want);
  const { css } = rewriteCssUrls('a{background:url(/map.png)}b{background:url(/b.png)}', { base: 'https://site.com/s.css', sameDir: true,
    assetMap: new Map([['https://site.com/map.png', 'assets/rescued/files/map.png'], ['https://site.com/b.png', 'assets/rescued/12-b.png']]) });
  assert.equal(css, 'a{background:url(files/map.png)}b{background:url(12-b.png)}');
});

test('linked files: names are readable, safe in a folder, and never the same twice', () => {
  const name = (key, more, taken) => R.linkedFileName(`https://site.com${key}`, more, taken);
  assert.equal(name('/a/Karta%20da%CC%84%C5%BE%C3%9F.pdf'), 'Karta-dazss.pdf');
  assert.equal(name('/..%2F..%2Fetc%2Fpasswd.pdf'), 'etc-passwd.pdf');
  assert.equal(name('/%E3%83%A1%E3%83%8B%E3%83%A5%E3%83%BC.pdf'), 'file.pdf');
  assert.equal(name('/100%25%20true.pdf'), '100-true.pdf');
  assert.equal(name('/get/7', { ct: 'application/pdf; x=1' }), '7.pdf');
  assert.equal(name('/7.pdf', { name: '../../evil.html' }), '7.pdf', 'a name the server gives counts only for a kind that is copied');
  const taken = new Set();
  assert.deepEqual([name('/Menu.pdf', {}, taken), name('/x/menu.pdf', {}, taken), name('/y/MENU.PDF', {}, taken)], ['Menu.pdf', 'menu-2.pdf', 'MENU-3.pdf']);
  assert.equal(R.nameGiven('attachment; filename="a b.pdf"; filename*=UTF-8\'\'Men%C3%BC.pdf'), 'Menü.pdf');
  assert.equal(R.nameGiven('inline'), '');
  assert.equal(R.linkedKind('https://site.com/a.svg'), -1);
  assert.equal(R.linkedKind('macro.docm'), -1);
});

test('linked files: when the pictures take all the time of a run, the menu still comes along, and the report speaks of time and not of size', async (t) => {
  const files = { '/': page(`<a href="/menu.pdf">Menu</a>${Array.from({ length: 40 }, (_, n) => `<img src="/p${n}.jpg">`).join('')}`), '/menu.pdf': ['application/pdf', pdf()] };
  for (let n = 0; n < 40; n++) files[`/p${n}.jpg`] = ['image/jpeg', 'jpg'];
  const c = await copy(t, files, ['--delay=300', '--max-minutes=0.1']);
  assert.deepEqual(c.kept, ['menu.pdf']);
  assert.ok(c.read('index.html').includes('href="/assets/rescued/files/menu.pdf"'));
  assert.match(c.report, /left out because the time for the whole run was over\. To copy them too, run again with a bigger --max-minutes\./);
  assert.doesNotMatch(c.report, /MB for the whole run/);
});

test('linked files: whatever name the old site sends, the copy\'s ending is one of the kinds that come along', () => {
  const name = (n) => R.linkedFileName('https://oak.test/download/12/', { ct: 'application/pdf', name: n });
  assert.equal(name('Menu: May.pdf'), 'Menu-May.pdf');
  for (const n of ['Menu: May.pdf?v=1.2/3', 'Menu: May.pdf?.html', 'x:y.pdf#.svg', '../../evil.pdf/../a.html', 'a.pdf\u0000.html', 'https://x.test/a.pdf?b=c.html']) {
    assert.match(name(n), /^[\w-][\w.-]*\.pdf$/, n);
  }
  assert.equal(R.notTheFile(Buffer.from('%PDF-1.7 ...'), 'text/html; charset=utf-8', '/menu.pdf'), '', 'a real PDF that the server calls a page');
  assert.match(R.notTheFile(Buffer.from('<!doctype html><p>no'), 'application/pdf', '/menu.pdf'), /page/);
});
