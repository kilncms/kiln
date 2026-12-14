// The forms hosts are written into customers' published pages (a form's action), so they must never change, and each
// must stay a host of its own beside its sign-in host: with FORMS_ORIGIN gone, the forms host would answer as the whole
// sign-in service. This holds whether forms are switched on or off, so switching forms off leaves these lines alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const toml = readFileSync(new URL('../worker/wrangler.toml', import.meta.url), 'utf8');
const section = (head) => {
  const at = toml.indexOf(`\n${head}\n`);
  assert.ok(at >= 0, `${head} is in the settings file`);
  const rest = toml.slice(at + head.length + 2), end = rest.search(/^\[/m);
  return end < 0 ? rest : rest.slice(0, end);
};
const routes = (head) => section(head).split('\n').filter(l => /^routes\s*=/.test(l));

test("production's forms host stays https://forms.kilncms.com, with its Custom Domain beside the sign-in host's", () => {
  assert.match(section('[env.production.vars]'), /^FORMS_ORIGIN = "https:\/\/forms\.kilncms\.com"$/m);
  const r = routes('[env.production]');
  assert.equal(r.length, 1, 'one routes line in [env.production]');
  assert.ok(r[0].includes('{ pattern = "forms.kilncms.com", custom_domain = true }'), 'the forms host is a Custom Domain');
  assert.ok(r[0].includes('{ pattern = "auth.kilncms.com", custom_domain = true }'), 'the sign-in host is a Custom Domain');
});

test("staging's forms host stays https://forms-staging.kilncms.com, with its Custom Domain", () => {
  assert.match(section('[env.staging.vars]'), /^FORMS_ORIGIN = "https:\/\/forms-staging\.kilncms\.com"$/m);
  const r = routes('[env.staging]');
  assert.equal(r.length, 1, 'one routes line in [env.staging]');
  assert.ok(r[0].includes('{ pattern = "forms-staging.kilncms.com", custom_domain = true }'), 'the staging forms host is a Custom Domain');
});
