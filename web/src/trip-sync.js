import { validPoint } from './navigation.js';

export const DESTINATION = 'roadline.destination.v1';
export const TRIP_STATUS = 'roadline.trip-status.v1';
export const PARKING = 'roadline.parking.v1';
export const SEND_WINDOW = 120_000;

export function parseDoc(value) {
  try { return JSON.parse(value); } catch { return null; }
}

export function parseParking(value) {
  const spot = parseDoc(value);
  if (!spot || !Number.isFinite(spot.savedAt)) return null;
  const point = validPoint(spot.point) ? spot.point : null;
  const level = Number.isInteger(spot.level) && spot.level >= -9 && spot.level <= 40 ? spot.level : null;
  const section = /^[A-H]$/.test(spot.section) ? spot.section : '';
  return { savedAt: spot.savedAt, point, level, section };
}

export function parkingDetails(spot) {
  if (!spot) return '';
  const level = spot.level == null ? '' : spot.level < 0 ? 'Level B' + -spot.level : 'Level ' + (spot.level || 'G');
  return [level, spot.section && 'Section ' + spot.section].filter(Boolean).join(' · ');
}

export function createTripSync(client) {
  const options = { timeoutMs: 5000 };
  async function get(key) {
    const result = await client.doc.get({ key }, options);
    if (result.ok) return result.response.value;
    throw new Error('BridgeThing could not read ' + key);
  }
  async function set(key, data) {
    const result = await client.doc.set({ key, value: JSON.stringify(data) }, options);
    if (!result.ok) throw new Error('BridgeThing could not save ' + key);
  }
  function onConnect(handler) {
    client.on(event => {
      if (event.type === 'open') void handler();
    });
    if (client.connectionState === 'open') void handler();
  }
  function onDestination(handler) {
    let latest;
    function receive(raw) {
      const command = parseDoc(raw);
      const now = Date.now();
      if (typeof command?.id !== 'string' || !Number.isFinite(command.sentAt) || command.sentAt > now + 10_000 ||
        command.sentAt < now - SEND_WINDOW || (latest && command.sentAt <= latest.sentAt) ||
        !validPoint(command.place) || typeof command.place.name !== 'string' || !command.place.name.trim()) return;
      latest = command;
      handler({ id: command.id, place: { lat: command.place.lat, lon: command.place.lon, name: command.place.name.slice(0, 180) } });
    }
    async function restore() {
      try {
        const [previous, command] = await Promise.all([get(TRIP_STATUS), get(DESTINATION)]);
        const last = parseDoc(previous);
        if (last?.status === 'pending' || last?.id !== parseDoc(command)?.id) receive(command);
      } catch { /* Try again when the device connection opens. */ }
    }
    client.doc.onChanged(change => {
      if (change.key === DESTINATION) receive(change.value);
    });
    onConnect(restore);
  }
  return { get, set, onConnect, onDestination };
}
