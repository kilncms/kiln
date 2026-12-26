/**
 * What people left on a page goes along when the page gets another address:
 * who may edit it, its comments, the suggestions that wait and the changes
 * that are scheduled (POST /page/moved, the site's owner only).
 *
 * All of it is filed by the page's file. The editor asks for it once the
 * change of the site is made (src/editor/move-page.js), a part at a time, so
 * that no request reads more of the store than one may: `next` in the answer
 * is what to ask for then. Asked twice, the second time finds nothing to do.
 *
 * Suggestions that are decided stay as they are: they are a record, and the
 * page's old address leads on. An invited editor who had the page keeps
 * exactly that page, and one who had the folder it was in keeps the folder and
 * gets the page beside it; nobody gets more than that.
 *
 * `t` holds the store's own ways (index.js), so that this file has none.
 */
const COMMENTS_AT_ONCE = 200;      // three questions to the store each
const SUGGESTIONS_AT_ONCE = 400;
const TOGETHER = 25;

const bare = (p) => String(p).replace(/^\/+/, '').replace(/\/+$/, '');

/** Somebody's pages once `from` is at `to`; the very same list when nothing changes. */
export function pathsMoved(paths, from, to, pathInScope) {
  if (!Array.isArray(paths) || !paths.length || !pathInScope(from, paths)) return paths;
  const out = [...new Set(paths.map(p => (bare(p) === from ? to : p)))];
  if (!pathInScope(to, out)) out.push(to);
  return out.length === paths.length && out.every((p, i) => p === paths[i]) ? paths : out;
}

const inPieces = async (list, fn) => { for (let i = 0; i < list.length; i += TOGETHER) await Promise.all(list.slice(i, i + TOGETHER).map(fn)); };

/** One part: { moved, next }. `next` is null when all of it is done. */
export async function carryAlong(env, { repo, from, to, part = 'people', skip = 0 }, t) {
  let moved = 0;
  if (part === 'people') {
    const home = await t.peopleHome(env, repo);
    await t.withPeopleLock(env, home, async () => {
      const people = await t.getPeople(env, home), now = people.map(p => { const paths = pathsMoved(p.paths, from, to, t.pathInScope); return paths === p.paths ? p : { ...p, paths }; });
      moved = now.filter((p, i) => p !== people[i]).length;
      if (moved) await env.KILN.put(`people:${home}`, JSON.stringify(now));
    });
    for (const { key, record } of await t.tokensOf(env, repo)) {
      const v = await env.KILN.get(key, 'json'), paths = v && pathsMoved(v.paths, from, to, t.pathInScope);
      if (!v || paths === v.paths) continue;
      const keep = await expiryOf(env, key, t);
      if (keep === null) continue;
      await env.KILN.put(key, JSON.stringify({ ...v, paths }), { metadata: { repo: record.repo }, ...keep });
      moved++;
    }
    return { moved, next: { part: 'comments' } };
  }
  const { home, names } = await t.shelf(env, repo);
  if (part === 'comments') {
    const { entries } = await t.shelfEntries(env, names, name => t.commentKey(name, from, ''), COMMENTS_AT_ONCE);
    await inPieces(entries, async (e) => {
      const v = await t.shelfRead(env, e), key = t.commentKey(home, to, e.key.slice(e.key.lastIndexOf(':') + 1));
      const keep = e.ends ? await expiryOf(env, e.key, t) : {};
      if (!v || keep === null) return;
      await env.KILN.put(key, JSON.stringify({ ...v, page: to }), keep);
      for (const old of new Set([e.key, e.home])) if (old && old !== key) await env.KILN.delete(old);
      moved++;
    });
    await t.waitingMoved(env, { names: [repo, ...names], from, to });
    return { moved, next: moved && entries.length >= COMMENTS_AT_ONCE ? { part: 'comments' } : { part: 'suggestions', skip: 0 } };
  }
  if (part === 'suggestions') {
    const open = (await t.shelfEntries(env, names, name => `sug:${name}:`, Infinity)).entries.filter(e => !e.ends);
    await inPieces(open.slice(skip, skip + SUGGESTIONS_AT_ONCE), async (e) => {
      const v = await t.shelfRead(env, e);
      if (!v || v.status !== 'open' || v.page !== from) return;
      const key = `sug:${home}:${e.key.slice(e.key.lastIndexOf(':') + 1)}`;
      await env.KILN.put(key, JSON.stringify({ ...v, page: to }));
      if (e.key !== key) await env.KILN.delete(e.key);
      moved++;
    });
    return { moved, next: skip + SUGGESTIONS_AT_ONCE < open.length ? { part: 'suggestions', skip: skip + SUGGESTIONS_AT_ONCE } : { part: 'schedules' } };
  }
  const mine = new Set([repo, ...names]);
  let cursor;
  do {
    const page = await env.KILN.list({ prefix: 'sched:', cursor });
    for (const k of page.keys) {
      const v = await env.KILN.get(k.name, 'json');
      if (!v || !mine.has(v.repo) || v.kind === 'source' || v.path !== from) continue;
      const keep = t.keepExpiry(k);
      if (keep === null) continue;
      await env.KILN.put(k.name, JSON.stringify({ ...v, path: to, desc: v.desc === from ? to : v.desc }), keep);
      moved++;
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return { moved, next: null };
}

/** How long a key still lives, for writing it again: {} for one with no end, null for one that ends now. */
async function expiryOf(env, key, t) {
  const k = (await env.KILN.list({ prefix: key })).keys.find(x => x.name === key);
  const keep = k && t.keepExpiry(k);
  return keep === undefined ? {} : keep;
}
