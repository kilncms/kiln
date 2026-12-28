/**
 * One of our own small apps, with Kiln added and its words moved the way the
 * dashboard does it, installed and built twice: as it is, and with other words
 * in its words files (what a publish leads to). check.mjs opens it. A third time
 * with other pictures and links, and other words in the list two components
 * share; addresses.mjs and shared-check.mjs open that one.
 *   node scripts/react-try/make.mjs next|start|vite <empty folder outside the repository>
 * OLD=1: with React 18, and Next.js 14, which most apps of 2023 and 2024 have.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { VITE, START, NEXT } from '../../test/react-sites.js';
import { findReactApp, withReactLines, reactPassFiles, planReactPass } from '../../src/react-app.js';
import { KILN_PAGE, kilnConfigFile, withKilnTags } from '../../worker/prepare.js';
import adapter from '../../src/adapters/react.js';
import { withShelf, pictures, shelfWords, ADDRESSES } from './shelf.mjs';
import { withShared, sharedWords, SHARED } from './shared.mjs';
import { NEXT_MORE, START_MORE, VITE_MORE, RADIX, EDITS, BY_HAND } from './parts.mjs';

const [kind, to] = process.argv.slice(2);
if (!EDITS[kind] || !to) { console.error('node scripts/react-try/make.mjs next|start|vite <folder>'); process.exit(2); }
const out = resolve(to), repo = fileURLToPath(new URL('../../', import.meta.url));
if (`${out}/`.startsWith(repo)) { console.error('That folder is inside the repository: name an empty one outside it.'); process.exit(2); }
if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, 'try.json'))) { console.error('That folder holds something this program did not make: name an empty one.'); process.exit(2); }
const dist = fileURLToPath(new URL('../../dist/', import.meta.url));

let files = { ...{ next: NEXT, start: START, vite: VITE }[kind] };
for (const [p, t] of Object.entries({ next: NEXT_MORE, start: START_MORE, vite: VITE_MORE }[kind])) files[p] = typeof t === 'function' ? t(files[p]) : t;
{ const p = JSON.parse(files['package.json']); Object.assign(p.dependencies, kind === 'vite' ? RADIX : { '@radix-ui/react-accordion': RADIX['@radix-ui/react-accordion'] }); files['package.json'] = JSON.stringify(p, null, 2) + '\n'; }
withShelf(kind, files);
withShared(kind, files);

if (process.env.OLD) {
  const p = JSON.parse(files['package.json']);
  for (const list of [p.dependencies, p.devDependencies]) for (const n of Object.keys(list)) if (/^(@types\/)?react(-dom)?$/.test(n)) list[n] = '^18.3.0'; else if (n === 'next' || n === 'eslint-config-next') list[n] = '^14.2.0'; else if (n === 'eslint') list[n] = '^8';
  files['package.json'] = JSON.stringify(p, null, 2) + '\n';
}

const app = await findReactApp({ paths: Object.keys(files), read: async (p) => ({ text: files[p] }) });
if (app?.kind !== kind) throw new Error(`Kiln does not know the app: ${JSON.stringify(app)}`);
const shells = app.shells.map(s => s.path || s);
for (const s of shells) files[s] = withReactLines(files[s], s, withKilnTags).text;
files[app.signIn.path] = app.signIn.text || KILN_PAGE;
files['public/assets/kiln-config.js'] = kilnConfigFile({ repo: 'acme/oven', branch: 'main', worker: 'https://worker.invalid', mode: 'source', adapter: 'react' });
const need = reactPassFiles(Object.keys(files));
const plan = planReactPass([...need.settings, ...need.components, ...need.modules].map(path => ({ path, mode: '100644', text: files[path] })), Object.keys(files));
for (const c of plan.changes) files[c.path] = c.text;
console.log(`${kind}: ${plan.react.pieces} texts, ${plan.react.pictures} pictures and ${plan.react.links} links moved out of ${plan.react.files} files; left: ${JSON.stringify(plan.react.left)}`);

if (kind === 'vite') for (const [p, list] of Object.entries(BY_HAND)) for (const [from, key] of list) {
  const file = p.replace('src/', 'src/kiln/').replace(/\.tsx$/, '.json');
  const [tag, text] = from.slice(0, -1).split('>');
  if (!files[p].includes(from)) { console.log(`the first pass moved “${text}” by itself`); continue; }
  files[p] = files[p].replace(from, `${tag} data-kiln-source="${file}#/${key}">{kilnWords.${key}}<`);
  files[file] = `${JSON.stringify({ ...JSON.parse(files[file]), [key]: text }, null, 2)}\n`;
}
mkdirSync(out, { recursive: true });
const put = (p, text) => { mkdirSync(dirname(join(out, p)), { recursive: true }); writeFileSync(join(out, p), text); };
for (const [p, text] of [...Object.entries(files), ...Object.entries(pictures(kind))]) put(p, text);
const editor = () => { for (const f of ['kiln.js', 'kiln-editor.js', 'kiln-features.js']) cpSync(join(dist, f), join(out, 'public/assets', f)); };
editor();

// Which reference holds the words that are changed.
const words = Object.fromEntries(Object.keys(files).filter(p => /\/?kiln\/.*\.json$/.test(p)).map(p => [p, files[p]]));
const edits = EDITS[kind].map(([was, value]) => {
  for (const [file, text] of Object.entries(words)) {
    const at = (function find(v, p) {
      if (v === was) return p;
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { const f = find(x, `${p}/${k}`); if (f) return f; }
      return null;
    })(JSON.parse(text), '');
    if (at) return { file, pointer: at, was, value };
  }
  throw new Error(`no words file holds “${was}”`);
});
writeFileSync(join(out, 'try.json'), JSON.stringify({ kind, words, edits }, null, 2));

const run = (cmd, env = {}) => {
  const r = spawnSync('/bin/sh', ['-c', cmd], { cwd: out, encoding: 'utf8', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', CI: '1', ...env } });
  if (r.status !== 0) { console.error(`${cmd}: ${r.status}\n${(r.stdout + r.stderr).slice(-3000)}`); process.exit(1); }
};
if (Object.keys(JSON.parse(files['package.json']).dependencies).some(n => !existsSync(join(out, 'node_modules', n)))) run('npm install --no-audit --no-fund --loglevel=error');
const build = (name) => {
  rmSync(join(out, name), { recursive: true, force: true });
  run('npm run build', kind === 'next' ? { DIST_DIR: name } : {});
  if (kind !== 'next') renameSync(join(out, 'dist'), join(out, name));
};
build('build-old');
// Next.js checks the types as it builds, the Vite app before it does; TanStack Start writes its list of pages first and checks nothing.
if (kind === 'start') run('npx tsc --noEmit -p tsconfig.json');
for (const e of edits) put(e.file, adapter.applyEdits(readFileSync(join(out, e.file), 'utf8'), [{ pointer: e.pointer, value: e.value }], e.file).content);
build('build-new');
for (const [p, text] of Object.entries(words)) put(p, text);
const other = [[shelfWords(kind), ADDRESSES], [sharedWords(kind), SHARED(kind)]];
for (const [file, all] of other) {
  const had = JSON.parse(words[file]), at = (p) => p.slice(1).split('/').reduce((v, k) => v?.[k], had);
  for (const [p, was] of all) if (at(p) !== was) throw new Error(`${file}${p} holds ${JSON.stringify(at(p))}, not ${JSON.stringify(was)}`);
  const r = adapter.applyEdits(words[file], all.map(([pointer, , value]) => ({ pointer, value })), file);
  if (r.skipped.length) throw new Error(JSON.stringify(r.skipped));
  put(file, r.content);
}
build('build-addresses');
for (const [file] of other) put(file, words[file]);
console.log(`${kind}: built three times in ${out}`);
