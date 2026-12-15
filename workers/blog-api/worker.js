// sn-blog: a read-only proxy from shieldnav.com to the HeyCatch blog API.
//
// shieldnav.com is a static GitHub Pages site, so it has no server code that
// could hold a secret. This Worker holds the HeyCatch blog key (Worker secret
// HEYCATCH_API_KEY, entered in the Cloudflare dashboard) and adds it to each
// request, so the key never appears in the repo or in page source.
//
// Routes (GET only):
//   /articles?limit=&offset=   -> https://api.heycatch.ai/v1/articles
//   /articles/<slug>           -> https://api.heycatch.ai/v1/articles/<slug>
//
// Answers are cached at the edge for 5 minutes (HeyCatch's guide: revalidate
// every 60-300 s). The last good answer is also kept for a day, and served if
// HeyCatch errors or times out, so the blog never goes blank on a hiccup.

const API_BASE = 'https://api.heycatch.ai/v1';
const FRESH_SECONDS = 300;
const STALE_SECONDS = 86400;
const TIMEOUT_MS = 8000;
const ALLOWED_ORIGINS = [
  'https://shieldnav.com',
  'https://www.shieldnav.com',
];

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), origin);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return withCors(json({ error: 'method_not_allowed' }, 405), origin);
    }

    const url = new URL(request.url);
    const upstream = upstreamPath(url);
    if (!upstream) return withCors(json({ error: 'not_found' }, 404), origin);
    if (!env.HEYCATCH_API_KEY) return withCors(json({ error: 'not_configured' }, 503), origin);

    // Cache keys carry no key, so rotating the key does not empty the cache.
    const freshKey = new Request('https://sn-blog.cache/fresh' + upstream);
    const staleKey = new Request('https://sn-blog.cache/stale' + upstream);
    const cache = caches.default;

    const cached = await cache.match(freshKey);
    if (cached) return withCors(cached, origin);

    let res;
    try {
      const sep = upstream.includes('?') ? '&' : '?';
      res = await fetch(API_BASE + upstream + sep + 'key=' + encodeURIComponent(env.HEYCATCH_API_KEY), {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      res = null;
    }

    if (res && (res.status === 200 || res.status === 404)) {
      const body = await res.text();
      const fresh = cacheable(body, res.status, FRESH_SECONDS);
      ctx.waitUntil(cache.put(freshKey, fresh.clone()));
      if (res.status === 200) ctx.waitUntil(cache.put(staleKey, cacheable(body, 200, STALE_SECONDS)));
      return withCors(fresh, origin);
    }

    // HeyCatch failed (timeout, 401/403, 429, 5xx): serve the last good copy if
    // we have one, else pass the status through so the page shows its empty state.
    const stale = await cache.match(staleKey);
    if (stale) return withCors(stale, origin);
    const status = res ? res.status : 504;
    return withCors(json({ error: 'upstream_error', status }, status >= 400 ? status : 502), origin);
  },
};

// Only the two documented HeyCatch routes pass through, with only the
// documented query parameters, so the Worker cannot be used as an open proxy.
function upstreamPath(url) {
  if (url.pathname === '/articles' || url.pathname === '/articles/') {
    const limit = clampInt(url.searchParams.get('limit'), 1, 50, 20);
    const offset = clampInt(url.searchParams.get('offset'), 0, 100000, 0);
    return '/articles?limit=' + limit + '&offset=' + offset;
  }
  const m = url.pathname.match(/^\/articles\/([^/]+)\/?$/);
  if (m) {
    let slug;
    try { slug = decodeURIComponent(m[1]); } catch (e) { return null; }
    if (!slug || slug.length > 200) return null;
    return '/articles/' + encodeURIComponent(slug);
  }
  return null;
}

function clampInt(v, min, max, dflt) {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

function cacheable(body, status, maxAge) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // TTL inside the Worker's edge cache; browsers get a shorter one in withCors.
      'Cache-Control': 'public, max-age=' + maxAge,
    },
  });
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function withCors(res, origin) {
  const out = new Response(res.body, res);
  if (ALLOWED_ORIGINS.includes(origin)) {
    out.headers.set('Access-Control-Allow-Origin', origin);
    out.headers.set('Vary', 'Origin');
  }
  out.headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  out.headers.set('X-Content-Type-Options', 'nosniff');
  if (out.status === 200 || out.status === 404) out.headers.set('Cache-Control', 'public, max-age=60');
  return out;
}
