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
 * And in a folder of that name with no src before it (kiln/app/page.json, or a
 * package of the repository that is called kiln) nothing that stands straight
 * in it, except the words of an app's two or three files that stand there
 * themselves: project.json, turbo.json, wrangler.json and whatever comes next
 * lie exactly there.
 *
 * Package.json, Vercel.json, Now.json and tsconfig-panel.json are the words of
 * the components Package.tsx, Vercel.tsx, Now.tsx and tsconfig-panel.tsx: the
 * tools look for their files in small letters, and for no name with a dash.
 */

// Read by name wherever they lie, exactly as written here.
const TOOL_FILE = /^(?:package|package-lock|npm-shrinkwrap|vercel|now|[tj]sconfig(?:\..*)?|project|workspace|wrangler|turbo|nx|deno|jsr|firebase|composer|lerna|angular|nest-cli|netlify|railway|render|fly|staticwebapp\.config|manifest|components|biome|renovate|cypress|serverless|tauri\.conf|capacitor\.config|babel\.config|api-extractor|tslint|eslint|bower|rush|knip|typedoc|global|appsettings(?:\..*)?|local\.settings|host|function|bunfig|metadata|config|settings|secrets|env)\.json$/;
// Named by another configuration file (tsconfig-base.json), which lies where a package starts: straight in its folder.
const TOOL_PART = /^[tj]sconfig[^a-z].*\.json$/i;
// Components that stand straight in an app without a src folder: App.jsx, main.jsx, and Next.js's own.
const AT_THE_TOP = /^(?:App|main|Main|index|Index)(?:-[2-9])?\.json$/;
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
  if (src === -1) return k < segs.length - 1 || AT_THE_TOP.test(name);
  return src === before.length - 1;
}

/** The folder of the app a words file belongs to, '' when that is the repository itself: 'apps/web/src/kiln/App.json' → 'apps/web'. */
export function appFolder(path) {
  const segs = String(path).split('/'), before = segs.slice(0, Math.max(0, segs.indexOf('kiln')));
  if (before[before.length - 1] === 'src') before.pop();
  return before.join('/');
}

/** The file a picture's address on the site itself names: '/images/hall.jpg' → 'public/images/hall.jpg', in the app's folder. Null for a web address. `address` has passed isPictureAddress. */
export function publicFile(path, address) {
  if (!/^\/(?!\/)/.test(address)) return null;
  try { return [appFolder(path), 'public', decodeURIComponent(address.split(/[?#]/)[0]).slice(1)].filter(Boolean).join('/'); } catch { return null; }
}

/** One text's name in a whole file read as fields (react.js `fields`): its place, counted from 1 as a person counts. */
export const placeName = (segs) => segs.map(p => (/^\d+$/.test(p) ? String(Number(p) + 1) : p)).join(' ');
