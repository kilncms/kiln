/**
 * A small site on a pretend GitHub, for the tests of API tokens: one that
 * keeps what is written to it, so a test can say what is on the page after a
 * publish, an approval or a refusal. Not a test file itself.
 */
import { createHash } from 'node:crypto';
import { REPO, ORIGIN, b64, call, fakeKV, jsonRes, withFetch } from './worker-harness.js';

export const OWNER = { Authorization: 'Bearer owner-token' };
export const PAGE = '<!doctype html><html><body>\n<h1 data-cms="hero.title">Fresh bread</h1>\n<p data-cms="hero.lead">Baked every morning.</p>\n'
  + '<a data-cms="hero.cta" data-cms-attr="href" href="/order">Order</a>\n<img data-cms="hero.img" data-cms-attr="src" src="/a.jpg" alt="Loaves">\n<p data-cms="foot">Closed on Mondays</p>\n</body></html>';

const shaOf = (text) => createHash('sha1').update(text).digest('hex');

export function world({ files = { 'index.html': PAGE, 'menu/index.html': PAGE }, kv = {} } = {}) {
  const pages = new Map(Object.entries(files));
  const w = {
    pages,
    commits: [],
    down: false,             // GitHub cannot be read
    behind: null,            // { path, text, times }: GitHub answers with an older file this many times more
    beforePut: null,         // runs once, just before a write is looked at: somebody else's publish
    env: { ALLOWED_ORIGINS: ORIGIN, KILN: fakeKV({ [`itok:${REPO}`]: 'installation-token', ...kv }) },
  };
  const handler = (url, init) => {
    const u = new URL(url);
    if (u.host !== 'api.github.com') return undefined;
    const as = String(init.headers?.Authorization || '');
    if (!/ (owner-token|installation-token)$/.test(as)) return jsonRes({ message: 'Bad credentials' }, 401);
    if (u.pathname === `/repos/${REPO}`) return jsonRes({ id: 7, full_name: REPO, default_branch: 'main', permissions: { push: true, admin: true } });
    if (u.pathname.startsWith(`/repos/${REPO}/git/trees/`)) return jsonRes({ tree: [...pages.keys()].map(path => ({ type: 'blob', path })) });
    const at = `/repos/${REPO}/contents/`;
    if (!u.pathname.startsWith(at)) return undefined;
    const path = decodeURIComponent(u.pathname.slice(at.length));
    if (init.method === 'GET') {
      if (w.down) return jsonRes({ message: 'trouble' }, 500);
      if (w.behind?.path === path && w.behind.times-- > 0) return jsonRes({ path, sha: shaOf(w.behind.text), encoding: 'base64', content: b64(w.behind.text) });
      return pages.has(path) ? jsonRes({ path, sha: shaOf(pages.get(path)), encoding: 'base64', content: b64(pages.get(path)) }) : undefined;
    }
    if (w.beforePut) { const f = w.beforePut; w.beforePut = null; f(); }
    const body = JSON.parse(init.body);
    if (body.sha !== shaOf(pages.get(path) || '')) return jsonRes({ message: `${path} does not match ${body.sha}` }, 409);
    pages.set(path, Buffer.from(body.content, 'base64').toString('utf8'));
    w.commits.push({ path, message: body.message, author: body.author });
    return jsonRes({ commit: { sha: 'c'.repeat(40), html_url: `https://github.com/${REPO}/commit/c` } });
  };
  w.run = (fn) => withFetch(handler, fn);
  w.ask = (method, path, body, headers = {}) => call(w.env, method, path, { session: null, headers, ...(body !== undefined && { body }) });
  w.owner = (method, path, body) => w.ask(method, path, body, OWNER);
  w.token = async (over = {}) => {
    const r = await w.owner('POST', '/admin/api-tokens', { repo: REPO, name: 'Claude for the menu', ...over });
    return { status: r.status, json: r.json, secret: r.json.token, id: r.json.record?.id, as: { Authorization: `Bearer ${r.json.token}` } };
  };
  w.edit = (tok, body) => w.ask('PATCH', '/api/v1/edits', body, tok.as);
  w.fields = async (tok, path = '/') => (await w.ask('GET', `/api/v1/fields?path=${encodeURIComponent(path)}`, undefined, tok.as)).json.fields;
  w.decide = (id, body) => w.owner('POST', '/suggestions/decide', { repo: REPO, id, ...body });
  w.list = async () => (await w.owner('GET', `/suggestions?repo=${encodeURIComponent(REPO)}`)).json;
  w.stored = (prefix = 'sug:') => [...w.env.KILN.map].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => ({ k, v: JSON.parse(v) }));
  w.becomes = (path, from, to) => pages.set(path, pages.get(path).replace(from, to));
  return w;
}

/** A token as it was stored before tokens had a kind. */
export function oldToken(over = {}) {
  const secret = 'd'.repeat(64);
  return { as: { Authorization: `Bearer ${secret}` },
    kv: { [`atok:${createHash('sha256').update(secret).digest('hex')}`]: { id: 'abcd1234', repo: REPO, name: 'newsletter', paths: [''], keys: [], readonly: false, created: 1, exp: null, rid: 7, ...over } } };
}
