import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeviceMaps, parseDrivingRoute } from '../web/src/map-service.js';
import { createNavigation, createRoute, matchRoute, routeGuidance } from '../web/src/navigation.js';
import { createTripSync, DESTINATION, TRIP_STATUS } from '../web/src/trip-sync.js';

const start = { lat: 45, lon: -93 };
const turn = { lat: 45, lon: -92.998 };
const finish = { lat: 45.002, lon: -92.998, name: 'Park' };
const missed = { lat: 44.999, lon: -92.998 };
const stages = [
  { begin: 0, end: 1, instruction: 'Head east', durationS: 16, departure: true },
  { begin: 1, end: 2, instruction: 'Turn left onto Grand Avenue', durationS: 24 },
  { begin: 2, end: 2, instruction: 'Arrive at Park', durationS: 0 },
];

test('matches the driven position and keeps a turn visible until it has passed', () => {
  const route = createRoute([start, turn, finish], stages);
  const before = { lat: 45, lon: -92.99805 };
  const matched = matchRoute(route, before, 110);
  assert.ok(matched.away < .01);
  const nearing = routeGuidance(route, matched.along);
  assert.equal(nearing.instruction, stages[1].instruction);
  assert.ok(nearing.turnDistanceM < 5);
  assert.ok(nearing.remainingS > 24 && nearing.remainingS < 25);

  const after = matchRoute(route, { lat: 45.0002, lon: turn.lon }, matched.along, 2000);
  assert.equal(routeGuidance(route, after.along).instruction, 'Arrive at Park');
  assert.ok(matchRoute(route, missed, matched.along).away > 100);
});

test('reroutes only on two good off-route fixes and marks stale location', async () => {
  const requests = [];
  let onFix;
  let time = 1_000_000;
  let stopped = false;
  const service = {
    onConfigured: listener => listener(true),
    watch(listener) { onFix = listener; return () => { stopped = true; }; },
    async route(origin, destination) {
      requests.push([origin, destination]);
      return requests.length === 1 ? createRoute([start, turn, finish], stages)
        : createRoute([origin, { lat: origin.lat, lon: -92.996 }, finish],
          stages.map((step, index) => index === 1 ? { ...step, instruction: 'Turn left onto Pine Street' } : step));
    },
  };
  const navigation = createNavigation(service, () => time);
  function fix(point, accuracyM = 8) {
    time += 2000;
    onFix({ ...point, accuracyM, tsUnixS: time / 1000 });
  }
  navigation.setVisible(true);
  fix(start);
  await navigation.start(finish);
  assert.equal(navigation.get().guidance.instruction, stages[1].instruction);
  navigation.setVisible(false);
  assert.equal(stopped, false);
  fix(missed);
  fix(missed, 80);
  assert.equal(navigation.get().gps, 'stale');
  assert.equal(requests.length, 1);
  fix(missed);
  assert.equal(requests.length, 1);
  fix({ ...missed, lon: missed.lon + .00002 });
  assert.equal(navigation.get().status, 'rerouting');
  await Promise.resolve();
  assert.equal(requests.length, 2);
  assert.equal(navigation.get().status, 'navigating');
  assert.equal(navigation.get().guidance.instruction, 'Turn left onto Pine Street');
  time += 16_000;
  navigation.tick();
  assert.equal(navigation.get().gps, 'stale');
  navigation.stop();
  assert.equal(stopped, true);
  assert.equal(navigation.get().fix, null);
});

// This fixture uses Valhalla's signed, six-decimal-degree line encoding.
const response = { trip: { legs: [{
  shape: '_sqytA~rgkpD?_|B_|B?',
  maneuvers: stages.map((step, index) => ({
    begin_shape_index: step.begin, end_shape_index: step.end, instruction: step.instruction,
    time: step.durationS, type: [1, 15, 4][index],
  })),
}] } };

test('reads the provider’s route and attaches the device setting as an authorization header', async () => {
  const requests = [];
  let configChanged;
  const fakeKey = 'test-key';
  const client = {
    connectionState: 'closed',
    config: { onChanged(handler) { configChanged = handler; } },
    on() {},
    net: { async fetch({ request }) {
      requests.push(request);
      return { ok: true, response: { response: { status: 200, body: new TextEncoder().encode(JSON.stringify(response)) } } };
    } },
  };
  const route = parseDrivingRoute(response);
  assert.deepEqual(route.points, [start, turn, { lat: finish.lat, lon: finish.lon }]);
  assert.equal(route.steps[0].departure, true);
  assert.equal(routeGuidance(route, 0).maneuver, 15);
  assert.ok(route.distances.at(-1) > 0);
  const maps = createDeviceMaps(client);
  await assert.rejects(maps.route(start, finish), { code: 'badKey' });
  configChanged({ key: 'stadia_maps_key', value: fakeKey });
  assert.deepEqual(await maps.route(start, finish), route);
  assert.equal(requests[0].url, 'https://api.stadiamaps.com/route/v1');
  assert.equal(requests[0].method, 'POST');
  assert.deepEqual(requests[0].headers[0], { name: 'Authorization', value: 'Stadia-Auth ' + fakeKey });
  assert.equal(JSON.parse(new TextDecoder().decode(requests[0].body)).costing, 'auto');
});

test('a destination from the phone waits for a precise fix before routing', async () => {
  let onFix;
  let requested = 0;
  const navigation = createNavigation({
    onConfigured: listener => listener(true),
    watch(listener) { onFix = listener; return () => {}; },
    async route() { requested++; return createRoute([start, turn, finish], stages); },
  });
  await navigation.start(finish);
  assert.equal(navigation.get().status, 'waiting');
  onFix({ ...start, accuracyM: 100 });
  assert.equal(requested, 0);
  onFix({ ...start, accuracyM: 8 });
  await Promise.resolve();
  assert.equal(requested, 1);
  assert.equal(navigation.get().status, 'navigating');
});

test('the app ignores completed, stale, and duplicate phone destinations', async () => {
  const timestamp = Date.now();
  const makeCommand = (id, sentAt) => JSON.stringify({ id, sentAt, place: finish });
  const changes = [];
  const docs = new Map([
    [DESTINATION, makeCommand('previous', timestamp - 2)],
    [TRIP_STATUS, JSON.stringify({ id: 'previous', status: 'navigating' })],
  ]);
  let change;
  const sync = createTripSync({
    connectionState: 'open',
    on() {},
    doc: {
      async get({ key }) { return { ok: true, response: { value: docs.get(key) } }; },
      onChanged(listener) { change = listener; },
    },
  });
  sync.onDestination(value => changes.push(value));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(changes, []);
  for (const value of [makeCommand('stale', timestamp - 150_000), makeCommand('new', timestamp), makeCommand('new', timestamp)]) {
    change({ key: DESTINATION, value });
  }
  assert.deepEqual(changes, [{ id: 'new', place: finish }]);
});
