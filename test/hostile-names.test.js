// A file of one site must not change what any other object in the running service says. `__proto__` and
// `constructor.prototype` as names in front matter or a data file, given to every reader of such files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as toml from '../src/adapters/toml-splice.js';
import * as yaml from '../src/adapters/yaml-splice.js';
import * as json from '../src/adapters/json-splice.js';
import * as front from '../src/adapters/frontmatter.js';

const TOML = ['[__proto__]\nzz = 1\n', '["__proto__"]\nzz = 1\n', '__proto__.zz = 1\n', 'a = { __proto__ = { zz = 1 } }\n', 'a = { __proto__.zz = 1 }\n',
  '[a.__proto__]\nzz = 1\n', '[[__proto__]]\nzz = 1\n', '[[l]]\nx = 1\n[l.__proto__]\nzz = 1\n', '[__proto__.__proto__]\nzz = 1\n',
  '[constructor.prototype]\nzz = 1\n', 'constructor.prototype.zz = 1\n', '[a]\nb = 1\n[a.constructor.prototype]\nzz = 1\n',
  'a = ["x"]\n[a.__proto__]\nzz = 1\n', 'a = [[]]\n[a.__proto__]\nzz = 1\n', 'a = [[]]\n[[a.__proto__]]\nzz = 1\n', 'a = [1]\n[a.__proto__.b]\nzz = 1\n'];
const YAML = ['__proto__:\n  zz: 1\n', '"__proto__": {zz: 1}\n', 'a:\n  __proto__:\n    zz: 1\n', 'constructor:\n  prototype:\n    zz: 1\n', 'b: &b\n  zz: 1\n__proto__:\n  <<: *b\n', '- __proto__:\n    zz: 1\n'];
const JSONS = ['{"__proto__":{"zz":1}}', '{"a":{"__proto__":{"zz":1}}}', '{"constructor":{"prototype":{"zz":1}}}'];

function each(mod, texts, name) {
  for (const [fn, f] of Object.entries(mod)) {
    if (typeof f !== 'function') continue;
    for (const text of texts) {
      try { f(text, {}); } catch { /* refused is fine */ }
      try { f({}, text); } catch { /* the same */ }
      const kinds = [Object, Array, String, Number, Function].map(k => k.prototype), reached = kinds.some(k => Object.hasOwn(k, 'zz') || Object.hasOwn(k, 'b'));
      for (const k of kinds) { delete k.zz; delete k.b; }
      assert.equal(reached, false, `${name} ${fn} wrote into every object: ${JSON.stringify(text)}`);
    }
  }
}

test('no reader of a content file lets a name in it reach other objects', () => {
  each(toml, TOML, 'toml');
  each(yaml, YAML, 'yaml');
  each(json, JSONS, 'json');
  each(front, [...TOML.map(t => `+++\n${t}+++\nHello\n`), ...YAML.map(t => `---\n${t}---\nHello\n`)], 'front matter');
});

test('such a name is a name like any other in TOML', () => {
  const read = toml.parseToml('[__proto__]\nzz = 1\n[constructor]\nx = 2\n');
  const root = read.value ?? read.data ?? read.root ?? read;
  assert.equal(({}).zz, undefined);
  assert.equal(Object.keys(root).includes('constructor') || JSON.stringify(read).includes('constructor'), true);
});

test('the running service has no way in by that name', async () => {
  await import('../worker/index.js');
  assert.equal(Object.hasOwn(Object.prototype, '__proto__'), false);
  const o = {};
  (o['__proto__'] ??= {}).zz = 1;
  assert.equal(({}).zz, undefined);
});
