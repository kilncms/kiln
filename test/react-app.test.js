/**
 * An app React draws (src/react-app.js): telling the kind, the two lines, the
 * pass over all of its components, and what its owner is told. Over three
 * small apps of our own (react-sites.js). What the service and the setup tool
 * do with it is in cloud-react.test.js and cli-wizard-react.test.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findReactApp, withReactLines, planReactPass, reactPassFiles, reactWordsFiles, publisherOf, reactLeftSentence, reactReportSentences, reactBeforeSentences, reactAfterSentences, reactBefore, reactAfter, REACT_TAGS, NEXT_SIGN_IN } from '../src/react-app.js';
import { changeReact } from '../src/react-firstpass.js';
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
  const read = of([...need.settings, ...need.components]);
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
