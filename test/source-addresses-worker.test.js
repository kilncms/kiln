// Pictures and links of a React app through the real worker, over an in-memory GitHub: what may stand at such a place
// is decided from the words file and never from the request, a picture must be in the repository, an empty address
// only gives way to a picture the code brings, and whoever is kept to a part of the site stays in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { changeReact } from '../src/react-firstpass.js';
import { componentsOf, bringsPicture } from '../worker/source.js';
import { SECTION_REFUSALS } from '../worker/section-scope.js';
import { appFolder, publicFile } from '../src/adapters/words-file.js';
import { editorEnv, withFetch, call, REPO, SAMPLES, b64 } from './worker-harness.js';
import { fakeGitHub } from './github-fake.js';

const PART = 'src/components/Hero.tsx', WORDS = 'src/kiln/components/Hero.json';
const CODE = `import ann from "./ann.jpg";
import { Link } from "react-router-dom";

const team = [
  { name: "Ann", photo: ann, url: "https://ann.example" },
  { name: "Bo", photo: "/images/bo.jpg", url: "/bo" },
];

export default function Hero() {
  return (
    <section>
      <img src={ann} alt="Ann at the oven" />
      <img src="/images/bo.jpg" alt="Bo" />
      <Link to="/menu">See the menu</Link>
      {team.map((p) => <p key={p.name}><img src={p.photo} alt="" /><a href={p.url}>{p.name}</a></p>)}
    </section>
  );
}
`;
const made = changeReact(PART, CODE);
const NOW = made.wordsText.replace('"src": "",\n    "alt": "Ann at the oven"', '"src": "/images/new hall.webp",\n    "alt": "Ann at the oven"');
const FILES = { [PART]: made.text, [WORDS]: NOW, 'public/images/bo.jpg': 'jpg', 'public/images/new hall.webp': 'webp', 'public/images/logo.svg': 'svg', 'src/assets/secret.png': 'png' };

async function run(edits, { session, files = FILES, ...body } = {}) {
  const gh = fakeGitHub({ repo: REPO, files }), list = Array.isArray(edits) ? edits : [edits];
  const r = await withFetch(gh.handler, () => call(editorEnv(session), 'POST', '/source/commit', { body: { repo: REPO, adapter: 'react', file: WORDS, edits: list.map(e => ({ key: e.pointer, ...e })), ...body } }));
  return { ...r, gh, words: () => JSON.parse(gh.read(body.file || WORDS)), why: r.json.skipped?.[0]?.reason };
}

test('the fixture: an imported picture, one as a string, one in a list, and links', () => {
  assert.deepEqual(JSON.parse(NOW), { img: { src: '/images/new hall.webp', alt: 'Ann at the oven' }, img_2: { src: '/images/bo.jpg', alt: 'Bo' }, linkTo: { href: '/menu' }, link: 'See the menu',
    team: [{ name: 'Ann', photo: { src: '' }, url: { href: 'https://ann.example' } }, { name: 'Bo', photo: { src: '/images/bo.jpg' }, url: { href: '/bo' } }], img_3: { alt: '' } });
});

test('/healthz says that this worker takes pictures and links of an app', async () => {
  assert.equal((await call(editorEnv(), 'GET', '/healthz')).json.sourceAddresses, true);
});

test('a picture, its description and a link are changed, each as what it is', async () => {
  const r = await run([{ pointer: '/img_2/src', value: '/images/new%20hall.webp', was: '/images/bo.jpg' }, { pointer: '/img_2/alt', value: '' }, { pointer: '/linkTo/href', value: 'mailto:ann@bakery.example' },
    { pointer: '/team/1/url/href', value: '#menu' }, { pointer: '/team/0/photo/src', value: 'https://pictures.example/ann.jpg?w=800' }, { pointer: '/link', value: 'Write to us' }]);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.skipped, []);
  const w = r.words();
  assert.deepEqual([w.img_2, w.linkTo.href, w.team[1].url.href, w.team[0].photo.src, w.link], [{ src: '/images/new%20hall.webp', alt: '' }, 'mailto:ann@bakery.example', '#menu', 'https://pictures.example/ann.jpg?w=800', 'Write to us']);
});

test('a picture on the site is named only when it is in the repository, in the app\'s own public folder', async () => {
  const gone = await run([{ pointer: '/img_2/src', value: '/images/nowhere.png' }, { pointer: '/link', value: 'Menu' }]);
  assert.equal(gone.status, 200);
  assert.deepEqual([gone.json.applied, gone.json.skipped], [['/link'], [{ key: '/img_2/src', reason: 'picture not found: public/images/nowhere.png' }]]);
  assert.equal((await run({ pointer: '/img_2/src', value: '/src/assets/secret.png' })).why, 'picture not found: public/src/assets/secret.png');
  // What stands there already is written again without a look, and an app in a folder has its pictures there.
  assert.equal((await run({ pointer: '/img_2/src', value: '/images/bo.jpg' }, { files: { [PART]: made.text, [WORDS]: NOW } })).json.unchanged, true);
  const web = Object.fromEntries(Object.entries(FILES).map(([p, t]) => [`apps/web/${p}`, t]));
  assert.equal((await run({ pointer: '/img_2/src', value: '/images/logo.svg' }, { files: web, file: `apps/web/${WORDS}` })).status, 200);
  assert.equal((await run({ pointer: '/img_2/src', value: '/images/logo.svg' }, { files: { ...FILES, [`apps/web/${WORDS}`]: NOW }, file: `apps/web/${WORDS}` })).why, 'picture not found: apps/web/public/images/logo.svg');
  assert.deepEqual([appFolder('kiln/app/page.json'), appFolder('web/kiln/app/page.json'), publicFile(WORDS, 'https://x.example/a.png'), publicFile(WORDS, '/a%20b.png?v=2')], ['', 'web', null, 'public/a b.png']);
});

test('hostile addresses are refused in every spelling, whatever the request calls them', async () => {
  const bad = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'java\tscript:alert(1)', '\u0001javascript:alert(1)', '\u200bjavascript:alert(1)', 'javascript&colon;alert(1)', 'data:text/html,<b>x</b>', 'data:text/html;base64,AAAA', 'DATA:image/svg+xml,x',
    'vbscript:x', 'blob:https://x.example/1', 'file:///etc/passwd', '//evil.example', '///evil.example', '/\\evil.example', '\\\\evil.example', 'https:\\\\evil.example', 'https://ann@evil.example', 'https://a:b@evil.example/x.png', 'about', '', ' ', '/a b\u202e'];
  const kinds = [undefined, 'string', 'text', 'url', 'image', 'markdown', 'number', 'boolean', 'date'];
  for (const [i, value] of bad.entries()) for (const pointer of ['/linkTo/href', '/team/1/url/href', '/img_2/src', '/team/1/photo/src']) {
    const r = await run({ pointer, value, type: kinds[i % kinds.length] });
    assert.deepEqual([r.status, r.gh.read(WORDS) === NOW], [422, true], `${pointer} ${JSON.stringify(value)}`);
  }
  for (const value of ['/../src/assets/secret.png', '/images/../../src/assets/secret.png', '/%2e%2e/src/assets/secret.png', '/images/%2E%2E/%2e%2e/src/assets/secret.png', '/..%5csrc.png', '/images/%zz.png', '/api/run', '/images/bo.jpg.html', 'http://pictures.example/a.png', 'images/bo.jpg'])
    for (const type of ['string', 'url']) assert.equal((await run({ pointer: '/img_2/src', value, type })).why, 'needs to be a picture on this site', value);
});

test('the file says what a place is: a request that lies about it changes nothing', async () => {
  // Words, called an address or a picture, are still words; a link, called a text, is still held to the rule for links.
  assert.equal((await run({ pointer: '/link', value: 'Bread & "rolls"', type: 'url' })).words().link, 'Bread & "rolls"');
  assert.equal((await run({ pointer: '/link', value: '', type: 'image' })).why, 'empty');
  assert.equal((await run({ pointer: '/linkTo/href', value: 'Hello there', type: 'text' })).why, 'not a safe URL');
  assert.equal((await run({ pointer: '/linkTo/href', value: '/menu', type: 'image', kind: 'alt', ownPicture: true, plain: false })).json.unchanged, true);
  assert.equal((await run({ pointer: '/linkTo/href', value: '', kind: 'alt', type: 'string' })).why, 'empty');
  // A visible text the app happens to call `src` is a text: no address ever stood there.
  const source = { ...FILES, [WORDS]: JSON.stringify({ quotes: [{ src: 'The Bakery Times' }] }) };
  assert.equal((await run({ pointer: '/quotes/0/src', value: 'The Daily Loaf' }, { files: source })).words().quotes[0].src, 'The Daily Loaf');
  assert.equal((await run({ pointer: '/quotes/0/src', value: 'javascript:alert(1)' }, { files: source })).status, 422);
});

test('an empty address gives way to the picture the code brings, and only there', async () => {
  const back = await run({ pointer: '/img/src', value: '' });
  assert.equal(back.status, 200, JSON.stringify(back.json));
  assert.equal(back.words().img.src, '');
  for (const pointer of ['/img_2/src', '/team/1/photo/src']) assert.equal((await run({ pointer, value: '', ownPicture: true, was: '' })).why, 'changed since it was read', 'the browser says it was empty');
  for (const pointer of ['/img_2/src', '/team/1/photo/src']) assert.equal((await run({ pointer, value: '', ownPicture: true })).why, 'empty', pointer);
  // The code does not read this file any more, or does not bring a picture by now.
  assert.equal((await run({ pointer: '/img/src', value: '' }, { files: { ...FILES, [PART]: made.text.replace('Hero.json"', 'Hero-2.json"') } })).why, 'empty');
  assert.equal((await run({ pointer: '/img/src', value: '' }, { files: { ...FILES, [PART]: made.text.replace('kilnWords.img.src || ann', 'kilnWords.img.src') } })).why, 'empty');
  assert.equal((await run({ pointer: '/img/src', value: '' }, { files: { [WORDS]: NOW } })).why, 'empty');
  assert.deepEqual(componentsOf('kiln/app/page-2.json').slice(0, 4), ['app/page-2.tsx', 'app/page-2.ts', 'app/page-2.jsx', 'app/page-2.js']);
  assert.ok(bringsPicture(PART, made.text, WORDS, ['team', '0', 'photo', 'src']));
  assert.ok(!bringsPicture(PART, made.text, WORDS, ['team', '1', 'photo', 'src']));
});

test('a list in Hero.ts beside a component Hero.tsx, each with a words file of its own: the one that reads this very file is asked', async () => {
  const list = 'src/components/Hero.ts', words = 'src/kiln/components/Hero-2.json';
  const files = { ...FILES, [list]: 'import oven from "./oven.jpg";\nimport kilnWords from "../kiln/components/Hero-2.json";\nexport const people = [{ photo: kilnWords.people[0].photo.src || oven }, { photo: kilnWords.people[1].photo.src }];\n',
    [words]: '{\n  "people": [\n    { "photo": { "src": "/images/bo.jpg" } },\n    { "photo": { "src": "/images/bo.jpg" } }\n  ]\n}\n' };
  const r = await run({ pointer: '/people/0/photo/src', value: '' }, { files, file: words });
  assert.deepEqual([r.status, r.words().people[0].photo.src], [200, ''], JSON.stringify(r.json));
  assert.equal((await run({ pointer: '/people/1/photo/src', value: '' }, { files, file: words })).why, 'empty');
});

test('an address somebody changed since is asked about, to the letter', async () => {
  const r = await run({ pointer: '/linkTo/href', value: '/drinks', was: '/Menu' });
  assert.equal(r.status, 422);
  assert.deepEqual(r.json.skipped, [{ key: '/linkTo/href', reason: 'changed since it was read', current: '/menu' }]);
});

test('an editor kept to some folders, or to some parts of pages, stays there', async () => {
  const folder = { paths: ['src/kiln/pages'] };
  const out = await run({ pointer: '/linkTo/href', value: '/x' }, { session: folder });
  assert.deepEqual([out.status, out.json.error, out.gh.read(WORDS)], [403, 'outside your editing scope', NOW]);
  // An app's files name no parts of a page, so somebody kept to some parts changes nothing there: no word, no picture, no link.
  const parts = { keys: ['hero'] };
  for (const [pointer, value] of [['/linkTo/href', '/x'], ['/img_2/src', '/images/new hall.webp'], ['/img_2/alt', 'x'], ['/img/src', ''], ['/link', 'x']]) {
    const r = await run({ pointer, value }, { session: parts });
    assert.deepEqual([r.status, r.json.error, r.gh.read(WORDS)], [403, SECTION_REFUSALS.contentFile.error, NOW], pointer);
  }
  for (const mode of ['review', 'suggest']) assert.equal((await run({ pointer: '/linkTo/href', value: '/x' }, { session: { mode } })).status, 403, mode);
  // A set of files is held to the same, and so is a change written for later.
  const gh = fakeGitHub({ repo: REPO, files: FILES }), edits = [{ pointer: '/linkTo/href', value: '/x', key: 'k' }];
  await withFetch(gh.handler, async () => {
    const set = await call(editorEnv(parts), 'POST', '/source/commit', { body: { repo: REPO, adapter: 'react', files: [{ file: WORDS, edits }] } });
    assert.deepEqual([set.status, gh.read(WORDS)], [403, NOW]);
    const later = (session, source = {}) => call(editorEnv({ features: ['schedule'], ...session }), 'POST', '/schedule', { body: { repo: REPO, at: new Date(Date.now() + 36e5).toISOString(), source: { adapter: 'react', file: WORDS, edits, ...source } } });
    assert.deepEqual([(await later(parts)).status, (await later({})).status], [403, 200]);
  });
});

test('a picture goes into public/ only for an editor whose part of the site that is, and never as a script', async () => {
  const put = async (session, path, content) => {
    const gh = fakeGitHub({ repo: REPO, files: FILES });
    const r = await withFetch(gh.handler, () => call(editorEnv(session), 'PUT', `/gh/repos/${REPO}/contents/${path}`, { body: { message: 'x', branch: 'main', content: b64(content) } }));
    return [r.status, gh.read(path) !== undefined && gh.read(path) !== null];
  };
  assert.deepEqual(await put({}, 'public/images/new.png', SAMPLES.png), [201, true]);
  assert.deepEqual(await put({ paths: ['public', 'src/kiln'] }, 'public/images/new.png', SAMPLES.png), [201, true]);
  assert.deepEqual(await put({ paths: ['src/kiln/components'] }, 'public/images/new.png', SAMPLES.png), [403, false]);
  for (const [path, content] of [['public/images/new.svg', '<svg/>'], ['public/images/new.js', 'x'], ['public/images/new.png', '<script>']]) assert.deepEqual((await put({}, path, content))[1], false, path);
});

test('going back to an earlier version holds addresses to the same rule', async () => {
  const then = (over) => { const w = JSON.parse(NOW); over(w); return JSON.stringify(w); };
  const back = async (earlier, session, files = FILES) => {
    const gh = fakeGitHub({ repo: REPO, files: { ...files, [WORDS]: earlier } }), old = gh.head();
    gh.commit({ [WORDS]: NOW });
    const r = await withFetch(gh.handler, () => call(editorEnv(session), 'POST', '/source/revert', { body: { repo: REPO, file: WORDS, toSha: old } }));
    return { ...r, words: JSON.parse(gh.read(WORDS)) };
  };
  const mixed = then((w) => { w.linkTo.href = 'javascript:alert(1)'; w.img_2.src = ''; w.img.src = ''; w.team[1].url.href = '/bob'; w.link = 'The menu'; });
  const r = await back(mixed);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.words.linkTo.href, r.words.img_2.src, r.words.img.src, r.words.team[1].url.href, r.words.link, r.json.lists_kept], ['/menu', '/images/bo.jpg', '', '/bob', 'The menu', true]);
  const parts = await back(mixed, { keys: ['hero'] });
  assert.deepEqual([parts.status, parts.words], [403, JSON.parse(NOW)]);
});

test('a link changed on a schedule: held to the rules when it goes out, and to what the editor may change by then', async () => {
  const goes = async (value, keys) => {
    const gh = fakeGitHub({ repo: REPO, files: FILES }), person = { email: 'sam@example.com', name: 'Sam', role: 'editor', paths: [''], features: ['schedule'] };
    const env = editorEnv({ features: ['schedule'] }, { [`people:${REPO}`]: [person] });
    const made = await withFetch(gh.handler, () => call(env, 'POST', '/schedule', { body: { repo: REPO, at: new Date(Date.now() + 36e5).toISOString(), source: { adapter: 'react', file: WORDS, edits: [{ pointer: '/linkTo/href', value, key: 'k', type: 'text' }, { pointer: '/link', value: 'Drinks', key: 'w' }] } } }));
    assert.equal(made.status, 200, JSON.stringify(made.json));
    const key = [...env.KILN.map.keys()].find(k => k.startsWith('sched:'));
    env.KILN.map.set(key, JSON.stringify({ ...JSON.parse(env.KILN.map.get(key)), at: Date.now() - 1000 })); env.KILN.noted.get(key).at = Date.now() - 1000;
    env.KILN.map.set(`people:${REPO}`, JSON.stringify([{ ...person, keys }]));
    await withFetch(gh.handler, () => worker.scheduled({}, env));
    const w = JSON.parse(gh.read(WORDS));
    return [w.linkTo.href, w.link];
  };
  assert.deepEqual(await goes('/drinks', []), ['/drinks', 'Drinks']);
  assert.deepEqual(await goes('//evil.example', []), ['/menu', 'Drinks']);
  assert.deepEqual(await goes('/drinks', ['hero']), ['/menu', JSON.parse(NOW).link], 'kept to some parts since: nothing goes out');
});
