/**
 * Looking for a tag in a page somebody else wrote, in a time that grows with the page and no faster.
 *
 * A pattern such as /<script\b[^>]*\bsrc=…/ starts again at every "<script" and each time reads on to the next ">". In
 * a page of nothing but "<script" and never a ">", that is the whole rest of the page, over and over: 512 KB took 36
 * seconds. The service reads such pages by itself, in a job that looks after everybody's sites and is ended when it
 * takes too long, so one page like that kept the others waiting.
 */

/** The address of the script on this page that is Kiln's (…kiln.js, …kiln.js?v=2), as it stands there, or null. */
export function kilnScript(html) {
  // One match runs to the next ">", and the next one starts where it ended: the page is read once.
  for (const [tag] of String(html).matchAll(/<script\b[^>]*/gi)) {
    for (const [, src] of tag.matchAll(/\bsrc=["']([^"']*)["']/gi)) if (/\bkiln\.js(?:\?|$)/i.test(src)) return src;
  }
  return null;
}

// Tags begun, times characters, added up over the stretches that hold no ">": what such a pattern costs at worst. A page
// made to be read by people is far below a million; this much is read in a second or two.
const TANGLED = 1e9;
const BEGUN = /<[!/]?[a-z][\w-]*(?=[\s/"']|$)/gi;   // not the "<" of a script: i<n;

// A <b> or <font …> left open is opened again in every paragraph after it, as browsers do it too. A thousand of them, each
// a little different, before a thousand paragraphs are a million elements made of 30 KB: more than the service has room for.
// Of those that are the same to the letter only three are opened again.
const STYLED = /<script\b[\s\S]*?(?:<\/script|$)|<(\/?)(b|big|code|em|font|i|s|small|strike|strong|tt|u)(?:\s[^<>]*)?>|<[a-z]/gi;
const MADE = 400e3;

/** Is this a page no reader here gets through: thousands of tags opened and none of them closed? */
export function tangled(text) {
  const s = String(text);
  let open = 0, made = 0;
  const same = new Map(), left = new Map();   // how many of one wording are open; the open ones of one kind, the last at the end
  for (const m of s.matchAll(STYLED)) {
    if (m[1] === '') {
      const word = m[0].toLowerCase(), kind = m[2].toLowerCase(), n = same.get(word) || 0;
      same.set(word, n + 1);
      if (left.has(kind)) left.get(kind).push(word); else left.set(kind, [word]);
      if (n < 3) open++;
    } else if (m[1] === '/') {
      const word = left.get(m[2].toLowerCase())?.pop();
      if (word === undefined) continue;
      const n = same.get(word);
      same.set(word, n - 1);
      if (n <= 3) open--;
    } else if ((made += open) > MADE) return true;
  }
  let cost = 0, to = -1, long = 0;
  for (const m of s.matchAll(BEGUN)) {
    if (m.index > to) { to = s.indexOf('>', m.index); if (to < 0) to = s.length; long = to - m.index; }
    if ((cost += long) > TANGLED) return true;
  }
  return false;
}
