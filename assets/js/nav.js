// Collapses the site nav into a Menu button on narrow screens. Without this
// script the links simply wrap, so the page still works if it fails to load.
(function () {
  var nav = document.querySelector('.site-nav.full');
  var toggle = nav && nav.querySelector('.nav-toggle');
  if (!toggle) return;
  nav.classList.add('js-collapsible');
  toggle.addEventListener('click', function () {
    var open = nav.classList.toggle('open');
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
})();

// Download bar for the marketing pages. On phones (<= 820px) it is a sticky
// bar along the bottom of the screen; on desktop the sticky top nav gets a
// "Download" button. The homepage ships both in its HTML so they exist at first
// paint; every other marketing page gets them from here. No JS: the page's own
// App Store badge is the fallback. Skipped on privacy, terms, legal,
// crime-disclaimer, waitlist and 404. /pricing/ added 2026-12-21 (HeyCatch Product fix). Runs BEFORE the ct=meta-ads rewrite below
// so the injected links get rewritten too.
(function () {
  var APP_URL = 'https://apps.apple.com/app/apple-store/id6809643112?pt=129410605&ct=website&mt=8';
  var PLAY_URL = 'https://play.google.com/store/apps/details?id=com.shieldnavllc.shieldnav&referrer=utm_source%3Dwebsite%26utm_medium%3Dweb';
  var isAndroid = /Android/i.test(navigator.userAgent);
  var path = location.pathname.replace(/index\.html$/, '').replace(/\/+$/, '') || '/';
  if (!/^\/(product|pricing|about|faq|support|contact)?$/.test(path)) return;
  document.body.classList.add('has-dl-bar');

  var nav = document.querySelector('.site-nav.full .nav-links');
  if (nav && !nav.querySelector('.nav-dl')) {
    var dl = document.createElement('a');
    dl.className = 'nav-dl';
    dl.href = '/#download';
    dl.setAttribute('data-placement', 'nav');
    dl.textContent = 'Download';
    nav.appendChild(dl);
  }

  var existing = document.querySelector('.dl-bar');
  if (existing) {
    // Homepage ships the bar in its HTML (App Store); swap the button on Android.
    var btn = existing.querySelector('.dl-bar-btn');
    if (isAndroid && btn) {
      btn.href = PLAY_URL;
      btn.className = 'dl-bar-btn plausible-event-name=Google+Play+Click';
      btn.textContent = 'Get it on Google Play';
    }
    return;
  }
  var bar = document.createElement('div');
  bar.className = 'dl-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Download ShieldNav');
  bar.innerHTML =
    '<img src="/assets/images/apple-touch-icon.png" width="40" height="40" alt="" />' +
    '<p class="dl-bar-text"><strong>ShieldNav</strong><span class="sr-only"> \u2014 </span><span>Free 7-day trial</span></p>' +
    (isAndroid
      ? '<a class="dl-bar-btn plausible-event-name=Google+Play+Click" data-placement="sticky-bar" href="' + PLAY_URL + '">Get it on Google Play</a>'
      : '<a class="dl-bar-btn plausible-event-name=App+Store+Click" data-placement="sticky-bar" href="' + APP_URL + '">Get on the App Store</a>');
  document.body.appendChild(bar);
})();

// Visitors from paid ads land with ?utm_source=meta (Meta) or ?utm_source=newsbreak (NewsBreak).
// Tag their App Store links ct=meta-ads / ct=newsbreak-ads (instead of ct=website, or ct=advertorial
// on /6-things/) and their Google Play links referrer=utm_source%3D<tag>%26utm_medium%3Dpaid
// (instead of website/web) so each store's console can tell the channels apart. Remembered for
// the visit so it survives clicking to other pages.
(function () {
  var TAGS = { meta: 'meta-ads', newsbreak: 'newsbreak-ads' };
  var tag = '';
  try {
    var src = new URLSearchParams(location.search).get('utm_source');
    if (src && Object.prototype.hasOwnProperty.call(TAGS, src)) {
      sessionStorage.setItem('sn_ct', TAGS[src]);
    }
    tag = sessionStorage.getItem('sn_ct') || '';
  } catch (e) { return; }
  if (tag !== 'meta-ads' && tag !== 'newsbreak-ads') return;
  document.querySelectorAll('a[href*="apps.apple.com"]').forEach(function (a) {
    a.href = a.href.replace('ct=website', 'ct=' + tag).replace('ct=advertorial', 'ct=' + tag);
  });
  document.querySelectorAll('a[href*="play.google.com"]').forEach(function (a) {
    a.href = a.href.replace('utm_source%3Dwebsite%26utm_medium%3Dweb', 'utm_source%3D' + tag + '%26utm_medium%3Dpaid')
      .replace('utm_source%3Dadvertorial%26utm_medium%3Dweb', 'utm_source%3D' + tag + '%26utm_medium%3Dpaid');
  });
})();

// "Blog" link in the main nav, shown only once HeyCatch has published at least
// one article (https://heycatch.ai/blog-agents.md). Asks the sn-blog Worker
// (cached there for 5 min) and remembers the answer for the visit. /blog/ is
// reachable either way.
(function () {
  var links = document.querySelector('.site-nav.full .nav-links');
  if (!links || links.querySelector('a[href="/blog/"]')) return;
  function add() {
    var a = document.createElement('a');
    a.href = '/blog/';
    a.textContent = 'Blog';
    var after = links.querySelector('a[href="/about/"]');
    if (after) after.parentNode.insertBefore(a, after.nextSibling);
    else links.insertBefore(a, links.firstChild);
  }
  var seen = null;
  try { seen = sessionStorage.getItem('sn_blog_has'); } catch (e) {}
  if (seen === '1') return add();
  if (seen === '0') return;
  if (!window.fetch) return;
  fetch('https://sn-blog.young-resonance-17ed.workers.dev/articles?limit=1', { credentials: 'omit' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      var has = !!(d && d.total > 0);
      try { sessionStorage.setItem('sn_blog_has', has ? '1' : '0'); } catch (e) {}
      if (has) add();
    })
    .catch(function () {});
})();
