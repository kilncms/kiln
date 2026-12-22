/**
 * GitHub asked for a person's token (worker/github-token.js). On 2026-12-22
 * GitHub turned one person's sign-in away five times in a row, twenty askings
 * in half a minute, because of the address the service went out by; asked from
 * other cities it answered in the same second.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { askForToken, CITIES } from '../worker/github-token.js';
import { OtherCity } from '../worker/other-city/index.js';
import { isCloudAdmin } from '../worker/cloud.js';
import { fakeKV, withFetch, jsonRes, ORIGIN, REPO } from './worker-harness.js';

const TOKEN = 'https://github.com/login/oauth/access_token';
const BUSY = { code: '429', message: 'Access to this site has been restricted. Please wait a few minutes before you try again.' };
const APP = { client_id: 'cid', client_secret: 'sec' };
const sleeper = () => { const slept = []; return { slept, sleep: async (ms) => { slept.push(ms); } }; };
/** The binding as Cloudflare gives it: each name stands in the city it was first asked for in. */
const elsewhere = (answer) => {
  const asked = [];
  return { asked, idFromName: (n) => n, get: (id, { locationHint }) => ({ fetch: async (url, init) => {
    const body = JSON.parse(init.body); asked.push({ id, city: locationHint, body });
    return new Response(JSON.stringify(await answer(locationHint, body)));
  } }) };
};

test('GitHub turns this city away: the next one is asked at once, nobody waits, and the token comes back', async () => {
  const { slept, sleep } = sleeper();
  const e = { ELSEWHERE: elsewhere((city) => (city === CITIES[0] ? { status: 429, tok: BUSY } : { status: 200, tok: { access_token: 'ghu_1' } })) };
  const out = await withFetch(async () => jsonRes(BUSY, 429), async (calls) => ({ ...(await askForToken(e, APP, { code: 'c1' }, { sleep })), calls }));
  assert.deepEqual([out.tok.access_token, out.tries, out.from, out.calls.length, slept], ['ghu_1', 3, CITIES[1], 1, []]);
  assert.deepEqual(e.ELSEWHERE.asked.map(a => a.city), CITIES.slice(0, 2));
  assert.deepEqual(e.ELSEWHERE.asked[0].body, { ...APP, code: 'c1' }, 'the same question');
});

test('a first answer about the code, or a token, is the answer: no other city is asked', async () => {
  for (const tok of [{ access_token: 'ghu_1' }, { error: 'bad_verification_code' }]) {
    const e = { ELSEWHERE: elsewhere(() => assert.fail('asked elsewhere')) };
    const out = await withFetch(async () => jsonRes(tok), () => askForToken(e, APP, { code: 'c1' }));
    assert.deepEqual([out.tok, out.tries, out.from], [tok, 1, 'here']);
  }
  // And one from another city about the code ends it there.
  const e = { ELSEWHERE: elsewhere(() => ({ status: 200, tok: { error: 'bad_verification_code' } })) };
  const out = await withFetch(async () => jsonRes(BUSY, 429), () => askForToken(e, APP, { code: 'c1' }));
  assert.deepEqual([out.tok.error, out.tries], ['bad_verification_code', 2]);
});

test('every city turned away: asked again a little later, four rounds and no more; a city that breaks is passed over', async () => {
  const { slept, sleep } = sleeper();
  const e = { ELSEWHERE: elsewhere((city) => { if (city === CITIES[2]) throw new Error('internal error'); return { status: 429, tok: BUSY }; }) };
  const out = await withFetch(async () => jsonRes(BUSY, 429), async (calls) => ({ ...(await askForToken(e, APP, { code: 'c1' }, { sleep })), calls }));
  assert.deepEqual([out.status, out.tok.access_token, out.calls.length, e.ELSEWHERE.asked.length, slept], [429, undefined, 4, 4 * CITIES.length, [400, 1000, 2000]]);
});

test('a renewal goes to another city only while GitHub says "not now", and is never sent twice when its answer was lost', async () => {
  const body = { grant_type: 'refresh_token', refresh_token: 'ghr_1' };
  let e = { ELSEWHERE: elsewhere(() => ({ status: 200, tok: { access_token: 'ghu_2', refresh_token: 'ghr_2' } })) };
  let out = await withFetch(async () => jsonRes(BUSY, 429), () => askForToken(e, APP, body, { once: true }));
  assert.deepEqual([out.tok.refresh_token, out.tries], ['ghr_2', 2]);
  for (const lost of [() => { throw new TypeError('fetch failed'); }, () => new Response('<html>Bad gateway</html>', { status: 502 })]) {
    e = { ELSEWHERE: elsewhere(() => assert.fail('sent twice')) };
    out = await withFetch(async () => lost(), () => askForToken(e, APP, body, { once: true }));
    assert.deepEqual([out.tok, out.tries], [{}, 1]);
  }
  e = { ELSEWHERE: elsewhere(() => { throw new Error('internal error'); }) };
  out = await withFetch(async () => jsonRes(BUSY, 429), () => askForToken(e, APP, body, { once: true }));
  assert.deepEqual([out.tries, e.ELSEWHERE.asked.length], [2, 1], 'an answer lost in another city ends it too');
});

test('the other city asks GitHub the question it was given and hands the answer back as it came', async () => {
  const there = new OtherCity();
  const ask = () => there.fetch(new Request('https://elsewhere.invalid/', { method: 'POST', body: JSON.stringify({ ...APP, code: 'c1' }) })).then(r => r.json());
  await withFetch(async () => jsonRes({ access_token: 'ghu_1' }), async (calls) => {
    assert.deepEqual(await ask(), { status: 200, tok: { access_token: 'ghu_1' } });
    assert.deepEqual([calls[0].url, calls[0].body], [TOKEN, { ...APP, code: 'c1' }]);
  });
  await withFetch(async () => new Response('<html>', { status: 503 }), async () => assert.deepEqual(await ask(), { status: 503, tok: {} }));
  await withFetch(async () => { throw new TypeError('fetch failed'); }, async () => assert.deepEqual(await ask(), { status: 0, tok: {} }));
});

test('GitHub is busy when a kept sign-in is renewed: the person is not signed out, and a real no still ends it', async () => {
  const e = { ALLOWED_ORIGINS: ORIGIN, KILN: fakeKV({ 'app:creds': { app_id: 1, slug: 'kiln-cms', ...APP }, 'sid:s1': { refresh_token: 'ghr_1' } }) };
  const renew = () => worker.fetch(new Request('https://worker.example/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ sid: 's1' }) }), e);
  let res = await withFetch(async () => jsonRes(BUSY, 429), renew);
  assert.equal(res.status, 503);
  assert.ok(e.KILN.map.has('sid:s1'), 'the sign-in stands');
  // The same when the body carries an `error`: a 429 or a 5xx is about GitHub, never about the sign-in.
  for (const [status, body] of [[429, { error: 'too many requests' }], [500, { status: 500, error: 'Internal Server Error' }], [503, { error: 'unavailable' }]]) {
    res = await withFetch(async () => jsonRes(body, status), renew);
    assert.deepEqual([res.status, await res.json()], [503, { error: 'refresh_unavailable' }], String(status));
    assert.ok(e.KILN.map.has('sid:s1'), String(status));
  }
  res = await withFetch(async () => jsonRes({ error: 'bad_refresh_token' }), renew);
  assert.equal(res.status, 401);
  assert.equal(e.KILN.map.has('sid:s1'), false);
});

test('the operator by Google: only Google\'s own number for the one account set, never an address, a login or an emailed link', () => {
  const env = { CLOUD_ADMIN_ID: '42', CLOUD_ADMIN: 'ada', CLOUD_ADMIN_GOOGLE: '111222333444555666777' };
  const google = (sub, more = {}) => ({ account_id: 'a', login: null, uid: null, google: { sub, email: 'ada@example.com' }, ...more });
  assert.equal(isCloudAdmin(google('111222333444555666777'), env), true);
  assert.equal(isCloudAdmin(google('999'), env), false);
  assert.equal(isCloudAdmin(google('999', { login: 'ada', uid: 42 }), env), false, 'a Google session of somebody else that connected GitHub since');
  assert.equal(isCloudAdmin(google(undefined), env), false);
  assert.equal(isCloudAdmin(google('111222333444555666777', { byEmail: { email: 'ada@example.com' } }), env), false);
  for (const unset of ['', undefined, 'ada@example.com', '*']) assert.equal(isCloudAdmin(google(unset), { ...env, CLOUD_ADMIN_GOOGLE: unset }), false, String(unset));
  assert.equal(isCloudAdmin({ login: 'ada', uid: 42 }, env), true, 'the GitHub person as before');
});
