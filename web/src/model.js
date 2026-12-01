export const VERSION = '0.9.1';
export const STATUS = Object.freeze({
  connecting: 'Connecting',
  offline: 'iPhone disconnected',
  auth: 'Spotify sign-in needed',
  network: 'Connection interrupted',
  ready: 'iPhone connected',
});

export const PARKING_PRESET = { kind: 'screen', name: 'Parking', page: 'parking' };
export const STARTING_PRESETS = [
  null,
  { kind: 'screen', name: 'Liked Songs', page: 'liked' },
  null,
  PARKING_PRESET,
];

export const PLAYLIST_ORDERS = { source: 'Spotify order', ascending: 'A–Z', descending: 'Z–A' };

const STORAGE_KEY = 'roadline.preferences.v1';

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function text(value) {
  const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, match => escaped[match]);
}

export function durationLabel(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function position(state, now = Date.now()) {
  if (state.status !== 'ready' || !state.track) return 0;
  const elapsed = state.playing ? Math.max(0, now - state.observedAt) * (state.speed || 1) : 0;
  return clamp(state.positionMs + elapsed, 0, state.track.durationMs || Infinity);
}

export function emptyPlayback(status = 'connecting') {
  return {
    status, track: null, context: null, playing: false, positionMs: 0, observedAt: Date.now(),
    speed: 1, shuffle: null, repeat: null, target: null, volumeSupported: false,
    shuffleSupported: false, repeatSupported: false, seekSupported: false,
    queueSupported: false, targetsSupported: false, voiceSupported: false,
  };
}

export function validUri(uri) {
  return typeof uri === 'string' && /^spotify:[a-zA-Z0-9:_-]+$/.test(uri);
}

export function isPlaylistUri(uri) {
  return typeof uri === 'string' && /^spotify:(?:user:[^:]+:)?playlist:[^:]+$/.test(uri);
}

function sanitizePreset(preset) {
  if (typeof preset?.name !== 'string' || !preset.name.trim()) return null;
  const name = preset.name.trim().slice(0, 130);
  if (preset.kind === 'screen' && ['liked', 'queue', 'drive', 'library', 'now', 'parking', 'parkSave', 'voice'].includes(preset.page)) {
    return { kind: 'screen', name, page: preset.page };
  }
  if (preset.kind === 'music' && validUri(preset.uri)) {
    return { kind: 'music', name, uri: preset.uri };
  }
  return null;
}

export function readPreferences(storage, startingPresets = STARTING_PRESETS) {
  let data;
  try {
    data = JSON.parse(storage.getItem(STORAGE_KEY));
  } catch {
    // A corrupt or unavailable store falls back to defaults.
  }
  const presets = Array.isArray(data?.presets)
    ? Array.from({ length: 4 }, (_, index) => sanitizePreset(data.presets[index]))
    : startingPresets.map(sanitizePreset);
  if (!data?.presetLayout && presets[3]?.page === 'queue' && presets[3].name === 'Queue') {
    presets[3] = sanitizePreset(PARKING_PRESET);
  }
  return {
    theme: ['amber', 'mint', 'silver'].includes(data?.theme) ? data.theme : 'amber',
    night: data?.night === true,
    messages: data?.messages !== false,
    playlistOrder: Object.keys(PLAYLIST_ORDERS).includes(data?.playlistOrder) ? data.playlistOrder : 'source',
    motion: data?.motion !== false,
    drive: data?.drive === true,
    clockAfter: [0, 60_000, 300_000].includes(data?.clockAfter) ? data.clockAfter : 0,
    presetLayout: 1,
    presets,
  };
}

export function savePreferences(storage, preferences) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

export function presetFrom(item) {
  if (!item || item.kind === 'folder' || !validUri(item.uri)) return null;
  return sanitizePreset({ kind: 'music', name: item.name, uri: item.uri });
}

export function contextPreset(playback) {
  if (playback.status !== 'ready' || !validUri(playback.context?.uri)) return null;
  return presetFrom({ name: playback.context.name, uri: playback.context.uri });
}

export function friendlyError(error) {
  const code = error?.code || error?.message || error;
  const messages = {
    unauthorized: 'Check Spotify sign-in in BridgeThing.',
    noGateway: 'Reconnect your iPhone to continue.',
    notSupported: 'Unavailable on this playback device.',
    notFound: 'This item is no longer available.',
    requestTimeout: 'BridgeThing took too long to respond.',
    schemeUnclaimed: 'Select Spotify as the music provider in BridgeThing.',
    playFailed: 'Open Spotify on your iPhone and try again.',
    unknownTarget: 'This playback device is no longer available.',
    notInQueue: 'The queue changed. Open it again to refresh.',
    actionRejected: 'Your current output controls its own volume.',
    unimplemented: 'Update BridgeThing to use this action.',
    unavailable: 'This action is unavailable. Check the BridgeThing connection.',
    unexpectedReply: 'BridgeThing sent an incompatible library reply.',
    libraryUnavailable: 'BridgeThing could not load your Spotify library. Check Spotify in the iPhone app.',
    voiceMusicNotFound: 'No exact match. Try the full title and artist.',
    voicePresetEmpty: 'That Roadline preset is empty.',
    voiceDrivingMode: 'Unavailable in Driving Mode.',
    voiceDuringCall: 'Finish the call to use Roadline voice commands.',
    voiceParkingUnavailable: 'Parking is unavailable.',
    parkingBusy: 'Already saving parking.',
    parkingNoLocation: 'No precise GPS fix. Try again or choose ramp details.',
    parkingSaveFailed: 'Could not save parking. Try again.',
    voiceUnavailable: 'Set up Voice in BridgeThing on your iPhone.',
    micMuted: 'The Car Thing microphone is muted.',
    voiceBusy: 'BridgeThing is already listening or processing a command.',
  };
  return messages[code] || 'This action failed. Try again in a moment.';
}

export function fault(code) {
  return Object.assign(new Error(code), { code });
}

export function makeSignal(state) {
  const listeners = new Set();
  return {
    get: () => state,
    publish(next) {
      state = next;
      for (const listener of listeners) listener(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
  };
}
