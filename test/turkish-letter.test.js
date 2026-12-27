// The capital İ is two characters in a lower-case copy of a text, so a place found in such a copy is off in the text
// itself, by one for each İ before it. A page in Turkish is full of them, and a person can write as many as they like.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editorEnv, withFetch, call, REPO } from './worker-harness.js';
import { fakeGitHub } from './github-fake.js';
import { withKilnTags, KILN_TAGS } from '../worker/prepare.js';
import { wholeLink } from '../src/editor/keep-link.js';
import { readFileSync, readdirSync } from 'node:fs';

const MD = 'src/content/posts/contact.md';
const body = '\nWrite to us, or start a chat.\n\n<script>startChat("oak");</script>\n';
const FILE = `---\ntitle: Contact\n---\n${body}`;
const save = async (value) => {
  const gh = fakeGitHub({ repo: REPO, files: { [MD]: FILE } });
  const r = await withFetch(gh.handler, () => call(editorEnv(), 'POST', '/source/commit', { body: { repo: REPO, adapter: 'astro', file: MD, edits: [{ pointer: '/body', key: 'b', value }] } }));
  return { status: r.status, file: gh.read(MD) };
};

test('an invited editor cannot add a script to a text that holds one of the owner\'s, whatever letters stand before it', async () => {
  const kept = '<script>startChat("oak");', evil = 'alert(document.domain)', rest = '\n\nWrite to us, or start a chat.\n\n';
  const n = '</script>'.length + rest.length + kept.length;
  for (const letter of ['I', 'İ']) {
    for (const many of [n - 1, n, n + 1, 2 * n]) {
      const r = await save(`\n${letter.repeat(many)}</script>${rest}${kept}${evil}</script>\n`);
      assert.equal(r.status, 422, `${many} times ${letter}`);
      assert.equal(r.file, FILE);
    }
  }
  // the words around the owner's script are still theirs to change, in Turkish too
  const r = await save(body.replace('Write to us', 'İletişim: İstanbul, İzmir'));
  assert.equal(r.status, 200);
  assert.ok(r.file.includes('İletişim: İstanbul') && r.file.includes(kept));
});

test('nor by writing the end of a script in a way no browser takes for one', async () => {
  for (const more of ['</scriptx/.test(alert(1))', '</script-x>alert(1)', '</SCRIPTS>alert(1)', '</script\u00a0>alert(1)', '</scrİpt>alert(1)', '</script\u000balert(1)']) {
    const r = await save(body.replace('startChat("oak");', `startChat("oak");${more}`));
    assert.equal(r.status, 422, more);
    assert.equal(r.file, FILE);
  }
});

test('Kiln\'s two lines go before the end of the body on a page in Turkish', () => {
  for (const n of [1, 2, 6, 9, 12, 20]) {
    const page = `<!doctype html><html lang="tr"><body><p>${'İletişim '.repeat(n)}</p></BODY></html>`;
    assert.equal(withKilnTags(page).html, page.replace('</BODY>', `\n${KILN_TAGS.join('\n')}\n</BODY>`));
  }
});

test('a link typed over on such a page is still found whole', () => {
  assert.equal(wholeLink('<a href="/tr">İİİ Bize yazın</a>').inside, 'İİİ Bize yazın');
});

test('nothing in Kiln measures in a lower-case copy and cuts in the text itself', () => {
  const folders = ['../worker/', '../src/', '../src/editor/', '../src/adapters/', '../cli/', '../mcp/'];
  for (const d of folders) {
    for (const f of readdirSync(new URL(d, import.meta.url)).filter(n => /\.m?js$/.test(n))) {
      const text = readFileSync(new URL(d + f, import.meta.url), 'utf8');
      assert.doesNotMatch(text, /to(?:Lower|Upper)Case\(\)\.(?:lastIndexOf|indexOf)\(/, `${d}${f}`);
    }
  }
});
