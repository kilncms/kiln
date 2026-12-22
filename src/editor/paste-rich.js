/**
 * Text pasted into a rich part: a part that holds paragraphs, headings and lists.
 *
 * What is kept is what the words are: paragraphs, headings, quotes, lists,
 * bold, italic, underline, links, raised and lowered letters, and pictures
 * that have an address. What is dropped is how they looked where they came
 * from: fonts, sizes, colours, Word's own classes and marks, and empty
 * paragraphs. A page has its own look for each of these.
 *
 * Word writes a list as paragraphs with a mark typed in front ("·", "1.") and
 * a style that names the list; those are lists again here. Google Docs puts
 * everything in one <b> that is not bold, and a list inside a list beside the
 * item it belongs to. A table comes in as a line for each row, its cells side
 * by side: no part a person types in takes a table.
 *
 * A part that is one paragraph or one heading takes words only (`inlineHtml`
 * in one-paragraph.js, which does the words here too). Tested in node, on
 * test/tiny-dom.js, and in three browsers by scripts/ui-check.mjs ("pasting").
 */
import { inlineHtml, isBlockTag } from './one-paragraph.js';

const tagOf = (n) => String(n.tagName || '').toUpperCase();
const isEl = (n) => n.nodeType === 1;
const kids = (n) => Array.from(n.childNodes || []);
const attr = (n, name) => (n.getAttribute && n.getAttribute(name)) || '';
const attrText = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const isList = (n) => isEl(n) && /^(UL|OL)$/.test(tagOf(n));
/** Never brought in, with all that is inside. */
const LEFT_OUT = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|TITLE|META|LINK|BASE|XML|SVG|MATH|IFRAME|OBJECT|EMBED|CANVAS|VIDEO|AUDIO|INPUT|SELECT|TEXTAREA|BUTTON|MAP|AREA|HR)$/;
/** The mark Word types in front of a list's line, and the kinds that count. */
const MARK = /^[\s ]*(?:[·•▪§◦‣o–-]|(\(?(?:\d{1,3}|[a-z]|[ivxlc]{1,6})[.)]))(?:[\s ]+|$)/i;

/** Is this one of Word's list lines? { level, ordered } or null; the mark is taken off the paragraph. */
function wordItem(p) {
  if (tagOf(p) !== 'P') return null;
  const says = /mso-list\s*:\s*(?!\s*(?:none|ignore|skip))[^;]*?(?:level(\d))?(?:\s|;|$)/i.exec(attr(p, 'style'));
  if (!says && !/\bMsoListParagraph/.test(attr(p, 'class'))) return null;
  const level = Number(/mso-list\s*:[^;]*level(\d)/i.exec(attr(p, 'style'))?.[1] || 1);
  let mark = '';
  const marks = [];
  const find = (n) => { for (const c of kids(n)) if (isEl(c)) { if (/mso-list\s*:\s*ignore/i.test(attr(c, 'style'))) marks.push(c); else find(c); } };
  find(p);
  if (marks.length) { mark = marks.map(m => m.textContent).join(''); marks.forEach(m => m.remove()); }
  else {
    // Safari hands Word's text over without Word's own styles: the mark is the first words of the line
    const got = MARK.exec(p.textContent);
    if (!got) return says ? { level, ordered: false } : null;
    mark = got[0];
    let left = mark.length;
    const cut = (n) => { for (const c of kids(n)) { if (!left) return; if (c.nodeType === 3) { const t = String(c.data ?? ''), k = Math.min(left, t.length); c.data = t.slice(k); left -= k; } else cut(c); } };
    cut(p);
  }
  return { level, ordered: !!MARK.exec(`${mark} `)?.[1] };
}

/**
 * The inside of `root` (what was pasted, parsed) as a rich part takes it.
 * `heading(level)` says which heading a pasted one of that level becomes on
 * this site (2 to 6); `classes` are the site styles a person can choose, kept
 * on words that have them; `underline` is false where underline cannot be kept.
 */
export function richHtml(root, { heading = (n) => Math.max(2, n), classes = [], underline = true } = {}) {
  const special = (n, inside) => {
    const tag = tagOf(n);
    if (tag === 'IMG') {
      const src = attr(n, 'src').trim(), ours = attr(n, 'data-kiln-src');
      if (!ours && !/^(https?:|\/|data:image\/(?:png|jpe?g|gif|webp|avif);)/i.test(src)) return '';
      const more = ['data-kiln-src', 'data-kiln-source', 'data-kiln-master'].filter(a => attr(n, a)).map(a => ` ${a}="${attrText(attr(n, a))}"`).join('');
      return `<img src="${attrText(src)}"${more} alt="${attrText(attr(n, 'alt'))}" style="max-width:100%">`;
    }
    if (/^(SUB|SUP|CODE|S)$/.test(tag)) { const t = tag.toLowerCase(), html = inside(); return html && `<${t}>${html}</${t}>`; }
    if (tag === 'U' && !underline) return inside();
    const cls = classes.filter(c => ` ${attr(n, 'class')} `.includes(` ${c} `));
    if (tag === 'SPAN' && cls.length) { const html = inside(); return html && `<span class="${attrText(cls.join(' '))}">${html}</span>`; }
    return null;
  };
  /** A run of words and inline elements: what goes in one paragraph, or ''. */
  const words = (nodes, plain) => {
    const html = inlineHtml({ childNodes: nodes, tagName: 'P' }, { strict: true, special }).replace(/^(?:<br>|\s| )+|(?:<br>|\s| )+$/g, '');
    return plain ? html.replace(/<\/?(?:b|strong)>/g, '') : html;
  };
  const holdsBlock = (n) => kids(n).some(c => isEl(c) && !LEFT_OUT.test(tagOf(c)) && (isBlockTag(tagOf(c)) || holdsBlock(c)));

  let out = [];                      // { tag, html } in order
  const put = (tag, html) => { if (html) out.push({ tag, html }); };
  const put2 = (nodes, tag = 'p') => put(tag, words(nodes, /^h/.test(tag)));

  /** What one item holds: its words, then the lists inside it. */
  const item = (li) => {
    let html = '', run = [];
    const flush = () => { const w = words(run); if (w) html += (html && !/<\/[uo]l>$/.test(html) ? '<br>' : '') + w; run = []; };
    const walk = (n) => {
      for (const c of kids(n)) {
        if (isList(c)) { flush(); html += list(c); } else if (isEl(c) && !LEFT_OUT.test(tagOf(c)) && (isBlockTag(tagOf(c)) || holdsBlock(c))) { flush(); walk(c); flush(); } else run.push(c);
      }
    };
    walk(li);
    flush();
    return html;
  };
  const list = (l) => {
    const items = [];
    for (const c of kids(l)) {
      if (!isEl(c) || LEFT_OUT.test(tagOf(c))) continue;
      if (isList(c)) { const html = list(c); if (html) { if (items.length) items[items.length - 1] += html; else items.push(html); } continue; }   // Google Docs: a list beside its item
      const html = item(c);
      if (html) items.push(html);
    }
    const tag = tagOf(l).toLowerCase();
    return items.length ? `<${tag}>${items.map(i => `<li>${i}</li>`).join('')}</${tag}>` : '';
  };
  /** Word's list lines, one after the other, as the list they are. */
  const wordList = (lines) => {
    const make = (at, level) => {
      const tag = lines[at].ordered ? 'ol' : 'ul';
      let html = `<${tag}>`, i = at;
      while (i < lines.length && lines[i].level >= level) {
        let inner = lines[i].html;
        i++;
        if (i < lines.length && lines[i].level > level) { const [sub, next] = make(i, lines[i].level); inner += sub; i = next; }
        html += `<li>${inner}</li>`;
      }
      return [`${html}</${tag}>`, i];
    };
    for (let i = 0; i < lines.length;) { const [html, next] = make(i, lines[i].level); put('list', html); i = next; }
  };

  const walk = (n) => {
    let run = [], lines = [];
    const flush = () => { if (run.length) put2(run); run = []; };
    const endLines = () => { if (lines.length) wordList(lines); lines = []; };
    for (const c of kids(n)) {
      if (!isEl(c)) { if (c.nodeType === 3) run.push(c); continue; }
      const tag = tagOf(c);
      if (LEFT_OUT.test(tag)) continue;
      if (!isBlockTag(tag) && !holdsBlock(c)) { run.push(c); continue; }
      if (words(run)) endLines();
      flush();
      const it = wordItem(c);
      if (it) {
        const html = words(kids(c));
        // the other kind of mark at the same level begins another list
        if (lines.length && it.level === lines[0].level && it.ordered !== lines[0].ordered) endLines();
        if (html) lines.push({ ...it, html });
        continue;
      }
      if (tag === 'P' && !words(kids(c))) continue;
      endLines();
      if (/^H[1-6]$/.test(tag) || (tag === 'P' && /\bMsoTitle\b/.test(attr(c, 'class')))) {
        const h = `h${heading(tag === 'P' ? 1 : Number(tag[1]))}`;
        if (holdsBlock(c)) walk(c); else put2(kids(c), h);
      } else if (isList(c)) put('list', list(c));
      else if (tag === 'BLOCKQUOTE') {
        const kept = out; out = []; walk(c);
        const inner = out; out = kept;
        put('quote', inner.length > 1 || inner[0]?.tag === 'list' ? `<blockquote>${inner.map(shown).join('')}</blockquote>` : inner.length ? `<blockquote>${inner[0].html}</blockquote>` : '');
      } else if (tag === 'TR') put('p', kids(c).filter(isEl).map(cell => words([cell])).filter(Boolean).join(' '));
      else if (tag === 'PRE') {
        const lineOf = (t) => t.split(/\r?\n/).map(l => words([{ nodeType: 3, data: l }])).join('<br>');
        put('p', lineOf(c.textContent).replace(/^(?:<br>)+|(?:<br>)+$/g, ''));
      } else if (holdsBlock(c)) walk(c);
      else put2(kids(c));
    }
    if (words(run)) endLines();
    flush();
    endLines();
  };
  const shown = (b) => (/^(list|quote)$/.test(b.tag) ? b.html : `<${b.tag}>${b.html}</${b.tag}>`);
  walk(root);
  // A few words, or one paragraph: words, which go where the cursor is
  return out.length === 1 && out[0].tag === 'p' ? out[0].html : out.map(shown).join('');
}

/** The headings a page has, for `richHtml`: the level asked for if the page uses it, else the nearest above; never the page's title. */
export function headingsOf(levels) {
  const has = new Set([2, 3, ...levels]);
  return (n) => { let h = Math.max(2, n); while (h > 2 && !has.has(h)) h--; return h; };
}
