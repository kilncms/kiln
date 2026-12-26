/** Which place of the site an address names. Pure; the editor and the service both read addresses this way. */

/** A link of the page at `from` as a path of the site ('blog/hello'), or null when it leads elsewhere. */
export function placeOf(href, from, hosts = []) {
  let u;
  try { u = new URL(String(href ?? '').trim(), `https://site.invalid/${from}`); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || (u.host !== 'site.invalid' && !hosts.includes(u.host))) return null;
  let p = u.pathname;
  try { p = decodeURIComponent(p); } catch { /* as written */ }
  return p.replace(/^\/+/, '').replace(/(?:^|\/)index\.html?$/i, '').replace(/\.html?$/i, '').replace(/\/+$/, '');
}
