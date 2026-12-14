// ShieldNav blog: renders /blog/ and /blog/<slug> from HeyCatch articles.
// Follows https://heycatch.ai/blog-agents.md.
//
// shieldnav.com is static (GitHub Pages), so articles are read in the browser,
// live, through the sn-blog Cloudflare Worker (workers/blog-api/), which holds
// the HeyCatch key and caches answers for 5 minutes. No key is in this file.
//
// /blog/<slug> pages: .github/workflows/blog-sync.yml writes a small
// blog/<slug>.html shell per article (title, meta tags, canonical, JSON-LD, so
// the page answers 200 with the right <head>), and this script fills in the
// article. An article newer than the last sync lands on 404.html, which loads
// this script too and renders the article in place.
(function () {
  var API = 'https://sn-blog.young-resonance-17ed.workers.dev';
  var SITE = 'https://shieldnav.com';
  var SITE_LANG = 'en';
  var RTL = ['ar', 'he', 'fa', 'ur'];
  var PURIFY_SRC = '/assets/js/vendor/purify-3.5.1.min.js';
  var AUTHOR_URL = '/author/the-shieldnav-team/';

  window.SNBlog = window.SNBlog || {};
  window.SNBlog.api = API;

  var path = location.pathname.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
  if (/^\/blog\/?$/.test(path)) {
    renderIndex();
    return;
  }
  var m = path.match(/^\/blog\/([^/]+)\/?$/);
  if (m) {
    var slug;
    try { slug = decodeURIComponent(m[1]); } catch (e) { return; }
    renderPost(slug);
  }

  // ── API ────────────────────────────────────────────────────────────────
  function getJSON(url) {
    return fetch(url, { credentials: 'omit' }).then(function (res) {
      if (res.status === 404) return { notFound: true };
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  // Every article, following `total` 50 at a time.
  function fetchAll() {
    var all = [];
    function page(offset) {
      return getJSON(API + '/articles?limit=50&offset=' + offset).then(function (data) {
        var batch = (data && data.articles) || [];
        all = all.concat(batch);
        var total = (data && typeof data.total === 'number') ? data.total : all.length;
        if (batch.length && all.length < total && offset < 100000) return page(offset + 50);
        return all;
      });
    }
    return page(0);
  }

  // ── /blog/ ─────────────────────────────────────────────────────────────
  function renderIndex() {
    var list = document.getElementById('blog-list');
    if (!list) return;
    fetchAll().then(function (articles) {
      list.removeAttribute('aria-busy');
      if (!articles.length) {
        list.innerHTML = '<p class="blog-empty">No articles yet. Check back soon.</p>';
        return;
      }
      var ul = document.createElement('ul');
      ul.className = 'blog-list';
      articles.forEach(function (a) {
        if (!a || !a.slug) return;
        var li = document.createElement('li');
        var link = document.createElement('a');
        link.href = '/blog/' + encodeURIComponent(a.slug);
        link.textContent = a.title || a.slug;
        var h2 = document.createElement('h2');
        h2.appendChild(link);
        li.appendChild(h2);
        li.appendChild(metaLine(a, false));
        ul.appendChild(li);
      });
      list.innerHTML = '';
      list.appendChild(ul);
    }).catch(function () {
      list.removeAttribute('aria-busy');
      list.innerHTML = '<p class="blog-empty">Articles couldn’t be loaded right now. Please try again in a few minutes.</p>';
    });
  }

  // ── /blog/<slug> ───────────────────────────────────────────────────────
  function renderPost(slug) {
    var root = document.getElementById('blog-root');
    var isFallback = !root; // on 404.html
    if (isFallback && !document.querySelector('main.nf')) return;

    Promise.all([
      getJSON(API + '/articles/' + encodeURIComponent(slug)),
      loadPurify(),
    ]).then(function (r) {
      var data = r[0];
      if (data.notFound || !data.article) {
        if (!isFallback) showGone(root);
        return; // on 404.html the normal 404 stays
      }
      var a = data.article;
      if (isFallback) root = mountOn404();
      buildArticle(root, a, slug);
      setHead(a, slug);
    }).catch(function () {
      if (isFallback) return;
      var body = root.querySelector('.blog-body');
      if (body) body.innerHTML = '<p class="blog-empty">This article couldn’t be loaded right now. Please try again in a few minutes.</p>';
    });
  }

  function buildArticle(root, a, slug) {
    var canonical = SITE + '/blog/' + encodeURIComponent(slug);

    var hero = document.createElement('header');
    hero.className = 'page-hero';
    var h1 = document.createElement('h1');
    h1.textContent = a.title || '';
    hero.appendChild(h1);
    hero.appendChild(metaLine(a, true));

    var main = document.createElement('main');
    main.id = 'main';
    main.className = 'content-wrap narrow';
    var article = document.createElement('article');
    article.className = 'blog-article';
    if (a.language && a.language !== SITE_LANG) {
      article.lang = a.language;
      if (RTL.indexOf(String(a.language).split('-')[0]) !== -1) article.dir = 'rtl';
    }

    var img = a.hero_image_url || a.featured_image;
    if (img && /^https:\/\//.test(img)) {
      var figure = document.createElement('img');
      figure.className = 'blog-hero-img';
      figure.src = img;
      figure.alt = '';
      figure.loading = 'eager';
      article.appendChild(figure);
    }

    var body = document.createElement('div');
    body.className = 'blog-body';
    body.innerHTML = window.DOMPurify.sanitize(a.content_html || '', {
      FORBID_TAGS: ['style', 'iframe', 'form', 'input', 'button', 'textarea', 'select', 'object', 'embed', 'svg', 'math'],
      FORBID_ATTR: ['style'],
    });
    // Links out of the site open as normal links, without passing referrer opener.
    body.querySelectorAll('a[href]').forEach(function (link) {
      if (/^https?:\/\//i.test(link.getAttribute('href')) && link.hostname !== location.hostname) {
        link.rel = 'noopener noreferrer';
      }
    });
    // Tables scroll sideways on phones, like the rest of the site's tables.
    body.querySelectorAll('table').forEach(function (t) {
      var wrap = document.createElement('div');
      wrap.className = 'table-scroll';
      t.parentNode.insertBefore(wrap, t);
      wrap.appendChild(t);
    });
    insertToc(body);
    article.appendChild(body);
    article.appendChild(ctaBlock());
    main.appendChild(article);

    root.innerHTML = '';
    root.appendChild(hero);
    root.appendChild(main);
    root.removeAttribute('aria-busy');

    // Honour a #section link now that the headings exist.
    if (location.hash) {
      var target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (target) target.scrollIntoView();
    }
    return canonical;
  }

  // Table of contents: one link per <h2 id> except #faq, read from the
  // sanitised HTML. Placed right after the Key takeaways list, else on top.
  function insertToc(body) {
    var heads = Array.prototype.filter.call(body.querySelectorAll('h2[id]'), function (h) {
      return h.id && h.id !== 'faq';
    });
    if (!heads.length) return;
    var nav = document.createElement('nav');
    nav.className = 'toc';
    nav.setAttribute('aria-labelledby', 'toc-heading');
    var title = document.createElement('h2');
    title.id = 'toc-heading';
    title.textContent = 'Table of contents';
    nav.appendChild(title);
    var ol = document.createElement('ol');
    heads.forEach(function (h) {
      var li = document.createElement('li');
      var link = document.createElement('a');
      link.href = '#' + h.id;
      link.textContent = h.textContent;
      li.appendChild(link);
      ol.appendChild(li);
    });
    nav.appendChild(ol);

    var anchor = null;
    var first = body.querySelector('h2');
    if (first && !first.id && /key takeaways/i.test(first.textContent)) {
      var next = first.nextElementSibling;
      anchor = (next && /^(UL|OL)$/.test(next.tagName)) ? next : first;
    }
    if (anchor) anchor.parentNode.insertBefore(nav, anchor.nextSibling);
    else body.insertBefore(nav, body.firstChild);
  }

  function ctaBlock() {
    var s = document.createElement('section');
    s.className = 'blog-cta';
    s.innerHTML =
      '<h2>Get ShieldNav</h2>' +
      '<p>See recently reported crime along your route and around your drop-off before you leave. Crime-aware navigation for Chicagoland drivers.</p>' +
      '<div class="hero-actions" style="justify-content:flex-start">' +
      '<a class="store-badge plausible-event-name=App+Store+Click" data-placement="body" href="https://apps.apple.com/app/apple-store/id6809643112?pt=129410605&amp;ct=web-blog&amp;mt=8"><img src="/assets/images/app-store-badge.svg" alt="Download on the App Store" width="150" height="50" /></a>' +
      '<a class="store-badge play-badge plausible-event-name=Google+Play+Click" data-placement="body" href="https://play.google.com/store/apps/details?id=com.shieldnavllc.shieldnav&amp;referrer=utm_source%3Dweb-blog%26utm_medium%3Dorganic"><img src="/assets/images/google-play-badge.png" alt="Get it on Google Play" width="168" height="50" /></a>' +
      '</div>' +
      '<p>Free 7-day trial on iPhone and Android.</p>';
    return s;
  }

  // "By The ShieldNav Team · December 14, 2026 · 6 min read"
  function metaLine(a, withAuthor) {
    var p = document.createElement('p');
    p.className = 'meta';
    if (withAuthor) {
      p.appendChild(document.createTextNode('By '));
      var by = document.createElement('a');
      by.href = AUTHOR_URL;
      by.rel = 'author';
      by.textContent = 'The ShieldNav Team';
      p.appendChild(by);
      p.appendChild(document.createTextNode(' · '));
    }
    var date = a.published || (a.published_at || '').slice(0, 10);
    if (date) {
      var t = document.createElement('time');
      t.dateTime = date;
      t.textContent = formatDate(date);
      p.appendChild(t);
    }
    if (a.read_time) {
      p.appendChild(document.createTextNode((date ? ' · ' : '') + a.read_time + ' min read'));
    }
    return p;
  }

  function formatDate(iso) {
    var parts = String(iso).split('-');
    var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var mo = months[parseInt(parts[1], 10) - 1];
    if (!mo) return iso;
    return mo + ' ' + parseInt(parts[2], 10) + ', ' + parts[0];
  }

  // ── <head> ─────────────────────────────────────────────────────────────
  // The sync workflow already wrote these into blog/<slug>.html; this keeps
  // them right when an article changed since, and on the 404 fallback.
  function setHead(a, slug) {
    var canonical = SITE + '/blog/' + encodeURIComponent(slug);
    var desc = a.meta_description || '';
    document.title = a.title || document.title;
    setMeta('name', 'description', desc);
    setMeta('name', 'robots', 'index, follow');
    setMeta('property', 'og:type', 'article');
    setMeta('property', 'og:title', a.title || '');
    setMeta('property', 'og:description', desc);
    setMeta('property', 'og:url', canonical);
    setMeta('name', 'twitter:title', a.title || '');
    setMeta('name', 'twitter:description', desc);
    var link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = canonical;

    var ld = a.jsonLd;
    if (ld && typeof ld === 'object' && Object.keys(ld).length) {
      ld = withDefaults(ld, canonical);
      var s = document.getElementById('blog-jsonld');
      if (!s) {
        s = document.createElement('script');
        s.type = 'application/ld+json';
        s.id = 'blog-jsonld';
        document.head.appendChild(s);
      }
      s.textContent = JSON.stringify(ld).replace(/</g, '\\u003c');
    }
  }

  function withDefaults(ld, canonical) {
    ld = JSON.parse(JSON.stringify(ld));
    if (!ld.url) {
      ld.url = canonical;
      ld.mainEntityOfPage = { '@type': 'WebPage', '@id': canonical };
    }
    return ld;
  }

  function setMeta(attr, name, content) {
    var el = document.querySelector('meta[' + attr + '="' + name + '"]');
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, name);
      document.head.appendChild(el);
    }
    el.setAttribute('content', content);
  }

  // ── helpers ────────────────────────────────────────────────────────────
  function loadPurify() {
    if (window.DOMPurify) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = PURIFY_SRC;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('purify')); };
      document.head.appendChild(s);
    });
  }

  function mountOn404() {
    if (!document.querySelector('link[href="/assets/css/blog.css"]')) {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = '/assets/css/blog.css';
      document.head.appendChild(css);
    }
    var nf = document.querySelector('main.nf');
    var root = document.createElement('div');
    root.id = 'blog-root';
    nf.parentNode.replaceChild(root, nf);
    return root;
  }

  // A shell exists but HeyCatch no longer has the article (unpublished).
  function showGone(root) {
    setMeta('name', 'robots', 'noindex');
    document.title = 'Article not found — ShieldNav';
    root.innerHTML =
      '<header class="page-hero"><h1>Article not found</h1></header>' +
      '<main id="main" class="content-wrap narrow"><p class="blog-empty">This article is no longer available. See <a href="/blog/">all articles</a>.</p></main>';
  }
})();
