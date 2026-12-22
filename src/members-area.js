/**
 * What a members area is: the folder members/ at the top of a site, for the people on the site's list, with the page
 * they sign in at beside it. Said here once, for the hosting that guards it (worker/hosting.js), for the dashboard's
 * switch (worker/members-area.js), for a move to another host, and for the editor's "New post or page". Pure.
 */

/** The page members sign in at, the first page of the area, and the mark an area its owner closed carries. */
export const SIGN_IN_FILE = 'members-login.html';
export const FIRST_PAGE = 'members/index.html';
export const CLOSED_FILE = 'members/.closed';
/** Where a picture or a document added on a members page is kept, so only members can open it. */
export const MEMBER_FILES = 'members/files/';

/**
 * The one place that says whether a site has pages for members, from its files (a repository's own listing, or the
 * published files, whose paths begin with a slash):
 *   state   'none'        no folder named members at the top of the site
 *           'on'          the folder, and the page where members sign in
 *           'closed'      its owner switched the area off and kept the pages (CLOSED_FILE): nobody is shown them
 *           'no_sign_in'  the folder without that page: on our hosting the gate stands, and nobody can sign in
 *           'folder'      a folder only spelled another way (Members/): the gate does not stand in front of it
 *   private true when the site holds files that only members may see, whatever the state: such a site must not be
 *           published where nothing guards them (a move to another host asks this)
 *   folder  the folder's name as it is written, `files` and `pages` how much is in it
 */
export function membersArea(entries) {
  let folder = null, files = 0, pages = 0, guarded = 0, signIn = false, closed = false;
  for (const e of entries || []) {
    if (e.type && e.type !== 'blob') continue;
    const path = String(e.path).replace(/^\/+/, ''), top = path.split('/')[0];
    if (path === SIGN_IN_FILE) signIn = true;
    if (!path.includes('/') || top.toLowerCase() !== 'members') continue;
    if (path === CLOSED_FILE) { closed = true; continue; }
    if (!folder || top === 'members') folder = top;
    files++;
    if (top === 'members') guarded++;
    if (/\.html?$/i.test(path)) pages++;
  }
  const state = !files ? 'none' : !guarded ? 'folder' : closed ? 'closed' : signIn ? 'on' : 'no_sign_in';
  return { state, private: guarded > 0, folder, files, pages, sign_in: signIn };
}

/** Is this address inside the members area? '/members-login.html' and '/membership/' are not. */
export const inMembersArea = (pathname) => /^\/members(\/|$)/.test(String(pathname));

/** Is this the page where members sign in, as an address? */
export const isSignInPage = (pathname) => /^\/members-login(\.html)?$/.test(String(pathname));

/**
 * Asked in the browser: does the site turn a stranger away from its members area at this moment? Its files have to
 * hold an area that is on with a first page in it, and that page, asked for with no sign-in, has to end at the page
 * where members sign in. Being sent anywhere else is a no: a host that only writes /members/ another way sends the
 * asker on too, and then shows everybody the page.
 */
export async function guardedNow(paths, fetchImpl = fetch) {
  const files = [...paths];
  if (membersArea(files.map(path => ({ path }))).state !== 'on' || !files.includes(FIRST_PAGE)) return false;
  try {
    const res = await fetchImpl('/members/', { credentials: 'omit', cache: 'no-store' });
    return res.redirected === true && isSignInPage(new URL(res.url).pathname);
  } catch { return false; }
}
