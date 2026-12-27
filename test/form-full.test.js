// What a form's owner is told about people who could not send it: a page left behind, and a form that is full.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const sent = [];
const open = async () => {
  const env = cloudEnv(fakeKV(), { FORMS: 'on', PROBLEM_TALLY: 'on', FORMS_TURNSTILE_SECRET: 'fts', FORMS_TURNSTILE_SITE_KEY: 'k', NOTIFY: { send: async (m) => { sent.push(m); return {}; } }, CUSTOMER_MAIL_FROM: 'hello@example.com', CLOUD_DASHBOARD: 'https://app.example' });
  addSite(env); env.kiln_cloud.exec("UPDATE accounts SET email_confirmed_at = 1 WHERE id = 'acct-1'");
  const dash = (m, p, b) => worker.fetch(new Request(`https://worker.example${p}`, { method: m, headers: { Origin: 'https://app.example', Authorization: 'Bearer tok', ...(b ? { 'Content-Type': 'application/json' } : {}) }, body: b ? JSON.stringify(b) : undefined }), env).then((r) => r.json());
  const form = (await dash('POST', '/cloud/forms', { site: 'site-1', form: { name: 'Contact', fields: [{ name: 'name', label: 'Your name', type: 'text', required: true }] } })).form;
  return { env, dash, form, shown: async () => (await dash('GET', '/cloud/forms?site=site-1')) };
};

test('a stranger without the page cannot make the owner read that hundreds were turned away', { skip: d1Skip }, async () => {
  const { env, form, shown } = await open();
  for (let i = 0; i < 40; i++) {
    const r = await worker.fetch(new Request(`https://worker.example/f/${form.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ _kiln_v: 'deadbeef', x: '1' }) }), env);
    assert.equal(r.status, 400);
  }
  assert.equal((await shown()).forms[0].behind.count, 3, 'one connection counts three times an hour at most');
});

test('a form that is full for the day says so to its owner', { skip: d1Skip }, async () => {
  const { env, form, shown } = await open();
  await withFetch(async (u) => u.includes('siteverify') ? new Response(JSON.stringify({ success: true, hostname: 'worker.example', action: 'kiln-form', cdata: form.id })) : undefined, async () => {
    const send = (ip) => worker.fetch(new Request(`https://worker.example/f/${form.id}`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://club.example', 'CF-Connecting-IP': ip }, body: JSON.stringify({ name: 'Grace', 'cf-turnstile-response': 't' }) }), env);
    let took = 0;
    for (let i = 0; i < 200; i++) if ((await send(`203.0.113.${1 + Math.floor(i / 10)}`)).ok) took++;
    assert.equal(took, 200);
    assert.equal((await shown()).forms[0].full.count, 0, 'nobody was turned away yet');
    for (let i = 0; i < 4; i++) assert.equal((await send(`198.51.100.${i + 1}`)).status, 429);
    const told = await shown();
    assert.equal(told.forms[0].full.count, 4);
    assert.equal(told.most_a_day, 200);
  });
});
