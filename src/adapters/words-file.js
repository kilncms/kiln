/**
 * Which files of a React app are words files (adapters/react.js). A module of
 * its own, so that the editor can tell before anyone types without taking the
 * adapter into its bundle.
 *
 *   src/kiln/components/Hero.json      the words of src/components/Hero.tsx
 *   kiln/app/page.json                 the words of app/page.tsx, no src folder
 *   apps/web/src/kiln/App.json         an app in a folder of its repository
 *
 * Never: package.json, tsconfig.json and their like, written as a tool reads
 * them, whatever folder they are in (a package of the repository may be called
 * kiln), what a build wrote, installed packages, a folder that starts with a
 * dot, and a `kiln` folder somewhere inside src (src/locales/kiln/en.json).
 *
 * Package.json, Vercel.json, Now.json and tsconfig-panel.json are the words of
 * the components Package.tsx, Vercel.tsx, Now.tsx and tsconfig-panel.tsx: the
 * tools look for their files in small letters, and for no name with a dash.
 */

// Read by name wherever they lie, exactly as written here.
const TOOL_FILE = /^(?:package|package-lock|npm-shrinkwrap|vercel|now|[tj]sconfig(?:\..*)?)\.json$/;
// Named by another configuration file (tsconfig-base.json), which lies where a package starts: straight in its folder.
const TOOL_PART = /^[tj]sconfig[^a-z].*\.json$/i;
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
  if (TOOL_PART.test(name) && k === segs.length - 1 && before[before.length - 1] !== 'src') return false;
  const src = before.indexOf('src');
  return src === -1 || src === before.length - 1;
}

/** One text's name in a whole file read as fields (react.js `fields`): its place, counted from 1 as a person counts. */
export const placeName = (segs) => segs.map(p => (/^\d+$/.test(p) ? String(Number(p) + 1) : p)).join(' ');
