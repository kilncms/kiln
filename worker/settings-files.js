/**
 * What of a site's own `_redirects` and `_headers` our hosting can use.
 *
 * Cloudflare reads both files when a copy is put up, and refuses the whole copy for one line it does not take (100324,
 * tried on the real service on 2026-12-21: `/a /b 200!` and `/a /b 2e2` stopped every copy of a site). So the lines it
 * would refuse are left out before the files are sent, each with the reason, and the rest goes up.
 *
 * The rules are those of Cloudflare's own reader (workers-sdk, packages/workers-shared/utils/configuration:
 * parseRedirects.ts, parseHeaders.ts, validateURL.ts, constants.ts) and of its pages on the two files
 * (developers.cloudflare.com/workers/static-assets/redirects and /headers), and where the
 * service was seen to be stricter, the service's: only digits count as a status. A line that is left out would have done
 * nothing: Cloudflare leaves it out as well where it does not refuse the file. Should it refuse a line these rules let
 * through, its answer names the line by number, and refusedLines and withoutLines take it out (hosting.js deploySite).
 *
 * Nothing here knows about sites, members or the network.
 */

const LINE = 2000;                    // characters in one line
const PLAIN_RULES = 2000;             // redirects from one address
const PATTERN_RULES = 100;            // redirects with a * or a :name, and every one below the first of those
const HEADER_RULES = 100;             // addresses in _headers
const STATUS = /^\+?0*(200|301|302|303|307|308)$/;
const NAMES = /:[A-Za-z]\w*/g;
const IS_ADDRESS = /^(\S+:\/\/|\/)/;
const HEADER_NO_SPACE = /^(?!https?:)[!#$%&'*+.^_`|~0-9A-Za-z-]+:(?!\/\/)\S*:\/\//i;   // "Access-Control-Allow-Origin:https://…", which reads as an address
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/** Why a line is left out, as its site's owner reads it beside the line. */
export const WHY = {
  long: 'It is longer than 2,000 characters.',
  shape: 'A line is the address, where it leads and, if you like, a status, with nothing else.',
  from: 'It has to begin with an address of this site, such as /old-page.',
  to: 'It has to lead to an address that begins with / or https://.',
  status: 'The status has to be 200, 301, 302, 303, 307 or 308.',
  elsewhere: 'A line with the status 200 has to lead to an address of this site.',
  loop: 'It leads back to itself.',
  again: 'A line above it begins with the same address.',
  names: 'An address can have one * in it, and each :name once.',
  many: 'There are more lines than we can use: 2,000, and 100 from the first one with a * or a :name in it.',
  address: 'It has to be an address that begins with / or https://.',
  many_addresses: 'There are more addresses in the file than the 100 we can use.',
  no_address: 'It has to stand under the address it is for.',
  header: 'A line under an address is a name, a colon and a value.',
  space: 'Put a space after the colon.',
  nothing: 'Nothing we can use stands under it.',
  refused: 'Our hosting refused it.',
};

/**
 * A file's lines as they are sent: without the line ends of Windows and old Macs, and with a plain space for every other
 * kind of white space and every control character, so that nothing between here and the site reads a line another way.
 */
const linesOf = (text) => String(text).split(/\r\n?|\n/).map(l => l.replace(/[^\S \t]|[\0-\x08\x0e-\x1f\x7f-\x9f]/g, ' ').trimEnd());

/** An address as Cloudflare reads it, or null for one it does not take. */
function address(said, { own = false } = {}) {
  const path = (p) => { try { const u = new URL(`//${p.startsWith('/') ? p : `/${p}`}`, 'relative://'); return own ? u.pathname : `${u.pathname}${u.search}${u.hash}`; } catch { return null; } };
  const host = /^https:\/\/+([^/]+)\/?(.*)/.exec(said);
  if (host) { const rest = own ? null : path(host[2]); return rest && `https://${host[1]}${rest}`; }
  return said.startsWith('/') || (own && !/^[a-z][a-z0-9+.-]*:/i.test(said)) ? path(said) : null;
}
const patterned = (from) => /\*/.test(from) || from.match(NAMES) !== null;
/** Two of a kind in one address: the pattern made from it would not work. */
function twice(from) {
  const names = from.match(NAMES) || [];
  return (from.match(/\*/g) || []).length > 1 || new Set(names).size < names.length || (from.includes('*') && names.includes(':splat'));
}
const said = (line) => line.trim().slice(0, 300);
/**
 * A line with its addresses as a browser asks for them: /café is asked for as /caf%C3%A9. Cloudflare compares the two as
 * they are written (seen on the real service on 2026-12-21), so a line with the plain letters would be taken and do nothing.
 */
const asVisited = (words) => (/[^\0-\x7f]/.test(words) ? words.split(/(\s+)/).map((w, i) => (/[^\0-\x7f]/.test(w) ? address(w, { own: i === 0 }) || w : w)).join('') : words);

/** A `_redirects` file without the lines our hosting does not take: { text, out: [{ line, why }] }, `why` a key of WHY. */
export function redirectsThatFit(text) {
  const kept = [], out = [], seen = new Set();
  let plain = 0, patterns = 0;
  for (const line of linesOf(text)) {
    const rule = line.trim();
    if (!rule || rule.startsWith('#')) { if (rule.length <= LINE) kept.push(line); continue; }
    const words = rule.replace(/\s#.*$/, '').trimEnd();   // what follows a # on the line is a note
    const why = (() => {
      if (words.length > LINE) return 'long';
      const parts = words.split(/\s+/);
      if (parts.length < 2 || parts.length > 3) return 'shape';
      const from = address(parts[0], { own: true }), to = address(parts[1]), status = STATUS.exec(parts[2] ?? '302')?.[1];
      if (!from) return 'from';
      if (!to) return 'to';
      if (!status) return 'status';
      if (twice(from)) return 'names';
      if (status === '200' && !to.startsWith('/')) return 'elsewhere';
      if (to.startsWith('/') && /(\/\*|\/)$/.test(from) && /\/index(.html)?$/.test(to)) return 'loop';
      if (seen.has(from)) return 'again';
      // Below the first line with a pattern every line counts as one, because the order of the lines is kept.
      if (patterns || patterned(from) ? patterns >= PATTERN_RULES : plain >= PLAIN_RULES) return 'many';
      if (patterns || patterned(from)) patterns++; else plain++;
      seen.add(from);
      return null;
    })();
    if (why) out.push({ line: said(rule), why }); else kept.push(asVisited(words));
  }
  return { text: kept.join('\n'), out };
}

/** The same for a `_headers` file. `most` is how many addresses it may name. An address that is left out takes what stands under it along. */
export function headersThatFit(text, most = HEADER_RULES) {
  const kept = [], out = [];
  let rules = 0, at = null;   // at: { line, under: the lines kept for it, notes } of the address being read, or { skip }
  const close = () => {
    if (at && !at.skip) { if (at.useful) { kept.push(...at.lines); rules++; } else out.push({ line: said(at.lines[0]), why: 'nothing' }); }
    at = null;
  };
  for (const line of linesOf(text)) {
    const rule = line.trim();
    if (!rule || rule.startsWith('#')) { if (rule.length <= LINE) (at && !at.skip ? at.lines : kept).push(line); continue; }
    if (HEADER_NO_SPACE.test(rule)) { if (!at?.skip) out.push({ line: said(rule), why: 'space' }); continue; }   // Cloudflare refuses it; what stands below it still belongs to the address above
    if (IS_ADDRESS.test(rule)) {
      close();
      const path = address(rule);
      const why = rule.length > LINE ? 'long' : !path || /^https:\/\/[^/]*:\d+(\/|$)/.test(path) ? 'address' : twice(path) ? 'names' : rules >= most ? 'many_addresses' : null;
      if (why) { out.push({ line: said(rule), why }); at = { skip: true }; } else at = { lines: [asVisited(line)], useful: false };
      continue;
    }
    if (at?.skip) continue;
    const colon = rule.indexOf(':'), name = colon < 0 ? /^! +(.*)$/.exec(rule)?.[1].trim() : rule.slice(0, colon).trim();
    const why = rule.length > LINE ? 'long' : !name || !HEADER_NAME.test(name) || (colon >= 0 && !rule.slice(colon + 1).trim()) ? 'header' : !at ? 'no_address' : null;
    if (why) out.push({ line: said(rule), why }); else { at.lines.push(line); at.useful = true; }
  }
  close();
  return { text: kept.join('\n'), out };
}

/** The numbers of the lines Cloudflare names when it refuses one of the two files ("Line 6: Valid status codes are…"). */
export const refusedLines = (words) => [...new Set([...String(words).matchAll(/\bline (\d+)\b/gi)].map(m => Number(m[1])).filter(n => n > 0))];

/**
 * The text that was sent, without those lines: { text, out }. An address of `_headers` goes with what stands under it,
 * which would otherwise belong to the address above, and one with nothing left under it goes too: Cloudflare refuses it.
 */
export function withoutLines(sent, numbers, { headers = false } = {}) {
  const refused = new Set(numbers), out = [], kept = [];
  let skip = false;
  String(sent).split('\n').forEach((line, i) => {
    const rule = line.trim(), is = rule && !rule.startsWith('#');
    if (headers && is && IS_ADDRESS.test(rule)) skip = refused.has(i + 1);
    if (is && refused.has(i + 1)) { out.push({ line: said(rule), why: 'refused' }); return; }
    if (!skip || !is) kept.push(line);
  });
  const text = kept.join('\n');
  if (!headers || !out.length) return { text, out };
  const fit = headersThatFit(text);
  return { text: fit.text, out: [...out, ...fit.out] };
}
