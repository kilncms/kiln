/**
 * Bring your own host (migration 0035): the plan a person chose in the wizard for a site we copy in, and the host
 * they will publish it on. Only read while OWN_HOST_MOVE is on for the account (engage.js ownHostMoveFor). Nothing here reads or
 * writes anything.
 *
 *   chosen_plan  'cloud' (Kiln Cloud, $4.99: their own host) or 'hosting' (Kiln Cloud + hosting, $14.99).
 *                The service's own name for the second, 'managed', is taken as the same.
 *   own_host     one of OWN_HOSTS. Each but 'plain' publishes from a GitHub repository, so Kiln's saves reach it.
 *   move_state   'waiting': paid at the $4.99 price, the move to their own host not started (S2 adds the rest).
 */

import { ownHostMoveMode, ownHostMoveFor } from './engage.js';

/** The hosts a person can name, in the wizard's order. */
export const OWN_HOSTS = Object.freeze(['netlify', 'cloudflare_pages', 'vercel', 'github_pages', 'other_github', 'plain']);
/** The ones that publish from a GitHub repository: every one but a web host that does not use GitHub. */
export const GITHUB_HOSTS = Object.freeze(OWN_HOSTS.filter(h => h !== 'plain'));
export const publishesFromGitHub = (host) => GITHUB_HOSTS.includes(String(host || ''));
/** S3b: days from payment until the temporary address of an unfinished move comes down (own-moved.js), and the days a moved
 * site's temporary address keeps showing the copy (hosted.js MOVED_OVERLAP_MS): the notes about the move say both. */
export const MOVE_WAIT_DAYS = 21;
export const MOVE_OVERLAP_DAYS = 7;
/** Each host as a sentence names it (the same names as own-move.js hostName, kept here so the mails need nothing heavier). */
const OWN_HOST_NAMES = Object.freeze({ netlify: 'Netlify', cloudflare_pages: 'Cloudflare Pages', vercel: 'Vercel', github_pages: 'GitHub Pages', other_github: 'your host' });
export const ownHostName = (host) => OWN_HOST_NAMES[host] || 'your host';

/**
 * S3b: what Kiln's own mails about a site we keep say of the host chosen for it ("Your site is copied", the trial's
 * price): { host } when the person chose Kiln Cloud with a host that publishes from GitHub and OWN_HOST_MOVE is on
 * for their account, else null. Off reads nothing, so every mail is word for word as before.
 */
export async function ownHostMailFacts(env, siteId) {
  if (ownHostMoveMode(env) === 'off' || !siteId) return null;
  try {
    const s = await env.kiln_cloud.prepare('SELECT account_id, kept, chosen_plan, own_host FROM sites WHERE id = ?').bind(String(siteId)).first();
    if (!s || !s.kept || s.chosen_plan !== 'cloud' || !publishesFromGitHub(s.own_host)) return null;
    return await ownHostMoveFor(env, s.account_id) ? { host: ownHostName(s.own_host) } : null;
  } catch { return null; }
}

const PLANS = Object.freeze({ cloud: 'cloud', hosting: 'hosting', managed: 'hosting' });
/** The words a refusal carries. */
export const OWN_HOST_SAID = Object.freeze({
  plan: 'That plan is not one we offer. Choose Kiln Cloud or Kiln Cloud + hosting.',
  host: 'That host is not one we know. Choose one from the list.',
  needs_host: 'Kiln Cloud needs a host for your site. Choose where you will host it, or choose Kiln Cloud + hosting.',
  needs_plan: 'Choose a plan as well as a host.',
  not_kept: 'You can choose the plan here only for a site we keep for you. This one is paid at its own plan.',
  github_host: 'Kiln Cloud needs a host that publishes from GitHub, so your edits reach it. Choose such a host, or choose Kiln Cloud + hosting.',
});

/**
 * The plan and host sent with a copy (`plan`, `host` in the body of /cloud/sites/bring or /cloud/account/set-up).
 * Answers { pick: null } when neither was sent, { pick: { chosen_plan, own_host } } when both make sense, or
 * { error, code } for anything else. A host given with Kiln Cloud + hosting is not kept: Kiln hosts that site.
 */
export function ownHostPick(body) {
  const sentPlan = body && body.plan !== undefined && body.plan !== null && body.plan !== '';
  const sentHost = body && body.host !== undefined && body.host !== null && body.host !== '';
  if (!sentPlan && !sentHost) return { pick: null };
  const plan = sentPlan && typeof body.plan === 'string' ? PLANS[body.plan] : undefined;
  if (sentPlan && !plan) return { error: OWN_HOST_SAID.plan, code: 'bad_plan' };
  if (sentHost && !(typeof body.host === 'string' && OWN_HOSTS.includes(body.host))) return { error: OWN_HOST_SAID.host, code: 'bad_host' };
  if (!sentPlan) return { error: OWN_HOST_SAID.needs_plan, code: 'needs_plan' };
  if (plan === 'cloud' && !sentHost) return { error: OWN_HOST_SAID.needs_host, code: 'needs_host' };
  return { pick: { chosen_plan: plan, own_host: plan === 'cloud' ? body.host : null } };
}

/** The `plan=` of /cloud/checkout, as the plan the service sells: 'cloud', 'managed', or undefined for anything else. */
export const checkoutPlan = (value) => ({ cloud: 'cloud', managed: 'managed', hosting: 'managed' })[String(value)];

/** The line the operator's notes carry for a kept site paid at the $4.99 price. */
export const moveWaitingLine = (host) => `Own host: ${host || 'not given'}, move waiting`;
