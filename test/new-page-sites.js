/**
 * Small sites with no `_templates/` folder, shaped like the ones people bring:
 * a copied WordPress site with folders in folders, a page builder's page with
 * everything in divs, a hand-written page with no <main>, and one uploaded
 * file. Used by the tests of "New post or page". Not a test file.
 */
const KILN = '<script src="/assets/kiln-config.js"></script>\n<script src="/assets/kiln.js" defer></script>';

// ─── A copied WordPress site ─────────────────────────────────────────────────

const wpMenu = (up, at) => [['', 'Home'], ['about/', 'About'], ['services/', 'Services'], ['blog/', 'Blog'], ['contact/', 'Contact']]
  .map(([p, l], i) => `<li id="menu-item-${i + 10}" class="menu-item menu-item-${i + 10}${p === at ? ' current-menu-item current_page_item' : ''}"><a href="${up}${p || (up ? '' : './')}"${p === at ? ' aria-current="page"' : ''}>${l}</a></li>`).join('\n          ');

export function wpPage({ up, at, title, bodyClass, content, head = '', scripts = '', url, image = '' }) {
  return `<!DOCTYPE html>
<html lang="en-US">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} &#8211; Hill Bakery</title>
  <meta name="description" content="${title}, the words of that page.">
  <link rel="canonical" href="https://hillbakery.example/${url}">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${title} &#8211; Hill Bakery">
  <meta property="og:description" content="${title}, the words of that page.">
  <meta property="og:url" content="https://hillbakery.example/${url}">
  <meta property="og:site_name" content="Hill Bakery">
  ${image ? `<meta property="og:image" content="https://hillbakery.example/${image}">\n  ` : ''}<meta property="article:modified_time" content="2024-02-02T10:00:00+00:00">
  <link rel="shortlink" href="https://hillbakery.example/?p=42">
  <link rel="stylesheet" id="theme-css" href="${up}wp-content/themes/hill/style.css?ver=6.4">
  <style>.site-header{background-image:url(${up}wp-content/uploads/flour.jpg)}</style>
  ${head}
</head>
<body class="${bodyClass} wp-theme-hill">
<div id="page" class="site">
  <a class="skip-link screen-reader-text" href="#content">Skip to content</a>
  <header id="masthead" class="site-header">
    <a class="custom-logo-link" href="${up || './'}"><img src="${up}wp-content/uploads/logo.png" srcset="${up}wp-content/uploads/logo.png 1x, ${up}wp-content/uploads/logo@2x.png 2x" alt="Hill Bakery" data-cms="logo_img" data-cms-attr="src"></a>
    <nav id="site-navigation" class="main-navigation" data-cms-menu="main">
      <ul id="primary-menu" class="menu">
          ${wpMenu(up, at)}
      </ul>
    </nav>
  </header>
  <div id="content" class="site-content">
    <div id="primary" class="content-area">
      <main id="main" class="site-main">
${content}
      </main>
    </div>
  </div>
  <footer id="colophon" class="site-footer">
    <p data-cms="footer_find_us">12 Hill Street, open from seven.</p>
  </footer>
</div>
<script src="${up}wp-includes/js/jquery/jquery.min.js"></script>
<script>document.querySelector('.site-header').addEventListener('click',function(){document.body.classList.toggle('open')})</script>
${scripts}${KILN}
</body>
</html>
`;
}

const article = (id, title, text, more = '') => `        <article id="post-${id}" class="post-${id} page type-page status-publish hentry">
          <header class="entry-header"><h1 class="entry-title" data-cms="page_${id}_title">${title}</h1></header>
          <div class="entry-content">
            <p class="has-medium-font-size" data-cms="page_${id}_text">${text}</p>
            <h2 data-cms="page_${id}_more">More of it</h2>
            <p data-cms="page_${id}_text_2">And a second paragraph, so that this is where the words of the page are.</p>
            <figure><img src="PIC" alt=""></figure>${more}
          </div>
          <footer class="entry-footer"><span class="cat-links">Posted in <a href="#">News</a></span></footer>
        </article>`;

export const LONG = 'We bake twelve kinds of bread every night of the week, and all of it is gone by noon the next day, most days.';
const FORM = `
            <form action="https://forms.example/send" method="post" class="wpcf7-form"><label>Your name <input name="n"></label><button>Send</button></form>
            <iframe src="https://maps.example/embed?q=hill"></iframe>`;

const post = (id, when, title, slug, up = '../') => `        <article id="post-${id}" class="post-${id} post type-post status-publish format-standard has-post-thumbnail hentry category-news tag-bread" data-cms-repeat-none>
          <a class="post-thumbnail" href="${up}2024/03/${slug}/"><img src="${up}wp-content/uploads/${slug}.jpg" alt=""></a>
          <header class="entry-header">
            <h2 class="entry-title"><a href="${up}2024/03/${slug}/" rel="bookmark">${title}</a></h2>
            <div class="entry-meta"><span class="posted-on">Posted on <a href="${up}2024/03/${slug}/"><time class="entry-date published" datetime="2024-03-0${id - 60}T09:00:00+00:00">${when}</time></a></span><span class="byline"> by <a href="${up}author/ann/">Ann</a></span></div>
          </header>
          <div class="entry-summary"><p>${title} and what came of it.</p></div>
          <a class="more-link" href="${up}2024/03/${slug}/">Continue reading</a>
        </article>`;

export const wordpress = () => ({
  'index.html': wpPage({ up: '', at: '', title: 'Home', bodyClass: 'home page page-id-2', url: '', content: article(2, 'Bread, every day', LONG) }),
  'about/index.html': wpPage({ up: '../', at: 'about/', title: 'About', bodyClass: 'page page-id-14', url: 'about/', content: article(14, 'About us', LONG), image: 'wp-content/uploads/ann.jpg' }),
  'services/index.html': wpPage({ up: '../', at: 'services/', title: 'Services', bodyClass: 'page page-id-16', url: 'services/', content: article(16, 'Services', 'Cakes for weddings and birthdays, made to order and brought to you on the day itself.') }),
  'services/cakes/wedding/index.html': wpPage({
    up: '../../../', at: 'services/', title: 'Wedding cakes', bodyClass: 'page page-id-31 parent-pageid-16', url: 'services/cakes/wedding/', image: 'wp-content/uploads/cake.jpg',
    head: '<script type="application/ld+json">{"@type":"Product","name":"Wedding cakes"}</script>\n  <link rel="alternate" type="application/json+oembed" href="https://hillbakery.example/wp-json/oembed?url=wedding">',
    content: article(31, 'Wedding cakes', LONG, FORM).replace('PIC', '../../../wp-content/uploads/cake.jpg'),
    scripts: "<script>fbq('track','Lead',{value:31})</script>\n<script src=\"../../../wp-content/plugins/contact-form/index.js\"></script>\n",
  }),
  'contact/index.html': wpPage({ up: '../', at: 'contact/', title: 'Contact', bodyClass: 'page page-id-18', url: 'contact/', content: article(18, 'Contact', 'Write to us, or come by, and we will answer the same day.', FORM), scripts: '<script src="../wp-content/plugins/contact-form/index.js"></script>\n' }),
  'blog/index.html': wpPage({ up: '../', at: 'blog/', title: 'Blog', bodyClass: 'blog hfeed', url: 'blog/', content: `${post(62, 'March 2, 2024', 'A second oven', 'a-second-oven')}\n${post(61, 'March 1, 2024', 'We opened', 'we-opened')}` }),
  '2024/03/a-second-oven/index.html': wpPage({ up: '../../../', at: 'blog/', title: 'A second oven', bodyClass: 'post-template-default single single-post postid-62', url: '2024/03/a-second-oven/', content: single(62, 'March 2, 2024', 'A second oven', 'a-second-oven') }),
  '2024/03/we-opened/index.html': wpPage({ up: '../../../', at: 'blog/', title: 'We opened', bodyClass: 'post-template-default single single-post postid-61', url: '2024/03/we-opened/', content: single(61, 'March 1, 2024', 'We opened', 'we-opened') }),
  'wp-content/themes/hill/style.css': 'body{font-family:Georgia,serif;margin:0;color:#2b2118;background:#fffaf2}.site-header{display:flex;gap:32px;align-items:center;padding:18px 32px;background:#f3e3c8}.site-header img{height:40px}.menu{display:flex;flex-wrap:wrap;gap:18px;list-style:none;margin:0;padding:0}.menu a{color:#5b3a1a;text-decoration:none}.current-menu-item a{border-bottom:2px solid #b4531f}.site-main{max-width:720px;margin:0 auto;padding:40px 20px}.entry-title{font-size:38px;margin:0 0 12px}h2.entry-title{font-size:25px}h2.entry-title a{color:#b4531f}.entry-meta{color:#8a7356;font-size:14px}.hentry{margin-bottom:44px}.hentry img{max-width:100%}.site-footer{border-top:1px solid #e2cfa9;padding:24px 32px;color:#8a7356}.skip-link{position:absolute;left:-999px}.more-link{color:#b4531f}',
});
function single(id, when, title) {
  return `        <article id="post-${id}" class="post-${id} post type-post status-publish hentry category-news">
          <header class="entry-header"><h1 class="entry-title">${title}</h1>
            <div class="entry-meta"><span class="posted-on"><a href="../../../2024/03/"><time class="entry-date published" datetime="2024-03-0${id - 60}T09:00:00+00:00">${when}</time></a></span><span class="byline"> by <a href="../../../author/ann/">Ann</a></span></div></header>
          <div class="entry-content"><p>${LONG}</p><p>${title}: the rest of the story, told over a few more words than this.</p></div>
        </article>
        <nav class="navigation post-navigation"><a href="../we-opened/">Previous: We opened</a></nav>
        <div id="comments" class="comments-area"><h2>One comment</h2><form action="/wp-comments-post.php"><textarea name="c"></textarea></form></div>`;
}

// ─── A builder's page, everything in divs ────────────────────────────────────

const sqPage = ({ title, id, sections, extra = '' }) => `<!doctype html><html lang="en"><head><title>${title} — Fern Studio</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><meta itemprop="name" content="${title} — Fern Studio"><meta itemprop="url" content="https://www.fern.example/${id}"><meta itemprop="description" content="About ${title}">
<meta property="og:title" content="${title} — Fern Studio"><meta property="og:image" content="https://images.fern.example/${id}.jpg">
<link rel="stylesheet" href="/s/site.css"></head>
<body id="collection-${id}" class="tweak-global header-overlay">
<div id="siteWrapper" class="clearfix site-wrapper">
  <div id="header" class="Header Header--top" data-section-id="header"><div class="header-inner"><div class="header-title"><a href="/">Fern Studio</a></div>
    <div class="header-nav-list"><div class="header-nav-item header-nav-item--collection${id === 'work' ? ' header-nav-item--active' : ''}"><a href="/work">Work</a></div><div class="header-nav-item header-nav-item--collection${id === 'studio' ? ' header-nav-item--active' : ''}"><a href="/studio">Studio</a></div><div class="header-nav-item header-nav-item--collection"><a href="/visit">Visit</a></div></div></div></div>
  <div id="page" class="site-page"><div id="sections" class="sections">
${sections}
    <div data-section-id="cta" class="page-section section-height--small"><div class="content-wrapper"><div class="sqs-html-content"><h3>Come and see the studio, any Friday.</h3><p>Ring the bell twice, we are at the back.</p></div></div></div>
  </div></div>
  <div class="Footer" id="footer-sections"><div class="content-wrapper"><div class="sqs-html-content"><p>Fern Studio, 4 Mill Lane</p></div></div></div>
</div>
${extra}<script src="https://assets.fern.example/site-bundle.js"></script></body></html>`;
const sqText = (h, words) => `    <div data-section-id="a1" class="page-section layout-engine-section" style="padding-top:6vmax"><div class="content-wrapper"><div class="content"><div class="sqs-layout sqs-grid-12"><div class="row sqs-row"><div class="col sqs-col-12">
      <div class="sqs-block image-block"><div class="sqs-block-content"><img src="https://images.fern.example/hero-${h.length}.jpg" alt=""></div></div>
      <div class="sqs-block html-block"><div class="sqs-block-content"><div class="sqs-html-content"><h1 style="white-space:pre-wrap;">${h}</h1><p class="sqsrte-large" style="white-space:pre-wrap;">${words}</p><p>${words}</p></div></div></div>
    </div></div></div></div></div></div>`;
export const squarespace = () => ({
  'index.html': sqPage({ title: 'Fern Studio', id: 'home', sections: sqText('Rooms with plants in them', 'We draw gardens for the inside of houses, and we look after them for as long as you like.') }),
  'studio/index.html': sqPage({ title: 'Studio', id: 'studio', sections: sqText('The studio', 'Four of us work in an old mill by the river, with more plants than there is room for.'), extra: '<script>gtag("event","conversion",{"send_to":"AW-1/xyz"})</script>\n' }),
  'work/index.html': sqPage({ title: 'Work', id: 'work', sections: sqText('Work', 'Thirty gardens in eleven cities, the smallest of them on a windowsill in the north.') }),
  's/site.css': 'body{margin:0;font-family:Helvetica,Arial,sans-serif;color:#1d2b22}.Header{padding:20px 4vw;border-bottom:1px solid #d5e0d8}.header-inner,.header-nav-list{display:flex;gap:28px;align-items:center;justify-content:space-between}.content-wrapper{max-width:900px;margin:0 auto;padding:32px 4vw}.page-section.section-height--small{background:#e6efe8}.Footer{background:#1d2b22;color:#fff}.html-block h1{font-size:44px}.sqsrte-large{font-size:20px}',
});

// ─── Written by hand, no <main>, addresses from where the page is ────────────

const handPage = (title, body, up = '') => `<html>
<head>
<title>${title}</title>
<link rel="stylesheet" href="${up}style.css">
</head>
<body>
<div class="topnav"><a href="${up}index.html">Home</a> <a href="${up}boats.html">Boats</a> <a href="${up}prices.html">Prices</a></div>
${body}
<div class="footer"><p>Lakeside Boats, on the water since 1981</p></div>
<script src="${up}assets/kiln-config.js"></script>
<script src="${up}assets/kiln.js" defer></script>
</body>
</html>
`;
export const byHand = () => ({
  'index.html': handPage('Lakeside Boats', '<h1>Lakeside Boats</h1>\n<p>Boats by the hour or by the day, from the jetty behind the old school house.</p>'),
  'boats.html': handPage('Our boats', '<h1>Our boats</h1>\n<p>Six rowing boats, two canoes, and one little sailing boat that we only lend to people who ask nicely.</p>\n<img src="img/boat.jpg">\n<p>All of them float.</p>'),
  'prices.html': handPage('Prices', '<h1>Prices</h1>\n<table><tr><td>One hour</td><td>12</td></tr></table>'),
  'style.css': 'body{font:17px/1.6 Verdana,sans-serif;max-width:760px;margin:0 auto;padding:20px}.topnav{background:#0a4d68;padding:12px}.topnav a{color:#fff;margin-right:14px}.footer{border-top:2px solid #0a4d68;margin-top:40px}',
});

// ─── One uploaded file ───────────────────────────────────────────────────────

export const onePage = () => ({
  'index.html': `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mara Okafor, piano lessons</title>
<meta name="description" content="Piano lessons in the north of the city.">
<link rel="canonical" href="https://mara.example/"><link rel="stylesheet" href="css/site.css">
<script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','G-1');</script>
</head><body>
<header class="top"><a class="brand" href="#">Mara Okafor</a><nav><a class="active" href="#about">About</a><a href="#lessons">Lessons</a><a href="#contact">Contact</a></nav></header>
<section id="hero" class="hero"><h1>Piano for people who gave it up once</h1><a class="btn" href="#contact">Write to me</a></section>
<section id="about" class="wrap"><h2>About</h2><p>I have taught for nineteen years, and most of the people I teach had lessons as a child and hated them.</p><p>We start with a piece you like.</p></section>
<section id="lessons" class="wrap"><h2>Lessons</h2><p>An hour a week.</p></section>
<section id="contact" class="wrap"><h2>Contact</h2><form action="mailto:mara@mara.example"><input name="who"><button>Send</button></form></section>
<footer><p>Mara Okafor</p></footer>
<script>document.getElementById('contact').querySelector('form').addEventListener('submit',function(){gtag('event','lead')})</script>
<script src="js/menu.js"></script>
</body></html>
`,
  'css/site.css': 'body{margin:0;font:18px/1.6 Georgia,serif}.top{display:flex;justify-content:space-between;padding:18px 28px;background:#241b2f}.top a{color:#fff;margin-left:16px;text-decoration:none}.hero{padding:90px 28px;background:#efe7f7}.wrap{max-width:680px;margin:0 auto;padding:40px 28px}footer{padding:28px;background:#241b2f;color:#fff}',
  'js/menu.js': '/* the menu */',
});

export const TEMPLATED = {
  'index.html': '<!doctype html><html><head><meta charset="utf-8"><title>Home</title></head><body><main><h1 data-cms="t">Home</h1></main></body></html>',
  '_templates/page.html': '<!doctype html><html><head><meta charset="utf-8"><title>{{title}}</title></head><body><main><h1 data-cms="page_title">T</h1></main></body></html>',
};
