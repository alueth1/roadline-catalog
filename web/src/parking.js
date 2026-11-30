export const PARKING = 'roadline.parking.v1';
export const PARKING_SECTIONS = Object.freeze([...'ABCDEFGH']);
const MAX_AGE_S = 15;
const MAX_ACCURACY_M = 55;

function validPoint(point) {
  return Number.isFinite(point?.lat) && Math.abs(point.lat) <= 90 &&
    Number.isFinite(point?.lon) && Math.abs(point.lon) <= 180;
}

export function parseParking(value) {
  let spot;
  try { spot = JSON.parse(value); } catch { return null; }
  if (!spot || !Number.isFinite(spot.savedAt) || !Number.isFinite(new Date(spot.savedAt).getTime())) return null;
  const point = validPoint(spot.point) ? { lat: spot.point.lat, lon: spot.point.lon } : null;
  const level = Number.isInteger(spot.level) && spot.level >= -9 && spot.level <= 40 ? spot.level : null;
  const section = PARKING_SECTIONS.includes(spot.section) ? spot.section : '';
  return { savedAt: spot.savedAt, point, level, section };
}

export const levelLabel = level => level == null ? '—' : level < 0 ? 'B' + -level : String(level || 'G');

export function parkingDetails(spot) {
  return [spot?.level != null && 'Level ' + levelLabel(spot.level), spot?.section && 'Section ' + spot.section]
    .filter(Boolean).join(' · ');
}

export function createDeviceParking(client) {
  const options = { timeoutMs: 5000 };
  return {
    async locate(now = Date.now) {
      const result = await client.geo.getOnce({ accuracy: 'fine', maxAgeS: MAX_AGE_S }, { timeoutMs: 6500 });
      if (!result.ok) return null;
      const fix = result.response.position;
      if (!validPoint(fix) || !Number.isFinite(fix.accuracyM) || fix.accuracyM < 0 || fix.accuracyM > MAX_ACCURACY_M ||
        !Number.isFinite(fix.tsUnixS) || Math.abs(now() / 1000 - fix.tsUnixS) > MAX_AGE_S) return null;
      return { lat: fix.lat, lon: fix.lon };
    },
    async load() {
      const result = await client.doc.get({ key: PARKING }, options);
      if (!result.ok) throw new Error('Could not load parking');
      return parseParking(result.response.value);
    },
    async save(spot) {
      const result = await client.doc.set({ key: PARKING, value: JSON.stringify(spot) }, options);
      if (!result.ok) throw new Error('Could not sync parking');
    },
    onConnect(handler) {
      client.on(event => {
        if (event.type === 'open') void handler();
      });
      if (client.connectionState === 'open') void handler();
    },
  };
}
