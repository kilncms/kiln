// "Settings" → Google sign-in writes one line into the site's own settings file (src/editor/settings-line.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withGoogle, settingsPlaces } from '../src/editor/settings-line.js';

const read = (text) => { const window = {}; new Function('window', text)(window); return window.KILN; };

test('however the file ends, a browser can still read it, and the line says what was chosen', () => {
  const files = [
    "window.KILN = {\n  repo: 'a/b',\n  worker: 'https://w.example',\n};\n",
    "window.KILN = {\n  repo: 'a/b',\n  worker: 'https://w.example'\n};\n",
    "window.KILN = {\n  repo: 'a/b',\n  worker: 'https://w.example',\n}\n",
    "// my site\r\nwindow.KILN = {\r\n  repo: 'a/b'\r\n}\r\n",
    "window.KILN = { repo: 'a/b' };\nwindow.other = {\n  x: 1,\n};\n",
    "window.KILN = {};",
    "window.KILN = {\n  repo: 'a/b',\n  // Managed by Kiln Settings\n  auth: { google: true },\n};\n",
    "window.KILN = {\n  repo: 'a/b',\n  auth: { google: true }\n};\n",
  ];
  for (const f of files) {
    let t = f;
    for (const on of [false, true, false]) {
      t = withGoogle(t, on);
      assert.equal(read(t).auth.google, on, f);
      assert.equal(read(t).repo, read(f).repo);
      assert.equal(t.split('Managed by Kiln Settings').length, 2, 'the line is there once');
    }
  }
});

test('a file written in another way is left alone', () => {
  assert.equal(withGoogle('export default { repo: "a/b" }', true), null);
  assert.equal(withGoogle("window.KILN = {\n  auth: { google: true, other: 1 },\n};", false), null);
});

test('a site that is built keeps it in the folder that goes out as it is', () => {
  assert.deepEqual(settingsPlaces('', false), ['assets/kiln-config.js']);
  assert.deepEqual(settingsPlaces('docs/', false), ['docs/assets/kiln-config.js']);
  assert.equal(settingsPlaces('', true)[1], 'public/assets/kiln-config.js');
});
