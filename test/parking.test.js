import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeviceParking, PARKING, parkingDetails, parseParking } from '../web/src/parking.js';

test('reads saved parking from previous versions, including ramp details without a GPS pin', () => {
  const spot = { savedAt: 1_750_000_000_000, level: -2, section: 'C', point: null };
  assert.deepEqual(parseParking(JSON.stringify(spot)), spot);
  assert.equal(parkingDetails(spot), 'Level B2 · Section C');
  const sectionOnly = { ...spot, level: null, section: 'H' };
  assert.deepEqual(parseParking(JSON.stringify(sectionOnly)), sectionOnly);
  assert.equal(parkingDetails(sectionOnly), 'Section H');
  assert.equal(parseParking(JSON.stringify({ ...spot, section: ['C'] })).section, '');
  assert.equal(parseParking('broken'), null);
});

test('requests one recent precise fix and syncs parking through the existing document', async () => {
  const timestamp = 1_750_000_000;
  const point = { lat: 45, lon: -93 };
  let fix = { ...point, accuracyM: 8, tsUnixS: timestamp };
  let value;
  const ok = response => ({ ok: true, response });
  const parking = createDeviceParking({
    geo: { getOnce: async options => {
      assert.deepEqual(options, { accuracy: 'fine', maxAgeS: 15 });
      return ok({ position: fix });
    } },
    doc: {
      async get({ key }) { assert.equal(key, PARKING); return ok({ value }); },
      async set({ key, value: next }) { assert.equal(key, PARKING); value = next; return ok({}); },
    },
  });
  const now = () => timestamp * 1000;
  assert.deepEqual(await parking.locate(now), point);
  fix = { ...fix, accuracyM: 75 };
  assert.equal(await parking.locate(now), null);
  fix = { ...fix, accuracyM: 8, tsUnixS: timestamp - 30 };
  assert.equal(await parking.locate(now), null);
  const spot = { savedAt: now(), level: 0, section: 'A', point };
  await parking.save(spot);
  assert.deepEqual(await parking.load(), spot);
});
