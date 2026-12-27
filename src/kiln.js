/**
 * kiln.js — the boot shim. The only script every visitor loads, so it stays
 * tiny and dependency-free. The real editor (kiln-editor.js, ~10× larger) is
 * injected only after we know the visitor is the site owner or an invited editor.
 *
 * THE ENTRY POINT IS /kiln. Owners and invited editors start editing by visiting
 *   https://yoursite.com/kiln
 * which presents the Kiln sign-in. There is deliberately NO edit button on the
 * site itself — visitors never see a Kiln affordance. Once signed in, every page
 * loads in edit mode automatically until you sign out.
 *
 * Wire it up — on every page, at the end of <body>:
 *   <script src="/assets/kiln-config.js"></script>   // sets window.KILN = { repo, worker, ... }
 *   <script src="/assets/kiln.js" defer></script>
 * and add a /kiln entry page (kiln.html at the site root) that loads the same two
 * scripts. `npx github:kilncms/kiln#release` creates kiln.html for you.
 */
(function () {
  'use strict';

  // Only settings a script wrote count: an element called KILN can stand in their place.
  var cfg = {}.toString.call(window.KILN) === '[object Object]' ? window.KILN : {};
  // Build stamp (see scripts/build.mjs). Exposed so `kiln doctor` can read the
  // deployed version off the page and flag when a newer editor is available.
  window.KILN_VERSION = (typeof __KILN_VERSION__ !== 'undefined') ? __KILN_VERSION__ : 'dev';
  var ADMIN_KEY = 'kiln_admin';
  var EDITOR_KEY = 'kiln_editor';
  var BEGAN_KEY = 'kiln_began';   // when this browser last pressed a sign-in button here (the editor sets it too)
  var unasked;                    // a sign-in from the address that waits for a yes: [key, value]
  // Only a real script says where Kiln's files are: a picture named "currentScript" can stand in its place.
  var self = document.currentScript;
  var scriptSrc = (self && self.nodeName === 'SCRIPT' && self.src) || '/assets/kiln.js';

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  function boot() {
    // The notice on every page (site-notice.js) is gone after its last day, by the visitor's own clock.
    var n = document.querySelector('[data-kiln-notice]');
    if (n && new Date(n.dataset.until + 'T23:59') < Date.now()) n.remove();
    loadFeaturesIfUsed();
    if (cfg.adapter === 'react') comeBack();
    captureAdminToken();
    captureGoogleSession();

    var admin = read(ADMIN_KEY);
    var editor = read(EDITOR_KEY);
    // A stored sign-in that ran out by this browser's clock is dropped.
    // `over` is whose it was, so that the page can say so (below).
    var over;
    if (admin && admin.exp && admin.exp < Date.now() && !admin.sid) {
      localStorage.removeItem(ADMIN_KEY);
      admin = null;
      over = 'admin';
    }
    if (editor && editor.exp && editor.exp < Date.now()) {
      localStorage.removeItem(EDITOR_KEY);
      editor = null;
      over = 'editor';
    }

    // Sandbox demo: auto-grant a private, local editor session so every visitor
    // can try editing immediately. Their edits never leave their own browser.
    if (cfg.sandbox && !admin && !editor) {
      editor = { session: 'sandbox', name: 'You', repo: cfg.repo, role: 'editor', sandbox: true };
      write(EDITOR_KEY, editor);
    }

    if (unasked) return askFirst();

    var onEntry = isEntryPage();

    if (admin || editor) {
      // Signed in. The /kiln entry page just bounces to the live site, which
      // then loads in edit mode automatically (below).
      if (onEntry) {
        location.replace(cameTo() || cfg.home || '/');
        return;
      }
      if (sessionStorage.getItem('kiln_pause') === '1') {
        renderResumeButton();
        return;
      }
      loadEditor(admin ? 'admin' : 'editor');
    } else if (onEntry) {
      // Not signed in, on /kiln → present the sign-in interface.
      renderLoginInterface();
    } else if (over && cfg.worker) {
      // The sign-in ran out since this person's last page. The sentence that
      // says so is in the editor's bundle, so this script stays small: the
      // editor is loaded to show that one card and nothing else. Once: the
      // sign-in is no longer stored, so the next page is the plain site.
      window.__KILN_OVER = 1;
      loadEditor(over);
    }
    // Normal page, no session: nothing to see. No button, no clutter. To edit,
    // a visitor would have to know to go to /kiln and sign in.
    if (!admin && !editor && !onEntry && !over) countVisits();
  }

  /**
   * An app that could not draw itself. For up to a minute after a publish a host may send the new page while the script
   * it names is not there yet, and then the page stays white. It is loaded again, after half a second and each time after
   * a longer wait: six times in half a minute at most. Only when it is certain: nothing is on the page, and what the browser got for the
   * app's script is no script. Never when a part the app fetches later is missing (vite:preloadError): the page is
   * there, and may hold a message somebody is writing.
   */
  function comeBack() {
    function white() {
      return [].every.call(document.body.children, function (n) { return /^(SCRIPT|STYLE|LINK|NOSCRIPT|TEMPLATE)$/.test(n.tagName) || /^kiln/.test(n.id) || (!n.firstElementChild && !n.textContent.trim()); });
    }
    function again() {
      try {
        var tried = (JSON.parse(sessionStorage.getItem('kiln_again')) || []).filter(function (t) { return t > Date.now() - 12e4; });
        if (tried.push(Date.now()) > 6) return;
        sessionStorage.setItem('kiln_again', JSON.stringify(tried));
        setTimeout(function () { if (white()) location.reload(); }, 300 * Math.pow(2.2, tried.length - 1));
      } catch (e) { /* nothing can be remembered here: better a white page than one that loads for ever */ }
    }
    function look() {
      var s = document.querySelector('script[type="module"][src]');
      if (!s || !window.fetch || s.src.indexOf(location.origin + '/') || !white()) return;
      // What the browser got for it a moment ago, held against what is there now: refused, no script, or another one.
      var got = performance.getEntriesByName(s.src)[0];
      if (got && got.responseStatus > 399) return again();
      fetch(s.src, { cache: 'force-cache' }).then(function (r) {
        if (!r.ok || !/script/.test(r.headers.get('content-type'))) return again();
        return r.blob().then(function (b) { if (got && got.decodedBodySize >= 0 && got.decodedBodySize !== b.size) again(); });
      }).catch(function () { /* offline */ });
    }
    if (document.readyState === 'complete') setTimeout(look, 200); else window.addEventListener('load', function () { setTimeout(look, 200); });
  }

  /**
   * Visitor numbers, for a site whose owner switched them on (`visits: true` in kiln-config.js).
   * One small note per page opened: which page, the other site the visit came from, and whether the screen is
   * a phone's. Nothing is kept in the browser and nothing says who this is. A page loaded again or gone back to is
   * not a visit, and a page shown inside another one, or opened by a test program, is nobody's.
   */
  function countVisits() {
    if (cfg.visits !== true || !cfg.worker || !cfg.repo || !window.fetch || navigator.webdriver || window.top !== window.self || !/^https?:$/.test(location.protocol)) return;
    var last = null;
    function send(first) {
      if (location.pathname === last) return;
      last = location.pathname;
      var from = '', tag = first && /[?&](?:utm_source|ref)=([^&#]{1,120})/.exec(location.search);
      try { from = new URL(document.referrer).hostname; } catch (e) { /* none was said */ }
      var own = from && from.replace(/^www\./, '') === location.hostname.replace(/^www\./, '');
      try { tag = tag ? decodeURIComponent(tag[1].replace(/\+/g, ' ')) : ''; } catch (e) { tag = ''; }
      // Plain text, so the browser asks nothing first; `omit`, so no cookie goes along, not even an editor's.
      fetch(String(cfg.worker).replace(/\/+$/, '') + '/visit', { method: 'POST', credentials: 'omit', keepalive: true, body: JSON.stringify({
        repo: cfg.repo, path: last, first: first && !own, from: first && !own ? from : '', tag: own ? '' : tag, phone: Math.min(screen.width, window.innerWidth) < 700,
      }) }).catch(function () { /* not counted */ });
    }
    function start() {
      var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
      if (!nav || (nav.type !== 'reload' && nav.type !== 'back_forward')) send(true); else last = location.pathname;
      // An app React draws changes its page without a load.
      if (cfg.adapter !== 'react') return;
      var push = history.pushState;
      history.pushState = function () { var r = push.apply(this, arguments); setTimeout(send, 0); return r; };
      window.addEventListener('popstate', function () { last = null; });   // gone back: the next page is a new one, whichever it is
    }
    // A page a browser fetched ahead is opened when it is shown.
    if (document.prerendering) document.addEventListener('prerenderingchange', start, { once: true }); else start();
  }

  /** One of Kiln's other scripts, from beside this one. A script added like this never holds the page up. */
  function add(file) {
    var s = document.createElement('script');
    s.src = scriptSrc.replace(/kiln(\.min)?\.js([?#].*)?$/, file);
    document.head.appendChild(s);
  }

  function loadEditor(mode) {
    window.__KILN_MODE = mode;
    add('kiln-editor.js');
  }

  /**
   * Content features (tag filters, galleries, event calendars, document chips)
   * live in a separate runtime so this shim stays tiny. Load it only when the
   * page actually uses one of them.
   */
  function loadFeaturesIfUsed() {
    if (document.querySelector('[data-kiln-notice],[data-kiln-tags],[data-kiln-filters],[data-kiln-gallery],[data-kiln-events],.kiln-doc,form.kiln-form[data-kiln-form]')) add('kiln-features.js');
  }

  /** The dedicated Kiln entry page, served at /kiln (kiln.html at the site root). */
  function isEntryPage() {
    if (cfg.entry === false) return false;
    var p = location.pathname;
    // A site served under a base path can point at its own entry via cfg.entry.
    if (typeof cfg.entry === 'string' && cfg.entry) {
      var want = cfg.entry.replace(/\/+$/, '');
      return p === want || p === want + '/' || p === want + '.html';
    }
    // Default: the root entry page only. Matches /kiln, /kiln/ (Pretty URLs) and
    // /kiln.html — but NOT a nested content page like /blog/kiln.
    return /^\/kiln(\.html)?\/?$/.test(p);
  }

  /**
   * After GitHub sign-in the worker redirects back with
   * #kiln-owner=<session>&kiln-login=…&kiln-exp=…: the GitHub token stays on
   * the worker, and the editor asks through it with the session. The old way
   * (#kiln-token=…&kiln-sid=…, from a worker that keeps no owner sessions)
   * is still read, so a new shim keeps working with an older worker.
   */
  function captureAdminToken() {
    var o = matchFragment(/kiln-owner=([a-f0-9]{64})/);
    var m = matchFragment(/kiln-token=([^&]+)/);
    if (!o && !m) return;
    var exp = matchFragment(/kiln-exp=(\d+)/);
    var sid = matchFragment(/kiln-sid=([^&]+)/);
    var login = matchFragment(/kiln-login=([^&]+)/);
    exp = exp ? Number(exp[1]) : null;
    keep(ADMIN_KEY, o ? {
      session: o[1],
      login: login ? decodeURIComponent(login[1]) : '',
      repo: cfg.repo || '',
      exp: exp,
    } : {
      token: decodeURIComponent(m[1]),
      exp: exp,
      sid: sid ? decodeURIComponent(sid[1]) : null,
    });
    cleanFragment(['kiln-owner', 'kiln-login', 'kiln-token', 'kiln-exp', 'kiln-sid']);
  }

  /** After Google sign-in the worker redirects editors back with a ready session. */
  function captureGoogleSession() {
    var m = matchFragment(/kiln-esession=([a-f0-9]{64})/);
    if (!m) return;
    var name = matchFragment(/kiln-name=([^&]+)/);
    var repo = matchFragment(/kiln-repo=([^&]+)/);
    var exp = matchFragment(/kiln-exp=(\d+)/);
    keep(EDITOR_KEY, {
      session: m[1],
      name: name ? decodeURIComponent(name[1].replace(/\+/g, ' ')) : 'Editor',
      repo: repo ? decodeURIComponent(repo[1]) : (cfg.repo || ''),
      role: 'editor',
      exp: exp ? Number(exp[1]) : null,
    });
    cleanFragment(['kiln-esession', 'kiln-name', 'kiln-repo', 'kiln-exp']);
  }

  /**
   * A sign-in from the address is kept when a sign-in button was pressed in this browser within the hour, or when a
   * page of Kiln's own sent the person here: its sign-in service, or the dashboard beside it (auth.… and app.…).
   * Any other waits for a yes (askFirst): anybody can write a link that holds a sign-in, of their own or made up.
   */
  function keep(key, value) {
    var from = document.referrer.split('/').slice(0, 3).join('/') + '/';
    var known = cfg.worker + '/';
    var ok = read(BEGAN_KEY) > Date.now() - 36e5 || (cfg.worker && (!known.indexOf(from) || !known.replace('auth.', 'app.').indexOf(from)));
    localStorage.removeItem(BEGAN_KEY);
    if (ok) write(key, value); else unasked = [key, value];
  }

  /** The question before a sign-in nobody asked for in this browser. No leaves whatever sign-in was here as it was. */
  function askFirst() {
    var btns = entryCard('Sign in to edit?', (cfg.siteName || location.host) + '. The link you opened holds a sign-in.');
    function choice(title, sub, press) { btns.appendChild(entryButton('', title, sub, press)); }
    choice('Sign in', 'You asked for this link', function () { write(unasked[0], unasked[1]); location.reload(); });
    choice('Not now', 'You did not ask for it', function () { location.reload(); });
  }

  /** Full-page sign-in shown ONLY on the /kiln entry page. */
  function renderLoginInterface() {
    if (!cfg.worker) {
      document.body.innerHTML =
        '<p style="font:15px sans-serif;padding:2rem">' +
        'Kiln is not set up here yet: kiln-config.js has no <code>worker</code>.</p>';
      return;
    }
    var to = encodeURIComponent(cameTo().slice(location.origin.length) || cfg.home || '/');
    var q = 'origin=' + encodeURIComponent(location.origin) + '&return_to=' + to +
      '&repo=' + encodeURIComponent(cfg.repo || '');

    var btns = entryCard(location.hash === '#out' ? 'You are signed out' : 'Sign in to edit', cfg.siteName || 'this site');
    // Each button says who it is for. The service knows which ways it has and which are the owner's here (`ownerSignIn`);
    // when it is an older one, or does not say so in two seconds, all three stand there.
    var drawn = 0;
    function draw(h) {
      if (drawn++) return;
      var owner = h && h.ownerSignIn;
      function way(kind, title, path, on) {
        if (on) btns.appendChild(loginButton(kind, title, kind === 'github' ? 'Site owner / developer'
          : (owner && owner.indexOf(kind) >= 0 ? 'Site owner, ' : 'Invited ') + 'editors & members', cfg.worker + path + '/login?' + q));
      }
      way('google', 'Continue with Google', '/google', !(cfg.auth && cfg.auth.google === false) && (!owner || h.googleSignIn));
      way('email', 'Get a sign-in link by email', '/email', !owner || h.emailSignIn);
      // keep=server: the worker keeps the GitHub token and answers with a session (an older worker ignores it).
      q += '&keep=server';
      way('github', 'Continue with GitHub', '/auth', !owner || owner.indexOf('github') >= 0);
    }
    setTimeout(draw, 2000);
    fetch(cfg.worker + '/healthz?repo=' + encodeURIComponent(cfg.repo || '')).then(function (a) { return a.json(); }).then(draw, function () { draw(); });
  }

  /** The card over the page that sign-in stands on. Answers the element its buttons go into. */
  function entryCard(title, line) {
    var wrap = document.createElement('div');
    wrap.id = 'kiln-entry';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;' +
      'justify-content:center;padding:20px;background:#f4f3ef;' +
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif';

    var card = document.createElement('div');
    card.style.cssText = 'background:#fff;border-radius:18px;box-shadow:0 18px 56px rgba(0,0,0,.16);' +
      'padding:32px 28px;width:340px;max-width:100%;text-align:center;box-sizing:border-box';
    card.innerHTML =
      '<div style="font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#666;margin-bottom:8px">Kiln</div>' +
      '<h1 style="font-size:21px;line-height:1.2;margin:0 0 4px;color:#1c1c28">' + title + '</h1>' +
      '<p style="font-size:13px;color:#666;margin:0 0 22px">' + esc(line) + '</p>' +
      '<div id="kiln-entry-btns"></div>';

    wrap.appendChild(card);
    document.body.appendChild(wrap);
    return card.querySelector('#kiln-entry-btns');
  }

  /** ?to=: the page of this site the person was on or was sent to, always with the site's own address before it, or ''. */
  function cameTo() {
    var to = /[?&]to=(%2F[^&]*)/.exec(location.search);
    try { return to ? location.origin + decodeURIComponent(to[1]).split('#')[0] : ''; } catch (e) { return ''; }
  }

  function loginButton(kind, title, sub, href) {
    var icon = kind === 'email'
      ? '<b style="width:17px;font-size:17px">\u2709</b>'
      : kind === 'google'
      ? '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.43.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.77.43 3.45 1.18 4.94l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.16-3.16A10.97 10.97 0 0 0 12 1 11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38z"/></svg>'
      : '<svg width="17" height="17" viewBox="0 0 24 24" fill="#1c1c28" aria-hidden="true"><path d="M12 .5A11.5 11.5 0 0 0 .5 12.26c0 5.2 3.3 9.6 7.86 11.16.58.11.79-.26.79-.57v-2c-3.2.71-3.87-1.58-3.87-1.58-.53-1.37-1.28-1.73-1.28-1.73-1.05-.74.08-.72.08-.72 1.15.08 1.76 1.22 1.76 1.22 1.03 1.81 2.7 1.29 3.36.98.1-.77.4-1.29.73-1.58-2.55-.3-5.23-1.31-5.23-5.82 0-1.29.45-2.34 1.18-3.16-.12-.3-.51-1.5.11-3.12 0 0 .97-.32 3.17 1.21a10.7 10.7 0 0 1 5.78 0c2.2-1.53 3.16-1.21 3.16-1.21.63 1.62.24 2.82.12 3.12.74.82 1.18 1.87 1.18 3.16 0 4.52-2.69 5.51-5.25 5.8.41.37.78 1.08.78 2.18v3.23c0 .31.2.69.8.57a11.77 11.77 0 0 0 7.85-11.16A11.5 11.5 0 0 0 12 .5z"/></svg>';
    return entryButton(icon, title, sub, function () {
      try { write(BEGAN_KEY, Date.now()); } catch (e) { /* nothing is kept here: the question is asked on the way back */ }
      location.href = href;
    });
  }

  function entryButton(icon, title, sub, press) {
    var a = document.createElement('button');
    a.type = 'button';
    a.style.cssText = 'display:flex;align-items:center;gap:11px;width:100%;text-align:left;margin:0 0 9px;' +
      'background:#fff;border:1px solid #e3e3e8;border-radius:11px;padding:12px 13px;cursor:pointer;' +
      'font:inherit;line-height:1.25;transition:border-color .12s,box-shadow .12s';
    a.onmouseenter = function () { a.style.borderColor = '#c7c7d0'; a.style.boxShadow = '0 2px 8px rgba(0,0,0,.06)'; };
    a.onmouseleave = function () { a.style.borderColor = '#e3e3e8'; a.style.boxShadow = 'none'; };
    a.innerHTML = icon + '<span style="flex:1"><strong style="display:block;font-size:14px;color:#1c1c28">' +
      title + '</strong><small style="color:#666;font-size:11.5px">' + sub + '</small></span>';
    a.onclick = press;
    return a;
  }

  function renderResumeButton() {
    var btn = document.createElement('button');
    btn.id = 'kiln-login';
    btn.textContent = '✎ Resume editing';
    btn.style.cssText = 'position:fixed;bottom:16px;right:16px;border-radius:20px;' +
      'background:#1a1a2e;color:#fff;border:0;font-size:13px;padding:10px 16px;cursor:pointer;' +
      'z-index:99999;box-shadow:0 2px 8px rgba(0,0,0,.25)';
    btn.onclick = function () {
      sessionStorage.removeItem('kiln_pause');
      location.reload();
    };
    document.body.appendChild(btn);
  }

  /** Read behind the last `#`: the service writes there, and a link may bring one of its own before it. */
  function matchFragment(re) { return location.hash.split('#').pop().match(re); }

  function cleanFragment(keys) {
    var hash = location.hash.split('#').pop().split('&').filter(function (part) {
      return keys.every(function (k) { return part.indexOf(k + '=') !== 0; });
    }).join('&');
    history.replaceState(null, '', location.pathname + location.search + (hash ? '#' + hash : ''));
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  function write(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

  window.Kiln = {
    logout: function () {
      // The stored sign-in is forgotten at once; the page is left once the
      // worker has been told to end it too (or after three seconds without an answer).
      var admin = read(ADMIN_KEY) || {};
      var mine = admin.session || (read(EDITOR_KEY) || {}).session;   // the owner's, or an invited editor's
      var h = { 'Content-Type': 'application/json' };
      // The page that follows is the site's sign-in page, which says "You are
      // signed out" and is the way back in. A site that has none, or the demo
      // (which signs every visitor in again), goes home as before.
      var entry = cfg.entry === false || cfg.sandbox ? '' : (cfg.entry || '/kiln') + '#out';
      var go = function () { location.replace(entry || cfg.home || '/'); };
      localStorage.removeItem(ADMIN_KEY);
      localStorage.removeItem(EDITOR_KEY);
      if (mine) h['X-Kiln-Session'] = mine;
      if (!cfg.worker || cfg.sandbox || !(admin.sid || mine)) return go();
      fetch(cfg.worker + '/auth/logout', { method: 'POST', headers: h, body: JSON.stringify({ sid: admin.sid }) }).then(go, go);
      setTimeout(go, 3000);
    },
  };
})();
