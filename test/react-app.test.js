/**
 * An app React draws (src/react-app.js): telling the kind, the two lines, the
 * pass over all of its components, and what its owner is told. Over three
 * small apps of our own (react-sites.js). What the service and the setup tool
 * do with it is in cloud-react.test.js and cli-wizard-react.test.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findReactApp, withReactLines, planReactPass, reactPassFiles, publisherOf, reactLeftSentence, reactReportSentences, reactBeforeSentences, reactAfterSentences, reactBefore, reactAfter, REACT_TAGS, NEXT_SIGN_IN } from '../src/react-app.js';
import { withKilnTags, isSitePage, KILN_TAGS } from '../worker/prepare.js';
import { VITE, START, NEXT, HERO_AND_FEATURES } from './react-sites.js';

const find = (files, asked = []) => findReactApp({
  paths: Object.keys(files), pages: Object.keys(files).filter(isSitePage),
  read: async (p) => { asked.push(p); return files[p] === undefined ? { notText: true } : files[p]; },
});
const texts = (files) => Object.fromEntries(Object.entries(files).map(([p, t]) => [p, typeof t === 'string' ? { text: t } : t]));
const findIn = (files, asked) => find(texts(files), asked);
const inFolder = (files, dir) => Object.fromEntries(Object.entries(files).map(([p, t]) => [`${dir}/${p}`, t]));
const without = (files, ...gone) => Object.fromEntries(Object.entries(files).filter(([p]) => !gone.includes(p)));
const pass = (files, base = '') => {
  const need = reactPassFiles(Object.keys(files), base);
  return planReactPass([...need.settings, ...need.components].map(p => ({ path: p, text: files[p] })), Object.keys(files), { base });
};

test('the three kinds are told apart, each with its own place for the two lines and for the sign-in page', async () => {
  const seen = async (files) => { const a = await findIn(files); return [a.state, a.kind, a.name, a.base, a.publicDir, a.shells.map(s => s.path), a.signIn.path, a.signIn.text]; };
  assert.deepEqual(await seen(VITE), ['ok', 'vite', 'Vite', '', 'public', ['index.html'], 'public/kiln/index.html', null]);
  assert.deepEqual(await seen(START), ['ok', 'start', 'TanStack Start', '', 'public', ['src/routes/__root.tsx'], 'public/kiln/index.html', null]);
  assert.deepEqual(await seen(NEXT), ['ok', 'next', 'Next.js', '', 'public', ['app/layout.tsx'], 'app/kiln/page.tsx', NEXT_SIGN_IN]);
});

test('an app in a folder of its repository is found there, unless the repository has web pages of its own or more than one app', async () => {
  const web = await findIn(inFolder(VITE, 'apps/web'));
  assert.deepEqual([web.base, web.publicDir, web.shells[0].path, web.signIn.path], ['apps/web', 'apps/web/public', 'apps/web/index.html', 'apps/web/public/kiln/index.html']);
  assert.equal(await findIn({ ...inFolder(VITE, 'demo'), 'index.html': '<body><h1>A plain site</h1></body>' }), null);
  assert.equal(await findIn({ ...inFolder(VITE, 'one'), ...inFolder(NEXT, 'two') }), null);
  assert.equal((await findIn({ ...NEXT, ...inFolder(VITE, 'examples/one') })).kind, 'next', 'the app at the top comes first');
});

test('who made it is known by what the maker leaves in the repository', async () => {
  const pkg = JSON.parse(VITE['package.json']);
  assert.equal((await findIn(VITE)).madeWith, null);
  assert.equal((await findIn({ ...VITE, 'package.json': JSON.stringify({ ...pkg, devDependencies: { ...pkg.devDependencies, 'lovable-tagger': '^1.1.0' } }) })).madeWith, 'lovable');
  assert.equal((await findIn({ ...VITE, '.bolt/config.json': '{}' })).madeWith, 'bolt');
});

test('everything else is left to what the service did before, and a site of plain pages is not read any more than it was', async () => {
  const pkg = JSON.parse(VITE['package.json']);
  const others = {
    'plain pages': { 'index.html': '<h1>Hi</h1>', 'about.html': '<h1>Us</h1>' },
    'plain pages with a package.json': { 'index.html': '<h1>Hi</h1>', 'package.json': '{"dependencies":{"react":"1","vite":"1"}}' },
    'Vite with another framework': { ...VITE, 'package.json': JSON.stringify({ ...pkg, dependencies: { vue: '^3' } }) },
    'a page with its own words, and a React part in it': { ...VITE, 'index.html': VITE['index.html'].replace('<div id="root"></div>', `<h1>The Bakery</h1><p>${'Bread and cakes. '.repeat(20)}</p><div id="root"></div>`) },
    'Next.js with the older pages folder': { ...without(NEXT, 'app/layout.tsx', 'app/page.tsx'), 'pages/index.tsx': NEXT['app/page.tsx'] },
    'React with no build Kiln knows': { ...VITE, 'package.json': JSON.stringify({ dependencies: { react: '^18', 'react-scripts': '5' } }) },
    'a package.json that cannot be read': { ...VITE, 'package.json': '{' },
  };
  for (const [name, files] of Object.entries(others)) assert.equal(await findIn(files), null, name);
  const asked = [];
  await findIn(others['plain pages with a package.json'], asked);
  assert.deepEqual(asked, [], 'nothing is read');
});

test('an app set up in a way Kiln does not add itself to is named as one, and a comment about such a setting is not the setting', async () => {
  const vite = (line) => ({ ...VITE, 'vite.config.ts': `export default { plugins: [], ${line} };\n` });
  for (const line of ["base: '/shop/'", 'base: process.env.BASE', "root: 'web'", 'publicDir: false', "publicDir: '../static'"]) assert.equal((await findIn(vite(line))).state, 'react_unusual', line);
  for (const line of ["base: '/'", 'base: "./"', '// base: "/x/"']) assert.equal((await findIn(vite(line))).state, 'ok', line);
  assert.equal((await findIn(vite("publicDir: './static'"))).signIn.path, 'static/kiln/index.html');
  assert.equal((await findIn({ ...NEXT, 'next.config.mjs': "export default { basePath: '/docs' };" })).state, 'react_unusual');
  assert.equal((await findIn({ ...NEXT, 'next.config.mjs': "export default { pageExtensions: ['page.mdx'] };" })).state, 'react_unusual');
  assert.equal((await findIn({ ...NEXT, 'next.config.mjs': "export default { pageExtensions: ['js', 'jsx', 'mdx', 'ts', 'tsx'] };" })).state, 'ok');
  // A layout under a folder that changes has no address of its own for the sign-in page; one under a group in ( ) has.
  assert.equal((await findIn({ ...without(NEXT, 'app/layout.tsx'), 'app/[locale]/layout.tsx': NEXT['app/layout.tsx'] })).state, 'react_unusual');
  const group = await findIn({ ...without(NEXT, 'app/layout.tsx'), 'app/(site)/layout.tsx': NEXT['app/layout.tsx'], 'app/(site)/news/layout.tsx': 'export default ({ children }) => <div>{children}</div>;' });
  assert.deepEqual([group.shells.map(s => s.path), group.signIn.path], [['app/(site)/layout.tsx'], 'app/(site)/kiln/page.tsx']);
  assert.equal((await findIn({ ...NEXT, 'app/layout.tsx': 'export default ({ children }) => children;' })).state, 'react_no_layout');
  assert.equal((await findIn({ ...START, 'src/routes/__root.tsx': '// </body>\nexport const Route = {};' })).state, 'react_no_layout');
  const broken = texts(NEXT); broken['app/layout.tsx'] = { failed: true };
  assert.deepEqual(await find(broken), { state: 'github' });
});

test('the two lines go at the end of <body>, nothing else changes, and a second time changes nothing', () => {
  const ends = (files, path) => { const r = withReactLines(files[path], path, withKilnTags); assert.equal(r.state, 'added'); assert.deepEqual(withReactLines(r.text, path, withKilnTags), { text: r.text, state: 'already' }); return r.text; };
  assert.equal(ends(VITE, 'index.html'), VITE['index.html'].replace('  </body>', `  ${KILN_TAGS[0]}\n  ${KILN_TAGS[1]}\n  </body>`));
  assert.equal(ends(START, 'src/routes/__root.tsx'), START['src/routes/__root.tsx'].replace('      </body>', `        ${REACT_TAGS[0]}\n        ${REACT_TAGS[1]}\n      </body>`));
  assert.equal(ends(NEXT, 'app/layout.tsx'), NEXT['app/layout.tsx'].replace('{children}</body>', `{children}\n        ${REACT_TAGS[0]}\n        ${REACT_TAGS[1]}\n      </body>`));
  // Every <body> of the file, its line ends kept, and no word of a comment or a string taken for one.
  const two = 'export default ({ shut, children }) => shut ? (\r\n  <html><body>\r\n    <p>Shut</p>\r\n  </body></html>\r\n) : (\r\n  <html>\r\n    {/* </body> */}\r\n    <body>\r\n      {children}\r\n    </body>\r\n  </html>\r\n);\r\nconst s = "</body>";\r\n';
  const r = withReactLines(two, 'app/layout.jsx', withKilnTags);
  assert.equal(r.state, 'added');
  assert.equal(r.text.split(REACT_TAGS[1]).length, 3);
  assert.equal(r.text.replace(/[ \t]*<script [^\r\n]*\r\n/g, ''), two);
  assert.equal(withReactLines('export default () => <Body />;', 'app/layout.tsx', withKilnTags).state, 'no-body');
});

test('the pass moves the words of every component it can be sure of, and names the rest', () => {
  const plan = pass(VITE);
  assert.deepEqual(plan.react, { pieces: HERO_AND_FEATURES, files: 2, left: [] });
  assert.deepEqual(plan.changes.map(c => c.path), ['src/components/Features.tsx', 'src/kiln/components/Features.json', 'src/components/Hero.tsx', 'src/kiln/components/Hero.json']);
  assert.match(plan.changes[2].text, /<Button className="cta" data-kiln-source="src\/kiln\/components\/Hero\.json#\/button">/, 'the app\'s own button hands the mark on, known from its file under components/ui');
  assert.deepEqual(pass(NEXT).changes.filter(c => c.path.endsWith('.json')).map(c => c.path), ['kiln/components/Features.json', 'kiln/components/Hero.json']);
  // In a folder of the repository, the mark names the file from the repository's top.
  const web = pass(inFolder(VITE, 'web'), 'web');
  assert.equal(web.changes[3].path, 'web/src/kiln/components/Hero.json');
  assert.match(web.changes[2].text, /import kilnWords from "\.\.\/kiln\/components\/Hero\.json";[\s\S]*data-kiln-source="web\/src\/kiln\/components\/Hero\.json#\/h1"/);

  // Once more over what it wrote: nothing.
  const after = { ...VITE, ...Object.fromEntries(plan.changes.map(c => [c.path, c.text])) };
  assert.deepEqual(pass(after).changes, []);

  const odd = pass({
    ...VITE,
    'src/components/._Hero.tsx': '\u0000 a leftover of a Mac',
    'src/kiln/components/hero.json': '{}',                                   // there already, but for a capital
    'src/components/Features.jsx': 'export default () => <p>Another one</p>;', // the same words file as Features.tsx
    'src/pages/package.tsx': 'export default () => <h1>What you get</h1>;',    // a words file named package.json
    'src/plans/Package.tsx': 'export default () => <h1>What you get</h1>;',    // one named Package.json, which no tool reads
    'src/pages/Broken.tsx': 'export default () => <h1>Oh no</h2>;',
    'src/pages/Named.tsx': 'const kilnWords = 1;\nexport default () => <h1>Mine</h1>;',
  });
  assert.deepEqual(odd.react.left, [
    { path: 'src/components/Features.tsx', why: 'words_file' }, { path: 'src/components/Hero.tsx', why: 'words_file' },
    { path: 'src/pages/Broken.tsx', why: 'unread' }, { path: 'src/pages/Named.tsx', why: 'name' }, { path: 'src/pages/package.tsx', why: 'path' },
  ]);
  assert.deepEqual(odd.changes.map(c => c.path), ['src/components/Features.jsx', 'src/kiln/components/Features.json', 'src/plans/Package.tsx', 'src/kiln/plans/Package.json']);

  // An app whose own settings stop its code from reading a words file is left whole.
  const shut = pass({ ...VITE, 'tsconfig.json': '{ "compilerOptions": { "resolveJsonModule": false } }' });
  assert.deepEqual([shut.changes, shut.report.blocked], [[], 'resolveJsonModule']);
  assert.match(reactReportSentences(shut.report)[0], /^This app is set up in a way that does not let Kiln move its words out of the code\. Nothing was changed\./);
});

test('who publishes: Lovable and Bolt by their address, or because the owner said so', () => {
  assert.equal(publisherOf('https://bakery.lovable.app'), 'Lovable');
  assert.equal(publisherOf('https://bakery.bolt.host/'), 'Bolt');
  for (const o of ['https://bakery.example', 'https://notlovable.app', 'https://lovable.app.example', '', null, 'nonsense']) assert.equal(publisherOf(o), null, String(o));
  assert.equal(publisherOf('https://bakery.example', 'lovable'), 'Lovable');
  assert.equal(publisherOf('https://bakery.example', 'bolt'), 'Bolt');
  assert.equal(publisherOf('https://bakery.example', 'other'), null);
});

test('the sentences, word for word', () => {
  const report = (left = {}, more = {}) => ({ left: { mixed: 0, withTags: 0, otherPart: 0, inList: 0, fromCode: 0, otherTag: 0, odd: 0, outside: 0, marked: 0, ...left }, unread: [], ...more });
  const plan = (pieces, files, left, r) => ({ react: { pieces, files, left }, report: r });
  assert.equal(reactLeftSentence(report()), '');
  assert.equal(reactLeftSentence(report({ marked: 9 })), '', 'what is marked is not left');
  assert.equal(reactLeftSentence(report({ fromCode: 1 })), '1 more text stays in the code, because it comes from a database or is worked out by the app.');
  assert.equal(reactLeftSentence(report({ inList: 3 })), '3 more texts stay in the code, because they are in lists Kiln cannot follow safely.');
  assert.equal(reactLeftSentence(report({ fromCode: 12, otherPart: 1, inList: 2, odd: 1, mixed: 1 })), '17 more texts stay in the code: 12 come from a database or are worked out by the app, 1 is handed from one part of the app to another, 2 are in lists Kiln cannot follow safely and 2 stand where Kiln cannot mark them safely.');
  assert.deepEqual(reactReportSentences(report()), ["Kiln found no text in this app's code that it can mark by itself."]);
  assert.deepEqual(reactReportSentences(report({ marked: 10 }, { unread: ['a.tsx'] })), ['Kiln has nothing more to mark by itself in this app. 10 texts can be edited already.', 'Kiln could not read 1 file of this app, so it is not counted.']);
  assert.deepEqual(reactBeforeSentences(plan(1, 1, [], report())), ["Kiln will move 1 text out of 1 file of this app's code into a file it can edit, and leave it showing in the same place. Your pages will look the same. Press Mark them to make this change."]);
  assert.deepEqual(reactAfterSentences(plan(48, 9, [{}, {}], report())), ["48 texts can now be edited. Your site is building again. When it is done, open your site's address with /kiln at the end, sign in and click any of them.", 'Kiln left 2 files as they were, because it could not be sure the change was safe there.']);
  assert.deepEqual(reactAfterSentences(plan(1, 1, [], report()), { publisher: 'Bolt' }), ["1 text can now be edited. This change goes live when you press Publish in Bolt. Then open your site's address with /kiln at the end, sign in and click it.", 'Each edit you save in Kiln also goes live when you press Publish in Bolt.']);
  const next = { name: 'Next.js', publicDir: 'public', signIn: { path: 'app/kiln/page.tsx' } };
  assert.equal(reactBefore(next, { add: ['public/assets/kiln.js', 'app/kiln/page.tsx'], lines: ['app/layout.tsx'] }), 'This is a React app, built with Next.js. Kiln will add its own files to the public folder, its sign-in page, app/kiln/page.tsx, and two lines to app/layout.tsx. Your pages and your words stay as they are. Press Add Kiln to make this change.');
  assert.equal(reactBefore(next, { add: [], lines: ['app/layout.tsx'] }), 'This is a React app, built with Next.js. Kiln will add two lines to app/layout.tsx. Your pages and your words stay as they are. Press Add Kiln to make this change.');
  assert.match(reactAfter({ publisher: 'Lovable' })[0], /^Kiln is in your repository\. It goes live when you press Publish in Lovable\./);
});
