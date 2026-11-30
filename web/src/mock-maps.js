import { createRoute } from './navigation.js';

const origin = { lat: 44.970, lon: -93.155 };
const initialTurn = { lat: 44.970, lon: -93.1516 };
const park = { lat: 44.9734, lon: -93.1477, name: 'Como Park', address: 'Saint Paul, MN · Simulator' };
const missedTurn = { lat: 44.969, lon: -93.1515 };

export function createMockMaps() {
  let listener;
  let point = origin;
  let route;
  let traveled = 0;
  let afterMiss = false;

  function location(next) {
    point = next;
    listener?.({ ...point, accuracyM: 6, speedMps: 8, headingDeg: afterMiss ? 0 : 90, tsUnixS: Date.now() / 1000 });
  }

  return {
    demo: true,
    onConfigured: listener => listener(true),
    watch(onFix) {
      listener = onFix;
      location(point);
      return () => { listener = undefined; };
    },
    async search(text) {
      return /como|park|saint paul|st paul/i.test(text) ? [park] : [];
    },
    async route(start, destination) {
      const path = afterMiss ? [start, { lat: missedTurn.lat, lon: -93.149 }, { lat: park.lat, lon: -93.149 }, destination]
        : [start, initialTurn, { lat: park.lat, lon: initialTurn.lon }, destination];
      const turn = afterMiss ? 'Turn left onto Lexington Parkway' : 'Turn left onto Como Avenue';
      route = createRoute(path, [
        { begin: 0, end: 1, instruction: 'Head east', durationS: 31, departure: true },
        { begin: 1, end: 2, instruction: turn, durationS: 37 },
        { begin: 2, end: 3, instruction: 'Turn right toward Como Park', durationS: 28 },
        { begin: 3, end: 3, instruction: 'Arrive at Como Park', durationS: 0 },
      ]);
      traveled = 0;
      return route;
    },
    simulate(event) {
      if (event === 'miss' && route && !afterMiss) {
        afterMiss = true;
        location({ ...missedTurn, lat: missedTurn.lat - .00006 });
        location(missedTurn);
      } else if (event === 'advance' && route) {
        traveled = Math.min(route.distances.at(-1), traveled + 85);
        const index = Math.max(1, route.distances.findIndex(value => value >= traveled));
        const from = route.points[index - 1];
        const to = route.points[index];
        const fraction = (traveled - route.distances[index - 1]) / (route.distances[index] - route.distances[index - 1]);
        location({ lat: from.lat + (to.lat - from.lat) * fraction, lon: from.lon + (to.lon - from.lon) * fraction });
      }
    },
  };
}
