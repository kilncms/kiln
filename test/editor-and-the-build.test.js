/**
 * What an invited editor may not do to a site's build by way of a content file: a setting that names code or steers
 * where and how a page is made, code in an MDX file, and tags another builder would fill in. Real Astro and Eleventy
 * builds ran each of these before 0.22.2 (the complete audit of December 27, 2026). The owner may do all of it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editorEnv, withFetch, call, REPO } from './worker-harness.js';
import { fakeGitHub } from './github-fake.js';
import { changesBuild } from '../worker/source.js';

const PAGE = '---\ntitle: Old\nlayout: ../layouts/Base.astro\norder: 1\n---\n\nHello.\n';
const ASTRO = { 'astro.config.mjs': 'export default {}' };
const MD = 'src/content/blog/old.md', MDX = 'src/content/blog/old.mdx', BARE = 'src/content/blog/bare.md';
const CODE = 'data:text/javascript,export default 1';

async function send(path, body, { files = {}, built = ASTRO, grants = ['newpost', 'schedule'] } = {}) {
  const gh = fakeGitHub({ repo: REPO, files: { ...built, [MD]: PAGE, [MDX]: `${PAGE}\nimport A from './a'\n\n<A />\n`, [BARE]: 'Hello.\n', ...files } });
  const res = await withFetch(gh.handler, () => call(editorEnv({ features: grants }), 'POST', path, { body: { repo: REPO, adapter: 'astro', ...body } }));
  return { ...res, read: gh.read };
}
const edit = (file, pointer, value, more = {}) => send('/source/commit', { file, edits: [{ pointer, value, add: true }] }, more);

test('a setting that steers the build is the owner\'s: added, changed, inside a group, in a set, scheduled', async () => {
  for (const [name, value] of [['layout', CODE], ['layout', '../../evil.astro'], ['layout', './x'], ['permalink', '/evil.js'], ['templateEngineOverride', 'njk'], ['eleventyComputed', 'x'], ['setup', 'x']]) {
    const r = await edit(MD, `/frontmatter/${name}`, value);
    assert.equal(r.status, 403, `${name}: ${value}`);
    assert.match(r.json.error, /only the site owner/);
    assert.equal(r.read(MD), PAGE, 'nothing was written');
  }
  assert.equal((await edit(MD, '/frontmatter/eleventyComputed/title', 'x')).status, 403);
  const set = await send('/source/commit', { files: [{ file: MD, edits: [{ pointer: '/frontmatter/title', value: 'New' }] }, { file: BARE, edits: [{ pointer: '/frontmatter/layout', value: CODE, add: true }] }] });
  assert.equal(set.status, 403);
  assert.equal(set.read(MD), PAGE);
  const later = await send('/schedule', { at: new Date(Date.now() + 3600e3).toISOString(), source: { adapter: 'astro', file: MD, edits: [{ pointer: '/frontmatter/layout', value: CODE, add: true }] } });
  assert.equal(later.status, 403, 'said when it is scheduled, not when it is due');
});

test('a file with no settings gets none by way of its text, however the block is written', async () => {
  for (const text of [`---\nlayout: "${CODE}"\n---\nHello`, `\n\n---\npermalink: /x.js\n---\nHello`, `---js\n{ permalink: "/x.js" }\n---\nHello`, `+++\nlayout = "${CODE}"\n+++\nHello`]) {
    const r = await edit(BARE, '/body', text);
    assert.equal(r.status, 422, text);
    assert.equal(r.read(BARE), 'Hello.\n');
  }
  assert.equal((await edit('src/content/blog/gap.md', '/body', `---\nlayout: "${CODE}"\n---\nx`, { files: { 'src/content/blog/gap.md': '\n\nHello.\n' } })).status, 422, 'after the blank lines a file begins with');
});

test('ordinary changes go through: words, order, draft, a line across the text, a layout chosen by its name', async () => {
  for (const [file, pointer, value] of [[MD, '/frontmatter/title', 'New'], [MD, '/frontmatter/order', 2], [MD, '/frontmatter/draft', true], [MD, '/frontmatter/layout', 'wide'],
    [MD, '/body', 'New words\n\n---\n\nMore words'], [BARE, '/body', 'Words with {{ marks }} an Astro site shows as they are'], [MDX, '/frontmatter/title', 'New']]) {
    const r = await edit(file, pointer, value);
    assert.equal(r.status, 200, `${pointer}: ${JSON.stringify(r.json)}`);
  }
});

test('a tag another builder would fill in is let in only where Astro builds the site', async () => {
  for (const text of ['{{ range.constructor("return 1")() }}', '{% include "secrets" %}', '<%= process.env.X %>']) {
    const r = await edit(BARE, '/body', text, { built: { 'eleventy.config.js': 'x' } });
    assert.equal(r.status, 422, text);
    assert.equal(r.read(BARE), 'Hello.\n');
  }
});

test('a new entry holds no code: written, in a setting, or a .md copied to a .mdx; a copy of an .mdx keeps its own', async () => {
  const make = (body, more) => send('/source/create', { fields: { title: 'Hi' }, ...body }, more);
  for (const text of ["import cp from 'node:child_process'\n\nhello", 'export const x = 1\n\nhello', 'Hello {process.env.SECRET}', '<A />']) {
    const r = await make({ file: 'src/content/blog/new.mdx', body: text });
    assert.equal(r.status, 403, text);
    assert.equal(r.read('src/content/blog/new.mdx') ?? null, null);
    assert.equal((await make({ file: 'src/content/blog/new.mdx', copyOf: 'src/content/blog/code.md' }, { files: { 'src/content/blog/code.md': `---\ntitle: x\n---\n\n${text}\n` } })).status, 403, `copied: ${text}`);
  }
  assert.equal((await make({ file: 'src/content/blog/new.md', fields: { title: 'Hi', layout: CODE } })).status, 403);
  assert.equal((await make({ file: 'src/content/blog/new.md', copyOf: MD, fields: { title: 'Hi', layout: CODE } })).status, 403);
  assert.equal((await make({ file: 'src/content/blog/new.md', body: 'Words' })).status, 200);
  assert.equal((await make({ file: 'src/content/blog/new.mdx', body: 'Words with \\{ marks \\}' })).status, 200);
  assert.equal((await make({ file: 'src/content/blog/new.md', copyOf: MD })).status, 200, 'the copy keeps the layout of the entry it copies');
  assert.equal((await make({ file: 'src/content/blog/new.mdx', copyOf: MDX })).status, 200);
});

test('settings a build may read otherwise than Kiln does count as a whole', () => {
  // Kiln ends the block at `...`; Astro reads on to the next `---`.
  const odd = '---\ntitle: x\n...\nWords\n';
  assert.equal(changesBuild(odd, `---\ntitle: x\n...\nlayout: "${CODE}"\n---\n`), true);
  assert.equal(changesBuild('---\ntitle: [\n---\nx', '---\ntitle: [\nlayout: y\n---\nx'), true, 'a block that cannot be read');
  assert.equal(changesBuild(PAGE, PAGE.replace('Hello', 'Bye')), false);
  assert.equal(changesBuild('Hello', 'Bye'), false);
});
