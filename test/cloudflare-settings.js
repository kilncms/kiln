/**
 * Cloudflare's own reader of `_redirects` and `_headers`, for the stand-in (cloudflare-fake.js) to refuse what the real
 * service refuses: the checks, their order and their words are those of workers-sdk (Apache-2.0 / MIT,
 * packages/workers-shared/utils/configuration, as wrangler 4.160 carries them). Two things are the service's own, seen
 * on 2026-12-21: a copy is refused when either file has one line that is not taken, and a status counts only when it is
 * written in digits ("200!" and "2e2" are answered with "Got 0.").
 *
 * Not used by anything but tests. worker/settings-files.js was written from the same rules and is held to this.
 */
const SPLAT = /\*/g, PLACEHOLDER = /:[A-Za-z]\w*/g, URL_LIKE = /^https:\/\/+(?<host>[^/]+)\/?(?<path>.*)/;
const hasHost = (token) => !!URL_LIKE.exec(token)?.groups.host;
const pathname = (path, search, hash) => { const u = new URL(`//${path.startsWith('/') ? path : `/${path}`}`, 'relative://'); return `${u.pathname}${search ? u.search : ''}${hash ? u.hash : ''}`; };
function validateUrl(token, onlyRelative, noPorts, search, hash) {
  const host = URL_LIKE.exec(token);
  if (host?.groups.host) {
    if (onlyRelative) return [undefined, `Only relative URLs are allowed. Skipping absolute URL ${token}.`];
    if (noPorts && /.*:\d+$/.test(host.groups.host)) return [undefined, `Specifying ports is not supported. Skipping absolute URL ${token}.`];
    return [`https://${host.groups.host}${pathname(host.groups.path, search, hash)}`];
  }
  if (!token.startsWith('/') && onlyRelative) token = `/${token}`;
  if (token.startsWith('/')) { try { return [pathname(token, search, hash)]; } catch { return [undefined, `Error parsing URL segment ${token}. Skipping.`]; } }
  return [undefined, onlyRelative ? 'URLs should begin with a forward-slash.' : 'URLs should either be relative (e.g. begin with a forward-slash), or use HTTPS (e.g. begin with "https://").'];
}

export function readRedirects(text) {
  const rules = [], invalid = [], seen = new Set(), lines = text.split('\n');
  let still = true, fixed = 0, dynamic = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim(), no = (message) => invalid.push({ line: i + 1, message });
    if (!line || line.startsWith('#')) continue;
    if (line.length > 2000) { no('Ignoring line as it exceeds the maximum allowed length of 2000.'); continue; }
    const tokens = line.replace(/\s+#.*$/, '').split(/\s+/);
    if (tokens.length < 2 || tokens.length > 3) { no(`Expected exactly 2 or 3 whitespace-separated tokens. Got ${tokens.length}.`); continue; }
    const [from, badFrom] = validateUrl(tokens[0], true, true, false, false);
    if (from === undefined) { no(badFrom); continue; }
    if (still && !from.match(SPLAT) && !from.match(PLACEHOLDER)) { if (++fixed > 2000) { no('Maximum number of static rules supported is 2000. Skipping line.'); continue; } }
    else { still = false; if (++dynamic > 100) { no(`Maximum number of dynamic rules supported is 100. Skipping remaining ${lines.length - i} lines of file.`); break; } }
    const [to, badTo] = validateUrl(tokens[1], false, false, true, true);
    if (to === undefined) { no(badTo); continue; }
    const status = /^\+?\d+$/.test(tokens[2] ?? '302') ? Number(tokens[2] ?? '302') : 0;
    if (![200, 301, 302, 303, 307, 308].includes(status)) { no(`Valid status codes are 200, 301, 302 (default), 303, 307, or 308. Got ${status}.`); continue; }
    if (!hasHost(to) && (from.endsWith('/*') || from.endsWith('/')) && /\/index(.html)?$/.test(to)) { no('Infinite loop detected in this rule and has been ignored.'); continue; }
    if (seen.has(from)) { no(`Ignoring duplicate rule for path ${from}.`); continue; }
    seen.add(from);
    if (status === 200 && hasHost(to)) { no(`Proxy (200) redirects can only point to relative paths. Got ${to}`); continue; }
    rules.push({ from, to, status });
  }
  return { rules, invalid };
}

export function readHeaders(text) {
  const rules = [], invalid = [], lines = text.split('\n');
  let rule, skip = false;
  const done = (i) => { if (rule) { if (Object.keys(rule.headers).length || rule.unset.length) rules.push(rule); else invalid.push({ line: i, message: 'No headers specified' }); } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim(), no = (message) => invalid.push({ line: i + 1, message });
    if (!line || line.startsWith('#')) continue;
    if (line.length > 2000) { no('Ignoring line as it exceeds the maximum allowed length of 2000.'); continue; }
    if (/^([^\s]+:\/\/|^\/)/.test(line)) {
      skip = false;
      if (rules.length >= 100) { no(`Maximum number of rules supported is 100. Skipping remaining ${lines.length - i} lines of file.`); break; }
      done(i + 1);
      const [path, bad] = validateUrl(line, false, true, false, false), stars = (path?.match(SPLAT) ?? []).length;
      const why = bad || (stars > 1 ? 'Only one wildcard is allowed per rule.' : stars && /:splat(?!\w)/.test(path) ? 'Cannot combine a wildcard * with a :splat placeholder.' : null);
      if (why) { no(why); rule = undefined; skip = true; } else rule = { path, headers: {}, unset: [] };
      continue;
    }
    if (skip) continue;
    if (!line.includes(':')) {
      if (!rule) no('Expected a path beginning with at least one forward-slash');
      else if (line.startsWith('! ')) rule.unset.push(line.replace('! ', ''));
      else no('Expected a colon-separated header pair (e.g. name: value)');
      continue;
    }
    const at = line.indexOf(':'), name = line.slice(0, at).trim().toLowerCase(), value = line.slice(at + 1).trim();
    if (name.includes(' ')) no('Header name cannot include spaces');
    else if (!name) no('No header name specified');
    else if (!value) no('No header value specified');
    else if (!rule) no(`Path should come before header (${name}: ${value})`);
    else rule.headers[name] = rule.headers[name] ? `${rule.headers[name]}, ${value}` : value;
  }
  done(lines.length);
  return { rules, invalid };
}
