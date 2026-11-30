import { fault, makeSignal } from './model.js';
import { createRoute, validPoint } from './navigation.js';

export const CONFIG_KEY = 'stadia_maps_key';
const API = 'https://api.stadiamaps.com';
const TILES = 'https://tiles.stadiamaps.com';

function reply(result) {
  if (result.ok) return result.response;
  const error = result.error?.error ?? result.error;
  throw fault(typeof error === 'string' ? error : error?.type || 'mapOffline');
}

export function decodeRouteShape(shape) {
  if (typeof shape !== 'string') throw fault('noRoute');
  const points = [];
  let cursor = 0;
  let lat = 0;
  let lon = 0;
  function next() {
    let value = 0;
    for (let shift = 0; cursor < shape.length && shift <= 30; shift += 5) {
      const digit = shape.charCodeAt(cursor++) - 63;
      if (digit < 0 || digit > 63) break;
      value |= (digit & 31) << shift;
      if (digit < 32) return value & 1 ? ~(value >>> 1) : value >>> 1;
    }
    throw fault('noRoute');
  }
  while (cursor < shape.length) {
    lat += next();
    lon += next();
    points.push({ lat: lat / 1e6, lon: lon / 1e6 });
  }
  return points;
}

export function parseDrivingRoute(data) {
  const leg = data.trip?.legs?.[0];
  if (!leg || !Array.isArray(leg.maneuvers)) throw fault('noRoute');
  const points = decodeRouteShape(leg.shape);
  return createRoute(points, leg.maneuvers.map(step => ({
    begin: step.begin_shape_index,
    end: step.end_shape_index,
    instruction: step.instruction,
    maneuver: step.type,
    durationS: step.time,
    departure: [1, 2, 3].includes(step.type),
  })));
}

export async function searchPlaces(fetchJson, query, fix) {
  const url = new URL('/geocoding/v1/search', API);
  url.searchParams.set('text', query);
  url.searchParams.set('size', '5');
  if (fix) {
    url.searchParams.set('focus.point.lat', fix.lat);
    url.searchParams.set('focus.point.lon', fix.lon);
  }
  const response = await fetchJson(url);
  return (response.features || []).map(({ geometry, properties }) => {
    const [lon, lat] = geometry?.coordinates ?? [];
    return { lat, lon, name: properties?.name || properties?.label, address: properties?.label };
  }).filter(place => place.name && validPoint(place));
}

export function createDeviceMaps(client) {
  const configured = makeSignal(false);
  let key = '';
  let configRevision = 0;
  function setKey(value) {
    key = value?.trim() || '';
    if (configured.get() !== Boolean(key)) configured.publish(Boolean(key));
  }
  async function loadKey() {
    const request = ++configRevision;
    try {
      const result = reply(await client.config.get({ key: CONFIG_KEY }, { timeoutMs: 5000 }));
      if (request === configRevision) setKey(result.value);
    } catch { /* On reconnect, read the app setting again. */ }
  }
  client.config.onChanged(change => {
    if (change.key !== CONFIG_KEY) return;
    configRevision++;
    setKey(change.value);
  });
  client.on(event => {
    if (event.type === 'open') void loadKey();
  });
  if (client.connectionState === 'open') void loadKey();

  async function request(url, payload) {
    if (!key) throw fault('badKey');
    const headers = [{ name: 'Authorization', value: 'Stadia-Auth ' + key }];
    if (payload) headers.push({ name: 'Content-Type', value: 'application/json' });
    const { response } = reply(await client.net.fetch({ request: {
      url: String(url), method: payload ? 'POST' : 'GET', redirect: 'error', headers,
      ...(payload ? { body: new TextEncoder().encode(JSON.stringify(payload)) } : {}),
      timeoutMs: 14_000,
    } }, { timeoutMs: 16_000 }));
    if (response.status === 401 || response.status === 403) throw fault('badKey');
    if (response.status === 429) throw fault('rateLimited');
    if (payload && response.status === 400) throw fault('noRoute');
    if (response.status < 200 || response.status >= 300) throw fault('mapOffline');
    return response.body;
  }
  async function json(url, payload) {
    return JSON.parse(new TextDecoder().decode(await request(url, payload)));
  }

  return {
    onConfigured: configured.subscribe,
    watch(onFix, onError) {
      let finished = false;
      let generation = 0;
      let token;
      let retry;
      let retryDelay = 4000;
      const unwatch = value => void client.geo.unwatch({ token: value }).catch(() => {});
      async function subscribe() {
        if (finished || client.connectionState !== 'open') return;
        const request = ++generation;
        clearTimeout(retry);
        try {
          const watch = reply(await client.geo.watch({ accuracy: 'fine', minIntervalMs: 1000 }, { timeoutMs: 7000 }));
          if (finished || generation !== request) return unwatch(watch.token);
          token = watch.token;
          retryDelay = 4000;
          void client.geo.getOnce({ accuracy: 'fine', maxAgeS: 5 }, { timeoutMs: 6000 }).then(result => {
            if (!finished && generation === request && result.ok) onFix(result.response.position);
          }).catch(() => {});
        } catch (error) {
          if (finished || generation !== request) return;
          onError(error.code);
          retry = setTimeout(subscribe, retryDelay);
          retryDelay = Math.min(15_000, retryDelay * 2);
        }
      }
      const off = [
        client.geo.onPosition(onFix),
        client.geo.onErrorEvent(event => {
          const code = event.error?.type ?? event.error;
          if (code !== 'unknownToken') onError(code);
        }),
        client.on(({ type }) => {
          if (type === 'open') void subscribe();
          if (type === 'close') {
            token = undefined;
            generation++;
            clearTimeout(retry);
            onError('noGateway');
          }
        }),
      ];
      void subscribe();
      return () => {
        finished = true;
        clearTimeout(retry);
        for (const unsubscribe of off) unsubscribe();
        if (token) unwatch(token);
      };
    },
    search: (query, fix) => searchPlaces(json, query, fix),
    async route(origin, destination) {
      const point = ({ lat, lon }) => ({ lat, lon, type: 'break' });
      const payload = { locations: [point(origin), point(destination)], costing: 'auto', units: 'kilometers',
        directions_options: { language: 'en-US' } };
      return parseDrivingRoute(await json(API + '/route/v1', payload));
    },
    tile: (z, x, y) => request(TILES + '/tiles/alidade_smooth_dark/' + z + '/' + x + '/' + y + '.png'),
  };
}
