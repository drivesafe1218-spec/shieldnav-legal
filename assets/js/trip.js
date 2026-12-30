// The live trip page. The link is /trip/#<secret>: browsers never send the part after # to a
// website, so GitHub Pages does not see it. This script sends it to one place, our own trip
// server, in the body of a POST so it stays out of request logs too.
//
// The arrival time comes first. The map loads separately, and if it fails the page still works.

const API = 'https://us-central1-drive-safe-vz7fh4.cloudfunctions.net/tripView';
const POLL_MS = 15000;
const STALE_MS = 60000;
const MAPLIBRE = '/assets/js/vendor/maplibre-gl-6.23.1/maplibre-gl.mjs';
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const IMAGES = '/assets/images/trip/';
// Public half of the key arrival alerts are signed with (firebase/functions/index.js in the app).
const ALERT_KEY = 'BKyL44VGts9Tgw4p6bqYhl-Iz2pAxt-tW_-YjTegHTbC8MSYOQHnuASGQV-dk3b-Crf7DcUYY1vRWW76aZbSAY0';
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
  renderIncidents();
  renderAlert();
}

function renderIncidents() {
  const { pins = [], sources = [], days } = trip.incidents || {};
  // Finding none is not shown: it can also mean nobody publishes data for this road.
  $('incidents').hidden = !pins.length;
  if (!pins.length) return;
  const count = pins.reduce((sum, pin) => sum + pin[2], 0);
  const period = !days ? '' : ' in the last ' + (days < 60 ? days + ' days' : Math.round(days / 30.4) + ' months');
  setText('incident-count', (count === 1 ? '1 reported incident' : count.toLocaleString() + ' reported incidents') +
    ' along the route ahead' + period);
  setText('source', sources.length ? (sources.length === 1 ? 'Source: ' : 'Sources: ') + sources.join(', ') : 'Data sources');
}

// ---- News --------------------------------------------------------------------------------------

function post(body) {
  return fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...body }),
    credentials: 'omit',
    signal: AbortSignal.timeout(10000),
  });
}

async function poll() {
  clearTimeout(pollTimer);
  const mine = ++run;
  let next = null;
  try {
    const res = await post({});
    if (!res.ok) throw new Error('HTTP ' + res.status);
    next = await res.json();
  } catch (e) {
    // Keep what is on screen. Its age says how old it is.
  }
  if (mine !== run) return;
  failing = !next;
  if (next) {
    if (trip && trip.status === 'live' && next.status !== 'live') tripOver(next.status);
    trip = next;
    fetchedAt = performance.now();
  }
  render();
  if (trip && trip.status === 'live') drawMap();
  if (trip && trip.status !== 'live') return endMap();
  if (!document.hidden) pollTimer = setTimeout(poll, POLL_MS);
}

function begin() {
  stopAlert();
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
  textTo = recallPhone();
  if (textTo) alert = 'text';
  else if (recallAlert()) alert = 'push';
  poll();
}

// ---- Arrival alert -----------------------------------------------------------------------------

// A text to the viewer's phone, once our server can send them (trip.texts). Otherwise, and for
// anyone who would rather not give a number: browsers that take push messages are told even when the
// page is closed, and the rest, which includes every iPhone browser, can stay open and make a sound.
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let alert = 'off'; // off, text, push, open
let textTo = ''; // The number a text was asked for.
let sound = null;
let wakeLock = null;

// Which trip this browser asked about, so a reload still says so. Not the whole secret.
const ALERT_MEMORY = 'trip-alert';
function rememberAlert(on) {
  try {
    if (on) localStorage.setItem(ALERT_MEMORY, token.slice(0, 8));
    else localStorage.removeItem(ALERT_MEMORY);
  } catch (e) { /* Private browsing. */ }
}
function recallAlert() {
  try {
    return canPush && Notification.permission === 'granted' && localStorage.getItem(ALERT_MEMORY) === token.slice(0, 8);
  } catch (e) { return false; }
}

// The number is kept in this tab only, so a reload can still say so and turn the text off.
const PHONE_MEMORY = 'trip-text';
function rememberPhone(number) {
  textTo = number;
  try {
    if (number) sessionStorage.setItem(PHONE_MEMORY, token.slice(0, 8) + number);
    else sessionStorage.removeItem(PHONE_MEMORY);
  } catch (e) { /* Private browsing. */ }
}
function recallPhone() {
  try {
    const saved = sessionStorage.getItem(PHONE_MEMORY) || '';
    return saved.startsWith(token.slice(0, 8)) ? saved.slice(8) : '';
  } catch (e) { return ''; }
}

function note(text) {
  setText('notify-note', text);
  $('notify-note').hidden = !text;
}

function renderAlert() {
  const button = $('notify');
  button.hidden = false;
  button.setAttribute('aria-pressed', String(alert !== 'off'));
  setText('notify-label', alert === 'off' ? 'Notify me when they arrive'
    : alert === 'text' ? 'We’ll text you when they arrive'
    : alert === 'push' ? 'We’ll notify you when they arrive' : 'Keeping this page open');
}

async function changePush(on) {
  if (on && await Notification.requestPermission() !== 'granted') {
    note('Notifications are blocked for this site. Allow them in your browser’s settings, then try again.');
    return;
  }
  // A browser's first ever alert can take half a minute to set up.
  if (on) note('Setting up the alert. Keep this page open until it’s done.');
  await navigator.serviceWorker.register('/trip/sw.js', { scope: '/trip/' });
  const worker = await navigator.serviceWorker.ready;
  const subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ALERT_KEY });
  const res = await post({ subscription, on });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  alert = on ? 'push' : 'off';
  rememberAlert(on);
  note(on ? 'You can close this page. If they stop sharing before they arrive, there is no alert.' : '');
}

function offerChoices(why) {
  const texts = Boolean(trip && trip.texts);
  $('text-form').hidden = !texts;
  textError('');
  $('use-browser').hidden = !texts || !canPush;
  // With texts there is one other way, not three: the app has its own button further down.
  $('stay-open').hidden = texts && canPush;
  $('use-app').hidden = texts;
  setText('choices-title', texts ? 'Rather not give your number?' : why);
  $('choices').hidden = false;
}

function textError(text) {
  setText('text-error', text);
  $('text-error').hidden = !text;
}

// "3125550123" however it was typed, or nothing.
function readPhone(text) {
  const digits = text.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) ? digits : '';
}

async function askForText() {
  const number = readPhone($('phone').value);
  if (!number) {
    textError('Enter a 10-digit US or Canadian mobile number.');
    $('phone').focus();
    return;
  }
  if (!$('agree').checked) {
    textError('Tick the box to agree to the text.');
    $('agree').focus();
    return;
  }
  textError('');
  $('text-send').disabled = true;
  let status = 0;
  try { status = (await post({ phone: number, on: true })).status; } catch (e) { /* No connection. */ }
  $('text-send').disabled = false;
  if (status === 200) {
    rememberPhone(number);
    alert = 'text';
    $('choices').hidden = true;
    note('One text to (' + number.slice(0, 3) + ') ' + number.slice(3, 6) + '-' + number.slice(6) +
      '. You can close this page. If they stop sharing before they arrive, there is no text.');
    renderAlert();
  } else if (status === 410) poll();
  else {
    textError({
      400: 'We can’t text that number. Enter a US or Canadian mobile number.',
      409: 'This trip already has as many texts as it can send. Pick another way below.',
      429: 'We can’t send more texts right now. Pick another way below.',
    }[status] || 'Couldn’t set up the text. Try again.');
  }
}

async function cancelText() {
  const res = await post({ phone: textTo, on: false });
  if (!res.ok && res.status !== 410) throw new Error('HTTP ' + res.status);
  rememberPhone('');
  alert = 'off';
  note('');
}

async function holdScreen() {
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { wakeLock = null; }
}

function stayOpen() {
  // Browsers only allow sound that started with a tap, so it is set up now, silently.
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio && !sound) sound = new Audio();
  if (sound) sound.resume();
  alert = 'open';
  $('choices').hidden = true;
  note('Leave this page on screen with your sound on. If they stop sharing before they arrive, there is no alert.');
  holdScreen();
  renderAlert();
}

function stopAlert() {
  if (wakeLock) wakeLock.release();
  wakeLock = null;
  alert = 'off';
  note('');
  $('choices').hidden = true;
}

function chime() {
  if (!sound) return;
  sound.resume();
  [0, 0.22, 0.44, 1.2, 1.42, 1.64].forEach((at, i) => {
    const start = sound.currentTime + 0.05 + at;
    const tone = sound.createOscillator();
    const volume = sound.createGain();
    tone.frequency.value = [659, 831, 988][i % 3];
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.5, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.6);
    tone.connect(volume).connect(sound.destination);
    tone.start(start);
    tone.stop(start + 0.65);
  });
}

function tripOver(status) {
  if (alert === 'open' && status === 'arrived') {
    chime();
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
  }
  rememberAlert(false);
  rememberPhone('');
  stopAlert();
}

$('notify').addEventListener('click', async () => {
  note('');
  if (alert === 'open') { stopAlert(); renderAlert(); return; }
  if (alert === 'text') {
    $('notify').disabled = true;
    try { await cancelText(); } catch (e) { note('Couldn’t turn the text off. Try again.'); }
    $('notify').disabled = false;
    renderAlert();
    return;
  }
  if (alert === 'off' && (trip.texts || !canPush)) {
    if (!$('choices').hidden) { $('choices').hidden = true; return; }
    offerChoices(iPhone ? 'iPhone browsers can’t send alerts from a page like this. Pick one:' : 'This browser can’t send alerts. Pick one:');
    return;
  }
  togglePush();
});

async function togglePush() {
  const button = $('notify');
  button.disabled = true;
  try {
    await changePush(alert === 'off');
  } catch (e) {
    console.warn('Alert unavailable', e);
    note('');
    if (alert === 'off') offerChoices('This browser couldn’t set up the alert. Pick one:');
    else note('Couldn’t turn the alert off. Try again.');
  }
  button.disabled = false;
  renderAlert();
}
$('use-browser').addEventListener('click', () => {
  $('choices').hidden = true;
  togglePush();
});
$('text-form').addEventListener('submit', (event) => {
  event.preventDefault();
  askForText();
});
$('stay-open').addEventListener('click', stayOpen);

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

function element(className, child) {
  const el = document.createElement('div');
  el.className = className;
  el.append(child);
  return el;
}

function picture(name) {
  const img = new Image();
  img.src = IMAGES + name + '.png';
  img.alt = '';
  return img;
}

// The app's map colors, put on a free map: same land, water, parks and roads, day and night.
const COLORS = {
  light: {
    land: '#dfedf9', built: '#d6e6f5', water: '#97dafe', park: '#b7eae2', path: '#d0dfee',
    minor: '#c5d8ec', major: '#bcd1f1', majorEdge: '#a7c1e2', motorway: '#a3b4d2', motorwayEdge: '#7f92b5',
    rail: '#cbd8e6', border: '#8fa3bd', ink: '#33475b', halo: '#f4f9fe',
  },
  dark: {
    land: '#1e2c37', built: '#253642', water: '#1e496d', park: '#2f3a35', path: '#2a3a46',
    minor: '#364552', major: '#4a5a69', majorEdge: '#2a3944', motorway: '#6b7f90', motorwayEdge: '#1b2832',
    rail: '#2c3b47', border: '#5d6f7f', ink: '#c3ced8', halo: '#17232d',
  },
};

function paint(layer, c) {
  const id = layer.id;
  const color = {
    background: () => ({ 'background-color': c.land }),
    fill: () => {
      if (id === 'building') return { 'fill-color': c.built, 'fill-outline-color': c.minor };
      if (/water/.test(id)) return { 'fill-color': c.water };
      if (/park|wood/.test(id)) return { 'fill-color': c.park };
      return { 'fill-color': /residential|aeroway/.test(id) ? c.built : c.land };
    },
    line: () => ({ 'line-color':
      /waterway/.test(id) ? c.water
        : /motorway/.test(id) ? (/casing/.test(id) ? c.motorwayEdge : c.motorway)
          : /major/.test(id) ? (/casing/.test(id) ? c.majorEdge : c.major)
            : /minor/.test(id) ? c.minor
              : /dashline/.test(id) ? c.land
                : /rail/.test(id) ? c.rail
                  : /boundary/.test(id) ? c.border
                    : /pier/.test(id) ? c.land : c.path }),
    // The signs on numbered roads keep their own colors.
    symbol: () => /shield/.test(id) ? {} : { 'text-color': c.ink, 'text-halo-color': c.halo },
  }[layer.type];
  return color ? { ...layer, paint: { ...layer.paint, ...color() } } : layer;
}

let baseStyle = null;
async function mapStyle() {
  if (!baseStyle) {
    const res = await fetch(STYLE, { credentials: 'omit' });
    if (!res.ok) throw new Error('Map style HTTP ' + res.status);
    baseStyle = await res.json();
  }
  const colors = dark.matches ? COLORS.dark : COLORS.light;
  return { ...baseStyle, layers: baseStyle.layers.map((layer) => paint(layer, colors)) };
}

let mapLoading = null;
let car = null, carLook = null, pin = null;
let following = true;
let slide = 0;

async function drawMap() {
  if (!map) {
    if (!mapLoading) {
      mapLoading = createMap().catch((e) => {
        console.warn('Map unavailable', e);
        // No map is better than a blank square. The next update tries again.
        document.body.setAttribute('data-nomap', '');
        mapLoading = null;
      });
    }
    return;
  }
  placeCar();
  placePin();
  drawRoute();
  drawIncidents();
  if (following) frame();
}

async function createMap() {
  const [gl, style] = await Promise.all([import(MAPLIBRE), mapStyle()]);
  if (!trip || trip.status !== 'live') { mapLoading = null; return; }
  const m = new gl.Map({
    container: 'map',
    style,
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
  m.setMissingStyleImageResolver((id) => {
    const pin = id.match(/^pin-(\d+)-(\d)-(\d)$/);
    if (pin && !m.hasImage(id)) m.addImage(id, incidentImage(...pin.slice(1).map(Number)), { pixelRatio: 3 });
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
    placePin();
    drawRoute();
    drawIncidents();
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
  // The driver's own arrow from the app. Once the position is old it no longer points anywhere, so
  // it turns into a gray dot, as in the app.
  const old = document.body.hasAttribute('data-stale');
  const { style, color } = trip.arrow || { style: 'faceted', color: 'blue' };
  const arrow = !old && heading !== null && heading !== undefined;
  const look = arrow ? 'arrow-' + style + '-' + color : old ? 'dot old' : 'dot';
  const from = car ? car.getLngLat().toArray() : to;
  if (look !== carLook || !car) {
    if (car) car.remove();
    carLook = look;
    const shape = arrow ? picture(look) : document.createElement('div');
    if (!arrow) shape.className = look;
    car = new map.gl.Marker({ element: element('car', shape) }).setLngLat(from).addTo(map);
    car.getElement().style.zIndex = 2;
  }
  if (arrow) car.getElement().firstChild.style.transform = 'rotate(' + heading + 'deg)';

  cancelAnimationFrame(slide);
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
  if (!pin) {
    // The tip is 92% of the way down the picture; the rest is its shadow.
    pin = new map.gl.Marker({ element: element('pin', picture(dark.matches ? 'pin-dark' : 'pin-light')), anchor: 'bottom', offset: [0, 39 * 0.08] })
      .setLngLat([at.lng, at.lat]).addTo(map);
    pin.getElement().style.zIndex = 1;
  }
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
    const layout = { 'line-cap': 'round', 'line-join': 'round' };
    const width = (w) => ['interpolate', ['linear'], ['zoom'], 8, w * 0.6, 16, w * 1.6];
    map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout,
      paint: { 'line-color': dark.matches ? 'rgba(255,255,255,0.72)' : 'rgba(16,21,26,0.58)', 'line-width': width(6.6) } }, label && label.id);
    map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout,
      paint: { 'line-color': '#1890e4', 'line-width': width(4.8) } }, label && label.id);
  } catch (e) {
    // The style is still loading; style.load calls this again.
  }
}

// Incident pins, the same shapes and colors as in the app (crime_cluster_image.dart and
// crime_map_marker_image.dart): shape and color both say how serious, a circle with a number is
// several reports in one place, colored by most of them, with the worst one on its corner.
const SEVERITY = { 1: '#ffff00', 2: '#ff8c00', 3: '#ff0000' };

function outline(ctx, severity, x, y, r) {
  ctx.beginPath();
  if (severity === 3) {
    r *= 1.22;
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.866, y + r / 2);
    ctx.lineTo(x - r * 0.866, y + r / 2);
  } else if (severity === 2) {
    r *= 1.18;
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
  } else {
    ctx.arc(x, y, r, 0, 2 * Math.PI);
  }
  ctx.closePath();
}

function incidentImage(count, common, worst) {
  const size = count === 1 ? 64 : 96;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const mid = size / 2;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = count === 1 ? 2 : 2.4;
  ctx.lineJoin = 'round';
  const shape = (severity, x, y, r, alpha) => {
    outline(ctx, severity, x, y, r);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = SEVERITY[severity];
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
  };
  if (count === 1) {
    shape(worst, mid, mid, mid * 0.58, 0.88);
  } else {
    const r = mid * 0.6;
    outline(ctx, 1, mid, mid, r);
    ctx.globalAlpha = 0.88;
    ctx.fillStyle = SEVERITY[common];
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    if (worst > 1) shape(worst, mid + r * 0.85, mid - r * 0.85, mid * 0.34 / (worst === 3 ? 1.22 : 1.18), worst === common ? 0.88 : 1);
    ctx.fillStyle = common === 3 ? '#fff' : '#000';
    ctx.font = '700 ' + (count > 99 ? 22 : 26) + 'px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(count > 99 ? '99+' : String(count), mid, mid + 1);
  }
  return ctx.getImageData(0, 0, size, size);
}

function drawIncidents() {
  if (!map || !trip || trip.status !== 'live' || !map.getSource('route')) return;
  const pins = (trip.incidents && trip.incidents.pins) || [];
  const data = {
    type: 'FeatureCollection',
    features: pins.map(([lat, lng, count, common, worst]) => ({
      type: 'Feature', properties: { count, common, worst }, geometry: { type: 'Point', coordinates: [lng, lat] },
    })),
  };
  const source = map.getSource('incidents');
  if (source) { source.setData(data); return; }

  // Zoomed out, neighbors are drawn as one so the route stays visible. At street level the pins are
  // the app's own.
  const ofSeverity = (n) => ['+', ['case', ['==', ['get', 'common'], n], ['get', 'count'], 0]];
  map.addSource('incidents', {
    type: 'geojson', data, cluster: true, clusterRadius: 44, clusterMaxZoom: 15,
    clusterProperties: {
      count: ['+', ['get', 'count']],
      worst: ['max', ['get', 'worst']],
      severe: ofSeverity(3), moderate: ofSeverity(2), minor: ofSeverity(1),
    },
  });
  const common = ['case',
    ['!', ['has', 'cluster']], ['get', 'common'],
    ['all', ['>=', ['get', 'severe'], ['get', 'moderate']], ['>=', ['get', 'severe'], ['get', 'minor']]], 3,
    ['>=', ['get', 'moderate'], ['get', 'minor']], 2,
    1];
  map.addLayer({
    id: 'incidents', type: 'symbol', source: 'incidents',
    layout: {
      // Drawn on demand by the missing image resolver.
      'icon-image': ['concat', 'pin-', ['min', ['get', 'count'], 100], '-', common, '-', ['get', 'worst']],
      'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-padding': 0,
      'symbol-sort-key': ['get', 'worst'],
    },
  });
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

dark.addEventListener('change', async () => {
  if (pin) pin.remove();
  pin = null;
  if (map) map.setStyle(await mapStyle());
});

// A tap in Messages opens the app by itself. This is for the taps that end up here anyway.
const phone = iPhone || /Android/i.test(navigator.userAgent);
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
  if (!document.hidden && alert === 'open') holdScreen(); // Leaving the page let go of it.
  if (document.hidden) clearTimeout(pollTimer);
  else if (token && !(trip && trip.status !== 'live')) poll();
});
window.addEventListener('hashchange', () => { token = readToken(); setOpenLink(); begin(); });
setInterval(render, 1000);

setOpenLink();
begin();
