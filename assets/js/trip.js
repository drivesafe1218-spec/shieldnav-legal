// The live trip page. The link is /trip/#<secret>: browsers never send the part after # to a
// website, so GitHub Pages does not see it. This script sends it to one place, our own trip
// server, in the body of a POST so it stays out of request logs too.
//
// The arrival time comes first. The map loads separately, and if it fails the page still works.

const API = 'https://us-central1-drive-safe-vz7fh4.cloudfunctions.net/tripView';
const POLL_MS = 15000;
const STALE_MS = 60000;
const MAPLIBRE = '/assets/js/vendor/maplibre-gl-6.23.1/maplibre-gl.mjs';
const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
const ROUTE_CREDIT = 'Route © HERE';

const $ = (id) => document.getElementById(id);
const dark = matchMedia('(prefers-color-scheme: dark)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let token = readToken();
let trip = null;
let fetchedAt = 0;
let failing = false;
let pollTimer = 0;
let run = 0;
let map = null;

function readToken() {
  const m = location.hash.match(/^#([A-Za-z0-9_-]{22})$/);
  return m ? m[1] : null;
}

// ---- Words -------------------------------------------------------------------------------------

function clock(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function duration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return minutes + ' min';
  const rest = minutes % 60;
  return Math.floor(minutes / 60) + ' hr' + (rest ? ' ' + rest + ' min' : '');
}

function setText(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

function show(state, label, headline, detail) {
  // Read aloud on a change of state only, not every time a minute ticks over.
  if (document.body.dataset.state !== state && state !== 'loading') {
    $('announce').textContent = headline + '. ' + detail;
  }
  document.body.dataset.state = state;
  setText('label', label);
  setText('headline', headline);
  setText('detail', detail);
}

function pitch(title, text) {
  setText('pitch-title', title);
  setText('pitch-text', text);
}

function render() {
  if (!trip) {
    if (failing) show('loading', 'Live trip', 'Can’t load this trip', 'Check your connection. This page keeps trying.');
    return;
  }

  if (trip.status !== 'live') {
    document.body.removeAttribute('data-stale');
    $('open-app').hidden = true;
    setText('fresh', '');
    if (trip.status === 'arrived') show('arrived', 'Trip complete', 'Arrived at ' + clock(trip.endedAtMs), 'Their location is no longer shared.');
    else show('ended', 'Live trip', 'This trip has ended', 'Links stop working when a drive ends or the driver stops sharing.');
    pitch('Share your own drive', 'ShieldNav shows reported crime along your route, and lets people you trust follow you home. Try it free for 7 days.');
    document.title = $('headline').textContent + ' — ShieldNav';
    return;
  }

  // The server's clock, carried forward by this device's own stopwatch.
  const now = trip.serverNowMs + (performance.now() - fetchedAt);
  const age = now - trip.updatedAtMs;
  const name = trip.destination && trip.destination.name;
  const to = name ? 'To ' + name : 'Live trip';
  if (trip.arrivalMs) {
    // Shown on this device's clock, corrected if that clock is wrong.
    const left = trip.arrivalMs - now;
    show('live', to, clock(Date.now() + left), left < 60000 ? 'Arriving now' : 'Arriving in ' + duration(left));
    document.title = 'Arriving ' + $('headline').textContent + ' — ShieldNav';
  } else {
    show('live', to, 'Updating route', 'The arrival time will be back in a moment.');
    document.title = 'Live trip — ShieldNav';
  }

  const stale = age > STALE_MS;
  document.body.toggleAttribute('data-stale', stale);
  setText('fresh', stale ? 'Last updated ' + duration(age) + ' ago' : 'Live');
}

// ---- News --------------------------------------------------------------------------------------

async function poll() {
  clearTimeout(pollTimer);
  const mine = ++run;
  let next = null;
  try {
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      credentials: 'omit',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    next = await res.json();
  } catch (e) {
    // Keep what is on screen. Its age says how old it is.
  }
  if (mine !== run) return;
  failing = !next;
  if (next) {
    trip = next;
    fetchedAt = performance.now();
  }
  render();
  if (trip && trip.status === 'live') drawMap();
  if (trip && trip.status !== 'live') return endMap();
  if (!document.hidden) pollTimer = setTimeout(poll, POLL_MS);
}

function begin() {
  run++;
  clearTimeout(pollTimer);
  trip = null;
  failing = false;
  endMap();
  if (!token) {
    show('ended', 'Live trip', 'This link is incomplete', 'Open it again from the message you were sent.');
    pitch('Share your own drive', 'ShieldNav shows reported crime along your route, and lets people you trust follow you home. Try it free for 7 days.');
    return;
  }
  poll();
}

// ---- Map ---------------------------------------------------------------------------------------

// Google's encoded polyline format, 5 decimals. Same as firebase/functions/trip_share.js.
function decode(text) {
  const out = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => {
    let shift = 0, result = 0, byte;
    do {
      byte = text.charCodeAt(i++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < text.length) {
    lat += next();
    lng += next();
    out.push([lng / 1e5, lat / 1e5]);
  }
  return out;
}

function element(className, svg) {
  const el = document.createElement('div');
  el.className = className;
  el.innerHTML = svg;
  return el;
}

const CAR = '<svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="13.5" fill="currentColor" stroke="#fff" stroke-width="3"/><path d="M15 7l5.5 13.5L15 17.4 9.5 20.5z" fill="#fff"/></svg>';
const DOT = '<svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="11" fill="currentColor" stroke="#fff" stroke-width="4"/></svg>';
const PIN = '<svg viewBox="0 0 28 36"><path d="M14 35C9 27 2 21.5 2 13.5a12 12 0 0 1 24 0C26 21.5 19 27 14 35z" fill="currentColor"/><circle cx="14" cy="13.5" r="4.5" fill="#fff"/></svg>';

let mapLoading = null;
let car = null, carHasHeading = null, pin = null;
let following = true;
let slide = 0;

async function drawMap() {
  if (!map) {
    if (!mapLoading) mapLoading = createMap().catch((e) => { console.warn('Map unavailable', e); });
    return;
  }
  placeCar();
  placePin();
  drawRoute();
  if (following) frame();
}

async function createMap() {
  const gl = await import(MAPLIBRE);
  if (!trip || trip.status !== 'live') { mapLoading = null; return; }
  const m = new gl.Map({
    container: 'map',
    style: dark.matches ? STYLES.dark : STYLES.light,
    center: [trip.position.lng, trip.position.lat],
    zoom: 12,
    attributionControl: { compact: false, customAttribution: ROUTE_CREDIT },
    dragRotate: false,
    pitchWithRotate: false,
  });
  m.touchZoomRotate.disableRotation();
  m.gl = gl;
  map = m;
  // No map is better than two markers on a blank square. The next update tries again.
  m.on('error', () => {
    if (map !== m || m.styleArrived) return;
    document.body.setAttribute('data-nomap', '');
    endMap();
  });
  // Only a person moving the map stops it following; our own camera moves have no originalEvent.
  m.on('movestart', (e) => {
    if (!e.originalEvent) return;
    following = false;
    $('recenter').hidden = false;
  });
  // Also runs after a light/dark switch, which throws away the old style's layers.
  m.on('style.load', () => {
    m.styleArrived = true;
    document.body.removeAttribute('data-nomap');
    m.resize();
    drawRoute();
  });
  m.on('resize', () => { if (following) frame(true); });
  drawMap();
}

function endMap() {
  cancelAnimationFrame(slide);
  if (map) map.remove();
  map = mapLoading = car = pin = null;
  following = true;
  $('recenter').hidden = true;
}

function placeCar() {
  const to = [trip.position.lng, trip.position.lat];
  const heading = trip.position.heading;
  const hasHeading = heading !== null && heading !== undefined;
  if (!car || carHasHeading !== hasHeading) {
    if (car) car.remove();
    carHasHeading = hasHeading;
    car = new map.gl.Marker({ element: element('car', hasHeading ? CAR : DOT), rotationAlignment: 'map' })
      .setLngLat(to).addTo(map);
  }
  if (hasHeading) car.setRotation(heading);

  cancelAnimationFrame(slide);
  const from = car.getLngLat().toArray();
  const t0 = performance.now();
  if (calm.matches || document.hidden) { car.setLngLat(to); return; }
  const step = (t) => {
    const k = Math.min(1, Math.max(0, (t - t0) / 1200));
    const ease = k * (2 - k);
    if (!car) return;
    car.setLngLat([from[0] + (to[0] - from[0]) * ease, from[1] + (to[1] - from[1]) * ease]);
    if (k < 1) slide = requestAnimationFrame(step);
  };
  slide = requestAnimationFrame(step);
}

function placePin() {
  const at = trip.destination && trip.destination.point;
  if (!at) { if (pin) pin.remove(); pin = null; return; }
  if (!pin) pin = new map.gl.Marker({ element: element('pin', PIN), anchor: 'bottom' }).setLngLat([at.lng, at.lat]).addTo(map);
  pin.setLngLat([at.lng, at.lat]);
}

function drawRoute() {
  if (!map || !trip || trip.status !== 'live' || !map.style || !map.getStyle()) return;
  const data = {
    type: 'Feature', properties: {},
    geometry: { type: 'LineString', coordinates: trip.route ? decode(trip.route) : [] },
  };
  const source = map.getSource('route');
  if (source) { source.setData(data); return; }
  try {
    map.addSource('route', { type: 'geojson', data });
    // Over every road, under the place names. Some styles draw a few names before the roads.
    const layers = map.getStyle().layers;
    const label = layers[layers.findLastIndex((l) => l.type !== 'symbol') + 1];
    if (dark.matches) {
      // This style's own names are too dim to read.
      layers.filter((l) => l.type === 'symbol').forEach((l) => map.setPaintProperty(l.id, 'text-color', '#a5adb4'));
    }
    const layout = { 'line-cap': 'round', 'line-join': 'round' };
    const width = (w) => ['interpolate', ['linear'], ['zoom'], 8, w * 0.6, 16, w * 1.6];
    map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout,
      paint: { 'line-color': dark.matches ? '#0c0e10' : '#ffffff', 'line-width': width(8) } }, label && label.id);
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout,
      paint: { 'line-color': dark.matches ? '#4aa8ee' : '#0a6fb8', 'line-width': width(5) } }, label && label.id);
  } catch (e) {
    // The style is still loading; style.load calls this again.
  }
}

function frame(instant) {
  const bounds = new map.gl.LngLatBounds();
  bounds.extend([trip.position.lng, trip.position.lat]);
  if (trip.destination && trip.destination.point) bounds.extend([trip.destination.point.lng, trip.destination.point.lat]);
  if (trip.route) decode(trip.route).forEach((p) => bounds.extend(p));
  map.fitBounds(bounds, {
    padding: { top: 64, bottom: 48, left: 44, right: 44 }, maxZoom: 15.5,
    duration: instant || calm.matches ? 0 : 900,
  });
}

// ---- Page --------------------------------------------------------------------------------------

$('recenter').addEventListener('click', () => {
  following = true;
  $('recenter').hidden = true;
  if (map && trip && trip.status === 'live') frame();
});

dark.addEventListener('change', () => { if (map) map.setStyle(dark.matches ? STYLES.dark : STYLES.light); });

// A tap in Messages opens the app by itself. This is for the taps that end up here anyway.
const phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function setOpenLink() {
  $('open-app').hidden = !phone || !token;
  if (!token) return;
  // Android can fall back to the download page when the app is missing. iPhones can't.
  $('open-app').href = /Android/i.test(navigator.userAgent)
    ? 'intent://trip?t=' + token + '#Intent;scheme=drivesafe;package=com.shieldnavllc.shieldnav;' +
      'S.browser_fallback_url=' + encodeURIComponent('https://shieldnav.com/get/?utm_source=trip-share') + ';end'
    : 'drivesafe://trip?t=' + token;
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(pollTimer);
  else if (token && !(trip && trip.status !== 'live')) poll();
});
window.addEventListener('hashchange', () => { token = readToken(); setOpenLink(); begin(); });
setInterval(render, 1000);

setOpenLink();
begin();
