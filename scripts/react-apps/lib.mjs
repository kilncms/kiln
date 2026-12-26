/**
 * For trying src/react-firstpass.js on real, public apps: fetching one, and
 * changing it. The apps are other people's code. They are named by GitHub's own
 * number and a fixed commit (scripts/react-apps/apps.json), fetched without a
 * token, and only ever installed or built on GitHub's runner by the workflow
 * .github/workflows/react-apps.yml, never on somebody's own computer.
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { appSettings, changeReact, checkReactChange, passingParts, skippedPath } from '../../src/react-firstpass.js';
import { planReactPass, reactPassFiles, reactWordsFiles } from '../../src/react-app.js';

export const APPS = JSON.parse(readFileSync(new URL('./apps.json', import.meta.url), 'utf8'));

/** The source of one app at its fixed commit, unpacked into a new folder. */
export async function fetchApp({ id, sha }, dir) {
  if (!/^\d+$/.test(String(id)) || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('not a number and a commit');
  let last;
  for (let i = 0; i < 5; i++) {
    if (i) await new Promise(r => setTimeout(r, i * 20000));
    let file;
    try {
      const res = await fetch(`https://api.github.com/repositories/${id}/tarball/${sha}`, { headers: { 'User-Agent': 'react-apps-check' } });
      if (!res.ok) { last = res.status; continue; }
      file = Buffer.from(await res.arrayBuffer());
    } catch (e) { last = e.message; continue; }
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}.tgz`, file);
    execFileSync('tar', ['-xzf', `${dir}.tgz`, '--strip-components=1', '-C', dir]);
    return;
  }
  throw new Error(`could not be fetched (${last})`);
}

/** The files a change needs to know: the components and the settings. Links are not followed. */
export function filesOf(dir) {
  const out = [];
  (function go(pre) {
    for (const n of readdirSync(join(dir, pre))) {
      const p = pre ? `${pre}/${n}` : n;
      if (/(?:^|\/)(?:node_modules|\.git|dist|build|out|\.next|\.output)$/.test(p)) continue;
      const s = lstatSync(join(dir, p));
      if (s.isDirectory()) go(p);
      else if (s.isFile() && s.size < 600000 && (/\.(?:tsx|jsx|js)$/.test(p) || /^(?:package|tsconfig[\w.]*)\.json$/.test(p))) out.push({ path: p, text: readFileSync(join(dir, p), 'utf8') });
    }
  })('');
  return out;
}

/** Every change an app can take, each one checked: [{ path, before, text, wordsPath, words, wordsText }]. Throws when one does not pass. */
export function changesFor(files, options = {}) {
  const settings = appSettings(files);
  if (!settings.json) return [];
  const o = { ...options, passes: passingParts(files), ...(settings.lists ? {} : { lists: false }) };
  const out = [], taken = new Set();
  for (const f of files) {
    if (skippedPath(f.path)) continue;
    const c = changeReact(f.path, f.text, o);
    if (!c.text || taken.has(c.wordsPath)) continue;
    const wrong = checkReactChange({ path: f.path, before: f.text, after: c.text, words: JSON.parse(c.wordsText), ...o });
    if (wrong) throw new Error(`${f.path}: the change does not pass its check (${wrong})`);
    taken.add(c.wordsPath);
    out.push({ ...c, before: f.text });
  }
  return out;
}

/** The first pass as the service makes it, over the app in `dir`: planReactPass's answer, the lists that components share among it. */
export function planFor(dir) {
  const paths = [];
  (function go(pre) {
    for (const n of readdirSync(join(dir, pre))) {
      const p = pre ? `${pre}/${n}` : n;
      if (/(?:^|\/)(?:node_modules|\.git|dist|build|out|\.next|\.output)$/.test(p)) continue;
      const s = lstatSync(join(dir, p));
      if (s.isDirectory()) go(p); else if (s.isFile()) paths.push(p);
    }
  })('');
  const read = (p) => ({ path: p, mode: '100644', text: lstatSync(join(dir, p)).size < 512000 ? readFileSync(join(dir, p), 'utf8') : undefined });
  const need = reactPassFiles(paths), got = [...need.settings, ...need.components, ...need.modules].map(read);
  const plan = planReactPass([...got, ...reactWordsFiles(got, paths).map(read)], paths);
  if (plan.react.left.length) console.log('left alone:', plan.react.left.map(x => `${x.path} (${x.why})`).join(', ').slice(0, 1500));
  return plan;
}
/** What planFor answered, written into the app. */
export function writePlan(dir, plan) {
  for (const c of plan.changes) { mkdirSync(dirname(join(dir, c.path)), { recursive: true }); writeFileSync(join(dir, c.path), c.text); }
}

export function write(dir, changes) {
  for (const c of changes) {
    if (existsSync(join(dir, c.wordsPath))) throw new Error(`${c.wordsPath} is there already`);
    mkdirSync(dirname(join(dir, c.wordsPath)), { recursive: true });
    writeFileSync(join(dir, c.wordsPath), c.wordsText);
    writeFileSync(join(dir, c.path), c.text);
  }
}
