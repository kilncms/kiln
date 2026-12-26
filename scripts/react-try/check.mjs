/**
 * An app drawn on a server (Next.js, TanStack Start), in a real browser. Of the Vite app only the pictures and links
 * (its words: parts-check.mjs).
 *   node scripts/react-try/check.mjs <folder make.mjs filled> desk|phone
 * BROWSER=firefox|webkit for another browser; DEV=1 starts `next dev`, whose
 * console says more about hydration (nothing is published there).
 */
import { serve, step, world } from './lib.mjs';
import { ADDRESSES, STAMP, pictures, shelfWords } from './shelf.mjs';

const [folder, size] = process.argv.slice(2);
let server = await serve(folder, 'build-old');
const w = await world(folder, size);
const { app, check } = w;
const words = app.kind !== 'vite';
const [head, item, button, story, ...more] = app.edits.map(e => ({ ...e, ref: `${e.file}#${e.pointer}` }));
const answer = more.find(e => /\/a$/.test(e.pointer)), price = more.find(e => e !== answer);
const toAbout = 'nav a[href="/about"]', toHome = 'nav a[href="/"]';
try {
  if (words) await step(w, 'a visitor', async () => {
    const v = await w.person(null);
    await v.go('/');
    await v.page.waitForTimeout(1500);
    const seen = await v.page.evaluate(() => ({ kiln: document.querySelectorAll('[id^="kiln-"], .kiln-field').length, lines: [...document.scripts].filter(s => /\/assets\/kiln/.test(s.src)).length, marks: document.querySelectorAll('[data-kiln-source]').length }));
    check('a visitor sees nothing of Kiln, and its two lines are there', seen.kiln === 0 && seen.lines === 2 && seen.marks > 5, JSON.stringify(seen));
    await v.press(v.page.locator('.count button'));
    check('the app runs (a button counts)', await v.page.locator('.count output').textContent() === '1');
    await v.press(v.page.locator(toAbout));
    await v.page.locator('h1', { hasText: 'How we began' }).waitFor({ timeout: 5000 });
    check('a visitor: no console error, no hydration warning', v.errors.length === 0, v.errors.join(' | '));
    v.errors.length = 0;
    await v.page.goto(new URL('/kiln', v.page.url()).href, { waitUntil: 'load' });
    await v.page.locator('#kiln-entry button').first().waitFor({ timeout: 6000 });
    await v.page.waitForTimeout(1000);
    const on = await v.page.locator('#kiln-entry').evaluate(el => { const b = el.querySelector('button').getBoundingClientRect(); return { ways: el.querySelectorAll('button').length, top: el.contains(document.elementFromPoint(b.x + 9, b.y + 9)) }; });
    check('/kiln shows the sign-in, and it stays', on.ways === 3 && on.top, JSON.stringify(on));
    check('/kiln: no console error', v.errors.length === 0, v.errors.join(' | '));
    await v.shot('signin');
    await v.close();
  });

  const o = await w.person('owner');
  if (words) await step(w, 'the owner', async () => {
    await o.go('/');
    await o.page.waitForTimeout(1200);
    const n = await o.page.evaluate(() => ({ marks: document.querySelectorAll('[data-kiln-source]').length, open: document.querySelectorAll('.kiln-field[data-kiln-source]').length, shut: [...document.querySelectorAll('.kiln-source-locked')].map(e => `${e.textContent}: ${e.title}`) }));
    check('the owner: every marked text can be changed', n.marks === n.open, JSON.stringify(n));
    check('the owner: no console error, no hydration warning', o.errors.length === 0, o.errors.join(' | '));
    await o.shot('open');
  });
  if (words) for (const [what, e] of Object.entries({ heading: head, 'list item': item, button, ...(price ? { 'part that came late': price } : {}) })) await step(w, what, async () => {
    await o.retype(e.ref, e.value);
    const s = await o.shows(e.ref);
    check(`${what}: typed, and marked as not published`, s?.text === e.value && s.staged && !s.typing, JSON.stringify(s));
  });
  // An answer is not in the page the server sends: it is typed, shut again, and published while it is shut.
  if (words) await step(w, 'an answer', async () => {
    const arrow = o.page.getByRole('button', { name: /Do you deliver/ }).locator('svg');
    check('an answer that is shut is not on the page', (await o.part(answer.ref).count()) === 0);
    await o.press(arrow);
    await o.part(answer.ref).waitFor({ timeout: 4000 });
    await o.retype(answer.ref, answer.value);
    const s = await o.shows(answer.ref);
    check('an answer: typed, and marked as not published', s?.text === answer.value && s.staged, JSON.stringify(s));
    await o.press(arrow);
    await o.page.waitForTimeout(400);
    check('an answer: shut again', !(await o.part(answer.ref).isVisible().catch(() => false)));
  });
  if (words) await step(w, 'another page', async () => {
    await o.press(o.page.locator(toAbout));
    await o.page.waitForTimeout(300);
    if (await o.page.locator('#kiln-toolbar .kiln-src-press').count()) await o.press(o.page.locator('#kiln-toolbar .kiln-src-press'));
    await o.part(story.ref).waitFor({ timeout: 5000 });
    await o.page.waitForTimeout(300);
    check('the menu leads to the other page with no load', new URL(o.page.url()).pathname === '/about', o.page.url());
    await o.retype(story.ref, story.value);
    await o.press(o.page.locator(toHome));
    await o.page.waitForTimeout(300);
    if (await o.page.locator('#kiln-toolbar .kiln-src-press').count()) await o.press(o.page.locator('#kiln-toolbar .kiln-src-press'));
    await o.part(head.ref).waitFor({ timeout: 5000 });
    await o.page.waitForTimeout(900);
    const s = [await o.shows(head.ref), await o.shows(item.ref), await o.shows(button.ref)];
    check('back on the first page the edits are there', s.every(x => x?.staged) && s[0].text === head.value && s[1].text === item.value && s[2].text === button.value, JSON.stringify(s));
  });
  if (words) await step(w, 'reload', async () => {
    await o.go('/');
    await o.takeBack();
    const s = [await o.shows(head.ref), await o.shows(item.ref), await o.shows(button.ref), ...(price ? [await o.shows(price.ref)] : [])];
    check('a reload keeps what was not published', s.every(x => x?.staged) && s[0].text === head.value && s[2].text === button.value, JSON.stringify(s));
    check('after the reload: no console error, no hydration warning', o.errors.length === 0, o.errors.join(' | '));
  });
  if (words && !process.env.DEV) await step(w, 'publish', async () => {
    await o.publish();
    const sent = o.worker.commits.flatMap(c => c.edits.map(e => `${c.file}#${e.pointer} = ${e.value}`)).sort();
    const want = app.edits.map(e => `${e.file}#${e.pointer} = ${e.value}`).sort();
    check('Publish writes each text to its file and place', JSON.stringify(sent) === JSON.stringify(want), JSON.stringify(sent));
    await o.page.waitForTimeout(9000);
    const wait = await o.status();
    check('not "Published" while the old build is served', wait && !/Published/.test(wait), wait);
    await o.shot('waiting');
    await server.stop();
    server = await serve(folder, 'build-new');
    let last = '';
    const until = Date.now() + 25000;
    while (Date.now() < until && !/Published/.test(last)) { await o.page.waitForTimeout(300); last = await o.status() || last; }
    check('"Published" once the new build is served', /Published/.test(last), last);
    const s = await o.shows(head.ref);
    check('the page shows the new words, no longer as an edit', s?.text === head.value && !s.staged, JSON.stringify(s));
    // On to the other page from a page of the build before: its scripts are gone from the server by now.
    await o.press(o.page.locator(toAbout));
    await o.page.waitForTimeout(400);
    if (await o.page.locator('#kiln-toolbar .kiln-src-press').count()) await o.press(o.page.locator('#kiln-toolbar .kiln-src-press'));
    await o.part(story.ref).waitFor({ timeout: 8000 });
    await o.page.waitForTimeout(1500);
    const next = await o.shows(story.ref);
    check('the other page after "Published", without a reload: the new words', next?.text === story.value && !next.staged && next.field, JSON.stringify(next));
    await o.go('/');
    await o.page.waitForTimeout(1500);
    const again = await o.shows(head.ref);
    check('loaded again: the new words, nothing left to publish', again?.text === head.value && !again.staged && !/Publish \(|\d/.test(await o.page.locator('#kiln-publish-quick').textContent().catch(() => '')), JSON.stringify(again));
  });
  // Pictures and links: all that the third build has other addresses for, changed by hand (its fourth picture was never uploaded).
  if (!process.env.DEV) await step(w, 'pictures and links', async () => {
    await server.stop();
    server = await serve(folder, 'build-old');
    const a = await w.person('owner'), { page } = a, FILE = shelfWords(app.kind);
    const todo = ADDRESSES.filter(([p]) => p !== '/shelf/1/photo/src'), to = Object.fromEntries(todo.map(([p, , v]) => [p, v])), was = Object.fromEntries(todo.map(([p, v]) => [p, v]));
    const el = (p) => page.locator(`.shelf [data-kiln-attrs*="=${p}"]`).first(), box = (act) => page.locator(`#kiln-toolbar [data-act="${act}"]`);
    const seen = () => page.evaluate(() => [...document.querySelectorAll('.shelf [data-kiln-attrs]')].map(e => ({ at: e.dataset.kilnAttrs.split('#')[1], is: e.getAttribute('href') ?? (e.src.startsWith('blob:') ? 'blob' : e.src), alt: e.alt, there: e.localName === 'a' || (e.complete && e.naturalWidth > 0), staged: e.classList.contains('kiln-modified') })));
    await a.go('/');
    await page.waitForTimeout(1200);
    const offered = await page.evaluate(() => ({ pics: document.querySelectorAll('.shelf img.kiln-field').length, links: document.querySelectorAll('.shelf a.kiln-app-link').length }));
    check('pictures and links: all four and all four can be changed', offered.pics === 4 && offered.links === 4, JSON.stringify(offered));
    for (const [p, name, alt] of [['/img/src', 'New loaf.png', to['/img/alt']], ['/img_2/src', 'New oven.png', to['/img_2/alt']], ['/shelf/0/photo/src', 'New country.png', null]]) {
      await el(p).scrollIntoViewIfNeeded(); await a.press(el(p)); await box('done').waitFor({ timeout: 5000 });
      if (alt === null) check('pictures: one description for a whole list is not offered', await box('alt').count() === 0);
      await page.evaluate((t) => { const say = window.__say = Number.prototype.toString; Number.prototype.toString = function (radix) { return radix === 36 && this > 1e12 ? t : say.call(this, radix); }; }, STAMP);
      const [chosen] = await Promise.all([page.waitForEvent('filechooser'), a.press(box('replace'))]);
      await chosen.setFiles({ name, mimeType: 'image/png', buffer: pictures(app.kind)['public/pictures/rye.png'] });
      await page.waitForFunction(() => /Picture added/.test(document.getElementById('kiln-status')?.textContent || ''), null, { timeout: 8000 });
      await page.evaluate(() => { Number.prototype.toString = window.__say; });
      if (alt !== null) await box('alt').fill(alt);
      await a.press(box('done')); await page.waitForTimeout(150);
    }
    const address = async (p, value) => {
      await el(p).scrollIntoViewIfNeeded(); await a.press(el(p));
      await page.waitForFunction(() => document.querySelector('#kiln-toolbar [data-act="href"]')?.disabled === false, null, { timeout: 5000 });
      await box('href').fill(value); await a.done();
    };
    if (app.kind === 'start') { await address('/linkTo/href', 'https://example.com/'); check('a link of TanStack Router leads only to a page of the app, and it is said', /can only lead to a page of this site/.test(await a.status()), await a.status()); }
    for (const p of Object.keys(to).filter(x => /href$/.test(x))) await address(p, to[p]);
    const right = (all, src) => all.every(e => { const [first] = e.at.split(' '), p = first.slice(first.indexOf('=') + 1); return !(p in to) || (e.there && (/href$/.test(p) ? e.is.replace(/(.)\/$/, '$1') === to[p] : src(e, to[p]) && (!to[p.replace('/src', '/alt')] || e.alt === to[p.replace('/src', '/alt')]))); });
    let now = await seen();
    check('pictures and links: each shows what was chosen, and is marked', right(now, (e) => e.is === 'blob') && now.filter(e => e.staged).length === 7, JSON.stringify(now));
    await a.shot('addresses');
    await a.go('/'); await a.takeBack(); await page.waitForTimeout(600);
    now = await seen();
    check('pictures and links: a reload keeps them', right(now, (e) => e.is === 'blob') && now.filter(e => e.staged).length === 7, JSON.stringify(now));
    await a.publish(); await page.waitForTimeout(500);
    const sent = a.worker.commits.flatMap(c => c.edits);
    check('pictures and links: one commit to the words file, each with what stood there', a.worker.commits.length === 1 && a.worker.commits[0].file === FILE && !a.worker.commits[0].skipped.length && sent.length === todo.length && sent.every(e => e.value === to[e.pointer] && e.was === was[e.pointer]), JSON.stringify(sent.map(e => [e.pointer, e.was, e.value])));
    check('pictures: their files go first, where visitors reach them', Object.keys(a.worker.uploads).map(x => x.replace(/^public/, '')).sort().join() === todo.filter(([p]) => /src$/.test(p)).map(([, , v]) => v).sort().join(), Object.keys(a.worker.uploads).join());
    await page.waitForTimeout(8000);
    check('pictures and links: not "Published" while the old build is served', !/Published/.test(await a.status()), await a.status());
    await a.go('/'); await page.waitForTimeout(1500);
    now = await seen();
    check('pictures and links: opened again before it is built, they are there and no edits', right(now, (e) => e.is === 'blob') && !now.some(e => e.staged), JSON.stringify(now));
    await server.stop();
    server = await serve(folder, 'build-addresses');
    let last = '';
    const until = Date.now() + 25000;
    while (Date.now() < until && !/Published/.test(last)) { await page.waitForTimeout(300); last = await a.status() || last; }
    check('pictures and links: "Published" once the new build is served', /Published/.test(last), last);
    await a.go('/'); await page.waitForTimeout(1500);
    now = await seen();
    check('pictures and links: loaded again, the app’s own', right(now, (e, v) => decodeURIComponent(e.is).includes(v)) && !now.some(e => e.staged), JSON.stringify(now));
    const wrong = a.errors.filter(e => !/ERR_CONNECTION|Failed to fetch|NetworkError|Load failed/i.test(e));
    check('pictures and links: no console error', wrong.length === 0 && a.outside.length === 0, [...wrong, ...a.outside].join(' | '));
    await a.close();
  });
  // The server that was stopped is no fault of the page.
  const errs = o.errors.filter(e => !/ERR_CONNECTION|Failed to fetch|NetworkError|Load failed/i.test(e));
  check('the whole visit: no console error, nothing outside', errs.length === 0 && o.outside.length === 0, [...errs, ...o.outside].join(' | '));
  if (o.worker.other.length) console.log('     asked of the service, not played:', [...new Set(o.worker.other)].slice(0, 8).join(', '));
} finally { await w.close(); await server.stop(); }
console.log(w.bad() ? `${w.bad()} failed` : 'all well');
process.exit(w.bad() ? 1 : 0);
