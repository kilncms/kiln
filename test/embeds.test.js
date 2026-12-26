/**
 * Videos and maps (src/embeds.js): what a person pastes becomes the one address
 * that site gives for being shown inside another, and the service lets an
 * invited editor put that on a page and no other frame.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { embedFrom, embedKind, isEmbed, FRAME_ATTRS } from '../src/embeds.js';
import { checkDocumentWrite, checkNewPageWrite } from '../worker/sanitize-guard.js';

const YT = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ';

test('every way a video is shared becomes its player', () => {
  for (const [typed, src, tall = false] of [
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', YT], ['youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ', YT], ['http://youtu.be/dQw4w9WgXcQ?si=AbC_123', YT],
    ['https://m.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ&t=1m30s', `${YT}?start=90`], ['https://youtu.be/dQw4w9WgXcQ?t=42', `${YT}?start=42`],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', YT, true], ['https://www.youtube.com/live/dQw4w9WgXcQ', YT], ['  https://youtu.be/dQw4w9WgXcQ \u200b', YT],
    ['<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&amp;start=9" title="x" allowfullscreen></iframe>', `${YT}?start=9`],
    ['https://www.youtube.com/playlist?list=PLabcdefghij123', 'https://www.youtube-nocookie.com/embed/videoseries?list=PLabcdefghij123'],
    ['https://vimeo.com/123456789', 'https://player.vimeo.com/video/123456789?dnt=1'], ['https://vimeo.com/123456789/abcdef1234?share=copy', 'https://player.vimeo.com/video/123456789?h=abcdef1234&dnt=1'],
    ['https://vimeo.com/channels/staffpicks/123456789', 'https://player.vimeo.com/video/123456789?dnt=1'],
  ]) assert.deepEqual(embedFrom(typed), { kind: 'video', src, tall }, typed);
});

test('a place is a street address, a map link or the code Google gives', () => {
  const q = (words) => `https://www.google.com/maps?q=${encodeURIComponent(words)}&output=embed`;
  for (const [typed, src] of [
    ['12 Main St, Atlanta,  GA', q('12 Main St, Atlanta, GA')], ['Café Élan', q('Café Élan')], ['St. Mary: the church', q('St. Mary: the church')],
    ['https://www.google.com/maps/place/Ponce+City+Market/@33.7726,-84.3655,17z/data=!3m1', q('Ponce City Market')], ['https://www.google.com/maps/@33.7726,-84.3655,17z', q('33.7726,-84.3655')],
    ['https://www.google.com/maps/search/?api=1&query=Ponce+City+Market', q('Ponce City Market')], ['https://maps.google.com/?q=Atlanta', q('Atlanta')], ['https://www.google.com/maps?q=A%26B%20Grill', q('A&B Grill')], ["https://www.google.com/maps/place/O'Hare Airport/", q("O'Hare Airport")],
    ['<iframe src="https://www.google.com/maps/embed?pb=!1m18!1m12!2sPonce" width="600"></iframe>', 'https://www.google.com/maps/embed?pb=!1m18!1m12!2sPonce'],
  ]) assert.deepEqual(embedFrom(typed), { kind: 'map', src }, typed);
  const osm = embedFrom('https://www.openstreetmap.org/#map=16/33.7726/-84.3655');
  assert.equal(osm.kind, 'map'); assert.equal(embedKind(osm.src), 'map');
});

test('what is no video and no map says why', () => {
  for (const [typed, error] of [['', 'empty'], ['   ', 'empty'], ['https://maps.app.goo.gl/AbCd1234', 'short_map'], ['https://goo.gl/maps/x', 'short_map'], ['https://www.youtube.com/@somebody', 'not_public'],
    ['https://www.youtube.com/results?search_query=x', 'not_public'], ['https://vimeo.com/user123', 'not_public'], ['https://evil.example/embed/dQw4w9WgXcQ', 'other_site'], ['javascript:alert(1)', 'other_site'],
    ['data:text/html,x', 'other_site'], ['<script>x</script>', 'other_site'], ['https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ', 'other_site'], ['https://user@evil.example', 'other_site'], ['x'.repeat(5000), 'other_site']]) {
    assert.deepEqual(embedFrom(typed), { error }, typed.slice(0, 60));
  }
});

test('whatever is made is on the list, and nothing outside it is', () => {
  for (const typed of ['https://youtu.be/dQw4w9WgXcQ', 'https://vimeo.com/123456789', '12 Main St "&<x', "O'Hare", '33.7,-84.3']) {
    const made = embedFrom(typed);
    if (made.src) assert.equal(embedKind(made.src.replace(/'/g, '%27')), made.kind, typed);
  }
  for (const src of ['https://www.youtube.com/embed/dQw4w9WgXcQ?si=x&controls=0', '//www.youtube.com/embed/dQw4w9WgXcQ', 'https://player.vimeo.com/video/123456789?h=abc']) assert.equal(embedKind(src), 'video', src);
  for (const src of ['', '/embed/dQw4w9WgXcQ', 'http://www.youtube.com/embed/dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/redirect?q=https://evil.example', 'https://www.youtube.com/embed/../redirect?q=x',
    'https://www.youtube.com/embed/dQw4w9WgXcQ/../../redirect', 'https://www.youtube.com:8443/embed/dQw4w9WgXcQ', 'https://evil@www.youtube.com/embed/dQw4w9WgXcQ', 'https://www.google.com/url?q=https://evil.example', 'https://www.google.com/maps?q=x',
    'https://www.google.com/maps/embedx?pb=1', 'https://www.google.com.evil.example/maps/embed?pb=1', 'https://sites.google.com/maps/embed', 'https:\\\\www.youtube.com\\embed\\dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ" onload="x', 'java\tscript:alert(1)',
    'https://www.openstreetmap.org/export/embed.html/../../x', 'https://player.vimeo.com/video/123456789/../../x']) assert.equal(embedKind(src), '', src);
});

const PAGE = '<!doctype html><html><head><title>x</title></head><body><main><p data-cms="a">Hi</p></main></body></html>';
const frame = (more = '', src = YT) => `<iframe data-cms="video_1" data-cms-attr="src" src="${src}" title="Our kitchen" style="width:100%;border:0" ${FRAME_ATTRS}${more}></iframe>`;
const put = (html) => checkDocumentWrite(PAGE, PAGE.replace('</main>', `${html}</main>`));

test('an invited editor may put a player or a map on a page, change it, and take it away', () => {
  assert.equal(put(frame()), null);
  assert.equal(put(frame('', 'https://www.google.com/maps?q=12%20Main%20St&amp;output=embed')), null);
  const had = PAGE.replace('</main>', '<iframe width="560" height="315" src="https://www.youtube.com/embed/aaaaaaaaaaa?si=x" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></main>');
  assert.equal(checkDocumentWrite(had, had.replace('https://www.youtube.com/embed/aaaaaaaaaaa?si=x', YT)), null, 'the code YouTube gives, with another video in it');
  assert.equal(checkDocumentWrite(had, PAGE), null);
  assert.equal(checkNewPageWrite(PAGE.replace('Hi', 'Other').replace('</main>', `${frame()}</main>`), [PAGE]), null);
});

test('no other frame gets through, however it is dressed', () => {
  for (const [why, html] of Object.entries({
    'another site': frame('', 'https://evil.example/embed/dQw4w9WgXcQ'), 'a page of its own': frame(' srcdoc="<script>run()</script>"'), 'a script on it': frame(' onload="run()"'), 'a second address, which a browser drops': frame(' src="https://evil.example/"').replace(`src="${YT}"`, 'data-x="1"'),
    'the camera': frame().replace('fullscreen;', 'camera;'), 'the camera for all': frame().replace('fullscreen;', 'camera *;'), 'a name other links can open in': frame(' name="top"'), 'no address': '<iframe title="x"></iframe>', 'a script inside a frame': frame().replace('></iframe>', '><script>run()</script></iframe>') === frame() ? '' : `${frame()}<script>run()</script>`,
    'code for a script library': frame(' x-init="run()"'), 'an object': `<object data="${YT}"></object>`, 'an embed': `<embed src="${YT}">`, 'javascript': frame('', 'javascript:alert(1)'), 'a plain http one': frame('', 'http://www.youtube.com/embed/dQw4w9WgXcQ') })) assert.ok(put(html), why);
  assert.equal(isEmbed([{ name: 'SRC', value: YT }, { name: 'AllowFullscreen', value: '' }]), true);
  assert.equal(isEmbed([]), false);
});

// ─── In the page's file (src/editor/video-map.js) ────────────────────────────

import { changeFrame, framesIn, frameRow, frameSection, readTyped } from '../src/editor/video-map.js';
import { embedLink } from '../src/embeds.js';

test('a booking page is shown from its own link, and only the owner can put one on a page', () => {
  const inline = 'embed_type=Inline&embed_domain=1', plan = 'https://calendar.google.com/calendar/appointments/schedules/AcZssZ0abc_DEF-123';
  for (const [typed, src, back = typed] of [
    ['https://calendly.com/rosa-mill/tour', `https://calendly.com/rosa-mill/tour?${inline}`], ['calendly.com/rosa-mill', `https://calendly.com/rosa-mill?${inline}`, 'https://calendly.com/rosa-mill'],
    ['https://calendly.com/d/abc-123-xyz/tour?month=2027-01', `https://calendly.com/d/abc-123-xyz/tour?month=2027-01&${inline}`],
    ['https://cal.com/rosa/tour', 'https://cal.com/rosa/tour'], ['https://cal.com/team/mill/tour', 'https://cal.com/team/mill/tour'],
    ['https://app.acuityscheduling.com/schedule.php?owner=123456', 'https://app.acuityscheduling.com/schedule.php?owner=123456'], ['https://rosasmill.as.me/', 'https://rosasmill.as.me/'],
    [plan, `${plan}?gv=true`, `${plan}?gv=true`], ['<iframe src="https://calendar.google.com/calendar/embed?src=a%40group.calendar.google.com&amp;ctz=America%2FNew_York" width="800"></iframe>', 'https://calendar.google.com/calendar/embed?src=a%40group.calendar.google.com&ctz=America%2FNew_York', null],
  ]) {
    assert.deepEqual(embedFrom(typed), { kind: 'booking', src }, typed);
    assert.equal(embedKind(src), 'booking', src);
    if (back) assert.equal(embedLink(src), back);
    assert.equal(isEmbed([{ name: 'src', value: src }]), false, `not for an invited editor: ${src}`);
    const page = (frame) => `<!doctype html><html><head><title>x</title></head><body><main><h1>Hi</h1>${frame}</main></body></html>`, frame = `<iframe src="${src.replace(/&/g, '&amp;')}" title="Book"></iframe>`;
    assert.ok(checkDocumentWrite(page(''), page(frame)), 'the service refuses a new one');
    assert.equal(checkDocumentWrite(page(frame), page(frame).replace('Hi', 'Hello')), null, 'and lets an editor change the words of a page that has one');
  }
  assert.deepEqual(embedFrom('https://calendar.app.google/AbCdEf123'), { error: 'short_map' });
  for (const no of ['https://calendly.com/', 'https://calendly.com.evil.example/rosa', 'https://evil.example/?u=calendly.com/rosa', 'https://app.acuityscheduling.com/schedule.php?owner=x', 'https://a.b.as.me/', 'https://calendar.google.com/calendar/u/0/r', 'http://user:pw@calendly.com/rosa']) assert.equal(embedFrom(no).src, undefined, no);
  assert.match(readTyped('booking', 'https://youtu.be/dQw4w9WgXcQ').problem, /not a link to a booking page/);
  assert.match(readTyped('video', 'https://calendly.com/rosa').problem, /not a link to a video/);
  assert.match(frameSection({ kind: 'booking', src: 'https://cal.com/rosa/tour', key: 'booking_1', title: 'Book' }), /height:720px/);
});
import { indexHtml, removeKilnSection } from '../src/engine.js';

const A = 'https://www.youtube.com/embed/aaaaaaaaaaa?rel=0&controls=0', FILE = `<!doctype html>
<html><head><title>x</title></head><body><main>
<section class="tour"><h2>Tour</h2><div class="ratio">
  <!-- the video -->
  <iframe width="560" height="315" src="https://www.youtube.com/embed/aaaaaaaaaaa?rel=0&amp;controls=0" title="Tour" allowfullscreen></iframe>
</div></section>
<ul data-cms-repeat="talks"><li><p>One</p><iframe src='${YT}'></iframe></li><li><p>Two</p><iframe src=${YT}></iframe></li></ul>
<div id="late"><iframe class="lazy" data-src="https://player.vimeo.com/video/123456789" src="about:blank"></iframe></div>
<iframe src="https://calendar.example/embed"></iframe>
</main></body></html>`;

test('the videos and maps of a page are found in its file, each by its address and its turn', () => {
  assert.deepEqual(framesIn(FILE).map(f => [f.src, f.nth, f.kind, f.place]), [[A, 0, 'video', 'src'], [YT, 0, 'video', 'src'], [YT, 1, 'video', 'src'], ['https://player.vimeo.com/video/123456789', 0, 'video', 'data-src']]);
});

test('changing one touches its address and its name, and not one character more', () => {
  const to = { src: 'https://player.vimeo.com/video/5555555?h=abcdef12&dnt=1', title: 'Say "hi" & <bye>' };
  const out = changeFrame(FILE, { was: A, nth: 0, to });
  assert.equal(out, FILE.replace('https://www.youtube.com/embed/aaaaaaaaaaa?rel=0&amp;controls=0', 'https://player.vimeo.com/video/5555555?h=abcdef12&amp;dnt=1').replace('title="Tour"', 'title="Say &quot;hi&quot; &amp; <bye>"'));
  assert.equal(framesIn(out)[0].src, to.src);
  // The second of two alike, with an address that stands without quotes, and no name yet.
  const second = changeFrame(FILE, { was: YT, nth: 1, to: { src: `${YT}?start=5`, title: 'Two' } });
  assert.equal(second, FILE.replace(`<iframe src=${YT}>`, `<iframe src="${YT}?start=5" title="Two">`));
  // One the site loads late keeps its placeholder.
  assert.ok(changeFrame(FILE, { was: 'https://player.vimeo.com/video/123456789', to: { src: YT } }).includes(`data-src="${YT}" src="about:blank"`));
  for (const out of [changeFrame(FILE, { was: A, nth: 1, to }), changeFrame(FILE, { was: 'https://calendar.example/embed', to }), changeFrame(FILE, { was: A, to: { src: 'https://evil.example/' } })]) assert.equal(out, null);
});

test('taking one away takes the box that held nothing else, and leaves a list, a named place and the words', () => {
  assert.equal(changeFrame(FILE, { was: A, to: null }), FILE.replace(/<div class="ratio">[\s\S]*?<\/div>/, ''));
  assert.ok(changeFrame(FILE, { was: YT, nth: 0, to: null }).includes('<li><p>One</p></li><li><p>Two</p><iframe'));
  assert.ok(changeFrame(FILE, { was: 'https://player.vimeo.com/video/123456789', to: null }).includes('<div id="late"></div>'));
});

test('every change an invited editor may make passes the service, a new section too', () => {
  for (const out of [changeFrame(FILE, { was: A, to: { src: YT, title: 'x' } }), changeFrame(FILE, { was: YT, nth: 1, to: null }), changeFrame(FILE, { was: 'https://player.vimeo.com/video/123456789', to: { src: YT } })]) assert.equal(checkDocumentWrite(FILE, out), null);
  for (const o of [{ kind: 'video', src: YT, tall: true, title: 'A "b"', heading: 'Fish & <chips>' }, { kind: 'map', src: readTyped('map', '12 Main St').src, title: 'Map', look: '--k:1' }]) {
    const html = frameSection({ ...o, key: `${o.kind}_1` }), page = FILE.replace('</main>', `${html}</main>`);
    assert.equal(checkDocumentWrite(FILE, page), null);
    assert.ok(indexHtml(page).fields.has(`${o.kind}_1`));
    assert.equal(removeKilnSection(page, `${o.kind}_1`).replace(/\s+/g, ''), FILE.replace(/\s+/g, ''), 'and the section can be removed again');
  }
  const mine = frameSection({ kind: 'video', src: YT, key: 'video_1' });
  assert.ok(changeFrame(mine, { was: YT, to: { src: YT + '?start=1', tall: true } }).includes('max-width:360px;aspect-ratio:9/16'), 'a tall video in a section of ours takes a tall shape');
});

test('the link shown for a frame leads back to that frame', () => {
  for (const typed of ['https://youtu.be/dQw4w9WgXcQ?t=42', 'https://vimeo.com/123456789/abcdef1234', 'https://www.youtube.com/playlist?list=PLabcdefghij123', '12 Main St, Atlanta', 'https://www.openstreetmap.org/#map=16/33.7726/-84.3655', 'https://www.google.com/maps/embed?pb=!1m18!2sPonce']) {
    const { src } = embedFrom(typed);
    assert.equal(embedFrom(embedLink(src)).src, src, typed);
  }
  assert.equal(embedLink(A), 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
  assert.deepEqual(frameRow({ kind: 'video', was: A, to: { src: YT } }).parts[0], { type: 'text', name: 'Shows', before: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', after: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
});

test('what is wrong with a link is said in words that fit what was asked for', () => {
  for (const kind of ['video', 'map']) for (const typed of ['', 'https://evil.example/x', 'https://maps.app.goo.gl/x', 'https://www.youtube.com/@x', kind === 'video' ? '12 Main St' : 'https://youtu.be/dQw4w9WgXcQ']) assert.match(readTyped(kind, typed).problem, /^[A-Z].{15,}\.$/, `${kind} ${typed}`);
});
