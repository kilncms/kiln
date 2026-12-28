/**
 * GitHub transport + file operations for Kiln.
 *
 * Two transports, one interface:
 *   direct — admin with a GitHub App user token; browser → api.github.com
 *   proxy  — invited editor (Google sign-in); browser → kiln-auth worker /gh/* → GitHub
 *            (the worker holds the App installation token and enforces a
 *             per-session repo + path allowlist)
 */

export function makeGh(opts) {
  const { fetchImpl = globalThis.fetch } = opts;

  async function request(method, path, body) {
    let url, headers;
    if (opts.mode === 'proxy') {
      url = `${opts.worker}/gh${path}`;
      headers = { 'X-Kiln-Session': opts.session };
    } else {
      url = `https://api.github.com${path}`;
      headers = { Authorization: `Bearer ${opts.token()}` };
    }
    headers.Accept = 'application/vnd.github+json';
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    // Never from the browser's own store of earlier answers, and never kept
    // in it. GitHub names the day a file last changed; an answer that carries
    // that day and no rule for keeping is kept by a browser for a tenth of the
    // file's age. A page nobody had touched for a month was then read from
    // that copy for three days: the editor went on reading the file as it was
    // before a publish, so parts marked since were not editable after a reload.
    const res = await fetchImpl(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(`GitHub ${res.status}: ${data.message || res.statusText}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  return { request };
}

/**
 * The same `gh` for a change that reads many pages. The Kiln service takes so
 * many requests a minute from one person; when it says so (429, `too_often`),
 * that one request is made again a minute later, and so are those beside it,
 * instead of the whole change stopping. The service refuses before it does
 * anything, so asking again is safe for a write too. Every other answer is
 * passed on as it is. `onWait` is told when a wait begins.
 */
export function patient(gh, { onWait = () => {}, wait = (ms) => new Promise(r => setTimeout(r, ms)), times = 6 } = {}) {
  let pause = null;
  return { ...gh, async request(...asked) {
    for (let n = 1; ; n++) {
      while (pause) await pause;
      try { return await gh.request(...asked); }
      catch (err) {
        if (err.status !== 429 || err.data?.code !== 'too_often' || n >= times) throw err;
        if (!pause) {
          onWait();
          pause = Promise.resolve(wait((Math.min(Number(err.data.retry_after) || 60, 120) + 1) * 1000)).then(() => { pause = null; });
        }
      }
    }
  } };
}
/** What a person reads during such a wait. */
export const WAITS = 'This site has many pages, so this goes on in a minute. Please leave this page open.';

// ─── UTF-8-safe base64 ───────────────────────────────────────────────────────

export function encodeContent(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function decodeContent(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // Decode strictly. A non-fatal decoder would silently replace every invalid
  // byte with U+FFFD; committing that back rewrites a legacy (windows-1252 /
  // ISO-8859-1) page's accents and symbols to "�". Refuse instead of corrupting
  // — Kiln's promise is byte-for-byte preservation outside the edited range.
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    const err = new Error('This page isn’t UTF-8 encoded, so Kiln won’t edit it (that would corrupt its accented characters and symbols). Re-save the file as UTF-8, then try again.');
    err.code = 'NOT_UTF8';
    throw err;
  }
}

// ─── File operations ─────────────────────────────────────────────────────────

// A file that begins with a byte order mark (EF BB BF, "77u/" in base64). Decoding takes the mark off the
// text, so whoever writes the whole file back has to be told that it was there.
const hasMark = (b64) => /^\s*77u\//.test(b64);

export async function getFile(gh, repo, path, ref, bust = false) {
  // `bust`: skip every cache between us and GitHub. The contents API serves
  // read-after-write STALE blobs for a few seconds after a commit — a retry
  // that re-fetches without busting just gets the same stale sha again.
  const cb = bust ? `&cb=${Date.now().toString(36)}` : '';
  const data = await gh.request('GET', `/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}${cb}`);
  // GitHub omits `content` for blobs over 1 MB — fetch the blob directly by sha
  // so a large HTML page stays editable instead of silently reading as empty.
  if (data.content === undefined || data.content === '') {
    const blob = await gh.request('GET', `/repos/${repo}/git/blobs/${data.sha}`);
    return { text: decodeContent(blob.content), sha: data.sha, ...(hasMark(blob.content) ? { bom: true } : {}) };
  }
  return { text: decodeContent(data.content), sha: data.sha, ...(hasMark(data.content) ? { bom: true } : {}) };
}

/** Try candidate paths in order; return the first that exists. */
export async function resolvePageFile(gh, repo, candidates, ref) {
  for (const path of candidates) {
    try {
      const file = await getFile(gh, repo, path, ref);
      return { path, ...file };
    } catch (err) {
      if (err.status !== 404) throw err;
    }
  }
  const err = new Error(`none of [${candidates.join(', ')}] exist in ${repo}@${ref}`);
  err.status = 404;
  throw err;
}

export async function putFile(gh, repo, path, { text, sha, branch, message }) {
  return gh.request('PUT', `/repos/${repo}/contents/${encodePath(path)}`, {
    message,
    content: encodeContent(text),
    sha,
    branch,
  });
}

export async function putBinaryFile(gh, repo, path, { base64, branch, message, sha }) {
  const body = { message, content: base64, branch };
  if (sha) body.sha = sha;
  return gh.request('PUT', `/repos/${repo}/contents/${encodePath(path)}`, body);
}

/**
 * Edit-with-retry: fetch → transform(text) → PUT with sha. If GitHub reports a
 * sha conflict (someone else committed between our read and write), refetch and
 * re-apply the transform against the fresh source. The transform re-locates
 * fields by key, so concurrent edits to *different* fields merge cleanly.
 *
 * The transform may refuse the text by throwing. For a few seconds after a
 * commit GitHub can still answer with the file from before it, so a refusal
 * that says `lookAgain` is only believed of the file as it is some seconds
 * later: the same person publishing twice in a row must not be told that
 * somebody else was there.
 */
const LOOKS = 3;   // over two and a half seconds
export async function editFile(gh, repo, path, branch, transform, message, attempts = 4) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    // Back off before retrying: publishing right after a previous commit can
    // race GitHub's own read-after-write consistency, not just other editors.
    if (i) await new Promise(r => setTimeout(r, 500 * i * i));
    const { text, sha, bom } = await getFile(gh, repo, path, branch, i > 0);
    let next;
    try { next = transform(text); }
    catch (err) {
      if (!err?.lookAgain || i >= LOOKS - 1) throw err;
      lastErr = err;
      continue;
    }
    if (next === text) return { unchanged: true };
    try {
      const res = await putFile(gh, repo, path, { text: (bom ? '\ufeff' : '') + next, sha, branch, message });   // the mark some programs put first stays
      return { unchanged: false, commit: res.commit, text: next };
    } catch (err) {
      lastErr = err;
      const conflict = err.status === 409 || (err.status === 422 && /sha/i.test(err.data?.message || ''));
      if (!conflict) throw err;
    }
  }
  throw lastErr;
}

/**
 * Atomic multi-file commit via the Git Data API (used for "new blog post":
 * the post file + the updated index land as ONE commit, so the site never
 * deploys in a half-written state).
 * files: [{ path, text } | { path, base64 }]
 *
 * `inlineText`: each text file rides in the request that builds the tree
 * (GitHub writes it out), not in a request of its own. A change to many pages
 * then costs five requests however many pages it has, where it cost one more
 * for each page. That matters twice over: the Kiln service counts a person's
 * requests by the minute, and GitHub refuses a burst of writes. The text goes
 * about a megabyte at a time, each tree built on the one before; nothing is
 * live until the branch is moved at the very end, so it is still all or nothing.
 *
 * Only for files whose content does not come from the repository (a picture
 * just uploaded). It reads the branch after its caller has worked, so a file
 * the caller read and changed would be written over whatever somebody else
 * published to it meanwhile: a change like that goes through commitFresh.
 */
const TREE_TEXT_MAX = 1024 * 1024;

export async function commitFiles(gh, repo, branch, files, message, { inlineText = false } = {}) {
  const ref = await gh.request('GET', `/repos/${repo}/git/ref/${encodeURIComponent('heads/' + branch)}`);
  const baseCommitSha = ref.object.sha;
  const baseCommit = await gh.request('GET', `/repos/${repo}/git/commits/${baseCommitSha}`);

  const batches = [[]];
  let size = 0;
  for (const f of files) {
    if (inlineText && f.base64 === undefined && typeof f.text === 'string' && f.text) {
      if (size && size + f.text.length > TREE_TEXT_MAX) { batches.push([]); size = 0; }
      batches[batches.length - 1].push({ path: f.path, mode: '100644', type: 'blob', content: f.text });
      size += f.text.length;
      continue;
    }
    const blob = await gh.request('POST', `/repos/${repo}/git/blobs`,
      f.base64 !== undefined
        ? { content: f.base64, encoding: 'base64' }
        : { content: f.text, encoding: 'utf-8' });
    batches[0].push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  let treeSha = baseCommit.tree.sha;
  for (const tree of batches) {
    if (!tree.length && batches.length > 1) continue;
    treeSha = (await gh.request('POST', `/repos/${repo}/git/trees`, { base_tree: treeSha, tree })).sha;
  }
  const commit = await gh.request('POST', `/repos/${repo}/git/commits`,
    { message, tree: treeSha, parents: [baseCommitSha] });
  await gh.request('PATCH', `/repos/${repo}/git/refs/${encodeURIComponent('heads/' + branch)}`,
    { sha: commit.sha });
  return commit;
}

/**
 * A commit of many files built on a commit the caller has already read, and
 * never on whatever the branch holds a moment later.
 *
 * commitFiles reads the branch after its callers have read the files. A
 * publish by somebody else that lands between the two is then built over for
 * every file the new commit rewrites, and nobody is told. Here the order is
 * the other way round: the caller reads the branch first (branchHead), reads
 * each file at that commit, and hands the commit back as `head`. The new
 * commit has it as its only parent and the branch is moved without force, so
 * if the branch has moved meanwhile the move is refused, nothing is live, and
 * HeadMoved is thrown: the caller reads again from the new head.
 *
 * files: [{ path, text } | { path, base64 } | { path, gone: true } | { path, sha }],
 * the last two for a file the commit takes away, and for one that becomes a
 * version the repository holds already. A text rides in the request
 * that builds the tree (see `inlineText` above); a base64 file is sent as an
 * object of its own. `sent` (a Map, path → the sha GitHub gave for it) is
 * looked in first and filled in as those are sent, so a second try with the
 * same Map sends no picture twice.
 *
 * When the last step, the move of the branch, fails in any other way, the
 * error carries the commit (`err.commit`): GitHub may have made the move and
 * only its answer been lost, and the caller can look.
 */
export class HeadMoved extends Error {
  constructor(branch, cause) {
    super(`the branch "${branch}" moved while a commit was being made on it`);
    this.name = 'HeadMoved';
    this.code = 'head_moved';
    this.branch = branch;
    this.cause = cause;
  }
}

/**
 * Whether a refused move of a branch says the branch is no longer where the
 * commit was built. GitHub answers 422 "Update is not a fast forward"; the
 * Kiln service, which checks an invited editor's move itself before passing
 * it on, answers with the code `ref_not_direct`.
 */
export function isHeadMoved(err) {
  if (!err) return false;
  if (err.data && err.data.code === 'ref_not_direct') return true;
  return err.status === 422 && /fast[- ]?forward/i.test(String((err.data && err.data.message) || err.message || ''));
}

/** The commit a branch is at and that commit's tree: where commitFilesOn starts from. */
export async function branchHead(gh, repo, branch) {
  const ref = await gh.request('GET', `/repos/${repo}/git/ref/${encodeURIComponent('heads/' + branch)}`);
  const commit = await gh.request('GET', `/repos/${repo}/git/commits/${ref.object.sha}`);
  return { sha: ref.object.sha, tree: commit.tree.sha };
}

export async function commitFilesOn(gh, repo, branch, head, files, message, { sent = new Map() } = {}) {
  const batches = [[]];
  let size = 0;
  for (const f of files) {
    if (f.gone) { batches[0].push({ path: f.path, mode: '100644', type: 'blob', sha: null }); continue; }
    if (f.sha && f.text === undefined && f.base64 === undefined) { batches[0].push({ path: f.path, mode: f.mode || '100644', type: 'blob', sha: f.sha }); continue; }
    if (f.base64 === undefined && typeof f.text === 'string' && f.text) {
      if (size && size + f.text.length > TREE_TEXT_MAX) { batches.push([]); size = 0; }
      batches[batches.length - 1].push({ path: f.path, mode: '100644', type: 'blob', content: f.text });
      size += f.text.length;
      continue;
    }
    let sha = f.base64 !== undefined ? sent.get(f.path) : undefined;
    if (!sha) {
      sha = (await gh.request('POST', `/repos/${repo}/git/blobs`,
        f.base64 !== undefined
          ? { content: f.base64, encoding: 'base64' }
          : { content: f.text, encoding: 'utf-8' })).sha;
      if (f.base64 !== undefined) sent.set(f.path, sha);
    }
    batches[0].push({ path: f.path, mode: '100644', type: 'blob', sha });
  }

  let treeSha = head.tree;
  for (const tree of batches) {
    if (!tree.length && batches.length > 1) continue;
    treeSha = (await gh.request('POST', `/repos/${repo}/git/trees`, { base_tree: treeSha, tree })).sha;
  }
  const commit = await gh.request('POST', `/repos/${repo}/git/commits`,
    { message, tree: treeSha, parents: [head.sha] });
  try {
    await gh.request('PATCH', `/repos/${repo}/git/refs/${encodeURIComponent('heads/' + branch)}`,
      { sha: commit.sha });
  } catch (err) {
    if (isHeadMoved(err)) throw new HeadMoved(branch, err);
    err.commit = commit;
    throw err;
  }
  return commit;
}

/** How many times a change to several files is worked out before it is given up. */
export const FRESH_TRIES = 4;

/**
 * Work out a change from the files as they are at one commit, and make it on
 * exactly that commit. When somebody else's publish lands in between, nothing
 * is written: it is worked out again from the files as they are now, so their
 * words stay (see commitFilesOn). Every tool that reads several files and
 * then writes them goes through here.
 *
 * `make(site)` is given
 *   head:        { sha, tree }, the commit everything is read at
 *   attempt:     1, then 2 when it is worked out again, and so on
 *   list():      the repository's files at that commit, as GitHub lists them
 *   read(path, sha): one file at that commit ({ text, sha }). With the sha the
 *                listing gave for it, a second try reads only what has changed.
 * and answers { files, message, … }. No files: nothing is written. What it
 * throws ends the whole thing with nothing written.
 *
 * Returns what `make` answered, with `commit` (null when nothing was written)
 * and `tries`. Throws HeadMoved when the branch kept moving.
 */
export async function commitFresh(gh, repo, branch, make, { tries = FRESH_TRIES, wait = (ms) => new Promise(r => setTimeout(r, ms)) } = {}) {
  const sent = new Map(), known = new Map();
  for (let attempt = 1; ; attempt++) {
    const head = await branchHead(gh, repo, branch);
    const read = async (path, sha) => {
      if (sha && known.has(sha)) return known.get(sha);
      const file = await getFile(gh, repo, path, head.sha);
      known.set(file.sha, file);
      return file;
    };
    const list = () => gh.request('GET', `/repos/${repo}/git/trees/${head.tree}?recursive=1`);
    const made = await make({ head, attempt, list, read });
    if (!made.files.length) return { ...made, commit: null, tries: attempt };
    try {
      return { ...made, commit: await commitFilesOn(gh, repo, branch, head, made.files, made.message, { sent }), tries: attempt };
    } catch (err) {
      if (!(err instanceof HeadMoved) || attempt >= tries) throw err;
      await wait(300 * attempt * attempt);
    }
  }
}

/**
 * How the host is getting on with a commit: { state, said }. GitHub deployment
 * statuses first, then the commit's own status. `state` is GitHub's word
 * (success | failure | error | in_progress | queued | pending …) or 'unknown';
 * `said` is the host's own sentence beside it, '' when it gave none.
 */
export async function deployStory(gh, repo, sha) {
  try {
    const deployments = await gh.request('GET', `/repos/${repo}/deployments?sha=${sha}&per_page=1`);
    if (deployments.length) {
      const statuses = await gh.request('GET', `/repos/${repo}/deployments/${deployments[0].id}/statuses?per_page=1`);
      if (statuses.length) return { state: statuses[0].state, said: String(statuses[0].description || '') };
    }
  } catch { /* fall through to commit status */ }
  try {
    const status = await gh.request('GET', `/repos/${repo}/commits/${sha}/status`);
    if (status.total_count > 0) {
      const bad = (status.statuses || []).find(s => s.state === 'failure' || s.state === 'error');
      return { state: status.state, said: String(bad?.description || '') };
    }
  } catch { /* unknown */ }
  return { state: 'unknown', said: '' };
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}
