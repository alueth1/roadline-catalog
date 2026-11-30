import { clamp, text } from './model.js';
import { icon } from './icons.js';
import { navigationErrors } from './navigation.js';
import { parkingDetails } from './trip-sync.js';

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

function maneuverArrow(instruction, type) {
  if ([4, 5, 6].includes(type)) return '●';
  if ([12, 13].includes(type)) return '↶';
  if ([26, 27].includes(type)) return '⟳';
  if ([14, 15, 16, 19, 21, 24, 38].includes(type)) return '↰';
  if ([9, 10, 11, 18, 20, 23, 37].includes(type)) return '↱';
  if (Number.isInteger(type)) return '↑';
  if (/u.turn/i.test(instruction)) return '↶';
  if (/roundabout|traffic circle/i.test(instruction)) return '⟳';
  if (/\bleft\b/i.test(instruction)) return '↰';
  if (/\bright\b/i.test(instruction)) return '↱';
  if (/destination|arriv/i.test(instruction)) return '●';
  return '↑';
}

function mapCanvas(canvas, navigation, mapStatus, parkingPoint) {
  const ctx = canvas.getContext('2d');
  const tiles = new Map();
  let pending = 0;
  let frame = 0;
  let zoom = 15;
  let projection;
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
    const parked = parkingPoint();
    const center = fix || route?.points[0] || parked;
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
    const toPixel = ({ x, y }) => [((x - origin.x + world * 1.5) % world) - world * .5 + width / 2, y - top];
    const pixel = point => toPixel(mapPoint(point, zoom));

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
    if (mapStatus.textContent !== status) mapStatus.textContent = status;

    if (route) {
      if (projection?.route !== route || projection.zoom !== zoom) {
        projection = { route, zoom, points: route.points.map(point => mapPoint(point, zoom)) };
      }
      ctx.beginPath();
      projection.points.forEach((point, index) => { const xy = toPixel(point); if (index) ctx.lineTo(...xy); else ctx.moveTo(...xy); });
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
    } else projection = undefined;
    if (parked) {
      const [x, y] = pixel(parked);
      ctx.fillStyle = '#1c3150';
      ctx.fillRect(x + 10, y - 11, 22, 22);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('P', x + 16, y + 6);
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

const quickLevels = [-2, -1, 0, 1, 2, 3, 4, 5];
const sections = [...'ABCDEFGH'];
const levelLabel = level => level == null ? '—' : level < 0 ? 'B' + -level : String(level || 'G');

export function createMapsView(navigation, initialParking, saveParking) {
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
      <div class="map-heading"><button type="button" class="key" data-action="back" aria-label="Back">${icon('back')}</button><h1>Maps</h1><button type="button" class="chip" data-map-parking>Parking</button></div>
      <p class="map-setup" hidden>Add a Stadia Maps key in BridgeThing → Roadline settings.</p>
      <div class="map-search" hidden>
        ${navigation.demo ? '' : '<p class="map-phone-hint">Search here or start directions from Roadline settings on your iPhone.</p>'}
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
    <div class="map-keyboard" hidden>${keys}<div><button type="button" data-map-key=" ">Space</button><button type="button" data-map-key=",">,</button><button type="button" data-map-key="-">-</button><button type="button" data-map-key="backspace" aria-label="Delete character">⌫</button><button type="button" data-map-key="submit">Search</button></div></div>
    <section class="park-panel" aria-label="Parking" hidden>
      <div class="map-heading"><button type="button" class="key" data-action="back" aria-label="Back to maps">${icon('back')}</button><h1>Parking</h1></div>
      <p class="park-saved"></p>
      <div class="park-heading"><strong>Level</strong><div class="park-stepper"><button type="button" class="chip" data-park-step="-1" aria-label="One level lower">−</button><output></output><button type="button" class="chip" data-park-step="1" aria-label="One level higher">+</button></div></div>
      <div class="park-options" aria-label="Ramp level">${quickLevels.map(level => `<button type="button" class="chip" data-park-level="${level}" aria-pressed="false">${levelLabel(level)}</button>`).join('')}</div>
      <strong>Section</strong>
      <div class="park-options" aria-label="Ramp section">${sections.map(section => `<button type="button" class="chip" data-park-section="${section}" aria-pressed="false">${section}</button>`).join('')}</div>
      <div class="park-footer"><button type="button" class="chip" data-park-save>Save parking</button><p role="status" class="park-status"></p></div>
    </section>`;
  const query = selector => element.querySelector(selector);
  let savedParking = initialParking;
  const surface = query('.map-surface');
  const sidebar = query('.map-sidebar');
  const canvas = mapCanvas(query('canvas'), navigation, query('.map-tile-status'), () => savedParking?.point);
  const form = query('form');
  const field = form.elements.destination;
  const keyboard = query('.map-keyboard');
  const searchStatus = query('.map-search-status');
  const resultPanel = query('.map-results');
  const parkPanel = query('.park-panel');
  const parkSave = query('[data-park-save]');
  const parkStatus = query('.park-status');
  let level = null;
  let section = '';
  let places = [];
  let searchRevision = 0;

  function drawParking() {
    const location = savedParking?.point ? 'Location saved' : '';
    query('.park-saved').textContent = [location, parkingDetails(savedParking)].filter(Boolean).join(' · ') || 'No saved parking';
    query('.park-stepper output').textContent = levelLabel(level);
    for (const button of parkPanel.querySelectorAll('[data-park-level], [data-park-section]')) {
      button.setAttribute('aria-pressed', String(button.hasAttribute('data-park-level')
        ? level === Number(button.dataset.parkLevel) : section === button.dataset.parkSection));
    }
  }

  function setParking(spot) {
    savedParking = spot;
    drawParking();
    canvas.redraw();
  }

  function closeParking() {
    if (parkPanel.hidden) return false;
    parkPanel.hidden = true;
    surface.inert = sidebar.inert = false;
    query('[data-map-parking]').focus({ preventScroll: true });
    canvas.redraw();
    return true;
  }

  function draw(state) {
    if (!element.isConnected) return;
    canvas.redraw();
    query('.map-setup').hidden = state.configured;
    query('.map-search').hidden = !state.configured || Boolean(state.destination);
    query('.map-guidance').hidden = !state.destination;
    query('.map-gps').textContent = state.configured && state.gps !== 'ready' && !['waiting', 'arrived', 'failed'].includes(state.status)
      ? state.gpsError || 'Waiting for iPhone GPS.' : '';
    if (!state.destination) return;
    const { guidance, status, error } = state;
    const live = status === 'navigating' && state.gps === 'ready' && guidance;
    query('.map-arrow').textContent = live ? maneuverArrow(guidance.instruction, guidance.maneuver) : '';
    query('.map-turn-distance').textContent = live ? distanceLabel(guidance.turnDistanceM) : '';
    const instruction = ({ waiting: state.gpsError || 'Waiting for iPhone GPS.', loading: 'Finding route…', rerouting: 'Recalculating route…',
      offroute: error || 'Off route. Finding a new route…', failed: error, arrived: 'You’ve arrived.' })[status];
    const turn = live ? guidance.instruction : instruction || 'Waiting for GPS.';
    const turnLabel = query('.map-turn');
    if (turnLabel.textContent !== turn) turnLabel.textContent = turn;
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
    const { mapKey, mapZoom, mapPlace, mapStop, mapParking, parkStep, parkLevel, parkSection, parkSave: save } = target.dataset;
    if (mapParking !== undefined) {
      keyboard.hidden = true;
      level = null;
      section = '';
      parkStatus.textContent = '';
      parkPanel.hidden = false;
      surface.inert = sidebar.inert = true;
      drawParking();
      parkPanel.querySelector('button').focus({ preventScroll: true });
      return;
    }
    if (parkStep !== undefined || parkLevel !== undefined || parkSection !== undefined) {
      if (parkStep !== undefined) level = clamp((level ?? 0) + Number(parkStep), -9, 40);
      if (parkLevel !== undefined) level = level === Number(parkLevel) ? null : Number(parkLevel);
      if (parkSection !== undefined) section = section === parkSection ? '' : parkSection;
      drawParking();
      return;
    }
    if (save !== undefined) {
      const { fix, gps } = navigation.get();
      const point = gps === 'ready' && fix ? { lat: fix.lat, lon: fix.lon } : null;
      if (!point && level == null && !section) {
        parkStatus.textContent = 'Waiting for iPhone GPS. You can also select a level or section.';
        return;
      }
      const spot = { point, level, section, savedAt: Date.now() };
      parkSave.disabled = true;
      void saveParking(spot).then(outcome => {
        if (outcome !== 'failed') setParking(spot);
        parkStatus.textContent = outcome === 'failed' ? 'Could not save parking. Try again.'
          : outcome === 'local' ? 'Saved on the Car Thing. Phone sync is unavailable.'
          : point ? 'Parking saved.' : 'Ramp details saved. GPS unavailable.';
      }).finally(() => { parkSave.disabled = false; });
      return;
    }
    if (mapZoom !== undefined) canvas.zoom(Number(mapZoom));
    if (mapStop !== undefined) { navigation.stop(); return; }
    if (mapPlace !== undefined) {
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
    redraw: () => draw(navigation.get()),
    closeParking,
    setParking,
    hideKeyboard() {
      if (keyboard.hidden) return false;
      keyboard.hidden = true;
      field.blur();
      return true;
    },
  };
}
