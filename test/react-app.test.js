/**
 * An app React draws (src/react-app.js): telling the kind, the two lines, the
 * pass over all of its components, and what its owner is told. Over three
 * small apps of our own (react-sites.js). What the service and the setup tool
 * do with it is in cloud-react.test.js and cli-wizard-react.test.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findReactApp, withReactLines, planReactPass, reactPassFiles, reactWordsFiles, publisherOf, reactLeftSentence, reactReportSentences, reactBeforeSentences, reactAfterSentences, reactBefore, reactAfter, REACT_TAGS, NEXT_SIGN_IN } from '../src/react-app.js';
import { changeReact, checkReactChange } from '../src/react-firstpass.js';
import { appFiles, sharedLists } from '../src/react-lists.js';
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
  const need = reactPassFiles(Object.keys(files), base), of = (list) => list.map(p => ({ path: p, text: files[p] }));
  const read = of([...need.settings, ...need.components, ...need.modules]);
  return planReactPass([...read, ...of(reactWordsFiles(read, Object.keys(files), base))], Object.keys(files), { base });
};
const put = (files, plan) => ({ ...files, ...Object.fromEntries(plan.changes.map(c => [c.path, c.text])) });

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

test('a site of plain pages Kiln is on already, or with one page of its own words beside the app, stays a site of plain pages', async () => {
  const cfg = (adapter) => `window.KILN = { repo: 'a/b'${adapter ? `, adapter: '${adapter}'` : ''} };`;
  assert.equal(await findIn({ ...VITE, 'assets/kiln-config.js': cfg('') }), null);
  assert.equal((await findIn({ ...VITE, 'public/assets/kiln-config.js': cfg('react') })).state, 'ok');
  assert.equal((await findIn({ ...VITE, 'public/assets/kiln-config.js': cfg('') })).state, 'ok', 'in public it is the app\'s, whatever it says');
  const own = VITE['index.html'].replace('<div id="root"></div>', `<h1>The Bakery</h1><p>${'Bread and cakes. '.repeat(20)}</p>`);
  assert.equal(await findIn({ ...VITE, 'about.html': own }), null);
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
  assert.deepEqual(plan.react, { pieces: HERO_AND_FEATURES, pictures: 0, links: 0, files: 2, left: [] });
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
  assert.deepEqual(odd.react.left, [{ path: 'src/pages/Broken.tsx', why: 'unread' }, { path: 'src/pages/Named.tsx', why: 'name' }]);
  // A name that is taken, or that a tool reads as its own settings, is not written: the words go beside it.
  assert.deepEqual(odd.changes.map(c => c.path), [
    'src/components/Features.jsx', 'src/kiln/components/Features.json', 'src/components/Features.tsx', 'src/kiln/components/Features-2.json',
    'src/components/Hero.tsx', 'src/kiln/components/Hero-2.json', 'src/pages/package.tsx', 'src/kiln/pages/package-2.json', 'src/plans/Package.tsx', 'src/kiln/plans/Package.json',
  ]);
  assert.match(odd.changes[4].text, /import kilnWords from "\.\.\/kiln\/components\/Hero-2\.json";[\s\S]*data-kiln-source="src\/kiln\/components\/Hero-2\.json#\/h1"/);
  // An app without a src folder: a component straight at its top has no words file of its own, but App has.
  const top = pass({ ...NEXT, 'Hero.jsx': 'export default () => <h1>What you get</h1>;', 'App.jsx': 'export default () => <h1>What you get</h1>;' });
  assert.deepEqual(top.react.left, [{ path: 'Hero.jsx', why: 'path' }]);
  assert.ok(top.changes.some(c => c.path === 'kiln/App.json'));

  // An app whose own settings stop its code from reading a words file is left whole.
  const shut = pass({ ...VITE, 'tsconfig.json': '{ "compilerOptions": { "resolveJsonModule": false } }' });
  assert.deepEqual([shut.changes, shut.report.blocked], [[], 'resolveJsonModule']);
  assert.match(reactReportSentences(shut.report)[0], /^This app is set up in a way that does not let Kiln move its words out of the code\. Nothing was changed\./);
});

const PART = `import { Card } from "./Card";

const plans = [
  { name: "Small", text: "One loaf a week" },
  { name: "Large", text: "Two loaves a week" },
];

export default function Plans() {
  return (
    <section className="plans">
      <h2>Bread every week</h2>
      <p>Pay by the <b>month</b> or by the year</p>
      <ul>{plans.map((p) => <li key={p.name}><h3>{p.name}</h3><p>{p.text}</p></li>)}</ul>
    </section>
  );
}
`;
const APP = { 'package.json': '{"dependencies":{"react":"18"},"devDependencies":{"vite":"5"}}', 'src/parts/Plans.tsx': PART };
const PLANS = 'src/kiln/parts/Plans.json';

test('words written into a part after it was marked are taken by the next marking, and every other text keeps its place and its words', () => {
  let app = put(APP, pass(APP));
  assert.deepEqual(pass(app).changes, [], 'nothing new, nothing done');
  // The owner changes a heading. Then the code gets a new line, one more list item and a class name.
  app[PLANS] = app[PLANS].replace('"Bread every week"', JSON.stringify('Bread "every" week & more'));
  const was = JSON.parse(app[PLANS]);
  app['src/parts/Plans.tsx'] = app['src/parts/Plans.tsx']
    .replace('      <ul>', '      <h2>Open on Sundays</h2>\n      <ul>').replace('\n];', '\n  { name: "Rye", text: "Fridays only" },\n];').replace('"plans"', '"plans wide"');
  const plan = pass(app);
  assert.deepEqual(plan.react, { pieces: 3, pictures: 0, links: 0, files: 1, left: [] });
  assert.deepEqual(plan.changes.map(c => c.path), ['src/parts/Plans.tsx', PLANS]);
  app = put(app, plan);
  const now = JSON.parse(app[PLANS]);
  const added = Object.keys(now).filter(k => !(k in was));
  assert.equal(added.length, 1);
  assert.equal(now[added[0]], 'Open on Sundays');
  assert.deepEqual({ ...now, [added[0]]: undefined }, { ...was, plans: [...was.plans, { name: 'Rye', text: 'Fridays only' }], [added[0]]: undefined });
  assert.match(app['src/parts/Plans.tsx'], /className="plans wide"/);
  assert.equal(app['src/parts/Plans.tsx'].match(/import kilnWords/g).length, 1);
  assert.deepEqual(pass(app).changes, []);
  // Windows line ends, and the app in a folder of its repository.
  let web = Object.fromEntries(Object.entries(APP).map(([p, t]) => [`web/${p}`, t.replace(/\n/g, '\r\n')]));
  web = put(web, pass(web, 'web'));
  web['web/src/parts/Plans.tsx'] = web['web/src/parts/Plans.tsx'].replace('      <ul>', '      <h2>Open on Sundays</h2>\r\n      <ul>');
  const again = pass(web, 'web');
  assert.equal(again.react.pieces, 1);
  assert.doesNotMatch(again.changes[0].text, /[^\r]\n/);
});

test('a further marking never writes over words another part reads, and leaves a part that uses them in its own way', () => {
  const app = put(APP, pass(APP));
  const line = '      <h2>Open on Sundays</h2>\n      <ul>';
  // A copy of the part reads the same words: the changed one gets a file of its own.
  const twin = { ...app, 'src/parts/PlansToo.tsx': app['src/parts/Plans.tsx'], 'src/parts/Plans.tsx': app['src/parts/Plans.tsx'].replace('      <ul>', line) };
  const two = pass(twin);
  assert.deepEqual(two.changes.map(c => c.path), ['src/parts/Plans.tsx', 'src/kiln/parts/Plans-2.json']);
  assert.match(two.changes[0].text, /Plans-2\.json"/);
  assert.doesNotMatch(two.changes[0].text, /Plans\.json/);
  // The part written anew, without the words: the old file stays, whatever it says.
  const anew = pass({ ...app, 'src/parts/Plans.tsx': PART });
  assert.deepEqual([anew.react.pieces > 0, anew.changes[1].path], [true, 'src/kiln/parts/Plans-2.json']);
  // Used in a way Kiln did not write, a words file that is gone, or a place it does not hold: left, and named.
  const odd = { 'a use of its own': [app['src/parts/Plans.tsx'].replace('      <ul>', `${line.replace('<ul>', '<i>{Object.keys(kilnWords).length}</i><ul>')}`), app[PLANS]],
    'a place that is not there': [app['src/parts/Plans.tsx'].replace('      <ul>', `${line.replace('<ul>', '<i>{kilnWords.nothing}</i><ul>')}`), app[PLANS]],
    'words that cannot be read': [app['src/parts/Plans.tsx'].replace('      <ul>', line), '{'] };
  for (const [what, [text, words]] of Object.entries(odd)) {
    const plan = pass({ ...app, 'src/parts/Plans.tsx': text, [PLANS]: words });
    assert.deepEqual([plan.changes, plan.react.left], [[], [{ path: 'src/parts/Plans.tsx', why: 'name' }]], what);
  }
});

test('an app marked before pictures and links gets them by the next marking, and what would lose a text is left', () => {
  const part = PART.replace('<section className="plans">', '<section className="plans">\n      <img src="/loaf.jpg" alt="A loaf" />').replace('or by the year</p>', 'or by the year</p>\n      <a href="/order">Order</a>');
  const old = changeReact('src/parts/Plans.tsx', part, { attrs: false });
  const app = { ...APP, 'src/parts/Plans.tsx': old.text, [PLANS]: old.wordsText.replace('Order', 'Order now') }, was = JSON.parse(app[PLANS]);
  const plan = pass(app), now = put(app, plan);
  assert.deepEqual(plan.react, { pieces: 0, pictures: 1, links: 1, files: 1, left: [] });
  assert.equal(reactBeforeSentences(plan)[0], "Kiln will move 1 picture address and 1 link address out of 1 file of this app's code into a file it can edit, and leave everything on your pages in the same place. Your pages will look the same. Press Mark them to make this change.");
  assert.deepEqual(JSON.parse(now[PLANS]), { ...was, img: { src: '/loaf.jpg', alt: 'A loaf' }, linkTo: { href: '/order' } });
  assert.deepEqual(pass(now).changes, [], 'and nothing by the one after it');
  // The list is handed to another part by now: its texts could not be moved again.
  const handed = pass({ ...app, 'src/parts/Plans.tsx': old.text.replace('<ul>', '<Card plans={plans} /><ul>') });
  assert.deepEqual([handed.changes, handed.react.left], [[], [{ path: 'src/parts/Plans.tsx', why: 'name' }]]);
});

test('links stay in the code where Next.js checks every one of them against its pages', () => {
  const app = { 'package.json': '{"dependencies":{"next":"15"}}', 'tsconfig.json': '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler"}}',
    'app/page.tsx': 'import Link from "next/link";\nexport default function Page() { return <main><Link href="/menu">Menu</Link><a href="/old">Old</a></main>; }\n' };
  const links = (config) => pass({ ...app, ...config }).react.links;
  assert.equal(links({}), 2);
  assert.equal(links({ 'next.config.mjs': 'export default { reactStrictMode: true };' }), 2);
  assert.equal(links({ 'next.config.ts': 'export default { experimental: { typedRoutes: true } };' }), 1);
  assert.equal(links({ 'next.config.js': 'module.exports = { typedRoutes: process.env.X === "1" };' }), 1);
  assert.equal(links({ 'next.config.js': 'module.exports = { typedRoutes: false };' }), 2);
});

test('a large or odd file does not hold the service up', () => {
  const many = `export default function X() { return <ul>${'{["Q"].map((a) => <p>{a}</p>)}'.repeat(1500)}</ul>; }`;
  const began = process.cpuUsage().user;
  pass({ ...APP, 'src/parts/Plans.tsx': many });
  assert.equal(withReactLines(`const x = a${'.b'.repeat(20000)};\nexport default () => <body>x</body>;`, 'app/layout.tsx', withKilnTags).state, 'no-body');
  withReactLines('<script src="a'.repeat(1000), 'app/layout.tsx', withKilnTags);
  assert.ok((process.cpuUsage().user - began) / 1e6 < 10, 'it was 48 seconds once');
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
  assert.deepEqual(reactReportSentences(report()), ["Kiln found no text, picture or link in this app's code that it can mark by itself."]);
  assert.deepEqual(reactReportSentences(report({ marked: 10 }, { unread: ['a.tsx'] })), ['Kiln has nothing more to mark by itself in this app. 10 texts can be edited already.', 'Kiln could not read 1 file of this app, so it is not counted.']);
  assert.deepEqual(reactBeforeSentences(plan(1, 1, [], report())), ["Kiln will move 1 text out of 1 file of this app's code into a file it can edit, and leave it showing in the same place. Your pages will look the same. Press Mark them to make this change."]);
  assert.deepEqual(reactAfterSentences(plan(48, 9, [{}, {}], report())), ["48 texts can now be edited. Your site is building again. When it is done, open your site's address with /kiln at the end, sign in and click any of them.", 'Kiln left 2 files as they were, because it could not be sure the change was safe there.']);
  assert.deepEqual(reactAfterSentences(plan(1, 1, [], report()), { publisher: 'Bolt' }), ["1 text can now be edited. This change goes live when you press Publish in Bolt. Then open your site's address with /kiln at the end, sign in and click it.", 'Each edit you save in Kiln also goes live when you press Publish in Bolt.']);
  // Pictures and links, once an app has some.
  const all = { react: { pieces: 48, pictures: 1, links: 12, files: 9, left: [] }, report: report({}, { picturesLeft: 3, linksLeft: 1 }) };
  assert.deepEqual(reactBeforeSentences(all), ["Kiln will move 48 texts, 1 picture address and 12 link addresses out of 9 files of this app's code into files it can edit, and leave everything on your pages in the same place. Your pages will look the same. Press Mark them to make this change.",
    '3 pictures and 1 link stay in the code, because they come from a database or the app does something of its own with them.']);
  assert.match(reactAfterSentences(all)[0], /^48 texts, 1 picture and 12 links can now be edited\. .* sign in and click any of them\.$/);
  assert.match(reactAfterSentences({ react: { pieces: 0, pictures: 0, links: 1, files: 1, left: [] }, report: report() })[0], /^1 link can now be edited\. .* sign in and click it\.$/);
  assert.deepEqual(reactReportSentences(report({ marked: 10, fromCode: 1 }, { picturesMarked: 2, linksMarked: 1, linksLeft: 1 })), ['Kiln has nothing more to mark by itself in this app. 10 texts, 2 pictures and 1 link can be edited already.',
    '1 more text stays in the code, because it comes from a database or is worked out by the app.', '1 link stays in the code, because it comes from a database or the app does something of its own with it.']);
  const next = { name: 'Next.js', publicDir: 'public', signIn: { path: 'app/kiln/page.tsx' } };
  assert.equal(reactBefore(next, { add: ['public/assets/kiln.js', 'app/kiln/page.tsx'], lines: ['app/layout.tsx'] }), 'This is a React app, built with Next.js. Kiln will add its own files to the public folder, its sign-in page, app/kiln/page.tsx, and two lines to app/layout.tsx. Your pages and your words stay as they are. Press Add Kiln to make this change.');
  assert.equal(reactBefore(next, { add: [], lines: ['app/layout.tsx'] }), 'This is a React app, built with Next.js. Kiln will add two lines to app/layout.tsx. Your pages and your words stay as they are. Press Add Kiln to make this change.');
  assert.match(reactAfter({ publisher: 'Lovable' })[0], /^Kiln is in your repository\. It goes live when you press Publish in Lovable\./);
});

// ── Lists that several components share ──────────────────────────────────────

const PKG = JSON.stringify({ scripts: { build: 'vite build' }, dependencies: { react: '^19.0.0', 'react-router-dom': '^7.0.0', '@tanstack/react-router': '^1.0.0' } });
const SERVICES = `import type { Service } from "../types";
import oven from "../assets/oven.jpg";

export const services: Service[] = [
  { slug: "bread", kind: "daily", tone: "bg-amber-100", title: "Bread", text: "Baked at five.", photo: oven, points: ["Slow", "Local"] },
  { slug: "cakes", kind: "order", tone: "bg-rose-100", title: "Cakes", text: "Ordered by noon.", photo: "/cake.jpg", points: ["Fresh"] },
];
`;
const TYPES = 'export interface Service {\n  slug: string;\n  kind: "daily" | "order";\n  tone: string;\n  title: string;\n  text: string;\n  photo: string;\n  points: string[];\n}\n';
const LISTED = `import { services } from "@/data/services";
export default function List() {
  return <ul>{services.map((s) => <li key={s.slug} className={s.tone}><h3>{s.title}</h3><p>{s.text}</p></li>)}</ul>;
}
`;
const DETAIL = `import { useParams } from "react-router-dom";
import { services } from "../data/services";
export default function Detail() {
  const { slug } = useParams();
  const service = services.find((s) => s.slug === slug);
  if (!service) return null;
  return (
    <article>
      <h1>{service.title}</h1>
      <img src={service.photo} alt="" />
      {service.points.map((p, n) => <b key={p}>{p}</b>)}
      <p>Made here.</p>
    </article>
  );
}
`;
const SHOP = { 'package.json': PKG, 'tsconfig.json': '{}', 'src/types.ts': TYPES, 'src/data/services.ts': SERVICES, 'src/pages/List.tsx': LISTED, 'src/pages/Detail.tsx': DETAIL };
/** The app after a pass that is right, and only then: nothing left alone, and a second pass changes nothing. */
const passed = (files) => {
  const plan = pass(files), after = put(files, plan);
  assert.deepEqual(plan.react.left, []);
  assert.deepEqual(pass(after).changes, [], 'a second pass has nothing to do');
  return after;
};
const wordsIn = (files, path) => (files[path] ? JSON.parse(files[path]) : null);
const shop = (more) => passed({ ...SHOP, ...more });
/** The marks of a file, without the words file they name. */
const marksIn = (text) => [...text.matchAll(/data-kiln-(?:source|inside|attrs)=(?:"([^"]*)"|\{`([^`]*)`\})/g)].map(m => (m[1] ?? m[2]).replace(/^src\/kiln\//, ''));

test('a list in a file of its own: its texts go into one words file, and every page that shows one names the same place', () => {
  const plan = pass(SHOP), after = passed(SHOP);
  assert.deepEqual(wordsIn(after, 'src/kiln/data/services.json'), { services: [
    { title: 'Bread', text: 'Baked at five.', photo: { src: '' }, points: ['Slow', 'Local'] },
    { title: 'Cakes', text: 'Ordered by noon.', photo: { src: '/cake.jpg' }, points: ['Fresh'] },
  ] });
  assert.equal(after['src/data/services.ts'], SERVICES
    .replace('import oven from "../assets/oven.jpg";', 'import oven from "../assets/oven.jpg";\nimport kilnWords from "../kiln/data/services.json";')
    .replace('"Bread"', 'kilnWords.services[0].title').replace('"Baked at five."', 'kilnWords.services[0].text').replace('photo: oven', 'photo: kilnWords.services[0].photo.src || oven')
    .replace('"Slow", "Local"', 'kilnWords.services[0].points[0], kilnWords.services[0].points[1]')
    .replace('"Cakes"', 'kilnWords.services[1].title').replace('"Ordered by noon."', 'kilnWords.services[1].text').replace('"/cake.jpg"', 'kilnWords.services[1].photo.src').replace('"Fresh"', 'kilnWords.services[1].points[0]'));
  assert.deepEqual(marksIn(after['src/pages/List.tsx']), ['data/services.json#/services/${i}/title', 'data/services.json#/services/${i}/text']);
  assert.match(after['src/pages/List.tsx'], /services\.map\(\(s, i\) => /);
  assert.doesNotMatch(after['src/pages/List.tsx'], /kilnWords/, 'a page that only shows the list reads no words file of its own');
  assert.equal(after['src/kiln/pages/List.json'], undefined);
  assert.deepEqual(marksIn(after['src/pages/Detail.tsx']), [
    'data/services.json#/services/${services.indexOf(service)}/title', 'data/services.json#src=/services/${services.indexOf(service)}/photo/src',
    'data/services.json#/services/${services.indexOf(service)}/points/${n}', 'pages/Detail.json#/p']);
  assert.deepEqual([plan.react.pieces, plan.react.pictures, plan.react.files], [8, 2, 2]);
  assert.equal(plan.report.left.inList + plan.report.left.fromCode, 0);
});

test('what the code asks of a list stays in the code: what a page is looked up by, sorted into, drawn with or named by', () => {
  const page = `import { services } from "@/data/services";
export default function List({ active }) {
  const some = services.filter((s) => s.kind === active);
  return <ul>{some.map((s) => <li key={s.slug} className={s.tone}><a href={\`/services/\${s.slug}\`}>{s.slug}</a><i>{s.kind}</i><b>{s.tone}</b><p>{s.text}</p></li>)}</ul>;
}
`;
  const after = passed({ ...SHOP, 'src/pages/List.tsx': page, 'src/pages/Detail.tsx': 'export default () => null;\n' });
  assert.deepEqual(wordsIn(after, 'src/kiln/data/services.json'), { services: [{ text: 'Baked at five.' }, { text: 'Ordered by noon.' }] });
  assert.deepEqual(marksIn(after['src/pages/List.tsx']), ['data/services.json#/services/${services.indexOf(s)}/text'], 'a filtered list says itself which item it shows');
  // Asked in another file than the one that shows it.
  const asks = (code) => wordsIn(shop({ 'src/lib/use.ts': `import { services } from "../data/services";\n${code}\n` }), 'src/kiln/data/services.json')?.services[0];
  assert.deepEqual(Object.keys(asks('export const has = (t: string) => services.some((s) => s.title === t);')), ['text', 'photo', 'points']);
  assert.deepEqual(Object.keys(asks('export const slugOf = (t: string) => t.toLowerCase();\nexport const all = services.map((s) => slugOf(s.text));')), ['title', 'photo', 'points']);
  assert.deepEqual(Object.keys(asks('export const names = services.map((s) => s.title).join(", ");')), ['text', 'photo', 'points']);
  assert.deepEqual(Object.keys(asks('export const count = services.length, first = services.find((s) => s.slug === "bread");')), ['title', 'text', 'photo', 'points']);
  for (const code of ['export const byHand = services.reduce((n, s) => n + s.title.length, 0);', 'services.sort((a, b) => a.slug < b.slug ? -1 : 1);', 'services.push({ ...services[0] });', 'export const get = (k: string) => (services as any)[k];', 'save(services);']) assert.equal(asks(code), undefined, code);
});

test('a list may be handed on: by another file, under another name, as the default, as a const of its own, by a function', () => {
  const title = (files, page = 'src/pages/Home.tsx') => { const after = passed({ 'package.json': PKG, 'tsconfig.json': '{}', ...files }); return [Object.keys(after).filter(p => p.startsWith('src/kiln/')), marksIn(after[page])]; };
  const show = (line, list = 'items') => `${line}\nexport default function Home() {\n  return <ul>{${list}.map((x) => <li key={x.id}>{x.title}</li>)}</ul>;\n}\n`;
  const LISTS = 'export const items = [{ id: 1, title: "One thing" }];\n', mark = ['data/items.json#/items/${i}/title'], file = ['src/kiln/data/items.json'];
  assert.deepEqual(title({ 'src/data/items.ts': LISTS, 'src/data/index.ts': 'export * from "./items";\n', 'src/pages/Home.tsx': show('import { items } from "@/data";') }), [file, mark]);
  assert.deepEqual(title({ 'src/data/items.ts': LISTS, 'src/data/index.ts': 'export { items as things } from "./items";\n', 'src/pages/Home.tsx': show('import { things as items } from "../data";') }), [file, mark]);
  assert.deepEqual(title({ 'src/data/items.ts': LISTS, 'src/pages/Home.tsx': show('import * as data from "../data/items";', 'data.items') }), [file, mark]);
  assert.deepEqual(title({ 'src/data/items.ts': 'const items = [{ id: 1, title: "One thing" }];\nexport default items;\n', 'src/pages/Home.tsx': show('import items from "../data/items";') }), [file, mark]);
  assert.deepEqual(title({ 'src/data/items.ts': 'const items = [{ id: 1, title: "One thing" }];\nexport { items };\n', 'src/pages/Home.tsx': show('import { items } from "../data/items";') }), [file, mark]);
  assert.deepEqual(title({ 'src/data/items.js': 'export default [{ id: 1, title: "One thing" }];\n', 'src/pages/Home.jsx': show('import items from "../data/items.js";') }, 'src/pages/Home.jsx'), [file, ['data/items.json#/list/${i}/title']]);
  assert.deepEqual(title({ 'src/data/items.ts': `${LISTS}export function getItems() {\n  return items;\n}\n`, 'src/pages/Home.tsx': show('import { getItems } from "../data/items";', 'getItems()') }), [[], []], 'a page that cannot name the list cannot mark it');
  assert.deepEqual(title({ 'src/data/site.ts': 'export const site = { contact: { name: "Ann Baker" }, title: "The Oven" };\n', 'src/lib/content.ts': 'import { site } from "../data/site";\nexport const contact = site.contact;\n',
    'src/pages/Home.tsx': 'import { contact } from "../lib/content";\nexport default () => <p>{contact.name}</p>;\n' }), [['src/kiln/data/site.json'], ['data/site.json#/site/contact/name']]);
  assert.deepEqual(title({ 'src/data/words.ts': 'export const TAGLINE = "Bread by hand";\nexport const steps = ["Mix it", "Bake it"];\n', 'src/pages/Home.tsx': 'import { TAGLINE, steps } from "../data/words";\nexport default () => <div><h1>{TAGLINE}</h1>{steps.map((s) => <p key={s}>{s}</p>)}</div>;\n' }),
    [['src/kiln/data/words.json'], ['data/words.json#/TAGLINE', 'data/words.json#/steps/${i}']]);
  // A component's own list, shown there and somewhere else.
  assert.deepEqual(title({ 'src/pages/Home.tsx': `${LISTS}${show('')}`, 'src/pages/More.tsx': show('import { items } from "./Home";') }), [['src/kiln/pages/Home.json'], ['pages/Home.json#/items/${i}/title']]);
});

test('a list with a type keeps to it: any string is taken, one of a few is not, and `as const` may not be asked for its type', () => {
  const words = (data, more = {}) => wordsIn(passed({ 'package.json': PKG, 'tsconfig.json': '{}', 'src/data/items.ts': data, 'src/pages/Home.tsx': 'import { items } from "../data/items";\nexport default () => <ul>{items.map((x) => <li key={x.id}><b>{x.title}</b><i>{x.size}</i></li>)}</ul>;\n', ...more }), 'src/kiln/data/items.json')?.items[0];
  const LIST = '[{ id: 1, title: "One thing", size: "large" }]';
  assert.deepEqual(words(`export const items = ${LIST};\n`), { title: 'One thing', size: 'large' });
  assert.deepEqual(words(`export const items = ${LIST} as const;\n`), { title: 'One thing', size: 'large' });
  assert.equal(words(`export const items = ${LIST} as const;\nexport type Item = (typeof items)[number];\n`), undefined);
  assert.deepEqual(words(`export const items = ${LIST};\nexport type Item = (typeof items)[number];\n`), { title: 'One thing', size: 'large' });
  assert.deepEqual(words(`type Item = { id: number; title: string; size: "large" | "small" };\nexport const items: Item[] = ${LIST};\n`), { title: 'One thing' });
  assert.deepEqual(words(`import type { Item } from "./types";\nexport const items = ${LIST} satisfies Item[];\n`, { 'src/data/types.ts': 'export { type Item } from "./item";\n', 'src/data/item.ts': 'export interface Item { id: number; title: string; size: "large" | "small" }\n' }), { title: 'One thing' });
  assert.equal(words(`import type { Item } from "somewhere";\nexport const items: Item[] = ${LIST};\n`), undefined, 'a type that is not there to be read');
  assert.equal(words('const sizes = ["large"];\nexport const items = [{ id: 1, title: "One thing", size: sizes[0] }, ...sizes.map((s) => ({ id: 2, title: s, size: s }))];\n'), undefined, 'a list that is worked out');
});

test('a page made by a TanStack route: its loader hands on a copy, which is found again by its slug; its title may say the words', () => {
  const route = `import { createFileRoute, notFound } from "@tanstack/react-router";
import { services } from "@/data/services";
export const Route = createFileRoute("/services/$slug")({
  loader: ({ params }) => {
    const service = services.find((s) => s.slug === params.slug);
    if (!service) throw notFound();
    return { service };
  },
  head: ({ loaderData }) => ({
    meta: loaderData ? [{ title: \`\${loaderData.service.title} | The Oven\` }, { name: "description", content: loaderData.service.text }] : [],
    scripts: [{ type: "application/ld+json", children: JSON.stringify({ "@type": "ItemList", itemListElement: services.map((s) => ({ name: s.title })) }) }],
  }),
  component: Page,
});
function Page() {
  const { service } = Route.useLoaderData();
  return <main><h1>{service.title}</h1><p>{service.text}</p></main>;
}
`;
  const files = { ...SHOP, 'src/routes/services.$slug.tsx': route, 'src/routeTree.gen.ts': 'import { Route as A } from "./routes/services.$slug";\nexport const tree = A.update({});\n' };
  const after = passed(files);
  assert.deepEqual(marksIn(after['src/routes/services.$slug.tsx']), ['title', 'text'].map(k => `data/services.json#/services/\${services.findIndex((k) => k.slug === service.slug)}/${k}`));
  // Somebody else may ask for what the loader answered with: then nobody can tell what is done with it.
  const other = { ...files, 'src/lib/crumbs.ts': 'export const crumbs = (m) => m.useLoaderData({ from: "/services/$slug" });\n' };
  assert.equal(wordsIn(passed(other), 'src/kiln/data/services.json'), null);
});

test('an item given to a component of the app is followed there; a component of a package may do anything with it', () => {
  const card = (body) => ({ 'src/parts/Card.tsx': `export function Card({ service, onPick }) {\n  ${body}\n}\n`, 'src/pages/List.tsx': 'import { services } from "@/data/services";\nimport { Card } from "../parts/Card";\nexport default () => <div>{services.map((s) => <Card key={s.slug} service={s} />)}</div>;\n' });
  const keys = (files) => Object.keys(wordsIn(shop(files), 'src/kiln/data/services.json')?.services[0] || {});
  assert.deepEqual(keys(card('return <p>{service.title} {service.text}</p>;')), ['title', 'photo', 'points'], 'text is said there, and marked nowhere');
  assert.deepEqual(keys(card('return service.title === "Bread" ? <p>{service.text}</p> : null;')), ['photo', 'points']);
  assert.deepEqual(keys({ 'src/pages/List.tsx': 'import { services } from "@/data/services";\nimport { Card } from "cards";\nexport default () => <div>{services.map((s) => <Card key={s.slug} service={s} />)}</div>;\n' }), []);
  // Chosen with a click, and shown beside the list.
  const picked = shop({ 'src/pages/List.tsx': `import { useState } from "react";
import { services } from "@/data/services";
export default function List() {
  const [open, setOpen] = useState(null);
  return <div>{services.map((s) => <button key={s.slug} onClick={() => setOpen(s)}>{s.title}</button>)}{open && <p>{open.text}</p>}</div>;
}
` });
  assert.deepEqual(marksIn(picked['src/pages/List.tsx']), ['data/services.json#/services/${i}/title', 'data/services.json#/services/${services.indexOf(open)}/text']);
});

test('an element that shows one of two lists, as it happens, gets no mark', () => {
  const two = (cond) => passed({ 'package.json': PKG, 'tsconfig.json': '{}', 'src/data.ts': 'export const a = [{ id: 1, t: "First" }];\nexport const b = [{ id: 1, t: "Second" }];\n',
    'src/Page.tsx': `import { a, b } from "./data";\nexport default function Page({ on }) {\n  const list = ${cond};\n  return <div>{list.map((x) => <p key={x.id}>{x.t}</p>)}<h2>{a[0].t}</h2></div>;\n}\n` });
  assert.deepEqual(marksIn(two('on ? a : b')['src/Page.tsx']), ['data.json#/a/0/t']);
  assert.deepEqual(marksIn(two('on ? a : a.filter((x) => x.id > 1)')['src/Page.tsx']), ['data.json#/a/${a.indexOf(x)}/t', 'data.json#/a/0/t']);
  assert.deepEqual(marksIn(two('[...a, ...b]')['src/Page.tsx']), ['data.json#/a/0/t']);
});

test('a list somebody uses in a way Kiln cannot see stays in the code: in a script, by a pattern of files, under an unknown name, in a file that was not read', () => {
  const none = (more, had = SHOP) => { const plan = pass({ ...had, ...more }); assert.equal(plan.changes.some(c => /data\/services/.test(c.path)), false, Object.keys(more)[0]); return plan; };
  none({ 'scripts/sitemap.ts': 'import { services } from "../src/data/services";\nconsole.log(services);\n' });
  none({ 'vite.config.ts': 'import { services } from "./src/data/services";\nexport default {};\n' });
  none({ 'src/lib/all.ts': 'export const all = import.meta.glob("../data/*.ts", { eager: true });\n' });
  none({ 'src/lib/late.ts': 'export const late = async () => (await import("../data/services")).services;\n' });
  none({ 'src/lib/short.ts': 'import { services } from "#data/services";\nexport const n = services[0].title === "x";\n' });
  none({ 'src/lib/large.ts': undefined });
  none({ 'src/lib/odd.ts': 'import { services } from "../data/services";\nconst <<<' });
  // A test asks what it likes, and a package of the same last name is no list.
  const fine = shop({ 'src/a.test.ts': 'import { services } from "./data/services";\nif (services[0].title !== "Bread") throw 1;\n', 'src/lib/router.ts': 'export { Link } from "react-router-dom/services";\n' });
  assert.ok(wordsIn(fine, 'src/kiln/data/services.json'));
});

// ── What a fresh reader found (2026-12-26): each of these moved a text the app also used for something else, or marked the wrong one ──

/** Which words of the first service are taken, with these files beside the shop. */
const taken = (more, had = SHOP) => Object.keys(wordsIn(passed({ ...had, ...more }), 'src/kiln/data/services.json')?.services[0] || {});
const ALL = ['title', 'text', 'photo', 'points'], USES = 'import { services } from "@/data/services";\n';

test('a list that a tool reads by itself stays in the code, however many files lie between, and one the app alone reads does not', () => {
  const slugs = `${USES}export const routes = services.map((s) => s.slug);\n`, build = (script) => PKG.replace(/"build":\s*"/, (m) => `${m}${script} && `);
  assert.deepEqual(taken({ 'src/lib/routes.ts': slugs }), ALL);
  assert.deepEqual(taken({ 'src/lib/routes.ts': slugs, 'scripts/sitemap.mjs': 'import { routes } from "../src/lib/routes.js";\nconsole.log(routes);\n' }), []);
  assert.deepEqual(taken({ 'src/lib/routes.ts': slugs, 'src/lib/all.ts': 'export * from "./routes";\n', 'api/list.ts': 'import { routes } from "../src/lib/all";\nexport default routes;\n' }), []);
  for (const file of ['generate-sitemap.mjs', 'prerender.js', 'build-tools/map.ts']) assert.deepEqual(taken({ 'src/lib/routes.ts': slugs, [file]: `import { routes } from "${file.includes('/') ? '../' : './'}src/lib/routes";\nconsole.log(routes);\n` }), [], file);
  assert.notEqual(build('tsx src/lib/map.ts'), PKG);
  assert.deepEqual(taken({ 'src/lib/map.ts': `${USES}console.log(services[0].slug);\n`, 'package.json': build('tsx src/lib/map.ts') }), []);
  assert.deepEqual(taken({ 'scripts/words.mjs': 'import fs from "node:fs";\nconsole.log(fs.readFileSync("src/data/services.ts", "utf8").length);\n' }), [], 'read as a text');
  // Files of the app outside src/ that the app itself imports, a test, and a component a tool would never run.
  assert.deepEqual(taken({ 'shared/names.ts': 'export const names = ["a"];\n', 'src/lib/n.ts': 'export { names } from "../../shared/names";\n', 'src/lib/routes.ts': slugs, 'e2e/shop.ts': 'import { routes } from "../src/lib/routes";\nroutes;\n' }), ALL);
});

test('a type that asks for the very words keeps them in the code: a string that is its own type no longer fits once it is read from a file', () => {
  const CONST = SERVICES.replace(': Service[] =', ' =').replace(/\];\s*$/, '] as const;\n'), keys = (more, data = CONST) => taken({ 'src/data/services.ts': data, ...more });
  assert.match(CONST, /\] as const;/);
  assert.deepEqual(keys({}), ALL);
  assert.deepEqual(keys({}, SERVICES.replace(': Service[] =', ' =').replace('"Bread"', '"Bread" as const')), ['text', 'photo', 'points'], '`kilnWords… as const` is no program');
  assert.deepEqual(keys({}, SERVICES.replace(': Service[] =', ' =').replace('"Bread"', '"Bread" satisfies "Bread" | "Cakes"')), ['text', 'photo', 'points']);
  assert.deepEqual(keys({}, SERVICES.replace(': Service[] =', ' =').replace('"Bread"', '"Bread" satisfies string')), ALL);
  const tag = (type, how = 'export function Tag({ name }: { name: N }) { return <b>{name}</b>; }') => ({ 'src/parts/Tag.tsx': `type N = ${type};\n${how}\n`, 'src/pages/Tags.tsx': `${USES}import { Tag } from "../parts/Tag";\nexport default () => <div>{services.map((s) => <Tag key={s.slug} name={s.title} />)}</div>;\n` });
  assert.deepEqual(keys(tag('"Bread" | "Cakes"')), ['text', 'photo', 'points']);
  assert.deepEqual(keys(tag('string')), ALL);
  assert.deepEqual(keys(tag('"Bread" | "Cakes"'), SERVICES.replace(': Service[] =', ' =')), ALL, 'a list whose strings are any strings to the compiler');
  assert.deepEqual(keys(tag('string', 'export const Tag: (p: { name: "Bread" | "Cakes" }) => any = ({ name }) => <b>{name}</b>;')), ['text', 'photo', 'points'], 'a type that stands somewhere else');
  for (const code of ['const named = (t: "Bread" | "Cakes") => t.length;\nexport const n = named(services[0].title);', 'export function first(): { title: "Bread" } { return services[0]; }', 'export const one: { title: "Bread" } = services[0];',
    'export const first: () => { title: string } = () => services[0];', 'import { useState } from "react";\nexport const useIt = () => { const [t] = useState<{ title: "Bread" }>(services[0]); return t.slug; };']) assert.ok(!keys({ 'src/lib/use.ts': `${USES}${code}\n` }).includes('title'), code);
  assert.ok(keys({ 'src/lib/use.ts': `${USES}const first = (s: { title: string }) => s.title.length;\nexport const n = first(services[0]);\n` }).includes('title'));
  // A const that is nothing but a string is its own type too.
  const line = (type) => Object.keys(passed({ 'package.json': PKG, 'tsconfig.json': '{}', 'src/data/line.ts': 'export const line = "Bread";\n', 'src/Tag.tsx': `export const Tag = ({ name }: { name: ${type} }) => <b>{name}</b>;\n`, 'src/Page.tsx': `import { line } from "./data/line";\nimport { Tag } from "./Tag";\nexport default () => <div><h1>{line}</h1><Tag name={line} /></div>;\n` })).includes('src/kiln/data/line.json');
  assert.deepEqual([line('string'), line('"Bread" | "Cakes"')], [true, false]);
});

test('a copy that is sorted where it stands: its items say themselves which they are', () => {
  const page = (code, shown = '{all.map((s, i) => <h3 key={s.slug}>{s.title}</h3>)}') => marksIn(passed({ ...SHOP, 'src/pages/List.tsx': `${USES}export default function List() {\n  ${code}\n  return <div>${shown}</div>;\n}\n` })['src/pages/List.tsx']);
  const own = ['data/services.json#/services/${services.indexOf(s)}/title'];
  for (const code of ['const all = services.slice(); all.sort((x, y) => x.slug < y.slug ? 1 : -1);', 'const all = services.slice(0); all.reverse();', 'const all = [...services]; all.sort((x, y) => x.slug < y.slug ? 1 : -1);', 'const all = services.slice().reverse();']) assert.deepEqual(page(code), own, code);
  assert.deepEqual(page('const all = services.slice(); all.reverse();', '<h3>{all[0].title}</h3>'), [], 'the first of them may be any');
  // The check knows that a place in the copy is none in the list.
  const files = Object.entries({ ...SHOP, 'src/data/services.ts': 'import kilnWords from "../kiln/data/services.json";\nexport const services = [{ slug: "b", title: kilnWords.services[0].title }];\n' }).map(([path, text]) => ({ path, text }));
  const before = `${USES}export default function List() { const all = services.slice(); all.sort(); return <div>{all.map((s, i) => <h3>{s.title}</h3>)}</div>; }\n`, after = before.replace('<h3>', '<h3 data-kiln-source={`src/kiln/data/services.json#/services/${i}/title`}>');
  const shown = { el: before.indexOf('<h3>'), attr: null, kind: null, from: 'src/data/services.ts', id: 'const 0', key: '*/title', more: [], way: [], had: null, words: 'x' };
  assert.equal(checkReactChange({ path: 'src/pages/List.tsx', before, after, words: null, all: appFiles([...files.filter(f => f.path !== 'src/pages/List.tsx'), { path: 'src/pages/List.tsx', text: after }], {}), covered: new Set(), shared: { lists: {}, shows: { 'src/pages/List.tsx': [shown] } } }), 'place');
});

test('what is sent, kept or compared as JSON is no text of the page; its data for search engines is', () => {
  const uses = (code) => taken({ 'src/lib/use.tsx': `${USES}${code}\n` }), kept = ['text', 'photo', 'points'];
  for (const code of ['export const send = () => fetch("/api/book", { method: "POST", body: JSON.stringify({ service: services[0].title }) });', 'export const same = (x) => JSON.stringify(services[0].title) === x;',
    'export const keep = () => localStorage.setItem("done", JSON.stringify(services.map((s) => ({ t: s.title }))));', 'export const A = () => <script dangerouslySetInnerHTML={{ __html: JSON.stringify({ t: services[0].title }) }} />;',
    'export const A = () => <div data-all={JSON.stringify({ t: services[0].title })} />;', 'export const Route = createFileRoute("/a")({ head: () => ({ scripts: [{ children: JSON.stringify({ t: services[0].title }) }] }) });',
    'export const Route = createFileRoute("/a")({ head: () => ({ scripts: [{ children: `track("${services[0].title}")` }] }) });']) assert.deepEqual(uses(code), kept, code);
  for (const code of ['export const A = () => <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@type": "ItemList", items: services.map((s) => ({ name: s.title })) }).replace(/</g, "\\u003c") }} />;',
    'export const Route = createFileRoute("/a")({ head: () => ({ scripts: [{ type: "application/ld+json", children: JSON.stringify({ name: services[0].title }) }] }) });']) assert.deepEqual(uses(code), ALL, code);
});

test('what an async function answers with is followed once it is awaited; whoever takes the promise may do anything with it', () => {
  const get = { 'src/api.ts': `${USES}export const getService = async (slug: string) => services.find((s) => s.slug === slug);\nexport const getAll = async () => services;\n` };
  const uses = (code) => taken({ ...get, 'src/pages/One.tsx': `import { useEffect, useState } from "react";\nimport { getAll, getService } from "@/api";\n${code}\n` });
  for (const code of ['export const f = (slug) => getService(slug).then((s) => { if (s?.title === "Bread") alert(1); });', 'export default function One({ slug }) { const [s, setS] = useState(null); useEffect(() => { getService(slug).then(setS); }, [slug]); return s && s.title === "Bread" ? <hr /> : null; }',
    'export const f = (slug) => { const p = getService(slug); p.finally(() => 1); };', 'export const f = async () => (await Promise.all([getAll()]))[0][0].title === "Bread";', 'export const f = () => getAll().then((all) => all[0].title);']) assert.deepEqual(uses(code), [], code);
  assert.deepEqual(uses('export const f = async (slug) => { const s = await getService(slug); return s.title === "Bread"; };'), ['text', 'photo', 'points']);
  assert.deepEqual(uses('export const f = async (slug) => { const p = getService(slug); return (await p).slug; };'), ALL);
  // Nothing stands under these names: a method is given the whole item all the same, and a name that is only read is not there.
  assert.deepEqual(taken({ 'src/lib/use.ts': `${USES}export const has = services[0].hasOwnProperty("title");\n` }), []);
  assert.deepEqual(taken({ 'src/lib/use.ts': `${USES}export const more = (services[0] as Service).subtitle, less = services[0].subtitle;\n`.replace('(services[0] as Service).subtitle, less = ', '') }), ALL);
});

test('the same words by two ways: one with the name, one with a key the code works out', () => {
  const kept = ['text', 'photo', 'points'];
  assert.deepEqual(taken({ 'src/lib/use.ts': `${USES}export const by = (key) => [...services].sort((a, b) => a[key].localeCompare(b[key]));\n` }), []);
  assert.deepEqual(taken({ 'src/lib/use.ts': `${USES}export const find = (key, x) => services.find((s) => s[key] === x);\n` }), []);
  assert.deepEqual(taken({ 'src/lib/use.ts': `${USES}export const find = (x) => services.find((s) => s["title"] === x);\n` }), kept);
  const pages = 'export const pages = { home: { title: "Home page", text: "Hello there" }, about: { title: "About us", text: "Who we are" } };\n';
  const words = (shown, code) => wordsIn(passed({ 'package.json': PKG, 'tsconfig.json': '{}', 'src/data/pages.ts': pages, 'src/Home.tsx': `import { pages } from "@/data/pages";\nexport default ({ k }) => <div>${shown}</div>;\n`, 'src/lib/use.tsx': `import { pages } from "@/data/pages";\n${code}\n` }), 'src/kiln/data/pages.json');
  const HOME = '<h1>{pages.home.title}</h1><p>{pages.home.text}</p>';
  assert.deepEqual(words(HOME, ''), { pages: { home: { title: 'Home page', text: 'Hello there' } } });
  assert.deepEqual(words(HOME, 'export const f = (k) => pages[k].title === "Home page";'), { pages: { home: { text: 'Hello there' } } });
  assert.deepEqual(words(HOME, 'export const F = ({ k }) => <section id={pages[k].title} />;'), { pages: { home: { text: 'Hello there' } } });
  assert.deepEqual(words('<h1>{pages[k].title}</h1><p>{pages[k].text}</p>', 'export const f = (x) => pages.home.title === x;'), { pages: { home: { text: 'Hello there' }, about: { text: 'Who we are' } } });
  assert.deepEqual(words('<h1>{pages[k].title}</h1><h2>{pages.about.title}</h2>', ''), { pages: { home: { title: 'Home page' }, about: { title: 'About us' } } });
});

test('every way a file names the list is seen: with a note, put together, by a short name, as a text, and from a page written in MDX', () => {
  for (const [file, code] of Object.entries({
    'src/a.ts': 'export const f = async (x) => (await import(/* webpackChunkName: "s" */ "./data/services")).services.some((s) => s.title === x);',
    'src/b.ts': 'export const f = (n) => import(`./data/${n}.ts`);', 'src/c.ts': 'export const f = (n) => import("./data/" + n + ".ts");', 'src/d.ts': 'export const f = (n) => import(`@/data/${n}.ts`);',
    'src/e.ts': 'import { services } from "services";\nexport const n = services[0].title === "x";', 'src/f.ts': 'import text from "./data/services.ts?raw";\nexport default text;',
    'src/g.ts': 'export const f = () => import("./data/services").then((m) => m.services[0].title === "x");', 'src/h.ts': 'import { services } from // the shop\n  "./data/services";\nexport const n = services.reduce((n, s) => n + s.title, "");',
    'src/post.mdx': 'import { services } from "@/data/services"\n\n<Pick only={services[0].title} />' })) assert.deepEqual(taken({ [file]: `${code}\n` }), [], file);
  assert.deepEqual(taken({ 'src/index.ts': 'export * from "./data/services";\n', 'src/post.mdx': 'import { services } from "."\n\n<Pick only={services[0].title} />\n' }), [], 'through another file');
  assert.deepEqual(taken({ 'src/a.ts': 'export const f = (l) => import(`./messages/${l}.ts`);\n', 'src/post.mdx': 'import { Card } from "./Card"\n\n# Hello\n', 'src/Card.tsx': 'export const Card = () => <p>A card</p>;\n' }), ALL);
});

test('a list or a part the AI wrote anew, without the words Kiln keeps for it: the marks that lead nowhere are written anew too', () => {
  const file = 'src/kiln/data/services.json', first = passed(SHOP), edited = { ...first, [file]: first[file].replace('Baked at five.', 'Baked at four.') };
  const anew = { ...edited, 'src/data/services.ts': SERVICES.replace('"Bread"', '"Loaf"') }, plan = pass(anew), after = passed(anew);
  assert.deepEqual([plan.react.pieces, plan.react.pictures], [7, 2]);
  assert.equal(after[file], edited[file], 'the old file stays as it is');
  assert.equal(wordsIn(after, 'src/kiln/data/services-2.json').services[0].title, 'Loaf');
  for (const page of ['src/pages/List.tsx', 'src/pages/Detail.tsx']) assert.equal(after[page], first[page].replaceAll('data/services.json#', 'data/services-2.json#'), page);
  // One item of it only: the file it still reads keeps what an editor wrote, and no mark changes.
  const part = { ...edited, 'src/data/services.ts': edited['src/data/services.ts'].replace('kilnWords.services[1].title', '"Pies"') }, then = passed(part);
  assert.deepEqual([wordsIn(then, file).services[0].text, wordsIn(then, file).services[1].title, then['src/pages/List.tsx'], then['src/kiln/data/services-2.json']], ['Baked at four.', 'Pies', first['src/pages/List.tsx'], undefined]);
  // A list of another file under the old marks.
  const moved = passed({ ...edited, 'src/data/offers.ts': SERVICES, 'src/pages/List.tsx': edited['src/pages/List.tsx'].replace('@/data/services', '@/data/offers') });
  assert.deepEqual(marksIn(moved['src/pages/List.tsx']).map(m => m.split('#')[0]), ['data/offers.json', 'data/offers.json']);
  assert.equal(moved[file], edited[file]);
  // A component whose words are in its code again, under the marks it had.
  const hero = passed({ 'package.json': PKG, 'tsconfig.json': '{}', 'src/Hero.tsx': 'export default function Hero() {\n  return <div><h1>Old words</h1><img src="/a.jpg" alt="A loaf" /></div>;\n}\n' });
  const again = passed({ ...hero, 'src/Hero.tsx': hero['src/Hero.tsx'].replace(/import kilnWords.*\n/, '').replace('{kilnWords.h1}', 'New words').replace('{kilnWords.img.src}', '"/b.jpg"').replace('{kilnWords.img.alt}', '"A cake"') });
  assert.deepEqual([wordsIn(again, 'src/kiln/Hero-2.json'), again['src/kiln/Hero.json']], [{ h1: 'New words', img: { src: '/b.jpg', alt: 'A cake' } }, hero['src/kiln/Hero.json']]);
  assert.equal(again['src/Hero.tsx'].split('data-kiln-').length, 3);
  // A mark somebody wrote by hand names a file their own code reads, in whatever way.
  for (const read of ['import words from "./kiln/about.json";', 'const words = load("about.json");']) assert.deepEqual(pass({ 'package.json': PKG, 'tsconfig.json': '{}', 'src/kiln/about.json': '{"intro":"Hello there"}', 'src/About.tsx': `${read}\nexport default () => <p data-kiln-source="src/kiln/about.json#/intro">{words.intro}</p>;\n` }).changes, [], read);
});

test('links of a shared list are taken again with a new one beside them', () => {
  const nav = { 'package.json': PKG, 'tsconfig.json': '{}', 'src/data/nav.ts': 'export const nav = [\n  { label: "Home", href: "/" },\n];\n', 'src/Nav.tsx': 'import { nav } from "@/data/nav";\nexport default () => <nav>{nav.map((n) => <a key={n.label} href={n.href}>{n.label}</a>)}</nav>;\n' };
  const first = passed(nav), plan = pass({ ...first, 'src/data/nav.ts': first['src/data/nav.ts'].replace('\n];', '\n  { label: "Shop", href: "/shop" },\n];') });
  assert.deepEqual([plan.react.pieces, plan.react.links, plan.changes.map(c => c.path)], [1, 1, ['src/data/nav.ts', 'src/kiln/data/nav.json']]);
});

test('Next.js: what a page hands to a part that runs in the browser is a copy, found again by its slug', () => {
  const next = (first, more = {}) => ({ 'package.json': NEXT['package.json'], 'data/services.ts': 'export const services = [{ slug: "bread", title: "Bread" }, { slug: "cake", title: "Cake" }];\n',
    'components/Card.jsx': `${first}import { services } from "@/data/services";\nexport function Card({ service }) { return <h3 title={\`1 of \${services.length}\`}>{service.title}</h3>; }\n`,
    'app/page.jsx': 'import { services } from "@/data/services";\nimport { Card } from "@/components/Card";\nexport default function Page() { return <div>{services.map((s) => <Card key={s.slug} service={s} />)}</div>; }\n', ...more });
  const mark = (files, page = 'components/Card.jsx') => marksIn(passed(files)[page]);
  assert.deepEqual(mark(next('"use client";\n')), ['kiln/data/services.json#/services/${services.findIndex((k) => k.slug === service.slug)}/title']);
  assert.deepEqual(mark(next('')), ['kiln/data/services.json#/services/${services.indexOf(service)}/title']);
  assert.deepEqual(mark({ ...next('"use client";\n'), 'package.json': PKG }), ['kiln/data/services.json#/services/${services.indexOf(service)}/title'], 'elsewhere those words mean nothing');
  // The answer of a function on the server is one too.
  const pick = { 'app/actions.ts': '"use server";\nimport { services } from "@/data/services";\nexport async function getService(slug: string) { return services.find((s) => s.slug === slug); }\n',
    'components/Pick.jsx': '"use client";\nimport { useState } from "react";\nimport { services } from "@/data/services";\nimport { getService } from "@/app/actions";\nexport function Pick() { const [s, setS] = useState(services[0]); return <div onClick={async () => { const x = await getService("cake"); setS(x); }}><h3>{s.title}</h3></div>; }\n' };
  assert.ok(mark(next('', pick), 'components/Pick.jsx').every(m => /findIndex/.test(m)));
});

test('a file that starts with a byte order mark is read like any other, and again by the next marking', () => {
  const bare = SERVICES.replace(/^import .*\n/gm, '').trimStart().replace(': Service[]', '').replace('photo: oven', 'photo: "/oven.jpg"');
  assert.match(bare, /^export const services = /);
  assert.deepEqual(taken({ 'src/data/services.ts': `\uFEFF${bare}` }), ALL);
});

test('an app whose type check says that a list may be shorter than it is: its lists are written with their numbers as names', () => {
  const strict = { 'tsconfig.json': '{ "compilerOptions": { "moduleResolution": "bundler", "noUncheckedIndexedAccess": true } }' }, after = shop(strict);
  assert.deepEqual(wordsIn(after, 'src/kiln/data/services.json').services['1'], { title: 'Cakes', text: 'Ordered by noon.', photo: { src: '/cake.jpg' }, points: { 0: 'Fresh' } });
  assert.match(after['src/data/services.ts'], /kilnWords\.services\[1\]\.points\[0\]/);
  assert.deepEqual(marksIn(after['src/pages/List.tsx']), marksIn(shop({})['src/pages/List.tsx']));
});

test('marked again: an app of an earlier version gains its shared lists, a new item and a new page are taken, and every text keeps its place', () => {
  // As the version before left it: its components are marked, the list is in the code.
  const own = changeReact('src/pages/Detail.tsx', DETAIL), old = { ...SHOP, 'src/pages/Detail.tsx': own.text, [own.wordsPath]: own.wordsText };
  const gained = passed(old);
  assert.deepEqual({ ...gained }, { ...passed(SHOP) });
  assert.equal(pass(old).react.pieces, 7, 'the text of the page itself was there before');

  // Edited, then built on: an item more in the code, and a page that shows the list too.
  const file = 'src/kiln/data/services.json', edited = { ...gained, [file]: gained[file].replace('Baked at five.', 'Baked at four.') };
  const grown = { ...edited, 'src/data/services.ts': edited['src/data/services.ts'].replace('\n];', '\n  { slug: "tea", kind: "daily", tone: "bg-lime-100", title: "Tea", text: "All day.", photo: "/tea.jpg", points: [] },\n];'),
    'src/pages/Third.tsx': LISTED.replace('List()', 'Third()') };
  const after = passed(grown), words = wordsIn(after, file).services;
  assert.deepEqual([words[0].text, words[1].title, words[2].title, words[2].photo], ['Baked at four.', 'Cakes', 'Tea', { src: '/tea.jpg' }]);
  assert.deepEqual(marksIn(after['src/pages/Third.tsx']), marksIn(after['src/pages/List.tsx']));
  assert.equal(after['src/pages/List.tsx'], gained['src/pages/List.tsx'], 'a page that is marked already is not written again');
  assert.equal(pass(grown).react.pieces, 2);

  // The page that showed a text was written anew without it: the list keeps what it has, and nothing goes back into the code.
  const lost = pass({ ...grown, 'src/pages/List.tsx': 'export default () => null;\n', 'src/pages/Third.tsx': 'export default () => null;\n' });
  assert.equal(lost.changes.some(c => /services/.test(c.path)), false);
  assert.deepEqual(lost.react.left, []);
});

test('the check of a shared list reads every file: a mark that names another place, or a text nobody marks, is found', () => {
  const plan = pass(SHOP), after = put(SHOP, plan), files = Object.entries(after).filter(([, t]) => typeof t === 'string').map(([path, text]) => ({ path, text }));
  const shared = sharedLists(Object.entries(SHOP).map(([path, text]) => ({ path, text })), {}), at = { 'src/data/services.ts#const 0': { wordsPath: 'src/kiln/data/services.json', key: 'services' } };
  const check = (path, change = (t) => t, covered = new Set(), options = { shared, at }) => {
    const all = appFiles(files.map(f => (f.path === path ? { path, text: change(f.text) } : f)), { paths: Object.keys(after) }), own = after[path.replace(/^src\//, 'src/kiln/').replace(/\.tsx?$/, '.json')];
    return checkReactChange({ path, before: SHOP[path], after: change(after[path]), words: own ? JSON.parse(own) : null, all, covered, ...options });
  };
  const page = 'src/pages/Detail.tsx';
  assert.equal(check(page), null);
  assert.equal(check(page, t => t.replace('indexOf(service)}/title', 'indexOf(service)}/text')), 'place');
  assert.equal(check(page, t => t.replace('/points/${n}', '/points/0')), 'place');
  assert.equal(check(page, t => t.replace('${services.indexOf(service)}/title', '0/title')), 'place');
  assert.equal(check(page, t => t.replace('data/services.json#/services', 'data/other.json#/services')), 'place');
  assert.equal(check(page, t => t.replace('{service.title}', '{service.text}')), 'differs');
  assert.equal(check('src/pages/List.tsx', t => t.replace('/${i}/title', '/${i}/text')), 'place');
  assert.equal(check('src/data/services.ts'), 'place', 'nothing says that somebody shows these');
  const words = JSON.parse(after['src/kiln/data/services.json']), every = new Set();
  (function go(v, p) { if (typeof v === 'string') every.add(`src/kiln/data/services.json#${p}`); else for (const k of Object.keys(v)) go(v[k], `${p}/${k}`); })(words, '');
  assert.equal(check('src/data/services.ts', undefined, every), null);
  assert.equal(check('src/data/services.ts', t => t.replace('slug: "bread"', 'slug: "loaf"'), every), 'differs');
  assert.equal(check('src/data/services.ts', t => t.replace('[1].title', '[0].title'), every), 'value');
});
