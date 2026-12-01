import { clamp, emptyPlayback, fault, makeSignal, PARKING_PRESET, position } from './model.js';
import { mockArtwork } from './mock-art.js';

const makeTrack = (id, name, artist, album, seconds, cover, saved = false) => ({
  uri: 'spotify:track:demo' + id, name, artist, album, durationMs: seconds * 1000,
  artId: cover === null ? null : 'demo-art-' + cover, saved, canSave: true, kind: 'track',
});

const tracks = [
  makeTrack(1, 'Soft Focus', 'Northline', 'After the Turn', 246, 0),
  makeTrack(2, 'Mile Marker', 'Northline', 'After the Turn', 209, 0, true),
  makeTrack(3, 'Green Static', 'Juniper Hours', 'Daybreak Tapes', 232, 1, true),
  makeTrack(4, 'Somewhere Between the Last Exit and the Morning Light', 'The Lantern District feat. Juniper Hours and Northline', 'Seams in the Sky', 272, 2),
  makeTrack(5, 'Long Way Home', 'Glass Harbor', 'Undertow', 197, 3, true),
  makeTrack(6, 'Silver Line', 'Glass Harbor', 'Undertow', 220, null),
  {
    ...makeTrack(7, 'The Road to Flagstaff', 'The Open Road', 'The Open Road', 1840, 3),
    uri: 'spotify:episode:demo7', kind: 'podcastEpisode',
  },
];
const [first, second, third, fourth, fifth, sixth, episode] = tracks;
const playlists = [
  { kind: 'playlist', uri: 'spotify:playlist:demo1', name: 'Night Drive', artId: 'demo-art-0', items: [first, second, fourth] },
  { kind: 'playlist', uri: 'spotify:playlist:demo2', name: 'Focus', artId: 'demo-art-1', items: [third, fifth, sixth] },
  { kind: 'playlist', uri: 'spotify:playlist:demo3', name: 'Back Roads', artId: 'demo-art-2', items: [fourth, first, sixth] },
  { kind: 'playlist', uri: 'spotify:playlist:demo4', name: 'Blue Hour', artId: 'demo-art-3', items: [fifth, third, second] },
];
const albums = [
  { kind: 'album', uri: 'spotify:album:demo1', name: 'After the Turn', subtitle: 'Northline', items: [first, second] },
  { kind: 'album', uri: 'spotify:album:demo2', name: 'Undertow', subtitle: 'Glass Harbor', items: [fifth, sixth] },
];
const artists = [
  { kind: 'artist', uri: 'spotify:artist:demo1', name: 'Northline', items: [first, second, fourth] },
  { kind: 'artist', uri: 'spotify:artist:demo2', name: 'Juniper Hours', items: [third] },
];
const podcast = { kind: 'show', uri: 'spotify:show:demo1', name: 'The Open Road', items: [episode] };
const folders = [
  { kind: 'folder', node: 'playlists', name: 'Playlists', subtitle: 'Your mixes' },
  { kind: 'folder', node: 'albums', name: 'Albums', subtitle: 'Saved releases' },
  { kind: 'folder', node: 'artists', name: 'Artists', subtitle: 'Followed artists' },
  { kind: 'folder', node: 'podcasts', name: 'Podcasts', subtitle: 'Shows and episodes' },
];
const collection = { playlists, albums, artists, podcasts: [podcast] };
const catalog = [...tracks, ...playlists, ...albums, ...artists, podcast];
const targets = [
  { id: 'phone', name: 'Adam’s iPhone', kind: 'phone' },
  { id: 'speaker', name: 'Living Room', kind: 'speaker' },
];

export const DEMO_PRESETS = [
  { kind: 'music', name: 'Night Drive', uri: playlists[0].uri },
  { kind: 'screen', name: 'Liked Songs', page: 'liked' },
  { kind: 'music', name: 'Focus', uri: playlists[1].uri },
  PARKING_PRESET,
];

function page(items, offset) {
  return { items: items.slice(offset, offset + 10), hasMore: offset + 10 < items.length };
}

export function createMockPlayback() {
  const saved = new Set(tracks.filter(track => track.saved).map(track => track.uri));
  const signal = makeSignal(emptyPlayback());
  const phoneSignal = makeSignal({ calls: [], canAnswerWaiting: false });
  const messageListeners = new Set();
  const voiceListeners = new Set();
  let voiceId = 0;
  let capture;
  let voiceTimer;
  let demoCall;
  let messageId = 0;
  const covers = new Map();
  let status = 'ready';
  let playback = {
    ...emptyPlayback('ready'), track: { ...first }, playing: true, positionMs: 73_000,
    context: playlists[0], target: targets[0], volumeSupported: true,
    shuffleSupported: true, repeatSupported: true, seekSupported: true,
    queueSupported: true, queueRemoveSupported: true, targetsSupported: true, shuffle: false, repeat: 'off',
  };
  let brightness = { mode: 'auto', level: .65 };
  let volume = 42;
  let queued = [second, third, fifth, episode];
  let previous = [sixth, fourth];
  const initialTracks = [first, second, third, fourth, fifth, sixth];

  function publish(update = {}) {
    playback = { ...playback, positionMs: position(playback), observedAt: Date.now(), ...update };
    const upcomingArt = queued.slice(0, 2).map(item => item.artId).filter(Boolean);
    signal.publish(status === 'ready' ? { ...playback, upcomingArt, target: { ...playback.target } } : emptyPlayback(status));
  }

  function requireReady() {
    if (status === 'auth') throw fault('unauthorized');
    if (status !== 'ready') throw fault('noGateway');
  }

  function emitVoice(phase, streamId, more) {
    for (const listener of voiceListeners) listener({ phase, streamId, ...more });
  }

  function finishVoice(transcript) {
    const streamId = capture;
    capture = undefined;
    emitVoice('thinking', streamId, { transcript });
    voiceTimer = setTimeout(() => {
      emitVoice('failed', streamId, { transcript, intent: 'NO_INTENT', error: { code: 'notDispatchable' } });
    }, 450);
  }

  function showCall(call) {
    demoCall = call;
    phoneSignal.publish({ calls: call ? [call] : [], canAnswerWaiting: false });
  }

  function select(track, context = playback.context) {
    if (playback.track && track.uri !== playback.track.uri) previous = [playback.track, ...previous].slice(0, 20);
    publish({ track: { ...track, saved: saved.has(track.uri) }, playing: true, positionMs: 0, context });
  }

  function next() {
    if (playback.repeat === 'one' && playback.track) return select(playback.track);
    const index = playback.shuffle && queued.length > 1 ? 1 : 0;
    const upcoming = queued.splice(index, 1)[0];
    if (upcoming) return select(upcoming);
    const current = initialTracks.findIndex(track => track.uri === playback.track?.uri);
    const candidate = initialTracks[current + 1] || (playback.repeat === 'all' ? first : null);
    if (candidate) return select(candidate);
    publish({ playing: false });
  }

  function tick() {
    if (playback.playing && playback.track && position(playback) >= playback.track.durationMs) next();
  }

  publish();
  const timer = setInterval(tick, 400);

  return {
    demo: true,
    subscribe: signal.subscribe,
    listenForErrors: () => () => {},
    dispose() {
      clearInterval(timer);
      clearTimeout(voiceTimer);
    },
    listenForVoice(listener) {
      voiceListeners.add(listener);
      return () => voiceListeners.delete(listener);
    },
    simulateVoice(transcript) {
      clearTimeout(voiceTimer);
      capture ??= ++voiceId;
      emitVoice('listening', capture, { reason: 'wakeWord' });
      finishVoice(transcript);
    },
    async voice(command) {
      clearTimeout(voiceTimer);
      if (command === 'start') {
        capture = ++voiceId;
        emitVoice('listening', capture, { reason: 'pushToTalk' });
      } else if (command === 'release' && capture != null) {
        finishVoice('');
      } else if (capture != null) {
        emitVoice('idle', capture);
        capture = undefined;
      }
    },
    phone: {
      subscribe: phoneSignal.subscribe,
      listenForError: () => {},
      listenForNotifications: listener => messageListeners.add(listener),
      async control(action, callId) {
        if (demoCall?.callId !== callId) throw fault('callNotFound');
        if (action === 'answer') showCall({ ...demoCall, status: 'active', connectedAt: Date.now() });
        else showCall();
      },
    },
    simulatePhone(event) {
      if (event === 'incoming') {
        showCall({ callId: 'demo-call', direction: 'incoming', status: 'ringing', displayName: 'Alex Rivera' });
      } else if (event === 'hangup') {
        showCall();
      } else if (event === 'message') {
        for (const listener of messageListeners) listener('posted', {
          app: { bundleId: 'com.apple.MobileSMS' }, id: 'demo-' + ++messageId,
          title: 'Alex Rivera', message: 'I’m outside. See you in a minute!',
        });
      }
    },
    setScenario(name) {
      if (name === 'offline') {
        showCall();
        for (const listener of messageListeners) listener('clear');
      }
      if (name === 'missing') {
        status = 'ready';
        select(sixth);
      } else if (name === 'long') {
        status = 'ready';
        select(fourth);
      } else if (name === 'idle') {
        status = 'ready';
        publish({ track: null, playing: false, positionMs: 0, context: null });
      } else if (['ready', 'network', 'offline', 'auth', 'connecting'].includes(name)) {
        status = name;
        publish();
      }
    },
    async artwork(id) {
      if (!covers.has(id)) covers.set(id, mockArtwork(id));
      return covers.get(id);
    },
    async controls(action, value) {
      requireReady();
      switch (action) {
        case 'toggle':
          if (!playback.track) return select(first, playlists[0]);
          publish({ playing: !playback.playing });
          break;
        case 'pause':
          publish({ playing: false });
          break;
        case 'resume':
          if (!playback.track) return select(first, playlists[0]);
          publish({ playing: true });
          break;
        case 'next':
          next();
          break;
        case 'previous':
          if (value !== false && position(playback) > 3000) return publish({ positionMs: 0 });
          if (previous[0]) {
            const prior = previous.shift();
            if (playback.track) queued.unshift(playback.track);
            publish({ track: { ...prior, saved: saved.has(prior.uri) }, playing: true, positionMs: 0 });
          }
          break;
        case 'seek':
          if (playback.track) publish({ positionMs: clamp(value, 0, playback.track.durationMs) });
          break;
        case 'volume':
          volume = clamp(volume + value * 2, 0, 100);
          return volume;
        case 'shuffle':
          publish({ shuffle: value ?? !playback.shuffle });
          break;
        case 'repeat': {
          const mode = { off: 'all', all: 'one', one: 'off' }[playback.repeat];
          publish({ repeat: mode });
          break;
        }
        case 'favorite': {
          const uri = playback.track.uri;
          if (saved.has(uri)) saved.delete(uri);
          else saved.add(uri);
          publish({ track: { ...playback.track, saved: saved.has(uri) } });
          break;
        }
        case 'play': {
          const item = catalog.find(candidate => candidate.uri === value.uri);
          if (!item) throw fault('notFound');
          if (item.items) {
            queued = item.items.slice(1);
            select(item.items[0], item);
          } else {
            const context = catalog.find(candidate => candidate.uri === value.contextUri);
            if (context?.items) queued = context.items.slice(context.items.indexOf(item) + 1);
            select(item, context ?? null);
          }
          break;
        }
        case 'enqueue': {
          const item = tracks.find(candidate => candidate.uri === value.uri);
          if (!item) throw fault('notFound');
          queued.push(item);
          break;
        }
        case 'queueSelect':
          if (!queued[value]) throw fault('notInQueue');
          select(queued.splice(0, value + 1).at(-1));
          break;
        case 'queueRemove':
          if (queued[value.queueIndex]?.uri !== value.uri) throw fault('notInQueue');
          queued.splice(value.queueIndex, 1);
          publish();
          break;
        case 'transfer': {
          const target = targets.find(candidate => candidate.id === value);
          if (!target) throw fault('unknownTarget');
          publish({ target });
          break;
        }
      }
    },
    async list({ type, node, query = '', kind, offset = 0 }) {
      requireReady();
      switch (type) {
        case 'browse':
          return page(node ? collection[node] ?? catalog.find(item => item.uri === node)?.items ?? [] : folders, offset);
        case 'search': {
          const needle = query.toLowerCase();
          return page(catalog.filter(item => (!kind || item.kind === kind) && [item.name, item.artist, item.album]
            .some(value => value?.toLowerCase().includes(needle))), offset);
        }
        case 'liked':
          return page(tracks.filter(track => track.kind === 'track' && saved.has(track.uri)), offset);
        case 'recent':
          return page(previous, offset);
        case 'queue':
          return { items: queued.map((track, queueIndex) => ({ ...track, queueIndex })), hasMore: false };
        case 'targets':
          return { items: targets.map(target => ({ ...target, active: target.id === playback.target.id })), hasMore: false };
        default:
          return page([], offset);
      }
    },
    async brightness() {
      return { ...brightness };
    },
    async setBrightness(next) {
      brightness = { ...brightness, ...next };
    },
  };
}
