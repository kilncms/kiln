/**
 * Anonymous usage counts from the install and update commands (docs/telemetry.md).
 *
 * One small note per run of `create` or `update`: a random id this computer
 * made for itself, the Kiln version, the command, html or astro, Node's major
 * version and the system type. Nothing else, and nothing about the person,
 * the site or its files.
 *
 * Off when any of these says so, and then nothing is sent at all:
 *   KILN_TELEMETRY=0 (or off, false, no)   DO_NOT_TRACK=1   `telemetry off`   a CI build
 * KILN_TELEMETRY_DEBUG=1 prints the note instead of sending it.
 *
 * Sending never slows or breaks a command: the promise start() returns settles
 * within 1.5 seconds of the start whatever the network does, and every error
 * is swallowed. The id and the choice live in telemetry.json in the user's
 * config folder (~/.config/kiln, $XDG_CONFIG_HOME/kiln, %APPDATA%\kiln).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

export const PING_URL = 'https://auth.kilncms.com/usage/ping';
export const LIMIT_MS = 1500;
export const DOCS = 'https://kilncms.com/docs/telemetry';
export const NOTICE = [
  'Kiln sends us an anonymous count when you install or update it (the version, the command,',
  'html, Astro or React, your Node version and system type), so we know how many people use it.',
  'Nothing about you, your site or your files is in it; turn it off with',
  'npx @kilncms/create telemetry off  or  KILN_TELEMETRY=0.',
  `Details: ${DOCS}`,
];

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,6}(-[0-9A-Za-z.]{1,20})?$/;
const OFF = new Set(['0', 'off', 'false', 'no']);
// The usual names build services set. Test runs and deploys are not installs.
const CI_VARS = ['CI', 'CONTINUOUS_INTEGRATION', 'GITHUB_ACTIONS', 'GITLAB_CI', 'CIRCLECI', 'BUILDKITE', 'TF_BUILD', 'JENKINS_URL', 'CODEBUILD_BUILD_ID', 'CF_PAGES', 'NETLIFY', 'VERCEL'];
const said = (v) => typeof v === 'string' && v.trim() !== '' && !['0', 'false'].includes(v.trim().toLowerCase());

/** Where the id and the choice are kept on this computer. */
export function configFile(env = process.env, platform = process.platform) {
  if (platform === 'win32') return path.join(env.APPDATA || path.join(env.USERPROFILE || os.homedir(), 'AppData', 'Roaming'), 'kiln', 'telemetry.json');
  return path.join(env.XDG_CONFIG_HOME || path.join(env.HOME || os.homedir(), '.config'), 'kiln', 'telemetry.json');
}

export function readState(file) {
  try {
    const s = JSON.parse(readFileSync(file, 'utf8'));
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch { return {}; }
}

/** True when the file was written. */
export function writeState(file, state) {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(state, null, 2) + '\n');
    return true;
  } catch { return false; }
}

/** Which switch keeps it off, in the order they are read, or null when it is on. */
export function whyOff(env = process.env, state = {}) {
  if (OFF.has(String(env.KILN_TELEMETRY ?? '').trim().toLowerCase())) return 'KILN_TELEMETRY';
  if (said(env.DO_NOT_TRACK)) return 'DO_NOT_TRACK';
  if (state.enabled === false) return 'telemetry off';
  if (CI_VARS.some(k => said(env[k]))) return 'CI';
  return null;
}

/** The note itself: these fields and no others. */
export function buildPing({ id, version, cmd, adapter, nodeVersion = process.versions.node, platform = process.platform }) {
  return {
    id,
    v: version,
    cmd,
    ...(['html', 'astro', 'react'].includes(adapter) ? { adapter } : {}),
    node: Number(String(nodeVersion).split('.')[0]),
    os: ['linux', 'darwin', 'win32'].includes(platform) ? platform : 'other',
  };
}

/**
 * Start the note for one run of `create` or `update`. Returns a promise that
 * settles within LIMIT_MS whatever happens; await it just before exiting.
 * The first time, the notice is shown before anything is sent. When the
 * choice cannot be kept on disk nothing is sent: a new id every run would
 * count one person many times.
 */
export function start({ cmd, adapter, version, env = process.env, platform = process.platform, nodeVersion = process.versions.node,
  fetchImpl = globalThis.fetch, say = (s) => console.log(s), debug = (s) => console.error(s), file = configFile(env, platform) } = {}) {
  try {
    const state = readState(file);
    if (whyOff(env, state)) return Promise.resolve();
    if (typeof version !== 'string' || !VERSION_RE.test(version)) return Promise.resolve();
    const fresh = !ID_RE.test(state.id || '');
    const next = { ...state, id: fresh ? randomUUID() : state.id, enabled: true, noticeShown: true };
    if ((fresh || !state.noticeShown) && !writeState(file, next)) return Promise.resolve();
    if (!state.noticeShown) say(`\n${NOTICE.map(l => `  ${l}`).join('\n')}\n`);
    const body = buildPing({ id: next.id, version, cmd, adapter, nodeVersion, platform });
    if (said(env.KILN_TELEMETRY_DEBUG)) { debug(`[kiln telemetry] ${JSON.stringify(body)}`); return Promise.resolve(); }
    const sent = Promise.resolve()
      .then(() => fetchImpl(PING_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(LIMIT_MS) }))
      .then((res) => { try { res?.body?.cancel?.(); } catch { /* nothing to free */ } }, () => {});
    const cap = new Promise((resolve) => { const t = setTimeout(resolve, LIMIT_MS); t.unref?.(); });
    return Promise.race([sent, cap]).catch(() => {});
  } catch { return Promise.resolve(); }
}

/** `telemetry off|on|status`: what it prints, and the exit code. */
export function command(word, { env = process.env, platform = process.platform, file = configFile(env, platform) } = {}) {
  const state = readState(file);
  if (word === 'off' || word === 'on') {
    const wrote = writeState(file, { ...state, enabled: word === 'on' });
    if (!wrote) return { code: 1, text: `  ❌ Could not write ${file}. Set KILN_TELEMETRY=0 in your shell instead.` };
    const still = word === 'on' ? whyOff(env, { ...state, enabled: true }) : null;
    return { code: 0, text: word === 'off'
      ? `  ✅ Anonymous usage counts are off on this computer. Nothing is sent from now on.\n     (Kept in ${file}.)`
      : `  ✅ Anonymous usage counts are on again.${still ? ` ${still} still keeps them off here, though.` : ''}\n     What is sent: ${DOCS}` };
  }
  if (word === 'status' || word === undefined) {
    const why = whyOff(env, state);
    const how = { KILN_TELEMETRY: 'KILN_TELEMETRY is set to off', DO_NOT_TRACK: 'DO_NOT_TRACK is set', 'telemetry off': `you turned them off (${file})`, CI: 'this looks like a CI build' };
    return { code: 0, text: why
      ? `  Anonymous usage counts are off: ${how[why]}. Nothing is sent.`
      : `  Anonymous usage counts are on. Turn them off with: npx @kilncms/create telemetry off\n  What is sent: ${DOCS}` };
  }
  return { code: 2, text: `  ❌ telemetry takes one word: on, off or status.` };
}
