/**
 * Putting the notice on every page of the site, changing it, or taking it off
 * (the panel is notice-panel.js, the notice itself src/site-notice.js, and how
 * every page is changed at once every-page.js).
 *
 * Pure of the page, and tested in node (test/site-notice.test.js).
 */
import { noticeHtml, withNotice } from '../site-notice.js';
import { changeEveryPage } from './every-page.js';

/** `notice` as { text, href, until, color }, or null to take it off. Answers as changeEveryPage does. */
export function saveNoticeEverywhere({ notice, ...rest }) {
  const piece = notice ? noticeHtml(notice) : '';
  return changeEveryPage({ ...rest, change: (text) => withNotice(text, piece),
    message: (pages) => (notice ? `Put a notice on ${pages} (via Kiln)\n\n${notice.text}` : `Take the notice off ${pages} (via Kiln)`) });
}
