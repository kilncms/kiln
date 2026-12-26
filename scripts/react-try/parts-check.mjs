/**
 * Kiln beside the real Radix parts shadcn is made of: a dialog, a menu, an
 * accordion, tabs. In a real browser, on the Vite app.
 *   node scripts/react-try/parts-check.mjs <folder make.mjs filled> desk|phone
 */
import { serve, step, world } from './lib.mjs';

const [folder, size] = process.argv.slice(2);
let server = await serve(folder, 'build-old');
const w = await world(folder, size);
const { app, check } = w;
const [title, inside, closer, label, shop, card, rollsTab, loaves, rolls, question, answer, picture] = app.edits.map(e => ({ ...e, ref: `${e.file}#${e.pointer}` }));
const J = JSON.stringify;
try {
  await step(w, 'a visitor', async () => {
    const v = await w.person(null);
    await v.go('/');
    await v.press(v.page.getByRole('button', { name: 'Ask about a cake' }));
    await v.page.getByRole('dialog').waitFor({ timeout: 3000 });
    await v.page.keyboard.press('Escape');
    await v.press(v.page.getByRole('tab', { name: 'Rolls' }));
    await v.page.getByText('Poppy seed and plain.').waitFor({ timeout: 3000 });
    check('a visitor: the parts work, no console error', v.errors.length === 0, v.errors.join(' | '));
    await v.close();
  });

  const o = await w.person('owner');
  const p = o.page;
  const dialog = p.getByRole('dialog').filter({ has: p.locator('input[name=who]') }), menu = p.getByRole('menu').filter({ hasText: 'Our shops' }).or(p.getByRole('menu').filter({ hasText: 'Both our shops' }));
  const there = (l) => l.first().isVisible().catch(() => false);
  const useIt = async () => { await o.press(p.locator('#kiln-toolbar .kiln-src-press')); await p.waitForTimeout(300); };
  await o.go('/');

  await step(w, 'dialog', async () => {
    await o.press(p.getByText('Ask about a cake'));
    await p.waitForTimeout(200);
    check('a click on the dialog’s button types in it and opens nothing', !(await there(dialog)) && await there(p.locator('#kiln-toolbar')));
    await useIt();
    check('“Press the button” opens the dialog', await there(dialog));
    await o.shot('dialog');
    await o.retype(title.ref, title.value);
    let s = await o.shows(title.ref);
    check('dialog, title: typed, Done pressed, the dialog is still open', s?.text === title.value && s.staged && await there(dialog), J(s));
    await o.open(inside.ref);
    await o.type(inside.value);
    await o.shot('dialog-typing');
    await o.press(dialog.locator('[data-kiln-source]').first());   // away, onto the title
    await p.waitForTimeout(200);
    s = await o.shows(inside.ref);
    check('dialog, paragraph: a press elsewhere in the dialog keeps it', s?.text === inside.value && s.staged && !s.typing && await there(dialog), J(s));
    await o.done();
    await o.retype(closer.ref, closer.value);
    s = await o.shows(closer.ref);
    check('dialog, its closing button: spaces are typed and it does not close', s?.text === closer.value && s.staged && await there(dialog), J(s));
  });
  await step(w, 'Kiln over the dialog', async () => {
    await o.press(p.locator('#kiln-fab'));
    await p.waitForTimeout(300);
    const item = p.locator('#kiln-fab-wrap button:visible, #kiln-fab-wrap [role=menuitem]:visible').filter({ hasText: /Search/ }).first();
    await o.press(item);
    const box = p.locator('#kiln-modal input:visible').first();
    await box.waitFor({ timeout: 4000 });
    await o.press(box);
    await p.keyboard.type('hero x');
    await p.waitForTimeout(300);
    check('Kiln’s menu and a window of its own can be used, typing included', await box.inputValue() === 'hero x' && await there(dialog), await box.inputValue());
    await o.shot('dialog-kiln');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    check('Esc closes Kiln’s window first', !(await there(p.locator('#kiln-modal'))) && await there(dialog));
    await p.keyboard.press('Escape');
    await p.waitForTimeout(400);
    check('Esc again closes the dialog', !(await there(dialog)));
    check('the page takes the pointer again', await p.evaluate(() => getComputedStyle(document.body).pointerEvents) === 'auto');
    await o.press(p.getByText('Ask about a cake'));
    await useIt();
    const s = [await o.shows(title.ref), await o.shows(inside.ref), await o.shows(closer.ref)];
    check('opened again, the edits are there', s.every(x => x?.staged) && s[0].text === title.value && s[2].text === closer.value, J(s));
    await o.press(dialog.locator('button.x'));
    await p.waitForTimeout(300);
    check('the dialog’s own X closes it', !(await there(dialog)));
  });

  await step(w, 'menu', async () => {
    await o.press(p.getByText('Choose a shop'));
    await p.waitForTimeout(400);
    const now = { menu: await there(menu), toolbar: await there(p.locator('#kiln-toolbar')), typing: await p.evaluate(() => document.activeElement?.textContent) };
    check('a click on the menu’s button types in it, and the menu stays shut', !now.menu && now.toolbar && now.typing === 'Choose a shop', J(now));
    if (now.toolbar) {
      await p.keyboard.press('Escape');
      await p.keyboard.press('Enter');   // the keyboard is on the button's words
      await p.waitForTimeout(250);
      const key = { menu: await there(menu), toolbar: await there(p.locator('#kiln-toolbar')) };
      check('Enter on the menu’s button types in it too', !key.menu && key.toolbar, J(key));
      await useIt();
    }
    check('the menu can be opened', await there(menu));
    await o.retype(label.ref, label.value);
    let s = await o.shows(label.ref);
    check('menu, its heading: typed, the menu is still open', s?.text === label.value && s.staged && await there(menu), J(s));
    await o.open(shop.ref);
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await p.keyboard.type('Harbor');
    if (!o.phone) { const b = await p.getByText('Main Street', { exact: true }).last().boundingBox(); await p.mouse.move(b.x + 8, b.y + 8, { steps: 4 }); await p.mouse.move(b.x + 500, b.y + 300, { steps: 4 }); }
    await p.keyboard.type(' Road');
    s = await o.shows(shop.ref);
    check('menu, an item: the mouse moves away and the typing goes on', s?.text === shop.value && s.typing, J(s));
    await o.shot('menu-typing');
    await o.done();
    s = await o.shows(shop.ref);
    check('menu, an item: kept, the menu is still open', s?.text === shop.value && s.staged && await there(menu), J(s));
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    check('Esc closes the menu', !(await there(menu)));
  });

  await step(w, 'words over a picture', async () => {
    await o.open(picture.ref);
    let s = await o.shows(picture.ref);
    check('words over a picture in a link: a press types in them and follows nothing', s?.typing && !/#feasts/.test(p.url()), J([s, p.url()]));
    await o.type(picture.value);
    await o.done();
    s = await o.shows(picture.ref);
    check('words over a picture: kept', s?.text === picture.value && s.staged, J(s));
  });

  // The words of a question are beside an arrow, those of its answer in a box: the parts keep both to themselves.
  await step(w, 'question and answer', async () => {
    const item = p.getByRole('button', { name: /deliver|to my door/ }), arrow = item.locator('svg');
    check('an answer that is shut is not on the page', (await o.part(answer.ref).count()) === 0);
    await o.open(question.ref);
    let s = await o.shows(question.ref);
    check('question: a click on its words types in them, and it stays shut', s?.typing && (await o.part(answer.ref).count()) === 0, J(s));
    await o.type(question.value);
    await o.shot('question-typing');
    s = await o.shows(question.ref);
    check('question: spaces are typed, the arrow is still there', s?.text === question.value && await there(arrow), J(s));
    await o.done();
    s = await o.shows(question.ref);
    check('question: kept', s?.text === question.value && s.staged, J(s));
    await o.press(arrow);
    await p.waitForTimeout(400);
    check('its arrow opens the answer, as for a visitor', await there(o.part(answer.ref)) && !(await there(p.locator('#kiln-toolbar'))));
    await o.retype(answer.ref, answer.value);
    s = await o.shows(answer.ref);
    check('answer: typed and kept', s?.text === answer.value && s.staged, J(s));
    await o.press(arrow);
    await p.waitForTimeout(400);
    check('its arrow shuts it again', !(await there(o.part(answer.ref))));
    await o.press(arrow);
    await p.waitForTimeout(400);
    s = [await o.shows(question.ref), await o.shows(answer.ref)];
    check('opened again: both edits are there', s[0]?.text === question.value && s[1]?.text === answer.value && s.every(x => x.staged), J(s));
    await o.shot('answer');
    check('one element of each for a screen reader to change', await p.locator(`[data-kiln-source="${question.ref}"], [data-kiln-source="${answer.ref}"]`).count() === 2);
  });

  await step(w, 'accordion', async () => {
    const head = p.getByRole('button', { name: 'Can I pay by card?' }).locator('svg');   // its words are typed in
    await o.press(head);
    await p.waitForTimeout(300);
    await o.retype(card.ref, card.value);
    await o.press(head);
    await p.waitForTimeout(300);
    check('accordion: it closes', !(await there(o.part(card.ref))));
    await o.press(head);
    await p.waitForTimeout(300);
    const s = await o.shows(card.ref);
    check('accordion: opened again, the edit is there', s?.text === card.value && s.staged, J(s));
  });

  await step(w, 'tabs', async () => {
    await o.retype(loaves.ref, loaves.value);
    const said = await p.locator('[role=tab], [role=tabpanel]').evaluateAll(els => els.filter(e => e.dataset.kilnSource).map(e => e.getAttribute('aria-label')));
    check('tabs: a screen reader hears what each one is', said.length === 4 && said.every(x => /^Edit ./.test(x)), J(said));
    await o.open(rollsTab.ref);
    await o.type(rollsTab.value);
    await o.done();
    await p.waitForTimeout(200);
    if (!(await there(o.part(rolls.ref)))) { await o.open(rollsTab.ref); await useIt(); }
    let s = [await o.shows(rollsTab.ref), await o.shows(rolls.ref)];
    check('tabs: a tab’s name typed, its panel shows its own words, unmarked', s[0]?.text === rollsTab.value && s[0].staged && s[1]?.text === rolls.was && !s[1].staged, J(s));
    await o.retype(rolls.ref, rolls.value);
    s = await o.shows(rolls.ref);
    check('tabs: the words of a panel that was shut at first', s?.text === rolls.value && s.staged, J(s));
    await o.open(app.edits[6].file + '#/tabsTrigger');
    await useIt();
    s = await o.shows(loaves.ref);
    await o.part(loaves.ref).focus();
    await p.keyboard.press('Enter');
    const typing = await o.shows(loaves.ref);
    await p.keyboard.press('Escape');
    check('tabs: Enter on a panel types in it, Esc leaves it', typing?.typing && !(await o.shows(loaves.ref)).typing, J(typing));
    check('tabs: back on the first, its edit is there', s?.text === loaves.value && s.staged && await there(o.part(loaves.ref)), J(s));
  });

  // The app's own file holds no words: the picture of the phone is made of the page as it is drawn.
  await step(w, 'on a phone', async () => {
    if (await there(p.locator('#kiln-toolbar'))) await o.done();
    if (o.phone) return;   // there the page itself shows it
    // A part of the page with a script of its own, and a film: neither may start again in the copy.
    await p.evaluate(() => {
      window.__made = 0;
      customElements.define('x-note', class extends HTMLElement { static observedAttributes = ['of']; constructor() { super(); window.__made++; } attributeChangedCallback() { window.__made++; } });
      const n = document.createElement('div');
      n.innerHTML = '<x-note of="a"></x-note><video autoplay loop src="/robots.txt?film"></video>';
      n.querySelector('video').muted = true;
      document.body.append(n);
    });
    await p.waitForTimeout(500);
    const made = await p.evaluate(() => window.__made), films = [];
    p.on('request', (r) => { if (/film/.test(r.url())) films.push(r.url()); });
    await o.press(p.locator('#kiln-publish-quick'));
    await o.press(p.locator('#kiln-pubsheet-phone'));
    await p.locator('.kiln-ps-phone--there iframe').waitFor({ timeout: 8000 });
    const seen = await p.locator('.kiln-ps-phone iframe').evaluate((f) => ({ text: f.contentDocument.body.innerText, kiln: f.contentDocument.querySelectorAll('#kiln-fab-wrap, #kiln-modal, script').length, wide: f.contentDocument.documentElement.clientWidth, font: f.contentWindow.getComputedStyle(f.contentDocument.body).fontFamily, scrolls: f.contentWindow.getComputedStyle(f.contentDocument.body).overflowY }));
    check('“See it on a phone” shows the page with the edits, without Kiln', [question, card, rollsTab, loaves].every(e => seen.text.includes(e.value)) && seen.text.includes('Bread') && !seen.kiln && seen.wide < 400 && /system-ui/.test(seen.font) && seen.scrolls !== 'hidden', J(seen));
    check('and nothing of the page runs a second time for it', made === 2 && await p.evaluate(() => window.__made) === made && !films.length, J([made, await p.evaluate(() => window.__made), films]));
    await o.shot('phone-picture');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    if (await there(p.locator('#kiln-modal'))) await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
  });

  await step(w, 'publish', async () => {
    if (await there(p.locator('#kiln-toolbar'))) await o.done();
    await o.press(p.getByText('Ask about a cake'));
    await useIt();
    check('(the dialog is open again)', await there(dialog));
    await o.publish();
    const sent = o.worker.commits.flatMap(c => c.edits.map(e => `${c.file}#${e.pointer} = ${e.value}`)).sort();
    const want = app.edits.map(e => `${e.file}#${e.pointer} = ${e.value}`).sort();
    check('Publish pressed while the dialog is open: every text to its place', J(sent) === J(want), J(sent));
    const before = o.worker.commits.flatMap(c => c.edits.map(e => [e.was, app.edits.find(x => x.pointer === e.pointer)?.was]));
    check('each with the words from before', before.every(([a, b]) => a === b), J(before.filter(([a, b]) => a !== b)));
    await p.waitForTimeout(5000);
    const wait = await o.status();
    check('not "Published" while the old build is served', wait && !/Published/.test(wait), wait);
    await server.stop();
    server = await serve(folder, 'build-new');
    let last = '';
    const until = Date.now() + 25000;
    while (Date.now() < until && !/Published/.test(last)) { await p.waitForTimeout(300); last = await o.status() || last; }
    check('"Published" once the new build is served', /Published/.test(last), last);
  });
  const errs = o.errors.filter(e => !/ERR_CONNECTION|Failed to fetch|NetworkError|Load failed/i.test(e));
  check('the whole visit: no console error, nothing outside', errs.length === 0 && o.outside.length === 0, [...errs, ...o.outside].join(' | '));
} finally { await w.close(); await server.stop(); }
console.log(w.bad() ? `${w.bad()} failed` : 'all well');
process.exit(w.bad() ? 1 : 0);
