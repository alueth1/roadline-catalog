import { clamp, fault, makeSignal } from './model.js';

const METERS_PER_DEGREE = 111_195;
const GPS_TIMEOUT = 15_000;
const REROUTE_INTERVAL = 10_000;
const radians = Math.PI / 180;
const longitudeDelta = value => ((value + 540) % 360) - 180;

export function validPoint(point) {
  return Number.isFinite(point?.lat) && Math.abs(point.lat) <= 90 &&
    Number.isFinite(point?.lon) && Math.abs(point.lon) <= 180;
}

function offset(point, origin) {
  return {
    x: longitudeDelta(point.lon - origin.lon) * Math.cos(origin.lat * radians) * METERS_PER_DEGREE,
    y: (point.lat - origin.lat) * METERS_PER_DEGREE,
  };
}

function distance(a, b) {
  const { x, y } = offset(a, b);
  return Math.hypot(x, y);
}

export function createRoute(points, maneuvers) {
  if (points.length < 2 || !points.every(validPoint)) throw fault('noRoute');
  const distances = [0];
  for (let index = 1; index < points.length; index++) {
    distances.push(distances.at(-1) + distance(points[index], points[index - 1]));
  }
  const steps = maneuvers.map(step => ({
    at: distances[step.begin],
    end: distances[step.end],
    instruction: step.instruction,
    maneuver: step.maneuver,
    durationS: Math.max(0, step.durationS),
    departure: step.departure,
  }));
  if (!distances.at(-1) || !steps.length || steps.some(step => !Number.isFinite(step.at) ||
    !Number.isFinite(step.end) || step.end < step.at || !step.instruction || !Number.isFinite(step.durationS))) {
    throw fault('noRoute');
  }
  return { points, distances, steps };
}

export function matchRoute(route, fix, previous, elapsedMs = 0) {
  let best;
  const lower = previous == null ? 0 : Math.max(0, previous - 65);
  const upper = previous == null ? 250 : previous + Math.max(130, elapsedMs * .055);
  for (let i = 1; i < route.points.length; i++) {
    const start = route.distances[i - 1];
    const end = route.distances[i];
    if (start > upper) break;
    if (end < lower || end === start) continue;
    const a = offset(route.points[i - 1], fix);
    const b = offset(route.points[i], fix);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = end - start;
    const fraction = clamp(-(a.x * dx + a.y * dy) / (dx * dx + dy * dy),
      Math.max(0, (lower - start) / length), Math.min(1, (upper - start) / length));
    const away = Math.hypot(a.x + dx * fraction, a.y + dy * fraction);
    const along = start + fraction * length;
    const score = away + (previous == null ? along * .035 : Math.abs(along - previous) * .045);
    if (!best || score < best.score) best = { away, along, score };
  }
  return best;
}

export function routeGuidance(route, along) {
  const remainingM = Math.max(0, route.distances.at(-1) - along);
  let seconds = 0;
  let next;
  for (const step of route.steps) {
    if (step.end > along && step.end > step.at) {
      seconds += step.durationS * (step.end - Math.max(step.at, along)) / (step.end - step.at);
    }
    if (!next && !step.departure && step.at >= along - 8) next = step;
  }
  const instruction = next?.instruction || route.steps.at(-1).instruction;
  return {
    instruction,
    maneuver: (next ?? route.steps.at(-1)).maneuver,
    turnDistanceM: next ? Math.max(0, next.at - along) : remainingM,
    remainingM,
    remainingS: seconds,
  };
}

export const navigationErrors = {
  permissionDenied: 'Allow precise location for BridgeThing on your iPhone.',
  notDeclared: 'Update Roadline to allow location access.',
  noGateway: 'Connect your iPhone to BridgeThing.',
  badKey: 'Check the Stadia Maps API key in BridgeThing.',
  rateLimited: 'Map service limit reached. Try again later.',
  noRoute: 'No driving route found.',
  mapOffline: 'Map service is unavailable. Try again.',
};

export function createNavigation(service, now = Date.now) {
  const state = makeSignal({
    configured: false, fix: null, gps: 'waiting', gpsError: '', destination: null,
    route: null, guidance: null, status: 'idle', error: '',
  });
  let visible = false;
  let stopWatch;
  let revision = 0;
  let lastGoodAt = null;
  let along;
  let offRoute = 0;
  let lastReroute = -Infinity;
  let waitUntil = 0;

  const update = info => state.publish({ ...state.get(), ...info });

  function syncWatch() {
    const current = state.get();
    const watch = visible || Boolean(current.destination && !['arrived', 'failed'].includes(current.status));
    if (watch && !stopWatch) {
      stopWatch = service.watch(acceptFix, code => update({ gps: 'stale', gpsError: navigationErrors[code] || 'Waiting for iPhone GPS.' }));
    } else if (!watch && stopWatch) {
      stopWatch();
      stopWatch = undefined;
      lastGoodAt = null;
      update({ fix: null, gps: 'waiting', gpsError: '' });
    }
  }

  function stop() {
    revision++;
    along = undefined;
    offRoute = 0;
    update({ destination: null, route: null, guidance: null, status: 'idle', error: '' });
    syncWatch();
  }

  service.onConfigured(configured => {
    if (configured === state.get().configured) return;
    update({ configured });
    if (configured || !state.get().destination) syncWatch();
    else stop();
  });

  async function calculate(destination, fix, rerouting = false) {
    const request = ++revision;
    if (!rerouting) {
      lastReroute = -Infinity;
      along = undefined;
    }
    offRoute = 0;
    update({ destination, route: rerouting ? state.get().route : null, guidance: null,
      status: rerouting ? 'rerouting' : 'loading', error: '' });
    try {
      const route = await service.route(fix, destination);
      if (request !== revision) return;
      along = undefined;
      update({ route, status: 'navigating' });
      const current = state.get();
      if (current.gps === 'ready') updateProgress(current.fix, 0);
    } catch (error) {
      if (request === revision) {
        update({ status: rerouting ? 'offroute' : 'failed', error: navigationErrors[error.code] || navigationErrors.mapOffline });
        syncWatch();
      }
    }
  }

  function updateProgress(fix, elapsedMs) {
    const { route, destination, status } = state.get();
    const match = matchRoute(route, fix, along, elapsedMs);
    if (!match || match.away > Math.max(36, fix.accuracyM * 1.5)) {
      offRoute++;
      if (offRoute < 2 && status !== 'offroute') return;
      if (now() - lastReroute >= REROUTE_INTERVAL) {
        lastReroute = now();
        void calculate(destination, fix, true);
      } else if (status !== 'offroute') update({ guidance: null, status: 'offroute' });
      return;
    }
    offRoute = 0;
    along = Math.max(along ?? 0, match.along);
    const guidance = routeGuidance(route, along);
    if (guidance.remainingM <= 36 && distance(fix, route.points.at(-1)) <= 38) {
      update({ guidance: null, status: 'arrived', error: '' });
      syncWatch();
    } else update({ guidance, status: 'navigating', error: '' });
  }

  function acceptFix(fix) {
    const current = state.get();
    const timestamp = now();
    if (!validPoint(fix) || !Number.isFinite(fix.accuracyM) || fix.accuracyM < 0) return;
    if (Number.isFinite(fix.tsUnixS) && (timestamp - fix.tsUnixS * 1000 > GPS_TIMEOUT ||
      (current.fix && fix.tsUnixS < current.fix.tsUnixS))) return;
    if (Number.isFinite(fix.tsUnixS) && fix.tsUnixS === current.fix?.tsUnixS &&
      fix.lat === current.fix.lat && fix.lon === current.fix.lon && fix.accuracyM === current.fix.accuracyM) return;
    if (fix.accuracyM > 55) {
      offRoute = 0;
      update({ fix, gps: 'stale', gpsError: 'Waiting for a more accurate GPS fix.' });
      return;
    }
    const elapsedMs = lastGoodAt == null ? 0 : timestamp - lastGoodAt;
    lastGoodAt = timestamp;
    update({ fix, gps: 'ready', gpsError: '' });
    if (current.status === 'waiting') void calculate(current.destination, fix);
    else if (current.route && ['navigating', 'offroute'].includes(current.status)) updateProgress(fix, elapsedMs);
  }

  return {
    subscribe: state.subscribe,
    get: state.get,
    search: (query, fix) => service.search(query, fix),
    tile: service.tile,
    demo: service.demo,
    start(destination) {
      const { configured, fix, gps } = state.get();
      if (!configured) {
        update({ destination, route: null, guidance: null, status: 'failed', error: navigationErrors.badKey });
        return;
      }
      if (gps !== 'ready') {
        revision++;
        waitUntil = now() + 45_000;
        update({ destination, route: null, guidance: null, status: 'waiting', error: '' });
        syncWatch();
        return;
      }
      return calculate(destination, fix);
    },
    stop,
    setVisible(next) {
      if (visible === next) return;
      visible = next;
      syncWatch();
    },
    tick() {
      if (state.get().status === 'waiting' && now() >= waitUntil) {
        update({ status: 'failed', error: state.get().gpsError || 'No precise iPhone location. Try again.' });
        syncWatch();
      }
      if (state.get().gps === 'ready' && now() - lastGoodAt > GPS_TIMEOUT) {
        offRoute = 0;
        update({ gps: 'stale', gpsError: 'GPS signal lost.' });
      }
    },
  };
}
