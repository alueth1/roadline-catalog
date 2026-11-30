import { clamp, text } from './model.js';
import { icon } from './icons.js';
import { navigationErrors } from './navigation.js';

const TILE = 256;
const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function mapPoint(point, zoom) {
  const size = TILE * 2 ** zoom;
  const sin = Math.sin(clamp(point.lat, -85.051129, 85.051129) * Math.PI / 180);
  return { x: (point.lon + 180) / 360 * size, y: (.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}

function distanceLabel(meters) {
  const miles = meters / 1609.344;
  return miles >= .15 ? (miles < 10 ? miles.toFixed(1) : Math.round(miles)) + ' mi'
    : Math.max(0, Math.round(meters * 3.28084 / 25) * 25) + ' ft';
}

function maneuverArrow(instruction) {
  if (/u.turn/i.test(instruction)) return '↶';
  if (/roundabout|traffic circle/i.test(instruction)) return '⟳';
  if (/\bleft\b/i.test(instruction)) return '↰';
  if (/\bright\b/i.test(instruction)) return '↱';
  if (/destination|arriv/i.test(instruction)) return '●';
  return '↑';
}

function mapCanvas(canvas, navigation, mapStatus) {
  const ctx = canvas.getContext('2d');
  const tiles = new Map();
  let pending = 0;
  let frame = 0;
  let zoom = 15;
  const redraw = () => { if (!frame && canvas.isConnected) frame = requestAnimationFrame(paint); };

  function tileAt(x, y) {
    const count = 2 ** zoom;
    if (y < 0 || y >= count) return null;
    const wrappedX = ((x % count) + count) % count;
    const id = [zoom, wrappedX, y].join('/');
    const cached = tiles.get(id);
    if (cached && (cached.loading || cached.bitmap || cached.retryAt > Date.now())) {
      if (cached.bitmap) { tiles.delete(id); tiles.set(id, cached); }
      return cached.bitmap;
    }
    if (pending >= 2) return null;
    const entry = { loading: true };
    tiles.set(id, entry);
    pending++;
    void navigation.tile(zoom, wrappedX, y).then(bytes => createImageBitmap(new Blob([bytes], { type: 'image/png' }))).then(bitmap => {
      entry.bitmap = bitmap;
    }).catch(() => { entry.retryAt = Date.now() + 30_000; }).finally(() => {
      entry.loading = false;
      pending--;
      for (const [key, evicted] of tiles) {
        if (tiles.size <= 42) break;
        if (evicted.loading) continue;
        evicted.bitmap?.close();
        tiles.delete(key);
      }
      redraw();
    });
    return null;
  }

  function paint() {
    frame = 0;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!canvas.isConnected || !width || !height) return;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const { fix, route, gps, configured } = navigation.get();
    const center = fix || route?.points[0];
    ctx.fillStyle = '#171e24';
    ctx.fillRect(0, 0, width, height);
    if (!center) {
      mapStatus.textContent = '';
      return;
    }
    const origin = mapPoint(center, zoom);
    const left = origin.x - width / 2;
    const top = origin.y - height / 2;
    const world = TILE * 2 ** zoom;
    const pixel = point => {
      const p = mapPoint(point, zoom);
      return [((p.x - origin.x + world * 1.5) % world) - world * .5 + width / 2, p.y - top];
    };

    let status = '';
    if (navigation.demo) {
      ctx.fillStyle = '#24382e';
      ctx.fillRect(width * .1, height * .12, width * .32, height * .26);
      for (const [shift, color, thickness] of [[0, '#29353e', 8], [45, '#42505a', 5]]) {
        ctx.beginPath();
        for (let x = -(left % 112) + shift; x < width; x += 112) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
        for (let y = -(top % 105) + shift; y < height; y += 105) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
        ctx.strokeStyle = color;
        ctx.lineWidth = thickness;
        ctx.stroke();
      }
    } else if (configured) {
      const visible = [];
      for (let x = Math.floor(left / TILE); x <= Math.floor((left + width) / TILE); x++) {
        for (let y = Math.floor(top / TILE); y <= Math.floor((top + height) / TILE); y++) { visible.push([x, y]); }
      }
      const centerRank = ([x, y]) => Math.hypot((x + .5) * TILE - origin.x, (y + .5) * TILE - origin.y);
      visible.sort((a, b) => centerRank(a) - centerRank(b));
      let drawn = 0;
      for (const [x, y] of visible) {
        const tile = tileAt(x, y);
        if (tile) {
          ctx.drawImage(tile, Math.round(x * TILE - left), Math.round(y * TILE - top), TILE, TILE);
          drawn++;
        }
      }
      if (!drawn) status = pending ? 'Loading map…' : 'Map tiles unavailable';
    }
    mapStatus.textContent = status;

    if (route) {
      ctx.beginPath();
      route.points.forEach((point, index) => { const xy = pixel(point); if (index) ctx.lineTo(...xy); else ctx.moveTo(...xy); });
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.strokeStyle = '#142b4c';
      ctx.lineWidth = 12;
      ctx.stroke();
      ctx.strokeStyle = '#548dff';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(...pixel(route.points.at(-1)), 8, 0, Math.PI * 2);
      ctx.fillStyle = '#fafcff';
      ctx.fill();
    }
    if (fix) {
      ctx.save();
      ctx.translate(...pixel(fix));
      const hasHeading = Number.isFinite(fix.headingDeg) && fix.headingDeg >= 0 && fix.speedMps > 1;
      ctx.beginPath();
      if (hasHeading) {
        ctx.rotate(fix.headingDeg * Math.PI / 180);
        ctx.moveTo(0, -14); ctx.lineTo(10, 11); ctx.lineTo(0, 6); ctx.lineTo(-10, 11); ctx.closePath();
      } else ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.strokeStyle = '#f7fbff';
      ctx.lineWidth = 3;
      ctx.fillStyle = gps === 'ready' ? '#2382f6' : '#697481';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  new ResizeObserver(redraw).observe(canvas);
  return { redraw, zoom(amount) { zoom = clamp(zoom + amount, 12, 18); redraw(); } };
}

const keys = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map(row =>
  '<div>' + Array.from(row, key => '<button type="button" data-map-key="' + key + '">' + key + '</button>').join('') + '</div>'
).join('');

export function createMapsView(navigation) {
  const element = document.createElement('section');
  element.className = 'maps-page';
  element.setAttribute('aria-label', 'Maps');
  element.innerHTML = `
    <div class="map-surface">
      <canvas aria-label="Live route map"></canvas><p class="map-tile-status" role="status"></p>
      <div class="map-zoom"><button type="button" data-map-zoom="1" aria-label="Zoom in">+</button><button type="button" data-map-zoom="-1" aria-label="Zoom out">−</button></div>
      <div class="map-credit">${navigation.demo ? 'Simulator map' : '<a href="https://stadiamaps.com/attribution/" target="_blank" rel="noopener">© Stadia Maps</a> <a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>'}</div>
    </div>
    <div class="map-sidebar">
      <div class="map-heading"><button type="button" class="key" data-action="back" aria-label="Back">${icon('back')}</button><h1>Maps</h1></div>
      <p class="map-setup" hidden>In the BridgeThing app on your iPhone, enter your Stadia Maps API key in Roadline’s app settings.</p>
      <div class="map-search" hidden>
        <form><input name="destination" type="search" aria-label="Destination" placeholder="Address or place" maxlength="180" autocomplete="off" spellcheck="false" ${navigation.demo ? '' : 'inputmode="none"'}><button type="submit" class="key" aria-label="Search destinations">${icon('search')}</button></form>
        <div class="map-results"></div><p class="map-search-status" role="status"></p>
      </div>
      <div class="map-guidance" hidden>
        <div class="map-instruction"><span class="map-arrow" aria-hidden="true"></span><strong class="map-turn-distance"></strong></div>
        <p class="map-turn" role="status"></p>
        <p class="map-destination"></p>
        <div class="map-summary"><div><strong data-map-eta></strong><small>Arrival</small></div><div><strong data-map-remaining></strong><small>Remaining</small></div></div>
        <button type="button" class="map-stop" data-map-stop data-dial>End route</button>
      </div>
      <p class="map-gps" role="status"></p>
    </div>
    <div class="map-keyboard" hidden>${keys}<div><button type="button" data-map-key=" ">Space</button><button type="button" data-map-key=",">,</button><button type="button" data-map-key="-">-</button><button type="button" data-map-key="backspace" aria-label="Delete character">⌫</button><button type="button" data-map-key="submit">Search</button></div></div>`;
  const query = selector => element.querySelector(selector);
  const canvas = mapCanvas(query('canvas'), navigation, query('.map-tile-status'));
  const form = query('form');
  const field = form.elements.destination;
  const keyboard = query('.map-keyboard');
  const searchStatus = query('.map-search-status');
  const resultPanel = query('.map-results');
  let places = [];
  let searchRevision = 0;

  function draw(state) {
    canvas.redraw();
    query('.map-setup').hidden = state.configured;
    query('.map-search').hidden = !state.configured || Boolean(state.destination);
    query('.map-guidance').hidden = !state.destination;
    query('.map-gps').textContent = state.configured && state.gps !== 'ready' && state.status !== 'arrived'
      ? state.gpsError || 'Waiting for iPhone GPS.' : '';
    if (!state.destination) return;
    const { guidance, status, error } = state;
    const live = status === 'navigating' && state.gps === 'ready' && guidance;
    query('.map-arrow').textContent = live ? maneuverArrow(guidance.instruction) : '';
    query('.map-turn-distance').textContent = live ? distanceLabel(guidance.turnDistanceM) : '';
    const instruction = ({ loading: 'Finding route…', rerouting: 'Recalculating route…',
      offroute: error || 'Off route. Finding a new route…', failed: error, arrived: 'You’ve arrived.' })[status];
    query('.map-turn').textContent = live ? guidance.instruction : instruction || 'Waiting for GPS.';
    query('.map-destination').textContent = state.destination.name;
    query('.map-summary').hidden = !live;
    if (live) {
      query('[data-map-eta]').textContent = clockFormat.format(Date.now() + guidance.remainingS * 1000);
      query('[data-map-remaining]').textContent = Math.ceil(guidance.remainingS / 60) + ' min · ' + distanceLabel(guidance.remainingM);
    }
    query('.map-stop').textContent = status === 'arrived' || status === 'failed' ? 'Done' : 'End route';
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const term = field.value.trim();
    if (!term) return;
    keyboard.hidden = true;
    field.blur();
    const request = ++searchRevision;
    resultPanel.replaceChildren();
    searchStatus.textContent = 'Searching…';
    try {
      const { gps, fix } = navigation.get();
      const results = await navigation.search(term, gps === 'ready' ? fix : null);
      if (request !== searchRevision) return;
      places = results;
      searchStatus.textContent = places.length ? '' : 'No matches. Try adding a city or ZIP code.';
      resultPanel.innerHTML = places.map((place, index) => '<button type="button" data-map-place="' + index + '" data-dial><strong>' + text(place.name) + '</strong>' +
        (place.address && place.address !== place.name ? '<small>' + text(place.address) + '</small>' : '') + '</button>').join('');
    } catch (error) {
      if (request === searchRevision) searchStatus.textContent = navigationErrors[error.code] || navigationErrors.mapOffline;
    }
  });
  field.addEventListener('focus', () => { if (!navigation.demo) keyboard.hidden = false; });
  keyboard.addEventListener('pointerdown', event => event.preventDefault());
  element.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    const { mapKey, mapZoom, mapPlace, mapStop } = target.dataset;
    if (mapZoom !== undefined) canvas.zoom(Number(mapZoom));
    if (mapStop !== undefined) { navigation.stop(); return; }
    if (mapPlace !== undefined) {
      if (navigation.get().gps !== 'ready') { searchStatus.textContent = 'Wait for a precise GPS fix before starting.'; return; }
      searchStatus.textContent = '';
      void navigation.start(places[Number(mapPlace)]);
    }
    if (mapKey === 'submit') form.requestSubmit();
    else if (mapKey === 'backspace') field.value = field.value.slice(0, -1);
    else if (mapKey !== undefined && field.value.length < field.maxLength) field.value += mapKey;
  });
  navigation.subscribe(draw);
  return {
    element,
    redraw: canvas.redraw,
    hideKeyboard() {
      if (keyboard.hidden) return false;
      keyboard.hidden = true;
      field.blur();
      return true;
    },
  };
}
