/**
 * A repository held in memory, for the tests of tools that read several files
 * and then write them (menu-save, find-replace, commitFresh). It answers the
 * requests the editor makes the way GitHub does, in the two things that matter
 * here: a file or a listing asked for at a commit is that commit's, whatever
 * the branch has become since, and a branch is moved only to a commit built on
 * where it is (anything else is a 422, "Update is not a fast forward").
 */
import { createHash } from 'node:crypto';
import { encodeContent } from '../src/github.js';

export const shaOf = (text) => createHash('sha1').update(text).digest('hex');

export function repoInMemory(files) {
  const calls = [];
  const trees = new Map([['t0', new Map(Object.entries(files))]]);
  const commits = new Map([['c0', { tree: 't0' }]]);
  let head = 'c0', n = 0, refuse = null, before = null;
  const at = (ref) => trees.get(trees.has(ref) ? ref : commits.get(ref === 'main' ? head : ref).tree);
  const live = () => at('main');
  /** Somebody else publishes a page: a commit of their own on the branch. */
  const publish = (path, text) => { const next = new Map(live()); if (text === null) next.delete(path); else next.set(path, text); const t = `t${++n}`; trees.set(t, next); const c = `c${++n}`; commits.set(c, { tree: t, parents: [head] }); head = c; };
  const gh = {
    async request(method, path, body) {
      if (before) await before({ method, path, nth: calls.length + 1 });
      calls.push({ method, path, body });
      if (refuse && refuse({ method, path, nth: calls.length })) {
        throw Object.assign(new Error('GitHub 429: '), { status: 429, data: { error: 'Too much was asked of the Kiln service from here in the last minute. Please wait a minute, then try again.', code: 'too_often', retry_after: 60 } });
      }
      let m;
      if (method === 'GET' && (m = /\/git\/trees\/(\w+)\?recursive=1$/.exec(path))) {
        return { tree: [...at(m[1])].map(([p, text]) => ({ type: 'blob', path: p, sha: shaOf(text) })).concat([{ type: 'tree', path: 'pages', sha: 'dir' }]) };
      }
      if (method === 'GET' && (m = /\/contents\/(.+)\?ref=(\w+)/.exec(path))) {
        const text = at(m[2]).get(decodeURIComponent(m[1]));
        if (text === undefined) throw Object.assign(new Error('GitHub 404: Not Found'), { status: 404 });
        return { content: encodeContent(text), sha: shaOf(text) };
      }
      if (method === 'GET' && /\/git\/ref\/heads%2Fmain$/.test(path)) return { object: { sha: head } };
      if (method === 'GET' && (m = /\/git\/commits\/(\w+)$/.exec(path))) return { tree: { sha: commits.get(m[1]).tree } };
      if (method === 'POST' && /\/git\/trees$/.test(path)) {
        const next = new Map(trees.get(body.base_tree));
        for (const e of body.tree) next.set(e.path, e.content);
        const sha = `t${++n}`; trees.set(sha, next); return { sha };
      }
      if (method === 'POST' && /\/git\/commits$/.test(path)) { const sha = `c${++n}`; commits.set(sha, { tree: body.tree, parents: body.parents, message: body.message }); return { sha }; }
      if (method === 'PATCH' && /\/git\/refs\/heads%2Fmain$/.test(path)) {
        if (commits.get(body.sha).parents[0] !== head) throw Object.assign(new Error('GitHub 422: Update is not a fast forward'), { status: 422, data: { message: 'Update is not a fast forward' } });
        head = body.sha; return {};
      }
      throw Object.assign(new Error(`unexpected ${method} ${path}`), { status: 500 });
    },
  };
  return { gh, calls, live, head: () => head, commits, publish, refuseWhen(fn) { refuse = fn; }, beforeEach(fn) { before = fn; } };
}
