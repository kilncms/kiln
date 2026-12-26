/**
 * Adding Kiln to an app React draws, and the first pass over it, from the
 * dashboard: the real handlers over the D1 stand-in and an in-memory GitHub,
 * as in cloud-prepare.test.js and cloud-firstpass.test.js. The three apps are
 * our own (react-sites.js). Nothing here touches the network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { fakeKV, withFetch, githubWrites } from './worker-harness.js';
import { cloudEnv, addSite, d1Skip } from './d1-fake.js';
import { fakeGitHub } from './github-fake.js';
import { KILN_PAGE, kilnConfigFile, withKilnTags } from '../worker/prepare.js';
import { withReactLines, NEXT_SIGN_IN, MAX_REACT_FILES } from '../src/react-app.js';
import { liveMatch } from '../worker/live-match.js';
import { VITE, START, NEXT, HERO_AND_FEATURES } from './react-sites.js';

const RELEASE = 'https://raw.githubusercontent.com/kilncms/kiln/release/';
const EDITOR = ['public/assets/kiln.js', 'public/assets/kiln-editor.js', 'public/assets/kiln-features.js', 'public/assets/kiln-config.js'];
const KINDS = { vite: [VITE, 'index.html', 'public/kiln/index.html'], start: [START, 'src/routes/__root.tsx', 'public/kiln/index.html'], next: [NEXT, 'app/layout.tsx', 'app/kiln/page.tsx'] };

function world(files, { site = {}, env: extra = {} } = {}) {
  const gh = fakeGitHub({ repo: 'ada/club', files });
  const env = cloudEnv(fakeKV({ 'itok:ada/club': 'inst-token' }), extra);
  addSite(env, site);
  return { gh, env, handler: async (url, init) => (url.startsWith(RELEASE) ? new Response(`/* ${url.slice(RELEASE.length)} */\n`) : gh.handler(url, init)) };
}
const ask = (env, method, pathname, body) => worker.fetch(new Request(`https://worker.example${pathname}`, {
  method, headers: { Authorization: 'Bearer tok', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
}), env);
const look = async (env, what, more = '') => (await ask(env, 'GET', `/cloud/sites/${what}?site=site-1${more}`)).json();
const press = async (env, what, more = '') => (await ask(env, 'POST', `/cloud/sites/${what}${more}`, { id: 'site-1' })).json();
const withKiln = (files, shell) => ({ ...files, [shell]: withReactLines(files[shell], shell, withKilnTags).text });

for (const [kind, [files, shell, signIn]] of Object.entries(KINDS)) {
  test(`prepare, React (${kind}): looking names the files and writes nothing, one press adds them in one commit, and a second press changes nothing`, { skip: d1Skip }, async () => {
    const { gh, env, handler } = world(files);
    const before = gh.head(), had = gh.commits.size, adds = [...EDITOR, signIn];
    await withFetch(handler, async (calls) => {
      const seen = await look(env, 'prepare');
      assert.deepEqual([seen.ok, seen.state, seen.react.kind, seen.react.sign_in, seen.react.public_dir], [true, 'ready', kind, signIn, 'public']);
      assert.deepEqual(seen.react.layouts, { already: 0, add: 1, add_names: [shell] });
      assert.ok(seen.react.before.includes(`two lines to ${shell}.`), seen.react.before);
      assert.deepEqual(seen.files, { add: adds, kept: [] });
      assert.equal(seen.pages.add, 0);
      assert.deepEqual(githubWrites(calls), []);
      assert.equal(gh.head(), before);

      const done = await press(env, 'prepare');
      assert.equal(done.state, 'done');
      assert.match(done.react.after[0], /^Kiln is in your repository\. Your host is building the site again/);
      assert.equal(done.react.publish_in, undefined);
    });
    assert.equal(gh.commits.size, had + 1, 'one commit');
    assert.deepEqual(gh.paths(), [...Object.keys(files), ...adds].sort());
    for (const [p, text] of Object.entries(files)) assert.equal(gh.read(p), p === shell ? withReactLines(text, p, withKilnTags).text : text, p);
    assert.equal(gh.read(signIn), kind === 'next' ? NEXT_SIGN_IN : KILN_PAGE);
    assert.equal(gh.read('public/assets/kiln-config.js'), kilnConfigFile({ repo: 'ada/club', branch: 'main', worker: 'https://worker.example', mode: 'source', adapter: 'react' }));
    assert.ok(gh.commits.get(gh.head()).message.startsWith(`Add Kiln to this site\n\n${shell} now loads the editor, so every page of the app does too. Added from the Kiln dashboard by `));

    const after = gh.head();
    await withFetch(handler, async (calls) => {
      assert.equal((await press(env, 'prepare')).state, 'prepared');
      assert.deepEqual(githubWrites(calls), []);
    });
    assert.equal(gh.head(), after);
  });

  test(`first pass, React (${kind}): one press moves the words into files Kiln can edit, in one commit, and a second press changes nothing`, { skip: d1Skip }, async () => {
    const start = withKiln(files, shell);
    const { gh, env, handler } = world(start);
    const before = gh.head(), had = gh.commits.size;
    await withFetch(handler, async (calls) => {
      const seen = await look(env, 'firstpass');
      assert.equal(seen.state, 'ready');
      assert.ok(seen.move.pieces >= HERO_AND_FEATURES);
      assert.match(seen.sentences[0], /^Kiln will move \d+ texts out of \d files of this app's code into files it can edit/);
      assert.ok(seen.report.top.some(f => f.path.endsWith('components/Hero.tsx') && f.safe > 0));
      assert.equal(seen.report.left.other_part, 1);
      assert.deepEqual(githubWrites(calls), []);

      const done = await press(env, 'firstpass');
      assert.equal(done.state, 'done');
      assert.equal(done.commit.sha, gh.head());
      assert.match(done.sentences[0], new RegExp(`^${seen.move.pieces} texts can now be edited\\. Your site is building again\\.`));
    });
    assert.equal(gh.commits.size, had + 1);
    assert.deepEqual(gh.commits.get(gh.head()).parents, [before]);
    const root = kind === 'next' ? '' : 'src/';
    const words = JSON.parse(gh.read(`${root}kiln/components/Hero.json`));
    assert.equal(words.p, 'Baked every morning on Main Street & sold until it is gone.');
    assert.ok(gh.read(`${root}components/Hero.tsx`).includes(`data-kiln-source="${root}kiln/components/Hero.json#/h1"`));
    assert.equal(gh.read(`${root}components/ui/button.tsx`), files[`${root}components/ui/button.tsx`], 'read, never changed');
    assert.ok(env.kiln_cloud.row('SELECT firstpass_at FROM sites WHERE id = ?', 'site-1').firstpass_at > 0);

    const after = gh.head();
    await withFetch(handler, async (calls) => {
      const again = await press(env, 'firstpass');
      assert.equal(again.code, 'report');
      assert.match(again.sentences[0], /^Kiln has nothing more to mark by itself in this app\. \d+ texts can be edited already\.$/);
      assert.deepEqual(githubWrites(calls), []);
    });
    assert.equal(gh.head(), after);
  });
}

test('React on Lovable\'s or Bolt\'s own hosting: a change goes live when Publish is pressed there, and every answer says so', { skip: d1Skip }, async () => {
  const lovable = world(VITE, { site: { origin: 'https://bakery.lovable.app' } });
  await withFetch(lovable.handler, async () => {
    const added = await press(lovable.env, 'prepare');
    assert.equal(added.react.publish_in, 'Lovable');
    assert.match(lovable.gh.read('public/assets/kiln-config.js'), /\n  publishIn: 'Lovable',\n/);
    assert.match(added.react.after[0], /It goes live when you press Publish in Lovable\./);
    const marked = await press(lovable.env, 'firstpass');
    assert.equal(marked.publish_in, 'Lovable');
    assert.match(marked.sentences[0], /This change goes live when you press Publish in Lovable\./);
    assert.equal(marked.sentences[1], 'Each edit you save in Kiln also goes live when you press Publish in Lovable.');
    const { signal } = await look(lovable.env, 'publish-signal');
    assert.deepEqual([signal.say, signal.publish_in], ['press_publish', 'Lovable']);
  });
  // On a domain of its own only the owner knows.
  const own = world(VITE);
  await withFetch(own.handler, async () => {
    assert.equal((await press(own.env, 'prepare', '?publishes_at=bolt')).react.publish_in, 'Bolt');
    // It is written down in the site's own settings file, where the editor reads it, so nobody is asked twice.
    assert.match(own.gh.read('public/assets/kiln-config.js'), /\n  publishIn: 'Bolt',\n/);
    assert.equal((await look(own.env, 'prepare')).react.publish_in ?? null, null);
    assert.equal((await press(own.env, 'firstpass')).publish_in, 'Bolt');
    assert.equal((await look(own.env, 'publish-signal', '&publishes_at=bolt')).signal.say, 'press_publish');
    assert.notEqual((await look(own.env, 'publish-signal')).signal.say, 'press_publish');
  });
});

test('React: a file that is there is never replaced, and an app Kiln cannot add itself to is told so and what to do', { skip: d1Skip }, async () => {
  const theirs = "window.KILN = { repo: 'ada/club', branch: 'main', worker: 'https://other.example', mode: 'source', adapter: 'react' };\n";
  const kept = world({ ...NEXT, 'public/assets/kiln-config.js': theirs, 'app/kiln/page.tsx': '// mine\n' });
  await withFetch(kept.handler, async () => {
    const seen = await look(kept.env, 'prepare');
    assert.equal(seen.other_worker, 'https://other.example');
    assert.deepEqual(seen.files.kept, ['public/assets/kiln-config.js', 'app/kiln/page.tsx']);
    await press(kept.env, 'prepare');
  });
  assert.deepEqual([kept.gh.read('public/assets/kiln-config.js'), kept.gh.read('app/kiln/page.tsx')], [theirs, '// mine\n']);

  for (const [files, code] of [
    [{ ...VITE, 'vite.config.ts': "export default { base: '/shop/' };" }, 'react_unusual'],
    [{ ...NEXT, 'app/layout.tsx': 'export default ({ children }) => children;' }, 'react_no_layout'],
  ]) {
    const { gh, env, handler } = world(files);
    const before = gh.head();
    await withFetch(handler, async (calls) => {
      const seen = await look(env, 'prepare');
      // The setup tool cannot add Kiln to an unusual one either, so nobody is sent to it.
      assert.deepEqual([seen.ok, seen.code, seen.command], [false, code, code === 'react_unusual' ? undefined : 'npx github:kilncms/kiln#release']);
      assert.match(seen.error, code === 'react_unusual' ? /Nothing was changed\. Write to hello@kilncms\.com/ : /Nothing was changed\. Ask the person who built the app/);
      assert.equal((await press(env, 'prepare')).code, code);
      assert.equal((await look(env, 'firstpass')).code, 'built');
      assert.deepEqual(githubWrites(calls), []);
    });
    assert.equal(gh.head(), before);
  }
});

test('first pass, React: a file the pass cannot be sure of is left and named, a silent GitHub or a changed branch changes nothing, and a very large app is told so', { skip: d1Skip }, async () => {
  const some = world({ ...VITE, 'src/pages/Broken.tsx': 'export default () => <h1>Oh no</h2>;', 'src/kiln/components/Features.json': '{}\n' });
  await withFetch(some.handler, async () => {
    const seen = await look(some.env, 'firstpass');
    assert.deepEqual(seen.left_alone, [{ path: 'src/pages/Broken.tsx', why: 'unread' }]);
    const done = await press(some.env, 'firstpass');
    assert.equal(done.sentences.at(-1), 'Kiln left 1 file as it was, because it could not be sure the change was safe there.');
  });
  assert.equal(some.gh.read('src/kiln/components/Features.json'), '{}\n', 'a words file is never written over');
  assert.match(some.gh.read('src/components/Features.tsx'), /Features-2\.json/);
  assert.equal(some.gh.read('src/pages/Broken.tsx'), 'export default () => <h1>Oh no</h2>;');

  const silent = world(VITE), was = silent.gh.head();
  silent.gh.failOn((method, p) => method === 'POST' && /\/git\/trees$/.test(p));
  await withFetch(silent.handler, async () => assert.equal((await press(silent.env, 'firstpass')).code, 'github'));
  assert.equal(silent.gh.head(), was);

  const many = world({ ...VITE, ...Object.fromEntries(Array.from({ length: MAX_REACT_FILES }, (_, i) => [`src/more/C${i}.tsx`, 'export default () => <p>Hi</p>;'])) });
  await withFetch(many.handler, async (calls) => {
    const seen = await look(many.env, 'firstpass');
    assert.equal(seen.code, 'app_large');
    assert.match(seen.error, /^This app has more code than Kiln can read from here\. Nothing was changed\./);
    assert.ok(calls.length < 20, 'its components are not read');
  });
});

test('first pass, React: a list in a file of its own is read with the app and changed in the same commit; with more modules than are read here it stays in the code', { skip: d1Skip }, async () => {
  const app = { ...withKiln(VITE, 'index.html'),
    'src/data/loaves.ts': 'export const loaves = [{ id: "rye", name: "Dark rye" }, { id: "oat", name: "Oat loaf" }];\n',
    'src/components/Loaves.tsx': 'import { loaves } from "../data/loaves";\nexport default () => <ul>{loaves.map((l) => <li key={l.id}>{l.name}</li>)}</ul>;\n',
    'src/components/One.tsx': 'import { loaves } from "../data/loaves";\nexport default ({ id }: { id: string }) => { const loaf = loaves.find((l) => l.id === id); return loaf ? <p>{loaf.name}</p> : null; };\n' };
  const { gh, env, handler } = world(app), had = gh.commits.size;
  await withFetch(handler, async () => {
    assert.equal((await press(env, 'firstpass')).ok, true);
    assert.equal((await look(env, 'firstpass')).state === 'ready', false, 'nothing is left to do');
  });
  assert.equal(gh.commits.size, had + 1);
  assert.equal(gh.read('src/data/loaves.ts'), 'import kilnWords from "../kiln/data/loaves.json";\nexport const loaves = [{ id: "rye", name: kilnWords.loaves[0].name }, { id: "oat", name: kilnWords.loaves[1].name }];\n');
  assert.deepEqual(JSON.parse(gh.read('src/kiln/data/loaves.json')), { loaves: [{ name: 'Dark rye' }, { name: 'Oat loaf' }] });
  assert.match(gh.read('src/components/Loaves.tsx'), /<li key=\{l\.id\} data-kiln-source=\{`src\/kiln\/data\/loaves\.json#\/loaves\/\$\{i\}\/name`\}>/);
  assert.match(gh.read('src/components/One.tsx'), /loaves\/\$\{loaves\.indexOf\(loaf\)\}\/name/);

  const wide = world({ ...app, ...Object.fromEntries(Array.from({ length: MAX_REACT_FILES }, (_, i) => [`src/lib/m${i}.ts`, 'export const n = 1;'])) });
  await withFetch(wide.handler, async (calls) => {
    assert.equal((await press(wide.env, 'firstpass')).ok, true);
    assert.ok(calls.length < 60, 'the other modules are not read');
  });
  assert.equal(wide.gh.read('src/data/loaves.ts'), app['src/data/loaves.ts']);
  assert.match(wide.gh.read('src/components/Features.tsx'), /kilnWords/, 'everything else is moved as before');
});

test('a live app is never said to come from other files: its words are in components that are not read for that', async () => {
  const words = '<title>Another title</title><h1>One long line of words here</h1><p>A second long line of words</p><p>A third long line of words</p>';
  const plan = { state: 'ready', branch: 'main', react: { already: 0 }, changes: [{ path: 'index.html', text: VITE['index.html'] }] };
  const ask = (text) => liveMatch({ origin: 'https://club.example', page: Promise.resolve({ status: 200, text }), plan, token: 't', repo: 'ada/club' });
  assert.equal((await ask(words)).state, 'unknown');
  assert.equal((await ask('<title>The Bakery</title><div id="root"></div>')).state, 'match');
});
