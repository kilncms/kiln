/**
 * A removal and a save made at the same moment on one repository's People
 * (index.js savePerson and takePersonOff, behind the editor's POST
 * /admin/people and /admin/people/remove and the dashboard's POST
 * /cloud/sites/people and /cloud/sites/people/remove) never undo each other:
 * the person removed stays removed and the change saved stays. Each answers
 * as it did, and nothing is left behind once both are done.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch, jsonRes, ORIGIN } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';

const REPO = 'acme/site';
const PAT = { email: 'pat@example.org', name: 'Pat', role: 'editor', days: 30, paths: [''] };
const MEL = { email: 'mel@example.org', name: 'Mel', role: 'editor', days: 30, paths: [''] };

/** A KV that takes a moment with a People list, as KV does: a read comes back with the list as it was when asked,
 *  and a write lands a little later. Two requests at once both read the list before either write lands. */
function slowKV(seed) {
  const kv = fakeKV(seed);
  const get = kv.get.bind(kv), put = kv.put.bind(kv);
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  kv.get = async (key, type) => {
    const value = await get(key, type);
    if (String(key).startsWith('people:')) await wait(5);
    return value;
  };
  kv.put = async (key, value, opts) => {
    if (String(key).startsWith('people:')) await wait(40);
    return put(key, value, opts);
  };
  return kv;
}
/** GitHub says the caller may push to the repository asked about. */
const github = async (url) => {
  const m = /^https:\/\/api\.github\.com\/repos\/([\w.-]+\/[\w.-]+)$/.exec(url);
  return m ? jsonRes({ id: 7, full_name: m[1], permissions: { push: true, pull: true } }) : undefined;
};
const post = async (env, path, body, { token = 'gho_owner', origin = ORIGIN } = {}) => {
  const res = await worker.fetch(new Request(`https://worker.example${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }), env);
  return { status: res.status, json: await res.json().catch(() => null) };
};
const stored = (kv, repo) => JSON.parse(kv.map.get(`people:${repo}`) || '[]');
const byEmail = (list) => Object.fromEntries(list.map(p => [p.email, p]));

test('people, in the editor: a removal and a save at the same moment keep both, in either order, and answer as before', async () => {
  for (const removalFirst of [true, false]) {
    const kv = slowKV({ [`people:${REPO}`]: [PAT, MEL] });
    const env = { ALLOWED_ORIGINS: ORIGIN, KILN: kv };
    const keys = () => [...kv.map.keys()].filter(k => !/^(rid|rname):/.test(k)).sort();
    const before = keys();
    const [a, b] = await withFetch(github, () => {
      const remove = () => post(env, '/admin/people/remove', { repo: REPO, email: PAT.email });
      const save = () => post(env, '/admin/people', { repo: REPO, email: MEL.email, name: 'Mel', role: 'editor', days: 90, paths: ['blog'] });
      return Promise.all(removalFirst ? [remove(), save()] : [save(), remove()]);
    });
    const [removed, saved] = removalFirst ? [a, b] : [b, a];
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.json, { ok: true });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.json, { ok: true, person: { email: MEL.email, name: 'Mel', role: 'editor', days: 90, paths: ['blog'] } });
    const people = byEmail(stored(kv, REPO));
    assert.equal(PAT.email in people, false, `the removed person stays removed (removal ${removalFirst ? 'first' : 'second'})`);
    assert.deepEqual(people[MEL.email], { email: MEL.email, name: 'Mel', role: 'editor', days: 90, paths: ['blog'] }, 'the saved change stays');
    assert.deepEqual(keys(), before, 'nothing is left behind');
  }
});

test('people, in the editor: two removals and two saves at once all stay', async () => {
  const ADA = { email: 'ada@example.org', name: 'Ada', role: 'member', days: 0 };
  const kv = slowKV({ [`people:${REPO}`]: [PAT, MEL, ADA] });
  const env = { ALLOWED_ORIGINS: ORIGIN, KILN: kv };
  const out = await withFetch(github, () => Promise.all([
    post(env, '/admin/people/remove', { repo: REPO, email: PAT.email }),
    post(env, '/admin/people', { repo: REPO, email: 'new@example.org', role: 'member', days: 0 }),
    post(env, '/admin/people/remove', { repo: REPO, email: ADA.email }),
    post(env, '/admin/people', { repo: REPO, email: MEL.email, role: 'member', days: 0 }),
  ]));
  for (const r of out) assert.equal(r.status, 200);
  assert.deepEqual(stored(kv, REPO).map(p => `${p.email} ${p.role}`).sort(), ['mel@example.org member', 'new@example.org member']);
});

test('people, the dashboard and the editor: a removal from one and a save from the other at the same moment keep both', { skip: d1Skip }, async () => {
  for (const [removeFrom, saveFrom] of [['dashboard', 'editor'], ['editor', 'dashboard'], ['dashboard', 'dashboard']]) {
    const kv = slowKV();
    const env = cloudEnv(kv);
    addSite(env, { id: 'site-ada', repo: 'ada/club', origin: 'https://club.example', status: 'active' });
    kv.map.set('people:ada/club', JSON.stringify([PAT, MEL]));
    const keys = () => [...kv.map.keys()].filter(k => !/^(rid|rname):/.test(k)).sort();
    const before = keys();
    const editor = (path, body) => post(env, path, { repo: 'ada/club', ...body }, { token: 'gho_x', origin: 'https://club.example' });
    const dashboard = (path, body) => post(env, path, { id: 'site-ada', ...body }, { token: 'tok', origin: 'https://app.example' });
    const [removed, saved] = await withFetch(github, () => Promise.all([
      (removeFrom === 'editor' ? editor('/admin/people/remove', { email: PAT.email }) : dashboard('/cloud/sites/people/remove', { email: PAT.email })),
      (saveFrom === 'editor' ? editor('/admin/people', { email: MEL.email, name: 'Mel', role: 'editor', days: 90, paths: ['blog'] })
        : dashboard('/cloud/sites/people', { email: MEL.email, days: 90, paths: ['blog'] })),
    ]));
    assert.equal(removed.status, 200, `${removeFrom} removal: ${JSON.stringify(removed.json)}`);
    assert.equal(saved.status, 200, `${saveFrom} save: ${JSON.stringify(saved.json)}`);
    assert.equal(saved.json.person.days, 90);
    const people = byEmail(stored(kv, 'ada/club'));
    assert.equal(PAT.email in people, false, `removed from the ${removeFrom}, saved from the ${saveFrom}: the removed person stays removed`);
    assert.equal(people[MEL.email].days, 90, 'the saved change stays');
    assert.deepEqual(people[MEL.email].paths, ['blog']);
    assert.deepEqual(keys(), before, 'nothing is left behind');
  }
});
