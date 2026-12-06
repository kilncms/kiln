/**
 * KLR-24 — the Kiln Cloud database changes only through worker/migrations/.
 * These tests hold the files to the rules ENVIRONMENTS.md states, and run them
 * for real against SQLite.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { schemaFiles, fakeD1, d1Skip } from './d1-fake.js';

const files = schemaFiles();
const names = files.map(f => path.basename(f));

// 0015 was promised to work that never landed; its number stays a gap
// (0014 and 0017 have landed). `wrangler d1 migrations apply` goes by file
// name and applies whatever it has not applied, so a gap breaks nothing.
// 0032 is the box on kilncms.com and 0033 the usage counts; 0034 is the next
// number, kept for the one-account branch (it moves there from 0032).
const PROMISED = [15];

test('KLR-24 migrations: numbered 0001, 0002, … with no gap and no repeat, and both environments point at the directory', () => {
  assert.ok(names.length >= 1);
  names.forEach(n => assert.match(n, /^\d{4}_[a-z0-9_]+\.sql$/, n));
  const numbers = names.map(n => Number(n.slice(0, 4)));
  const expected = [];
  for (let k = 1; expected.length < numbers.length; k++) if (!PROMISED.includes(k) || numbers.includes(k)) expected.push(k);
  assert.deepEqual(numbers, expected, names.join(' '));
  assert.equal(names[0], '0001_init.sql');
  const toml = readFileSync(path.join(path.dirname(path.dirname(files[0])), 'wrangler.toml'), 'utf8');
  const blocks = toml.split(/\n(?=\[\[)/).filter(b => /d1_databases\]\]/.test(b.split('\n')[0]));
  assert.ok(blocks.length >= 2, 'a D1 block per environment');
  for (const b of blocks) assert.match(b, /^migrations_dir = "migrations"/m, b.split('\n')[0]);
});

test('KLR-24 migrations: 0001 changes nothing on a database that already has the schema, and keeps its rows', { skip: d1Skip }, () => {
  const d1 = fakeD1({ upTo: 1 });
  d1.exec("INSERT INTO accounts (id, github_login, created_at) VALUES ('a1', 'ada', 1)");
  d1.exec("INSERT INTO sites (id, account_id, repo, origin, plan, status, created_at) VALUES ('s1', 'a1', 'ada/club', 'https://club.example', 'cloud', 'active', 1)");
  d1.db.exec(readFileSync(files[0], 'utf8'));   // the first `migrations apply` on staging and production
  assert.equal(d1.row('SELECT COUNT(*) n FROM accounts').n, 1);
  assert.equal(d1.row('SELECT status FROM sites').status, 'active');
});

test('KLR-24 migrations: every file applies in order on an empty database, and each later one on top of real rows', { skip: d1Skip }, () => {
  for (let upTo = 1; upTo <= files.length; upTo++) {
    const d1 = fakeD1({ upTo: 1 });
    d1.exec("INSERT INTO accounts (id, github_login, created_at) VALUES ('a1', 'ada', 1)");
    d1.exec("INSERT INTO sites (id, account_id, repo, origin, plan, status, created_at) VALUES ('s1', 'a1', 'ada/club', 'https://club.example', 'cloud', 'active', 1)");
    for (const f of files.slice(1, upTo)) d1.db.exec(readFileSync(f, 'utf8'));
    assert.equal(d1.row('SELECT COUNT(*) n FROM sites').n, 1, names[upTo - 1]);
  }
});

test('migration 0008 run a second time by hand stops at its first line and leaves every Google account as it was', { skip: d1Skip }, () => {
  const d1 = fakeD1({ upTo: 8 });
  d1.exec("INSERT INTO accounts (id, github_login, email, name, google_sub, created_at) VALUES ('g1', NULL, 'rosa@example.com', 'Rosa Diaz', 'g-1001', 1)");
  d1.exec("INSERT INTO accounts (id, github_login, email, created_at) VALUES ('a1', 'ada', 'ada@example.com', 1)");
  const file = files.find(f => path.basename(f).startsWith('0008_'));
  const sql = readFileSync(file, 'utf8');
  // the two columns of `sites` are added before anything names `accounts`
  const statements = sql.split('\n').filter(l => !l.startsWith('--')).join('\n');
  assert.ok(statements.indexOf('ALTER TABLE sites ADD COLUMN name') < statements.search(/accounts/), 'sites first');
  assert.throws(() => d1.db.exec(sql), /duplicate column name: kept/);
  assert.deepEqual({ ...d1.row("SELECT email, name, google_sub FROM accounts WHERE id = 'g1'") }, { email: 'rosa@example.com', name: 'Rosa Diaz', google_sub: 'g-1001' });
  assert.equal(d1.row('SELECT COUNT(*) n FROM accounts').n, 2);
  assert.equal(d1.row("SELECT name FROM sqlite_master WHERE name = 'accounts_new'"), null, 'nothing was half built');
});
