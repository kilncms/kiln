/** kiln rescue --tell: how far a copy is, said to the service that waits for it (cli/tell.mjs). It never slows a copy down and never stops one. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { teller } from '../cli/tell.mjs';

const TMP = mkdtempSync(path.join(os.tmpdir(), 'kiln-tell-'));
after(() => rmSync(TMP, { recursive: true, force: true }));
const WORD = 'ab'.repeat(32), TO = 'https://auth.example/cloud/convert/progress';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

test('tell: one message at a time, the newest numbers when the time is up, and one more at once when the stage changes', async () => {
  const sent = [], t0 = Date.now();
  const t = teller({ to: TO, word: WORD, every: 200, send: async (to, o) => { sent.push({ at: Date.now() - t0, to, ...JSON.parse(o.body), method: o.method, redirect: o.redirect, limited: !!o.signal }); return new Response('{}'); } });
  const alive = setTimeout(() => {}, 5000);   // (the timer of the teller keeps nothing running)
  for (let n = 1; n <= 30; n++) t.say('reading', n, 30);
  assert.equal(sent.length, 1);
  assert.deepEqual({ ...sent[0], at: 0 }, { at: 0, to: TO, say: WORD, doing: 'reading', done: 1, of: 30, method: 'POST', redirect: 'error', limited: true });
  await sleep(320);
  assert.deepEqual(sent.map(m => m.done), [1, 30], 'what was said in between is left out');
  assert.ok(sent[1].at >= 195, `not before the time was up (${sent[1].at} ms)`);
  t.say('reading', 31, 30);
  t.say('files', 0, 9);
  assert.deepEqual(sent.slice(2).map(m => [m.doing, m.done, m.of]), [['files', 0, 9]], 'a new stage is said at once, and the old one\'s last number not after it');
  await sleep(320);
  assert.equal(sent.length, 3);
  t.say('files', 6000.7, NaN);
  await sleep(320);
  assert.deepEqual([sent[3].done, sent[3].of], [5000, 0], 'only numbers the service takes');
  clearTimeout(alive);
});

test('tell: whatever goes wrong with a message is nobody\'s fault, and without a word or a safe address nothing is sent', async () => {
  let asked = 0;
  for (const send of [() => { asked++; throw new Error('no'); }, async () => { asked++; throw new Error('no'); }, () => { asked++; return new Promise(() => {}); }, async () => { asked++; return new Response('no', { status: 500 }); }]) {
    assert.equal(teller({ to: TO, word: WORD, send }).say('reading', 1, 2), undefined);
  }
  await sleep(20);
  assert.equal(asked, 4);
  for (const o of [{ to: TO }, { word: WORD }, { to: true, word: WORD }, { to: 'http://auth.example/x', word: WORD }, { to: 'file:///etc/passwd', word: WORD }]) teller({ ...o, send: () => { asked++; } }).say('reading', 1, 2);
  assert.equal(asked, 4);
});

/** A small site, and a place to tell that answers as `how` says. */
async function world(how) {
  const told = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/tell') {
      let body = '';
      req.on('data', d => { body += d; }).on('end', () => { told.push(JSON.parse(body)); if (how === 'hangs') return; if (how === 'breaks') { req.socket.destroy(); return; } res.writeHead(how === 'refuses' ? 404 : 200).end('{}'); });
      return;
    }
    const n = /^\/(?:p(\d)\/?)?$/.exec(req.url);
    if (n) { res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>Page ${n[1] || 'home'}</title><h1>Words of page ${n[1] || 'home'}</h1><p>Some more of them, so that the page is not blank.</p><img src="/a.png" alt="">${[1, 2, 3].map(i => `<a href="/p${i}/">Page ${i}</a>`).join(' ')}`); return; }
    if (req.url === '/a.png') { res.writeHead(200, { 'content-type': 'image/png' }).end('png'); return; }
    res.writeHead(404).end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { told, at: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections?.(); server.close(); } };
}
const rescue = (args, env = {}) => new Promise((done) => {
  const t0 = Date.now(), child = spawn(process.execPath, [fileURLToPath(new URL('../cli/index.mjs', import.meta.url)), 'rescue', ...args], { env: { ...process.env, KILN_TELEMETRY: 'off', ...env } });
  let out = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  child.on('close', code => done({ code, out, ms: Date.now() - t0 }));
});

for (const how of ['answers', 'refuses', 'breaks', 'hangs']) {
  test(`tell: a copy is whole when the place it tells ${how}, says each stage in turn, and never prints the word`, { timeout: 60000 }, async () => {
    const w = await world(how), dir = path.join(TMP, how);
    try {
      const r = await rescue([w.at, `--out=${dir}`, '--delay=60', '--no-check', `--tell=${w.at}/tell`], { KILN_TELL_WORD: WORD });
      assert.equal(r.code, 0, r.out);
      for (const f of ['index.html', 'p1/index.html', 'p3/index.html']) assert.match(readFileSync(path.join(dir, f), 'utf8'), /Words of page/);
      assert.equal(r.out.includes(WORD), false);
      // (so small a copy ends a moment after "putting", and the run does not wait for that message to go)
      assert.deepEqual(w.told.map(t => t.doing).filter(d => d !== 'putting'), ['reading', 'files']);
      assert.deepEqual(w.told[0], { say: WORD, doing: 'reading', done: 1, of: 0 }, 'how many there are is not known before the first page is read');
      if (how === 'hangs') assert.ok(r.ms < 4000 + 8000, `${r.ms} ms`);
    } finally { w.close(); }
  });
}
