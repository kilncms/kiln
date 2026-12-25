/**
 * A change was saved, and the site's host could not put it on the site.
 *
 * On a site of plain pages there was a line that said so, with a link to the
 * commit on GitHub, and nothing to press. While the change stays in the
 * repository, every later publish by anybody fails with it. So the change can
 * be taken back where it is told, as on a site built from content files
 * (main.js sourceBuildFailedBanner), and what the host said about it is put
 * into a sentence where Kiln knows what it means.
 *
 * Taking a change back is another ordinary commit: each file the change wrote
 * goes back to the version from before it. A file somebody has published to
 * since is theirs now, and then nothing is written at all.
 *
 * Pure of the page, tested in node (test/build-failed.test.js).
 */
import { commitFresh } from '../github.js';
import { undoMessage } from './undo-publish.js';

/** GitHub names at most this many files of one commit in one answer; a change that large is not taken back from here. */
export const FILES_NAMED_MAX = 300;

/** The line by the Kiln button. The site itself is as it was: a failed build replaces nothing. */
export const BUILD_FAILED_LINE = 'That change is saved, but it is not on the site.';

const CAUSES = [
  // The host's limit, not the change: it goes live by itself with a later build.
  { code: 'limit', test: /rate.?limit|limit(?:ed)? (?:reached|exceeded)|resource is limited|quota|too many (?:builds|deployments)|deployments? per day|build minutes|usage exceeded/i,
    says: 'The site’s host has reached its own limit and takes no changes for now. This one goes live with the first publish after that.' },
  { code: 'size', test: /too large|too big|exceeds? .{0,40}(?:size|limit|mi?b)|larger than \d+|file size/i,
    says: 'A file in it is bigger than the site’s host takes.' },
  { code: 'stopped', test: /cancell?ed|superseded|aborted/i,
    says: 'The host stopped before it was done.' },
  { code: 'slow', test: /timed? ?out|time limit|took too long/i,
    says: 'The host took too long over it and gave up.' },
];

/** What the host's own words come down to: { code, says }, or null when they name no cause Kiln knows. */
export function causeOf(said) {
  const text = String(said || '');
  const c = CAUSES.find(x => x.test.test(text));
  return c ? { code: c.code, says: c.says } : null;
}

/**
 * What the notice says. `said` is the host's own sentence, shown to an owner
 * when Kiln has none for it: they may know the host.
 */
export function buildFailedCopy({ desc = '', said = '', owner = false } = {}) {
  const cause = causeOf(said), own = String(said || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return {
    head: 'A change did not reach the site.',
    text: `${cause ? cause.says : 'The site’s host could not put it there.'}${!cause && owner && own ? ` It said: “${own}”` : ''} Visitors see the site from before.`,
    what: desc || 'Your last change',
    undo: 'Undo this change',
  };
}

/** Said when it is undone; `here`: the page that is open was one of its files. */
export const TAKEN_BACK = 'Undone. The site stays as it was before that change.';
export const TAKEN_BACK_CHANGED = 'Not undone: somebody has published to the same page since, and undoing would take their work with it. History can put back single parts.';
export const TAKEN_BACK_MANY = 'That change is too large to undo from here. History can take a page back.';

/**
 * Take back what the commit `sha` did. Returns { ok: true, commit, paths } or
 * { ok: false, reason: 'changed' | 'many' | 'first' }: somebody has published
 * to one of its files since, it wrote more files than can be read here, or
 * there is no version before it. Then nothing has been written.
 */
export async function takeBack({ gh, repo, branch, sha, wait }) {
  const made = await gh.request('GET', `/repos/${repo}/commits/${sha}`);
  const files = Array.isArray(made.files) ? made.files : [];
  if (!made.parents?.length) return { ok: false, reason: 'first' };
  if (!files.length || files.length >= FILES_NAMED_MAX) return { ok: false, reason: 'many' };
  const parent = await gh.request('GET', `/repos/${repo}/git/commits/${made.parents[0].sha}`);
  const old = await gh.request('GET', `/repos/${repo}/git/trees/${parent.tree.sha}?recursive=1`);
  if (old.truncated) return { ok: false, reason: 'many' };
  const before = blobs(old);
  // A file that got a new name: the old name comes back, the new one goes.
  const paths = [...new Set(files.flatMap(f => (f.previous_filename && f.status === 'renamed' ? [f.filename, f.previous_filename] : [f.filename])))];
  const after = new Map(files.map(f => [f.filename, f.status === 'removed' ? undefined : f.sha]));
  class Changed extends Error {}
  try {
    const { commit } = await commitFresh(gh, repo, branch, async ({ list }) => {
      const now = blobs(await list());
      if (paths.some(p => now.get(p) !== after.get(p))) throw new Changed();
      return { message: undoMessage(made.commit?.message),
        files: paths.map(path => (before.has(path) ? { path, sha: before.get(path) } : { path, gone: true })) };
    }, wait ? { wait } : {});
    return { ok: true, commit, paths };
  } catch (err) {
    if (err instanceof Changed) return { ok: false, reason: 'changed' };
    throw err;
  }
}

const blobs = (tree) => new Map(((tree && tree.tree) || []).filter(t => t.type === 'blob').map(t => [t.path, t.sha]));
