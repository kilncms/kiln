/**
 * Files a site still uses from the very address that is about to become its own.
 *
 * A site copied from a website builder may still link to files that stayed on
 * the old site, such as one too big to copy, by their full address there:
 * https://oakbakery.com/files/menu.pdf. They open for as long as that address
 * is the old site. Once the domain shows the site on Kiln, the same address is
 * asked of Kiln, which has no such file, and a visitor who opens the menu
 * reads "not found". Nobody would notice until a customer said so, so the
 * dashboard is told before the name servers are changed.
 *
 * This reads the site's pages from its repository and changes nothing. It is
 * a help and no gate: it stops by itself after a few seconds, and when GitHub
 * does not answer there is no list and the set-up goes on without one. Nothing
 * of it is stored. The route is in cloud.js (/cloud/sites/domain).
 */
import { readTree } from './hosting.js';
import { sitePagesOf, readText } from './prepare.js';

export const LIMITS = {
  pages: 40,                 // pages read for one list, the home page first
  pageBytes: 1024 * 1024,    // a larger page is not read
  atOnce: 6,
  ms: 4000,                  // and no longer than this in all
  names: 5,                  // files named; the rest are counted
};

// What is a file and not a page, by the ending of its name.
const FILE_RE = /\.(pdf|docx?|xlsx?|pptx?|ppsx?|od[tsp]|rtf|txt|csv|ics|vcf|epub|zip|rar|7z|jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|heic|mp3|m4a|wav|og[gav]|opus|aac|flac|mp4|m4v|webm|mov|avi|wmv|css|js|woff2?|ttf|otf|eot)$/i;
/** What a page is drawn with. Nobody adds one of these to a page in the editor. */
const WORKS_RE = /\.(css|js|woff2?|ttf|otf|eot)$/i;
const plain = (text) => { try { return decodeURIComponent(text); } catch { return text; } };

/** The files a page names at https://<name>/ or https://www.<name>/, as paths ("/files/menu.pdf"), once each. */
export function filesNamedAt(html, name) {
  const host = String(name).toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '').replace(/\./g, '\\.');
  if (!host) return [];
  const out = new Set();
  for (const m of String(html).matchAll(new RegExp(`(?:https?:)?//(?:www\\.)?${host}(?::\\d+)?(/[^\\s"'<>()\\\\?#]{0,1000})`, 'gi'))) {
    const path = m[1].replace(/(?:&quot;|&#39;|[.,;:!]){1,4}$/i, '');
    if (FILE_RE.test(path)) out.add(path);
  }
  return [...out];
}

/** index.html → "/", menu/index.html → "/menu/": the page as a visitor's address bar shows it. */
export const pageAddress = (file) => `/${String(file).replace(/(^|\/)index\.html$/, '$1')}`;

/** What to do about them, before the name servers are changed. */
export function oldFilesAdvice({ count, works = 0 }) {
  const own = count - works;
  return [
    own && `Before you change the name servers, please save ${own === 1 && !works ? 'it' : own === 1 ? 'the document or picture' : works ? 'each document and picture' : 'each one'} from the old website and add it to its page in the editor.`,
    works && `${own ? 'About the rest, please' : 'Before you change the name servers, please'} write to hello@kilncms.com: ${works === 1 ? 'it is part' : 'they are part'} of how the site looks or works, and cannot be added in the editor.`,
  ].filter(Boolean).join(' ');
}

/**
 * What the owner is told, or null for no files. `all` is false when not every page could be read; `works` is how many
 * of them are style sheets, scripts and fonts, which the owner cannot add in the editor and writes to us about.
 */
export function oldFilesSentence({ name, count, all = true, files, works = 0 }) {
  if (!count) return null;
  const on = (f) => (f.page === '/' ? 'the home page' : f.page) + (f.more_pages ? ` and ${f.more_pages} more page${f.more_pages === 1 ? '' : 's'}` : '');
  const one = count === 1, rest = count - files.length;
  const list = files.map(f => `${f.name} (on ${on(f)})`).join(', ') + (rest > 0 ? ` and ${rest} more` : '');
  return `This site still uses ${all ? '' : 'at least '}${count} file${one ? '' : 's'} that ${one ? 'is' : 'are'} only on your old website at ${name}: ${list}. `
    + `Once ${name} shows your new site, ${one ? 'that file' : 'those files'} can no longer be opened. `
    + oldFilesAdvice({ count, works });
}

/**
 * The list for the dashboard: { count, all, files: [{ name, address, page, more_pages }], sentence, advice }, or null when the
 * pages use no such file, or when it cannot be told. A file the site itself has at the same path is not counted: its
 * address goes on answering. Never throws.
 */
export async function filesAtOldAddress({ token, repo, name, ms = LIMITS.ms }) {
  if (!token || !repo || !name) return null;
  const found = new Map();   // path → { name, address, page, more_pages }
  let over = false, all = false, timer;
  const work = (async () => {
    const tree = await readTree({ token, repo });
    if (tree.state !== 'ok') return;
    const blobs = tree.entries.filter(e => e.type === 'blob'), have = new Set(blobs.map(e => `/${e.path}`));
    const own = new Set(sitePagesOf(blobs.map(e => e.path)));
    const pages = blobs.filter(e => own.has(e.path));
    const read = pages.filter(e => Number(e.size) <= LIMITS.pageBytes)
      .sort((a, b) => a.path.split('/').length - b.path.split('/').length || (b.path === 'index.html') - (a.path === 'index.html') || (a.path < b.path ? -1 : 1))
      .slice(0, LIMITS.pages);
    let missed = pages.length - read.length;
    for (let i = 0; i < read.length && !over; i += LIMITS.atOnce) {
      const part = read.slice(i, i + LIMITS.atOnce);
      const texts = await Promise.all(part.map(e => readText(token, repo, e.sha).catch(() => ({}))));
      if (over) return;
      texts.forEach(({ text }, n) => {
        if (typeof text !== 'string') { missed++; return; }
        for (const path of filesNamedAt(text, name)) {
          const at = plain(path), had = found.get(at);
          if (have.has(at)) continue;
          if (had) had.more_pages++;
          else found.set(at, { name: at.split('/').pop().slice(0, 120), address: `https://${name}${path}`, page: pageAddress(part[n].path), more_pages: 0 });
        }
      });
    }
    all = !missed;
  })().catch(() => { /* no list, or as much of it as was read */ });
  await Promise.race([work, new Promise(r => { timer = setTimeout(r, ms); })]);
  over = true;
  clearTimeout(timer);
  if (!found.size) return null;
  const out = { name, count: found.size, all, works: [...found.keys()].filter(at => WORKS_RE.test(at)).length, files: [...found.values()].slice(0, LIMITS.names) };
  return { count: out.count, all: out.all, files: out.files, sentence: oldFilesSentence(out), advice: oldFilesAdvice(out) };
}
