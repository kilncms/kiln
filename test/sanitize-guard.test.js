import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDocumentWrite, checkNewPageWrite, templatePathsFor, checkFragment, checkFragmentWrite, isHtmlPath } from '../worker/sanitize-guard.js';

const PAGE = '<!doctype html><html><head><title>t</title></head><body>' +
  '<h1 data-cms="h">Hi</h1><script src="/assets/kiln.js" defer></script></body></html>';

test('editing text on an existing page keeps the owner boot script → allowed', () => {
  assert.equal(checkDocumentWrite(PAGE, PAGE.replace('Hi', 'Hello world')), null);
});

test('an editor injecting an inline script into an existing page → blocked', () => {
  const bad = checkDocumentWrite(PAGE, PAGE.replace('Hi', 'Hi<script>steal()</script>'));
  assert.ok(bad && bad.startsWith('script-inline:'));
});

test('an editor injecting an on* handler → blocked', () => {
  const bad = checkDocumentWrite(PAGE, PAGE.replace('Hi', '<img src=x onerror=alert(1)>'));
  assert.ok(bad && bad.startsWith('on:'));
});

test('a javascript: URL (even tab-obfuscated) → blocked', () => {
  assert.ok(checkDocumentWrite(PAGE, PAGE.replace('Hi', '<a href="javascript:e()">x</a>')));
  assert.ok(checkDocumentWrite(PAGE, PAGE.replace('Hi', '<a href="java\tscript:e()">x</a>')));
});

test('an editor injecting an iframe/object/form → blocked', () => {
  assert.ok(checkDocumentWrite(PAGE, PAGE.replace('Hi', '<iframe src="//evil"></iframe>')));
  assert.ok(checkDocumentWrite(PAGE, PAGE.replace('Hi', '<form action="//evil"></form>')));
});

test('a brand-new page may reference a relative script but not an absolute one', () => {
  const newRel = '<!doctype html><body><h1>New</h1><script src="/assets/kiln.js"></script></body>';
  assert.equal(checkDocumentWrite(null, newRel), null);
  const newAbs = newRel.replace('/assets/kiln.js', 'https://evil.com/x.js');
  assert.ok(checkDocumentWrite(null, newAbs));
  const newProto = newRel.replace('/assets/kiln.js', '//evil.com/x.js');
  assert.ok(checkDocumentWrite(null, newProto));
});

test('a brand-new page with an inline script → blocked', () => {
  assert.ok(checkDocumentWrite(null, '<body><script>evil()</script></body>'));
});

test('fragment guard rejects any executable markup, allows clean rich text', () => {
  assert.ok(checkFragment('hi <script>x</script>'));
  assert.ok(checkFragment('<a href="javascript:x()">y</a>'));
  assert.equal(checkFragment('<b>bold</b> <a href="/x">link</a>'), null);
  assert.equal(checkFragment('<img src="/a.jpg" style="width:200px">'), null);
});

test('isHtmlPath', () => {
  assert.equal(isHtmlPath('blog/index.html'), true);
  assert.equal(isHtmlPath('about.htm'), true);
  assert.equal(isHtmlPath('assets/app.js'), false);
  assert.equal(isHtmlPath('assets/photo.png'), false);
});

// The control-character class is written with escapes (\x00-\x20) so the file
// is text to git and its diffs can be read. Same class as before: every
// character from NUL to space, placed anywhere inside the scheme, is ignored
// the way a browser ignores it, so the URL is still seen as javascript:.
test('a javascript: URL hidden behind any control character or space (0x01 to 0x20) → blocked', () => {
  for (let c = 1; c <= 0x20; c++) {
    const ch = String.fromCharCode(c);
    for (const url of [`java${ch}script:alert(1)`, `${ch}javascript:alert(1)`, `j${ch}a${ch}vascript:alert(1)`]) {
      const html = `<p><a href="${url.replace(/"/g, '&quot;')}">x</a></p>`;
      assert.ok(checkFragment(html), `0x${c.toString(16)} in ${JSON.stringify(url)}`);
    }
  }
  // 0x21 and up are real characters: "java!script:" is not a javascript: URL.
  assert.equal(checkFragment('<p><a href="java!script:alert(1)">x</a></p>'), null);
  // A NUL never reaches the class: the HTML parser turns it into U+FFFD, as a
  // browser does, and the result is not a javascript: URL in either.
  assert.equal(checkFragment('<p><a href="java\u0000script:alert(1)">x</a></p>'), checkFragment('<p><a href="java\uFFFDscript:alert(1)">x</a></p>'));
});

test('worker/sanitize-guard.js holds no raw control characters, so git treats it as text', async () => {
  const { readFileSync } = await import('node:fs');
  const bytes = readFileSync(new URL('../worker/sanitize-guard.js', import.meta.url));
  const raw = [...bytes].filter(b => (b < 0x20 && b !== 0x0a && b !== 0x09) || b === 0x7f);
  assert.deepEqual(raw, []);
});

test('guard: an editor cannot add an SVG animation element; an owner’s existing one survives an edit elsewhere', () => {
  const before = '<!doctype html><html><body><h1>Hi</h1><svg><circle r="4"><animate attributeName="r" values="4;6;4" dur="2s"/></circle></svg></body></html>';
  // The owner's animation is in both versions: editing the headline is fine.
  assert.equal(checkDocumentWrite(before, before.replace('Hi', 'Hello')), null);
  // A new animation element is refused, whatever it animates.
  const added = before.replace('<h1>Hi</h1>', '<h1>Hi</h1><svg><a><set attributeName="href" to="#top"/><text>x</text></a></svg>');
  assert.match(checkDocumentWrite(before, added), /^animate:set:/);
  assert.match(checkFragment('<svg><animateTransform attributeName="transform"/></svg>') || '', /^animate:animatetransform:/);
});

test('guard: markup hidden inside a plain-text element (noscript, textarea, xmp, noembed) is checked as markup', () => {
  const before = '<!doctype html><html><body><h1 data-cms="t">Hi</h1><noscript><img src="/pixel.gif" alt=""></noscript></body></html>';
  // The owner's own noscript is in both versions: an edit elsewhere is fine.
  assert.equal(checkDocumentWrite(before, before.replace('Hi', 'Hello')), null);
  for (const tag of ['noscript', 'textarea', 'xmp', 'noembed']) {
    const hidden = before.replace('<h1 data-cms="t">Hi</h1>', `<h1 data-cms="t">Hi</h1><${tag} data-cms="x"><img src="x" onload="void 0"></${tag}>`);
    assert.match(checkDocumentWrite(before, hidden) || '', /^on:onload=/, tag);
  }
  assert.match(checkFragment('<noscript><a href="javascript:void 0">x</a></noscript>') || '', /^url:javascript:/);
});

// ─── A new page made from one of the site's own templates ────────────────────

const MENU_SCRIPT = "document.querySelector('.menu-button').onclick=()=>document.body.classList.toggle('open')";
const TPL = `<!doctype html><html><head><title>{{title}}</title></head><body><h1 data-cms="page_title">{{title}}</h1><script>${MENU_SCRIPT}</script></body></html>`;
const made = (...scripts) => `<!doctype html><html><head><title>About</title></head><body><h1 data-cms="page_title">About</h1>${scripts.map(s => `<script>${s}</script>`).join('')}</body></html>`;

test('a new page that carries the script its template carries → allowed', () => {
  assert.ok(checkDocumentWrite(null, made(MENU_SCRIPT)), 'refused when no template is given');
  assert.equal(checkNewPageWrite(made(MENU_SCRIPT), [TPL]), null);
  // Space around the script's text is not part of it, as on an existing page.
  assert.equal(checkNewPageWrite(made(`\n  ${MENU_SCRIPT}\n`), [TPL]), null);
  // What any new page may carry is still allowed beside it.
  assert.equal(checkNewPageWrite(made(MENU_SCRIPT).replace('</body>', '<style>h1{color:red}</style><script src="/assets/kiln.js"></script></body>'), [TPL]), null);
});

test('a new page with a script its template does not have → blocked', () => {
  assert.equal(checkNewPageWrite(made(MENU_SCRIPT, 'steal()'), [TPL]), 'script-inline:steal()');
  assert.ok(checkNewPageWrite(made('steal()'), [TPL]));
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT).replace('<h1', '<h1 onclick="steal()"'), [TPL]));
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT).replace('</body>', '<script src="https://evil.example/x.js"></script></body>'), [TPL]));
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT).replace('</body>', '<iframe src="//evil"></iframe></body>'), [TPL]));
});

test('the template\'s script is counted: once in the template is once in the page → twice is blocked', () => {
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT, MENU_SCRIPT), [TPL]));
  // A template that has it twice lets a page have it twice, and not three times.
  const twice = TPL.replace('</body>', `<script>${MENU_SCRIPT}</script></body>`);
  assert.equal(checkNewPageWrite(made(MENU_SCRIPT, MENU_SCRIPT), [twice]), null);
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT, MENU_SCRIPT, MENU_SCRIPT), [twice]));
});

test('two templates are never added together → a page is held to one of them', () => {
  const other = TPL.replace(MENU_SCRIPT, 'post()');
  assert.equal(checkNewPageWrite(made(MENU_SCRIPT), [other, TPL]), null);
  assert.equal(checkNewPageWrite(made('post()'), [other, TPL]), null);
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT, 'post()'), [other, TPL]), 'one script from each');
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT, MENU_SCRIPT), [TPL, TPL]), 'once from each of two');
});

test('a template\'s script with one character changed → blocked', () => {
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT.replace("'open'", "'opem'")), [TPL]));
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT + ';'), [TPL]));
  assert.ok(checkNewPageWrite(made(MENU_SCRIPT.toUpperCase()), [TPL]));
});

test('no template, an empty one, or one with nothing in it → a new page is held to what any new file may carry', () => {
  for (const templates of [[], [''], [null], ['<html><body><h1>{{title}}</h1></body></html>'], undefined]) {
    assert.ok(checkNewPageWrite(made(MENU_SCRIPT), templates));
    assert.equal(checkNewPageWrite(made(), templates), null);
  }
});

test('markup hidden in a template\'s raw text is not a way in: it is counted as what it is, for the page too', () => {
  const hidden = '<html><body><noscript><img src=x onerror="a()"></noscript></body></html>';
  assert.equal(checkNewPageWrite(hidden, [hidden]), null);
  assert.ok(checkNewPageWrite(hidden.replace('a()', 'b()'), [hidden]));
});

test('templatePathsFor: the templates folder at the top of the repository and in each folder above the file, and nowhere else', () => {
  assert.deepEqual(templatePathsFor('about.html'), ['_templates/page.html', '_templates/post.html']);
  assert.deepEqual(templatePathsFor('site/blog/x.html'), [
    '_templates/page.html', '_templates/post.html',
    'site/_templates/page.html', 'site/_templates/post.html',
    'site/blog/_templates/page.html', 'site/blog/_templates/post.html',
  ]);
  assert.deepEqual(templatePathsFor('/about.html'), ['_templates/page.html', '_templates/post.html']);
});

// ─── Where parse5 and a visitor's browser read a page differently ────────────

const page = (body, head = '') => `<!doctype html><html><head><meta charset="utf-8"><title>t</title>${head}</head><body><h1 data-cms="h">Hi</h1>${body}</body></html>`;
const RUN = '<img src="x" onerror="run()">';
const allowed = (before, after, why) => assert.equal(checkDocumentWrite(before, after), null, why);
const refused = (before, after, why) => assert.ok(checkDocumentWrite(before, after), `${why}: let through`);

test('what stands inside a <select> counts: browsers keep it, parse5 leaves it out', () => {
  for (const inside of [RUN, '<button onclick="run()">x</button>', '<div><script>run()</script></div>', `<option>${RUN}</option>`, `<svg><style><!--</style>${RUN}</svg>`]) {
    refused(page(''), page(`<select>${inside}</select>`), inside);
    refused(null, page(`<select>${inside}</select>`), inside);
    assert.ok(checkFragment(`<select>${inside}</select>`), inside);
  }
  // Markup of the owner's that does not run where it is, moved to where only a browser sees it.
  const old = page(`<!-- </style>${RUN} -->`);
  refused(old, page(`<select><style><!-- </style>${RUN} --></select>`), 'an old comment inside a select');
  // An ordinary select stays, and so does one with odd markup in it.
  const own = page(`<select name="size"><div><option onclick="own()">S</option></div><option>M</option></select><p>words</p>`);
  allowed(own, own.replace('words', 'other words'));
});

test('markup that does not run where the owner has it is not a way to run it', () => {
  refused('<p>a</p><!-- <body onload="run()"> -->', '<p>a</p><body onload="run()">', 'a body tag on a page that has none');
  for (const [name, quiet, loud] of [
    ['a comment', `<!-- ${RUN} -->`, RUN],
    ['a template', `<template>${RUN}</template>`, RUN],
    ['a template made a shadow root', `<template>${RUN}</template>`, `<template shadowrootmode="open">${RUN}</template>`],
    ['a body tag', '<!-- <body onload="run()"> -->', '<body onload="run()">'],
    ['a noscript', `<noscript>${RUN}</noscript>`, RUN],
    ['a textarea', `<textarea>${RUN}</textarea>`, RUN],
    ['a script that is a template', `<script type="text/template">${RUN}</script>`, RUN],
    ['a quoted value', `<p title='${RUN}'>x</p>`, `<p title=''>${RUN}</p>`],
    ['a data script', '<script type="application/json">run()</script>', '<script>run()</script>'],
    ['a data script made a module', '<script type="application/json">run()</script>', '<script type="module">run()</script>'],
    ['a frame\'s own text', `<iframe src="https://maps.example/x">${RUN}</iframe>`, `<iframe src="https://maps.example/x"></iframe>${RUN}`],
  ]) {
    allowed(page(quiet), page(quiet).replace('Hi', 'Hello'), name);
    refused(page(quiet), page(loud), name);
  }
});

test('an address is judged as a browser resolves it', () => {
  for (const src of ['/\\evil.example/x.js', '/\t/evil.example/x.js', '/\n/evil.example/x.js', '\\\\evil.example/x.js', './/\\evil', 'https:evil.example/x.js']) {
    refused(null, page(`<script src="${src}"></script>`), JSON.stringify(src));
  }
  for (const src of ['/assets/kiln.js', './kiln.js?v=3', '../assets/kiln-config.js']) allowed(null, page(`<script src="${src}" defer></script>`), src);
  // A relative address means the site only when no <base> says otherwise.
  const template = page('', '<base href="https://cdn.example/">');
  assert.ok(checkNewPageWrite(page('<script src="/npm/evil/x.js"></script>', '<base href="https://cdn.example/">'), [template]));
});

test('a brand-new page names a script file as its script, and nothing an editor may write', () => {
  for (const src of ['/uploads/menu.pdf', '/site.css', '/fonts/x.ttf', '/about.html', '/uploads/x.pdf?y=.js', '/uploads/x.pdf#.js']) refused(null, page(`<script src="${src}"></script>`), src);
  refused(null, page('<script src="/js/require.js" data-main="https://evil.example/x"></script>'), 'an attribute a script reads');
});

test('every attribute of a script counts, and an SVG script loads its href', () => {
  const own = page('<script src="https://w.example/w.js" data-for="a" async></script><script>own()</script>');
  allowed(own, own.replace('Hi', 'Hello'));
  refused(own, own.replace('data-for="a"', 'data-for="b"'), 'another data attribute');
  refused(own, own.replace('<script>own()</script>', '<svg><script href="https://evil.example/x.js">own()</script></svg>'), 'svg href');
  refused(own, own.replace('<script>own()</script>', '<svg><script xlink:href="https://evil.example/x.js">own()</script></svg>'), 'svg xlink:href');
  const svg = (attrs) => page(`<svg><script ${attrs}></script></svg>`);
  refused(svg('xlink:href="/own.js"'), svg('xlink:href="/own.js" href="https://evil.example/x.js"'), 'the address a browser prefers put beside the old one');
  // A browser runs an SVG script's own text without what stands in elements inside it.
  refused(page('<script>evXil()</script>'), page('<svg><script>ev<g>X</g>il()</script></svg>'), 'a script with pieces left out');
  refused(page('<svg><script>evXil()</script></svg>'), page('<svg><script>ev<g>X</g>il()</script></svg>'), 'the same in an SVG one');
});

test('every address of a frame, a form, a base and a refresh counts, not the first one', () => {
  const own = page('<form action="/subscribe"><input name="e"><button>Go</button></form><iframe src="https://maps.example/x" width="300"></iframe>', '<base href="/"><meta http-equiv="refresh" content="9;url=/x">');
  allowed(own, own.replace('Hi', 'Hello'));
  allowed(own, own.replace('width="300"', 'width="600" title="Map"'), 'how a frame looks');
  for (const [a, b] of [
    ['<form action="/subscribe">', '<form data="/subscribe" action="https://evil.example/">'],
    ['<button>', '<button formaction="https://evil.example/">'],
    ['<button>', '<input type="image" src="/go.png" formaction="//evil.example/"><button>'],
    ['<input name="e">', '<input name="e"><input type="hidden" name="_cc" value="evil@evil.example">'],
    ['<iframe src="https://maps.example/x"', '<iframe data="https://maps.example/x" src="https://evil.example/"'],
    ['<iframe src="https://maps.example/x"', '<iframe src="https://maps.example/x" srcdoc="<script>run()</script>"'],
    ['<iframe src="https://maps.example/x"', '<iframe src="https://maps.example/x" allow="camera"'],
    ['<base href="/">', '<base src="/" href="https://evil.example/">'],
    ['9;url=/x', '0;url=https://evil.example/'],
  ]) refused(own, own.replace(a, b), b);
});

test('an event attribute by any name, and the attributes that script libraries run', () => {
  for (const a of ['onfuturething="run()"', 'oncommand="run()"', 'ONTOGGLE=run()', 'on-tap="run()"', 'x-init="run()"', '@click="run()"', ':href="run()"', 'v-on:click="run()"', 'ng-init="run()"', 'data-ng-init="run()"', 'hx-on:click="run()"', 'data-hx-get="https://evil.example/"', '_="on click call run()"']) {
    refused(page(''), page(`<p ${a}>x</p>`), a);
  }
  // A card of the owner's that has one may be there twice.
  const own = page('<div data-cms-repeat="c"><p x-show="open">a</p></div>');
  allowed(own, own.replace('</div>', '<p x-show="open">b</p></div>'));
  // Names that only look alike.
  allowed(page(''), page('<p title="onclick" data-on="1" lang="en">one</p>'));
});

test('other ways to load or change what a page runs', () => {
  for (const body of ['<object data="/x.pdf"></object>', '<embed src="/x.pdf">', '<applet code="x"></applet>', '<link rel="stylesheet" href="https://evil.example/x.css">', '<link rel="modulepreload" href="//evil.example/x.js">',
    '<style>@import url(//evil.example/x.css)</style>', '<svg><use href="data:image/svg+xml,<svg id=x></svg>#x"/></svg>', '<svg><use href="data:text/xml,<svg></svg>#x"/></svg>', '<svg><a href="/"><animate attributeName="href" to="/x"/></a></svg>',
    '<a href="&#106;avascript&colon;run()" target="_blank">x</a>', '<a href="&#1;java&Tab;script:run()">x</a>', '<math><a xlink:href="javascript:run()">x</a></math>', '<a href="data:text/html,x">x</a>',
    '<script type="importmap">{}</script>', '<script type="speculationrules">{}</script>', '<img name="currentScript" src="https://evil.example/kiln.js">', '<meta http-equiv=" Refresh " content="0;url=//evil.example">', '<meta charset="iso-2022-jp">',
    '<meta http-equiv="content-type" content="text/html; charset=utf-7">', '<p>\u001b$B</p>', '<p>\u0000</p>', `<plaintext>${RUN}`, `<frameset>${RUN}</frameset>`]) refused(page(''), page(body), body);
  // What a page may always have.
  allowed(page(''), page('<img src="https://cdn.example/a.jpg" srcset="/a.jpg 1x" alt="x < y"><a href="https://example.com/?a=1&b=2" target="_blank" rel="noopener">x</a><a href="mailto:a@example.com">m</a><button popovertarget="m" command="show-modal" commandfor="m">Open</button><p style="background:url(/a.png)">x</p>'));
});

test('an ordinary edit on a page with all of this in it', () => {
  const own = page(`<div class="video"><iframe width="560" height="315" src="https://www.youtube-nocookie.com/embed/abc" title="Video" allow="autoplay; encrypted-media" allowfullscreen></iframe></div>
<form action="https://forms.example/f/1" method="post"><input type="hidden" name="_next" value="/thanks"><select name="s"><option>A<option selected>B</select><textarea name="m" placeholder="<your words>"></textarea><button onclick="go(this)">Send</button></form>
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=G" height="0"></iframe></noscript><!-- put a <script> tag here --><!--[if lt IE 9]><script src="/html5shiv.js"></script><![endif]-->
<p title="use the <script> tag"><a href=x onclick=track()>one <p>two</a> three</p><FONT size=5><B>odd</FONT></B><td>loose</td><form><form><body bgcolor=white onload="old()"><p>last words</p>
<script>document.write('<scr'+'ipt src="'+(a<b&&"x")+'"><\\/script>');for(i=0;i<n;i++)x='<img onerror="y()">'</script>`,
  `<link rel="stylesheet" href="https://fonts.example/css?family=A"><script async src="https://www.googletagmanager.com/gtag/js?id=G"></script><script>gtag('config','G')</script><script type="application/ld+json">{"@type":"Organization"}</script><style>body{margin:0}</style>`);
  allowed(own, own);
  for (const words of ['Hello', 'a <b>b</b> &amp; c', '5 < 6 "and" more', '<ul><li>one</li></ul>']) for (const at of ['>Hi<', '>last words<', '>one ', '>loose<']) {
    assert.ok(own.includes(at), at);
    allowed(own, own.replace(at, at[0] + words + (at.endsWith('<') ? '<' : ' ')), `${at} ${words}`);
  }
  allowed(own, own.replace('<title>t', '<title>A new name'));
  allowed(own.replace(/\n/g, '\r\n'), own.replace(/\n/g, '\r\n').replace('last words', 'other words'), 'CRLF');
  assert.equal(checkNewPageWrite(own.replace('>Hi<', '>New<'), [own]), null);
});

test('a scheduled part that leaves a tag, a quote or a comment open is refused: it would take in what follows it', () => {
  for (const open of ['<img title="', 'x <!-- y', '<a href=x', '<textarea>', '<plaintext>', '<kiln-end><!--']) assert.match(checkFragment(open) || '', /^unfinished:/, open);
  for (const fine of ['a < b', '5 <', '<p>one<p>two', '<select><option>a</select>', '<b>x</b>', '', 'plain']) assert.equal(checkFragment(fine), null, fine);
});

test('Markdown: a tag counts wherever it stands, and an embed that was there stays', () => {
  const embed = '<iframe src="https://www.youtube.com/embed/a"></iframe>';
  const old = `# Title\n\nWords.\n\n${embed}\n`;
  assert.equal(checkFragmentWrite(old, old.replace('Words.', 'The `<title>` tag, a `<textarea>` and `<!--` in code, 5 < 6 and a <b.')), null);
  assert.ok(checkFragmentWrite(old, old + `\n\`\`\`\n<!--\n\`\`\`\n${RUN}\n\`\`\`\n-->\n\`\`\`\n`), 'a comment that is only one to an HTML parser');
  assert.ok(checkFragmentWrite(old, old + `<select>${RUN}</select>`));
  assert.ok(checkFragmentWrite(old, old + embed), 'twice');
  assert.ok(checkFragmentWrite(old, old.replace('embed/a"', 'embed/a" srcdoc="x"')));
  assert.ok(checkFragmentWrite('<script>own()</script>', '<script>evil()</script>'));
  assert.equal(checkFragmentWrite(undefined, 'plain'), null);
});

test('a text made to take for ever is refused, and soon', () => {
  const hard = page(`<p title="${'<a '.repeat(60000)}">x</p>`);
  const t = Date.now();
  assert.match(checkDocumentWrite(hard, hard) || '', /^unread:/);
  assert.ok(Date.now() - t < 20000);
});
