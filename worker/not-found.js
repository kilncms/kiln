/**
 * The page a visitor gets at an address that is not there, on a site we host
 * that has no 404.html of its own.
 *
 * Cloudflare answers such an address with status 404 and nothing in it, which
 * a browser shows as a blank white page. So a copy of a site that has no
 * /404.html is given this one (hosting.js deploySite): it is added to what is
 * uploaded and never written to the site's repository. Cloudflare shows the
 * 404.html nearest to the address that was asked for, so a site with one in a
 * folder keeps it for that folder.
 *
 * It holds the site's name as its public home page gives it, one sentence and
 * one link home, and nothing about what is or is not at the address: a page
 * under members/ gets the very same answer whether it exists or not. It asks
 * for no other file, names nobody but the site, and tells search engines to
 * leave it out.
 *
 * Pure, and tested in node (test/hosting-not-found.test.js).
 */
import { siteNameOf } from '../src/editor/page-from-page.js';

export const NOT_FOUND_FILE = '/404.html';
/** A home page larger than this is not read for its name. */
export const HOME_BYTES = 1024 * 1024;

// The languages whose words we are sure of. A site in any other gets the English page, marked as English.
const WORDS = {
  en: ['This page isn’t here', 'Go to the home page'],
  es: ['Esta página no está aquí', 'Ir a la página de inicio'],
  fr: ['Cette page n’est pas ici', 'Aller à la page d’accueil'],
  de: ['Diese Seite gibt es hier nicht', 'Zur Startseite'],
  it: ['Questa pagina non è qui', 'Vai alla pagina iniziale'],
  pt: ['Esta página não está aqui', 'Ir para a página inicial'],
  nl: ['Deze pagina is hier niet', 'Naar de startpagina'],
  sv: ['Den här sidan finns inte här', 'Till startsidan'],
  da: ['Denne side findes ikke her', 'Til forsiden'],
  nb: ['Denne siden finnes ikke her', 'Til forsiden'],
};
WORDS.no = WORDS.nb;

/**
 * Only the beginning of the home page is looked at, tag by tag, and only the few lines that say a name or a
 * language are kept. The whole page is never read as a document: anybody can put up a home page, every copy of
 * every site goes through here, and a page made to be slow or huge (one letter of markup repeated a hundred
 * thousand times) would use up the time and the memory the other sites' copies need. Every pattern below has an
 * upper bound for the same reason.
 */
const HEAD = 64 * 1024;
function withoutComments(html) {
  let out = '', at = 0;
  for (;;) {
    const from = html.indexOf('<!--', at);
    if (from < 0) return out + html.slice(at);
    out += html.slice(at, from);
    const to = html.indexOf('-->', from + 4);
    if (to < 0) return out;
    at = to + 3;
  }
}
const some = (text, pattern, most) => { const out = []; for (const m of text.matchAll(pattern)) { out.push(m[0]); if (out.length >= most) break; } return out; };
/** The lines of a home page that can say the site's name: its title, og:site_name, and the links to itself (a logo). */
function nameLines(head) {
  const title = /<title\b[^<>]{0,200}>([^<]{0,400})/i.exec(head);
  const meta = some(head, /<meta\b[^<>]{0,1000}>/gi, 200).find(m => /og:site_name/i.test(m));
  const home = some(head, /<a\s[^<>]{0,400}\bhref\s?=\s?["']?(?:\.?\/|\.|(?:\.?\/)?index\.html?)["'\s>][^<]{0,200}(?:<img\b[^<>]{0,600}>)?[^<]{0,100}/gi, 12);
  return [title ? `<title>${title[1]}</title>` : '', meta || '', ...home.map(a => `${a}</a>`)].join('\n');
}
/** The language a page says it is written in ("pt-BR"), or ''. */
function langOf(head) {
  const tag = /<html\b[^<>]{0,1000}>/i.exec(head)?.[0] || '';
  return (/\slang\s?=\s?["']?\s?([a-z]{2,3}(?:-[a-z0-9]{1,8}){0,4})/i.exec(tag)?.[1] || '').toLowerCase();
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The page, from the text of the site's home page (null when it was not read) and the name on the site's row. */
export function notFoundPage({ home = null, name = '' } = {}) {
  const head = withoutComments(String(home || '').slice(0, HEAD));
  let said = '';
  try { said = siteNameOf(nameLines(head)); } catch { said = ''; }   // a home page that cannot be read says no name
  if (said.includes('\uFFFD')) said = '';   // not UTF-8: the name on the site's row is whole
  const site = String(said || name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const lang = langOf(head).split('-')[0], known = Object.hasOwn(WORDS, lang) ? lang : 'en';
  const [here, link] = WORDS[known];
  return `<!doctype html>
<html lang="${known}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>${esc(site ? `${here} | ${site}` : here)}</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:32px 24px;background:#fff;color:#1c1c1c;font:18px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;text-align:center}
main{max-width:34rem;overflow-wrap:anywhere}
p{margin:0}
.site{color:#595959}
h1{margin:.35em 0 .8em;font-size:clamp(1.6rem,1.2rem + 1.8vw,2.3rem);line-height:1.2;font-weight:600}
a{color:inherit;text-underline-offset:.2em}
@media (prefers-color-scheme:dark){body{background:#161616;color:#f0f0f0}.site{color:#b0b0b0}}
</style>
</head>
<body>
<main>
${site ? `<p class="site" dir="auto">${esc(site)}</p>\n` : ''}<h1>${here}</h1>
<p><a href="/">${link}</a></p>
</main>
</body>
</html>
`;
}
