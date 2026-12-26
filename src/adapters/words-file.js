/**
 * Which files of a React app are words files (adapters/react.js). A module of
 * its own, so that the editor can tell before anyone types without taking the
 * adapter into its bundle.
 *
 *   src/kiln/components/Hero.json      the words of src/components/Hero.tsx
 *   kiln/app/page.json                 the words of app/page.tsx, no src folder
 *   apps/web/src/kiln/App.json         an app in a folder of its repository
 *
 * Never: package.json, tsconfig.json and their like, whatever folder they are in
 * (so the words of a component file called Package cannot be edited), what a build
 * wrote, installed packages, a folder that starts with a dot, and a `kiln`
 * folder somewhere inside src (src/locales/kiln/en.json).
 */

// Read by name wherever they lie, or never written by the worker (worker/index.js isSensitivePath).
const TOOL_FILE = /^(?:package|package-lock|npm-shrinkwrap|vercel|now|tsconfig.*|jsconfig.*)\.json$/i;
const NOT_SOURCE = new Set(['node_modules', 'dist', 'build', 'out', 'public', 'static', 'coverage', 'vendor']);

export function isWordsFile(path) {
  const segs = String(path || '').split('/');
  const name = segs.pop();
  if (!/^[^.].*\.json$/.test(name)) return false;
  if (TOOL_FILE.test(name)) return false;
  const k = segs.indexOf('kiln');
  if (k === -1) return false;
  const before = segs.slice(0, k);
  if (segs.some(s => s === '' || s.startsWith('.'))) return false;
  if (before.some(s => NOT_SOURCE.has(s))) return false;
  const src = before.indexOf('src');
  return src === -1 || src === before.length - 1;
}
