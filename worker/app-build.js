/**
 * An app made with Lovable, Bolt or by hand with Vite and React, as Kiln's hosting sees it.
 *
 * Its repository holds source, like a site Astro builds: an index.html that loads /src/main.tsx, and no page a visitor
 * could be shown. Built, it is a folder of plain files (dist), with one page that draws every address by itself. So it is
 * hosted the way a site Astro builds is (hosting.js, "A site that Astro builds"): a workflow in the customer's own
 * repository builds it, and Kiln copies the branch it pushes. Two things differ: how its parts are installed, because
 * these tools leave lock files of npm, pnpm or bun behind, or none; and an address with no file of its own, which gets
 * the app's page instead of "not found".
 *
 * Kiln installs, builds and runs nothing of it.
 */
import { gh } from './prepare.js';
import { MODULE_FROM_CODE, wordsInBody } from '../src/react-app.js';

/** An app that a program answers for at every visit. Kiln's hosting serves ready-made files only. */
const RUNS_A_PROGRAM = ['next', '@tanstack/react-start', '@tanstack/start', '@remix-run/dev', '@react-router/dev', 'vinxi', 'express', 'hono', 'fastify'];
const VITE_SETTINGS = /^vite\.config\.(?:ts|js|mjs|mts|cjs|cts)$/;
const MAX_READ = 300 * 1024;

async function textOf({ token, repo, entry }) {
  if (!entry || Number(entry.size) > MAX_READ) return null;
  const res = await gh(token, 'GET', `/repos/${repo}/git/blobs/${entry.sha}`);
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const bytes = Uint8Array.from(atob(String((await res.json()).content || '').replace(/\s/g, '')), c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

const withoutComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/**
 * Whether the repository is such an app, from the listing of its default branch. Null for every other repository, so a
 * plain site is hosted as it always was (one request more for a repository with a Vite or Next.js settings file, none
 * for the rest). { tool } for one Kiln's hosting takes, or { refuse }:
 *   build_server   it needs a host that runs it
 *   app_unusual    its settings name another folder or another address for the finished pages
 *   app_settings   its database's address is in settings that are not in the repository, so the copy would not work
 *   github         GitHub would not hand over a file
 */
export async function appKind({ token, repo, entries }) {
  const files = (entries || []).filter(e => e.type === 'blob');
  const at = new Map(files.map(e => [e.path, e]));
  const settings = files.find(e => VITE_SETTINGS.test(e.path));
  if (!at.has('package.json') || !(settings || files.some(e => /^next\.config\.\w+$/.test(e.path) || /^(?:src\/)?app\/layout\.[jt]sx$/.test(e.path)))) return null;
  const read = (entry) => textOf({ token, repo, entry });
  try {
    let pkg;
    try { pkg = JSON.parse(await read(at.get('package.json')) || 'null'); } catch (e) { if (/^GitHub/.test(e.message)) throw e; return null; }
    const uses = { ...(pkg?.devDependencies || {}), ...(pkg?.dependencies || {}) };
    if (!uses.react) return null;
    if (uses.next || uses['@tanstack/react-start'] || uses['@tanstack/start'] || uses['@remix-run/dev'] || uses['@react-router/dev']) return { refuse: 'build_server' };
    if (!uses.vite || !settings || !at.has('index.html')) return null;
    // A page that is finished as it is, whatever its own script is called: it has words of its own. The same two
    // tests decide in findReactApp whether the repository is an app at all.
    const page = await read(at.get('index.html')) || '';
    if (!MODULE_FROM_CODE.test(page) || wordsInBody(page).length > 200) return null;
    const said = withoutComments(await read(settings) || '');
    const folder = /\boutDir\s*:\s*["'`](?:\.\/)?([^"'`]*?)\/?["'`]/.exec(said)?.[1], base = /\bbase\s*:\s*["'`]([^"'`]*)["'`]/.exec(said)?.[1];
    if ((/\boutDir\s*:/.test(said) && folder !== 'dist') || (/\bbase\s*:/.test(said) && !['/', './', ''].includes(base)) || /\broot\s*:/.test(said)) return { refuse: 'app_unusual' };
    if (RUNS_A_PROGRAM.some(p => uses[p]) && /\b(?:node|tsx|ts-node)\b/.test(String(pkg?.scripts?.start || ''))) return { refuse: 'build_server' };
    if (uses['@supabase/supabase-js'] && !files.some(e => /^\.env(?:\.production)?$/.test(e.path))) {
      const clients = files.filter(e => /(?:^|\/)supabase[^/]*(?:\/(?:client|index))?\.[jt]sx?$/i.test(e.path)).slice(0, 3);
      for (const c of clients) if (/import\.meta\.env\b/.test(await read(c) || '')) return { refuse: 'app_settings' };
    }
    const tool = at.has('package-lock.json') ? 'npm' : at.has('pnpm-lock.yaml') ? 'pnpm' : at.has('bun.lock') || at.has('bun.lockb') ? 'bun' : 'none';
    return { tool: `app-${tool}`, app: true };
  } catch { return { refuse: 'github' }; }
}

/** The line of the build file that installs an app's parts. These tools do not always keep the lock file up with the list of parts, so a refused one is not the end. */
export const APP_INSTALL = {
  'app-npm': 'npm ci || npm install --legacy-peer-deps',
  'app-pnpm': 'npm install -g pnpm@10 && pnpm install --no-frozen-lockfile',
  'app-bun': 'npm install -g bun@1 && bun install',
  'app-none': 'npm install --legacy-peer-deps',
};

/** An app's redirects without the line other hosts need to send every address to its one page. Here the hosting does that itself, and refuses the line. */
export const withoutCatchAll = (text) => String(text || '').split('\n').filter(l => !/^\s*\/\*\s+\/(?:index\.html)?\s+200!?\s*$/.test(l)).join('\n');
