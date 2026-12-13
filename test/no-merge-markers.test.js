/**
 * A merge that is not finished leaves its markers in the file, and a file that
 * is only text (the operator's runbook, a page, a sentence) still loads and
 * shows them. On 2026-12-05 one reached the runbook's account-deletion steps.
 * This fails on any line that starts with a merge marker in the shipped code.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['worker', 'src', 'cli', 'docs'];
const KINDS = /\.(js|mjs|cjs|ts|html|css|md|json|toml|sql)$/;

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (KINDS.test(name)) out.push(p);
  }
  return out;
}

test('no file in worker, src, cli or docs holds a merge marker', () => {
  const found = [];
  for (const d of DIRS) {
    let list = [];
    try { list = files(join(root, d)); } catch { continue; }
    for (const f of list) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/^(<{7}( |$)|={7}$|>{7}( |$))/.test(line)) found.push(`${f.slice(root.length + 1)}:${i + 1}`);
      });
    }
  }
  assert.deepEqual(found, []);
});
