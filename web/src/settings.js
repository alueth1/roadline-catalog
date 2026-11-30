import { settings } from '@bridgething/client/settings';
import { CONFIG_KEY, searchPlaces } from './map-service.js';
import { navigationErrors } from './navigation.js';
import { DESTINATION, PARKING, TRIP_STATUS, SEND_WINDOW, parkingDetails, parseDoc, parseParking } from './trip-sync.js';

const element = id => document.getElementById(id);
const keyField = element('maps-key');
const keyStatus = element('key-status');
const tripStatus = element('trip-status');
const places = element('places');
let key = '';
let setupRevision = 0;
let searchRevision = 0;
let pendingId;
let pendingTimer;

function showParking(value) {
  const spot = parseParking(value);
  const link = element('parking-link');
  element('parking').textContent = spot
    ? [parkingDetails(spot), new Date(spot.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ')
    : 'Save a spot from Maps on the Car Thing.';
  link.hidden = !spot?.point;
  if (spot?.point) link.href = 'https://maps.apple.com/?ll=' + spot.point.lat + ',' + spot.point.lon + '&q=Parked%20Car';
}

function showStatus(value) {
  const receipt = parseDoc(value);
  if (!pendingId || receipt?.id !== pendingId) return;
  tripStatus.textContent = receipt.message;
  if (receipt.status !== 'pending') {
    pendingId = undefined;
    clearTimeout(pendingTimer);
  }
}

async function refresh() {
  const revision = ++setupRevision;
  try {
    const fields = await settings.config.list();
    if (revision === setupRevision) {
      key = fields.find(field => field.key === CONFIG_KEY)?.value || '';
      if (document.activeElement !== keyField) keyField.value = key;
    }
  } catch {
    if (revision === setupRevision) keyStatus.textContent = 'Connect the Car Thing in BridgeThing.';
  }
  void settings.doc.get(PARKING).then(entry => showParking(entry.value)).catch(() => {});
  if (pendingId) void settings.doc.get(TRIP_STATUS).then(entry => showStatus(entry.value)).catch(() => {});
}

element('setup').addEventListener('submit', async event => {
  event.preventDefault();
  const value = keyField.value.trim();
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  setupRevision++;
  try {
    if (value) await settings.config.set(CONFIG_KEY, value);
    else await settings.config.delete(CONFIG_KEY);
    key = value;
    keyStatus.textContent = value ? 'Key saved.' : 'Key cleared.';
  } catch {
    keyStatus.textContent = 'Could not save the key. Check the Car Thing connection.';
  } finally { button.disabled = false; }
});

async function send(place) {
  const id = globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2);
  const previous = pendingId;
  pendingId = id;
  tripStatus.textContent = 'Sending to the Car Thing…';
  clearTimeout(pendingTimer);
  try {
    await settings.doc.set(DESTINATION, JSON.stringify({ id, place, sentAt: Date.now() }));
    if (pendingId !== id) return;
    tripStatus.textContent = 'Sent. Keep Roadline open on the Car Thing.';
    pendingTimer = setTimeout(() => {
      pendingId = undefined;
      tripStatus.textContent = 'Roadline did not confirm the route. Open it on the Car Thing and try again.';
    }, SEND_WINDOW);
    const receipt = await settings.doc.get(TRIP_STATUS);
    showStatus(receipt.value);
  } catch {
    if (pendingId !== id) return;
    pendingId = undefined;
    clearTimeout(pendingTimer);
    tripStatus.textContent = previous ? 'Could not send the new destination. Check the Car Thing connection.' : 'Could not send. Connect the Car Thing in BridgeThing.';
  }
}

element('search').addEventListener('submit', async event => {
  event.preventDefault();
  const query = element('destination').value.trim();
  if (!query) return;
  const request = ++searchRevision;
  places.replaceChildren();
  if (!key) {
    tripStatus.textContent = 'Save a Stadia Maps API key below first.';
    return;
  }
  element('destination').blur();
  tripStatus.textContent = 'Searching…';
  try {
    const results = await searchPlaces(async url => {
      const response = await settings.fetch(String(url), { headers: { Authorization: 'Stadia-Auth ' + key }, timeoutMs: 14_000 });
      if (response.status === 401 || response.status === 403) throw new Error(navigationErrors.badKey);
      if (response.status === 429) throw new Error(navigationErrors.rateLimited);
      if (!response.ok) throw new Error(navigationErrors.mapOffline);
      return response.json();
    }, query);
    if (request !== searchRevision) return;
    tripStatus.textContent = results.length ? 'Tap a result to start directions.' : 'No matches. Try adding a city or ZIP code.';
    for (const place of results) {
      const button = document.createElement('button');
      button.textContent = place.name;
      if (place.address && place.address !== place.name) {
        const address = document.createElement('small');
        address.textContent = place.address;
        button.append(address);
      }
      button.onclick = () => void send(place);
      places.append(button);
    }
  } catch (error) {
    if (request === searchRevision) {
      tripStatus.textContent = Object.values(navigationErrors).includes(error.message) ? error.message : navigationErrors.mapOffline;
    }
  }
});

settings.onDocChanged((name, value) => {
  if (name === PARKING) showParking(value);
  if (name === TRIP_STATUS) showStatus(value);
});
settings.onRefresh(refresh);
void refresh();
