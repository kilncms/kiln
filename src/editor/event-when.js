/**
 * How an event's day and time are written on the page.
 *
 * A visitor reads them, so they are in the page's language and not in that of
 * the owner's browser: a German page got "Sat, Apr 10, 2027" from an owner
 * whose browser speaks English. Where both are the same language the browser's
 * own form of it is used ("10 Apr" in London, "Apr 10" in Boston), because
 * most pages say only "en".
 *
 * An event the site wrote itself keeps its way of writing: "5 September"
 * becomes "10 April", with no weekday, year or hour the site never showed.
 *
 * Pure, and tested in node (test/event-when.test.js).
 */
const base = (lang) => String(lang || '').toLowerCase().split('-')[0];

/** The language to write in: the page's, or undefined for the browser's own. */
export function writtenIn(pageLang, browserLang) {
  if (!base(pageLang) || base(pageLang) === base(browserLang)) return undefined;
  try { return Intl.getCanonicalLocales(pageLang)[0]; } catch { return undefined; }
}

const has = (text, word) => !!word && text.includes(word.toLowerCase().replace(/\.$/, ''));

/**
 * The day in words. `was` is what the site's own line said and `wasAt` the day
 * it said it of; without them, or when no month's name is found in it, Kiln's
 * own form is used.
 */
export function daySaid(at, { locale, was = '', wasAt = '' } = {}) {
  const own = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
  const text = String(was).toLowerCase(), day = wasAt ? new Date(wasAt) : null;
  if (!text.trim() || !day || Number.isNaN(+day)) return new Date(at).toLocaleDateString(locale, own);
  const named = (part, form) => day.toLocaleDateString(locale, { [part]: form });
  const month = ['long', 'short'].find((form) => has(text, named('month', form)));
  if (!month) return new Date(at).toLocaleDateString(locale, own);
  const weekday = ['long', 'short'].find((form) => has(text, named('weekday', form)));
  const dayFirst = new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${named('month', 'short').toLowerCase().replace(/[^\p{L}]/gu, '')}`, 'u').test(text);
  const english = base(new Intl.DateTimeFormat(locale).resolvedOptions().locale) === 'en';
  return new Date(at).toLocaleDateString(english ? (dayFirst ? 'en-GB' : 'en-US') : locale,
    { month, day: 'numeric', ...(weekday && { weekday }), ...(/\d{4}/.test(text) && { year: 'numeric' }) });
}

/** Whether a line shows an hour: "7:30 PM", "19.30", "7pm", "19h30". */
export const showsHour = (text) => /\d{1,2}[:.h]\d{2}(?!\.?\d)|\d\s*[ap]\.?m\b/i.test(String(text));
