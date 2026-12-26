/**
 * An app drawn on a server (Next.js, TanStack Start), in a real browser.
 *   node scripts/react-try/check.mjs <folder make.mjs filled> desk|phone
 * BROWSER=firefox|webkit for another browser; DEV=1 starts `next dev`, whose
 * console says more about hydration (nothing is published there).
 */
import { serve, step, world } from './lib.mjs';

const [folder, size] = process.argv.slice(2);
let server = await serve(folder, 'build-old');
const w = await world(folder, size);
const { app, check } = w;
const [head, item, button, story, ...more] = app.edits.map(e => ({ ...e, ref: `${e.file}#${e.pointer}` }));
const answer = more.find(e => /\/a$/.test(e.pointer)), price = more.find(e => e !== answer);
const toAbout = 'nav a[href="/about"]', toHome = 'nav a[href="/"]';
try {
  await step(w, 'a visitor', async () => {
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
  await step(w, 'the owner', async () => {
    await o.go('/');
    await o.page.waitForTimeout(1200);
    const n = await o.page.evaluate(() => ({ marks: document.querySelectorAll('[data-kiln-source]').length, open: document.querySelectorAll('.kiln-field').length, shut: [...document.querySelectorAll('.kiln-source-locked')].map(e => `${e.textContent}: ${e.title}`) }));
    check('the owner: every marked text can be changed', n.marks === n.open, JSON.stringify(n));
    check('the owner: no console error, no hydration warning', o.errors.length === 0, o.errors.join(' | '));
    await o.shot('open');
  });
  for (const [what, e] of Object.entries({ heading: head, 'list item': item, button, ...(price ? { 'part that came late': price } : {}) })) await step(w, what, async () => {
    await o.retype(e.ref, e.value);
    const s = await o.shows(e.ref);
    check(`${what}: typed, and marked as not published`, s?.text === e.value && s.staged && !s.typing, JSON.stringify(s));
  });
  // An answer is not in the page the server sends: it is typed, shut again, and published while it is shut.
  await step(w, 'an answer', async () => {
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
  await step(w, 'another page', async () => {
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
  await step(w, 'reload', async () => {
    await o.go('/');
    await o.takeBack();
    const s = [await o.shows(head.ref), await o.shows(item.ref), await o.shows(button.ref), ...(price ? [await o.shows(price.ref)] : [])];
    check('a reload keeps what was not published', s.every(x => x?.staged) && s[0].text === head.value && s[2].text === button.value, JSON.stringify(s));
    check('after the reload: no console error, no hydration warning', o.errors.length === 0, o.errors.join(' | '));
  });
  if (!process.env.DEV) await step(w, 'publish', async () => {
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
  // The server that was stopped is no fault of the page.
  const errs = o.errors.filter(e => !/ERR_CONNECTION|Failed to fetch|NetworkError|Load failed/i.test(e));
  check('the whole visit: no console error, nothing outside', errs.length === 0 && o.outside.length === 0, [...errs, ...o.outside].join(' | '));
  if (o.worker.other.length) console.log('     asked of the service, not played:', [...new Set(o.worker.other)].slice(0, 8).join(', '));
} finally { await w.close(); await server.stop(); }
console.log(w.bad() ? `${w.bad()} failed` : 'all well');
process.exit(w.bad() ? 1 : 0);
