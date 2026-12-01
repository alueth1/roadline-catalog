import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import test from 'node:test';
import { createBridgePlayback, translatePlayback } from '../web/src/bridge.js';
import { createMockPlayback } from '../web/src/mock.js';
import { contextPreset, emptyPlayback, position, readPreferences, savePreferences, text } from '../web/src/model.js';
import { trackCall } from '../web/src/phone.js';
import { listView, playbackView } from '../web/src/view.js';

const capabilities = {
  gateway: { address: 'test-iphone', name: 'iPhone' },
  musicProvider: 'spotify',
  authority: ['nowPlayingMetadata', 'volume'],
  available: { playbackTargets: true, voice: true },
};
const stateReply = { state: {
  track: { uri: 'spotify:track:example', title: 'Testing', durationMs: 120_000, artworkId: 'art', liked: false },
  playback: { state: 'playing', positionMs: 10_000, positionAgeMs: 300, setElapsedTimeAvailable: false },
  options: { speed: 1.2 },
  context: { uri: 'spotify:playlist:example', name: 'Test Playlist' },
  target: { name: 'iPhone', volumePercent: 24 },
} };

function fixture() {
  const callbacks = new Map();
  const calls = [];
  const on = event => handler => {
    callbacks.set(event, handler);
    return () => callbacks.delete(event);
  };
  const emit = (event, data) => callbacks.get(event)?.(data);
  const ok = response => Promise.resolve({ ok: true, response });
  let caps = capabilities;
  let libraryAllowed = true;
  let micMuted = false;
  const browseRequests = [];
  const folder = { type: 'folder', data: { nodeId: 'playlists', title: 'Playlists' } };
  const playlist = { type: 'item', data: {
    type: 'playlist', data: { uri: 'spotify:playlist:Saved1', name: 'Saved Playlist', artworkId: 'saved-cover' },
  } };
  const sdk = {
    capabilities: { get: () => ok({ capabilities: caps }), onUpdate: on('caps') },
    player: {
      stateGet: () => ok(stateReply), onSnapshot: on('state'), onDelta: on('delta'), onQueueChanged: on('queue'),
      onTargetsChanged: on('targets'), onErrorEvent: on('playerError'),
      queue: args => Promise.resolve(calls.push(['queue', args])),
      pause: () => Promise.resolve(calls.push(['pause'])),
      skipPrev: args => Promise.resolve(calls.push(['skipPrev', args])),
      play: args => Promise.resolve(calls.push(['play', args])),
    },
    library: {
      browse: (args, options) => {
        browseRequests.push(args);
        assert.equal(options.timeoutMs, 30_000);
        assert.ok(Object.hasOwn(args, 'nodeId'));
        if (!libraryAllowed) return Promise.resolve({ ok: false, kind: 'domain', error: { error: { type: 'unauthorized' } } });
        return ok({ result: { entries: [args.nodeId === 'playlists' ? playlist : folder], hasMore: false } });
      },
      favoritesList: () => ok({ page: { items: [
        { type: 'album', data: { id: 'Album1', name: 'After the Turn' } },
        { type: 'track', data: { id: 'Track1', name: 'One Song' } },
      ], hasMore: true } }),
      search: args => {
        assert.equal(args.kinds, null);
        return ok({ result: { items: [playlist.data], hasMore: false } });
      },
      onErrorEvent: on('libraryError'), onFavoriteChanged: on('favorite'),
    },
    audio: {
      onErrorEvent: on('audioError'),
      volumeUp: () => Promise.resolve(calls.push(['volumeUp'])),
      volumeDown: () => Promise.resolve(calls.push(['volumeDown'])),
    },
    asset: { onReady: on('assetReady'), onCleared: on('assetCleared') },
    voice: {
      stateGet: () => ok({ state: { muted: micMuted, capturing: false, phase: 'idle' } }),
      onActivity: on('voiceActivity'), onIntent: on('voiceIntent'),
      pushToTalk: async () => { calls.push(['voiceStart']); },
      release: async () => { calls.push(['voiceRelease']); },
      cancel: async () => { calls.push(['voiceCancel']); },
    },
  };
  return {
    sdk, calls, emit, on, browseRequests,
    setCaps(value) { caps = value; emit('caps', { capabilities: value }); },
    allowLibrary(value) { libraryAllowed = value; },
    setMicMuted(value) { micMuted = value; },
  };
}

async function eventually(check) {
  for (let attempt = 0; attempt < 30; attempt++) {
    if (check()) return;
    await pause(12);
  }
  assert.ok(check(), 'State did not arrive before the test deadline');
}

test('starts the call timer at answer and restores it for a call already in progress', () => {
  const ringing = trackCall({ status: 'ringing', startedAtUnixS: 100 }, undefined, 100_000);
  assert.equal(ringing.connectedAt, null);
  const active = trackCall({ status: 'active', startedAtUnixS: 100 }, ringing, 110_000);
  assert.equal(active.connectedAt, 110_000);
  assert.equal(trackCall({ status: 'held' }, active, 120_000).connectedAt, 110_000);
  assert.equal(trackCall({ status: 'active', startedAtUnixS: 100 }, undefined, 130_000).connectedAt, 100_000);
});

test('announces messages with a supported notification tone or speech', async t => {
  const { sdk, setCaps } = fixture();
  const alerts = [];
  sdk.audio.earcon = async payload => { alerts.push(['tone', payload]); };
  sdk.audio.tts = async payload => { alerts.push(['speech', payload]); };
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());

  setCaps({ ...capabilities, audio: { earcons: ['error', 'notification'] } });
  await bridge.phone.playMessageSound();
  assert.deepEqual(alerts, [['tone', { name: 'notification' }]]);

  setCaps({ ...capabilities, audio: { earcons: ['error'] }, available: { audioTts: true } });
  await bridge.phone.playMessageSound();
  assert.equal(alerts[1][0], 'speech');
  assert.equal(alerts[1][1].text, 'Message');
  assert.match(alerts[1][1].id, /^roadline-message-\d+$/);

  setCaps(capabilities);
  await bridge.phone.playMessageSound();
  setCaps({ ...capabilities, gateway: null, available: { audioTts: true } });
  await bridge.phone.playMessageSound();
  assert.equal(alerts.length, 2);
});

test('BridgeThing routes call actions independently of Spotify and retains newer call events during a snapshot', async t => {
  const { sdk, emit, on, setCaps } = fixture();
  const commands = [];
  let completeSnapshot;
  sdk.phone = {
    stateGet: () => new Promise(resolve => { completeSnapshot = resolve; }),
    onCallStarted: on('ring'), onCallUpdated: on('callUpdated'), onCallEnded: on('hangup'),
    onCommunicationsChanged: on('communications'), onErrorEvent: on('phoneError'),
    answer: async args => { commands.push(['answer', args]); },
    accept: async args => { commands.push(['accept', args]); },
    decline: async args => { commands.push(['decline', args]); },
    end: async args => { commands.push(['end', args]); },
  };
  sdk.notifications = { onPosted: on('posted'), onUpdated: on('updated'), onRemoved: on('removed') };
  setCaps({ ...capabilities, musicProvider: 'none' });
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let latest;
  bridge.phone.subscribe(value => { latest = value; });
  const notifications = [];
  bridge.phone.listenForNotifications((kind, item) => notifications.push([kind, item?.id]));
  await eventually(() => completeSnapshot);
  const ringing = { callId: 'one', direction: 'incoming', status: 'ringing', displayName: 'Alex' };
  emit('ring', ringing);
  await bridge.phone.control('answer', 'one');
  emit('callUpdated', { ...ringing, status: 'active' });
  emit('hangup', { callId: 'old' });
  completeSnapshot({ ok: true, response: { state: { activeCalls: [ringing, { ...ringing, callId: 'old' }] } } });
  await pause(0);
  assert.equal(latest.calls.length, 1);
  assert.equal(latest.calls[0].status, 'active');
  assert.ok(latest.calls[0].connectedAt > 0);
  emit('ring', { ...ringing, callId: 'waiting' });
  await assert.rejects(bridge.phone.control('answer', 'waiting'), { code: 'unavailable' });
  emit('communications', { state: { holdAndAcceptAvailable: true } });
  await bridge.phone.control('answer', 'waiting');
  emit('hangup', { callId: 'waiting' });
  emit('ring', { ...ringing, callId: 'two' });
  await bridge.phone.control('decline', 'two');
  emit('hangup', { callId: 'two' });
  await bridge.phone.control('end', 'one');
  assert.deepEqual(commands, [['answer', { callId: 'one' }], ['accept', { callId: 'waiting', action: 'accept' }],
    ['decline', { callId: 'two' }], ['end', { callId: 'one' }]]);
  emit('posted', { id: 'message' });
  emit('removed', { id: 'message' });
  setCaps({ ...capabilities, gateway: null });
  assert.deepEqual(latest, { calls: [], canAnswerWaiting: false });
  assert.deepEqual(notifications, [['posted', 'message'], ['removed', 'message'], ['clear', undefined]]);
});

test('advances only live playback and clamps progress to its duration', () => {
  const state = { ...emptyPlayback('ready'), track: { durationMs: 12_000 }, positionMs: 7000, observedAt: 1000, playing: true };
  assert.equal(position(state, 3000), 9000);
  assert.equal(position(state, 8000), 12_000);
  assert.equal(position({ ...state, playing: false }, 5000), 7000);
  assert.equal(position({ ...state, status: 'offline' }, 5000), 0);
});

test('persists four presets and rejects invalid saved data', () => {
  let raw;
  const storage = { getItem: () => raw, setItem: (_key, value) => { raw = value; } };
  const prefs = readPreferences(storage);
  const presets = [{ kind: 'music', name: ' Night Drive ', uri: 'spotify:playlist:Example' }, { kind: 'music', name: 'invalid', uri: 'https://example.com' }];
  assert.equal(savePreferences(storage, { ...prefs, theme: 'mint', motion: false, clockAfter: 60_000, playlistOrder: 'ascending', presets }), true);
  const loaded = readPreferences(storage);
  assert.equal(loaded.theme, 'mint');
  assert.equal(loaded.motion, false);
  assert.equal(loaded.clockAfter, 60_000);
  assert.equal(loaded.playlistOrder, 'ascending');
  assert.deepEqual(loaded.presets, [{ ...presets[0], name: 'Night Drive' }, null, null, null]);
  raw = 'corrupt';
  assert.equal(readPreferences(storage).presets[1].page, 'liked');
  assert.equal(readPreferences(storage).playlistOrder, 'source');
});

test('moves the legacy Queue preset to Parking and preserves custom preset choices', () => {
  const queue = { kind: 'screen', name: 'Queue', page: 'queue' };
  const custom = { kind: 'music', name: 'Night Drive', uri: 'spotify:playlist:Custom' };
  const prefs = (fourth, presetLayout) => readPreferences({
    getItem: () => JSON.stringify({ presets: [null, null, null, fourth], presetLayout }),
  });
  assert.equal(readPreferences(null).presets[3].page, 'parking');
  assert.equal(prefs(queue).presets[3].page, 'parking');
  assert.equal(prefs(queue, 1).presets[3].page, 'queue');
  assert.deepEqual(prefs(custom).presets[3], custom);
});

test('escapes metadata in the rendered playback view and disables disconnected controls', () => {
  const model = { ...emptyPlayback('ready'), track: { name: '<Test> & "song"', canSave: true } };
  const html = playbackView(model, false);
  assert.ok(html.includes(text(model.track.name)));
  assert.ok(!html.includes(model.track.name));
  const disconnected = playbackView(emptyPlayback('offline'), false);
  assert.match(disconnected, /iPhone disconnected/);
  assert.match(disconnected, /aria-label="Play"[^>]*disabled/);
});

test('Now Playing uses a playlist name only when the active context is a playlist', () => {
  const state = {
    ...emptyPlayback('ready'),
    track: { name: 'One Song', album: 'After the Turn', artist: 'An Artist' },
    context: { uri: 'spotify:playlist:Demo', name: 'Drive & Focus' },
  };
  assert.match(playbackView(state, false), /class="album" title="Drive &amp; Focus">Drive &amp; Focus</);
  assert.match(playbackView({ ...state, shuffle: true }, false), /Drive &amp; Focus<\/p>\s*<h1[^>]*>One Song<\/h1>\s*<p class="artist"[^>]*>An Artist/);
  for (const context of [null, { ...state.context, name: null }, { ...state.context, uri: 'spotify:album:Demo' }]) {
    assert.match(playbackView({ ...state, context }, false), /class="album" title="After the Turn">After the Turn</);
  }
});

test('resolves an unnamed playlist once and ignores a reply after playback changes context', async t => {
  const { sdk, emit } = fixture();
  const requests = [];
  sdk.library.resolveContext = ({ uri }) => new Promise(resolve => requests.push({ uri, resolve }));
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let latest;
  bridge.subscribe(state => { latest = state; });
  await eventually(() => latest.status === 'ready');
  const snapshot = context => emit('state', { state: { ...stateReply.state, context } });
  const uri = 'spotify:playlist:Unnamed';
  snapshot({ uri });
  snapshot({ uri });
  assert.deepEqual(requests.map(request => request.uri), [uri]);
  requests[0].resolve({ ok: true, response: { name: 'Night Drive' } });
  await eventually(() => latest.context?.name === 'Night Drive');
  snapshot({ uri });
  assert.equal(latest.context.name, 'Night Drive');
  snapshot({ uri: 'spotify:playlist:Other' });
  snapshot({ uri: 'spotify:album:Sample', name: 'Sample Album' });
  requests[1].resolve({ ok: true, response: { name: 'Different Playlist' } });
  await pause(0);
  assert.equal(latest.context.name, 'Sample Album');
});

test('simulated transport, save, queue and device selection are functional', async t => {
  const mock = createMockPlayback();
  t.after(() => mock.dispose());
  let latest;
  mock.subscribe(state => { latest = state; });
  assert.equal(latest.track.name, 'Soft Focus');
  assert.equal(latest.playing, true);
  await mock.controls('toggle');
  assert.equal(latest.playing, false);
  await mock.controls('favorite');
  assert.equal(latest.track.saved, true);
  assert.ok((await mock.list({ type: 'liked' })).items.some(track => track.name === 'Soft Focus'));
  const queue = await mock.list({ type: 'queue' });
  await mock.controls('next');
  assert.equal(latest.track.uri, queue.items[0].uri);
  await mock.controls('enqueue', queue.items[0]);
  const added = (await mock.list({ type: 'queue' })).items.at(-1);
  assert.equal(added.uri, queue.items[0].uri);
  await mock.controls('queueRemove', added);
  assert.ok(!(await mock.list({ type: 'queue' })).items.some(item => item.uri === added.uri));
  await mock.controls('transfer', 'speaker');
  assert.equal(latest.target.name, 'Living Room');
});

test('simulated loss hides stale data and reconnects to the active track', async t => {
  const mock = createMockPlayback();
  t.after(() => mock.dispose());
  let latest;
  mock.subscribe(state => { latest = state; });
  mock.setScenario('offline');
  assert.equal(latest.status, 'offline');
  assert.equal(latest.track, null);
  await assert.rejects(() => mock.controls('next'), { code: 'noGateway' });
  mock.setScenario('auth');
  await assert.rejects(() => mock.list({ type: 'browse' }), { code: 'unauthorized' });
  mock.setScenario('ready');
  assert.equal(latest.track.name, 'Soft Focus');
  mock.setScenario('missing');
  assert.equal(latest.track.artId, null);
  mock.setScenario('long');
  assert.ok(latest.track.name.length > 40);
});

test('translates playback and uses capabilities for seek and the queue', () => {
  const state = translatePlayback(stateReply, capabilities, 1000);
  assert.equal(state.status, 'ready');
  assert.equal(state.observedAt, 700);
  assert.equal(state.speed, 1.2);
  assert.equal(state.seekSupported, false);
  assert.equal(state.volumeSupported, true);
  assert.equal(state.queueSupported, true);
  const withoutQueue = { state: { ...stateReply.state, playback: { ...stateReply.state.playback, queueListAvail: false } } };
  assert.equal(translatePlayback(withoutQueue, capabilities).queueSupported, false);
  assert.deepEqual(contextPreset(state), { kind: 'music', name: 'Test Playlist', uri: 'spotify:playlist:example' });
  assert.equal(translatePlayback(stateReply, {}).status, 'offline');
  assert.equal(translatePlayback(stateReply, { ...capabilities, musicProvider: 'none' }).track, null);
});

test('tracks shuffle from either reported mode and keeps the last known value across incomplete snapshots', async t => {
  const { sdk, calls, emit } = fixture();
  sdk.player.setShuffle = async value => { calls.push(value); };
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.status === 'ready');
  emit('delta', { playback: { shuffle: null, shuffleMode: 'songs' } });
  assert.equal(state.shuffle, true);
  assert.equal(state.shuffleSupported, true);
  assert.match(playbackView(state, false), /shuffle selected/);
  emit('state', stateReply);
  assert.equal(state.shuffle, true);
  await bridge.controls('shuffle');
  assert.deepEqual(calls, [{ on: false }]);
  await bridge.controls('shuffle', true);
  assert.deepEqual(calls, [{ on: false }, { on: true }]);
  emit('delta', { playback: { shuffle: false, shuffleMode: null } });
  assert.equal(state.shuffle, false);
  assert.doesNotMatch(playbackView(state, false), /shuffle selected/);
});

test('a live track change wins against a delayed snapshot and resets stale metadata', async t => {
  const { sdk, emit, on } = fixture();
  sdk.on = on('connection');
  let finishRefresh;
  let reads = 0;
  sdk.player.stateGet = () => {
    if (++reads === 1) return Promise.resolve({ ok: true, response: stateReply });
    return new Promise(resolve => { finishRefresh = resolve; });
  };
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.track?.name === 'Testing');
  emit('connection', { type: 'open' });
  await eventually(() => finishRefresh);
  emit('delta', {
    mediaItem: { persistentId: 'next-song', title: 'New Song', artist: 'New Artist', artworkId: null },
    playback: { playing: true },
  });
  assert.equal(state.track.name, 'New Song');
  assert.equal(state.track.uri, null);
  assert.equal(state.track.artId, null);
  assert.equal(state.positionMs, 0);
  finishRefresh({ ok: true, response: stateReply });
  await pause(0);
  assert.equal(state.track.name, 'New Song');
  emit('connection', { type: 'close' });
  assert.equal(state.track, null);
  assert.equal(state.status, 'network');
  sdk.player.stateGet = async () => ({
    ok: true, response: { state: { ...stateReply.state, track: { title: 'Reconnected' } } },
  });
  emit('connection', { type: 'open' });
  await eventually(() => state.track?.name === 'Reconnected');
});

test('uses track and album artwork from BridgeThing playlist rows', async t => {
  const { sdk } = fixture();
  const entries = [
    { id: 'Song1', name: 'First song', imageId: 'track-cover', album: { artworkId: 'album-cover' } },
    { id: 'Song2', name: 'Second song', imageId: '', album: { artworkId: 'album-cover' } },
  ].map(data => ({ type: 'item', data: { type: 'track', data } }));
  sdk.library.browse = async () => ({ ok: true, response: { result: { entries, hasMore: false } } });
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.status === 'ready');
  const list = await bridge.list({ type: 'browse', node: 'spotify:playlist:Saved1' });
  assert.deepEqual(list.items.map(item => item.artId), ['track-cover', 'album-cover']);
  const html = listView({ type: 'browse', title: 'Playlist', collectionItem: { kind: 'playlist' } }, list, state);
  assert.match(html, /data-item-art="track-cover"/);
  assert.match(html, /data-item-art="album-cover"/);
});

test('skips to a visible queue item when BridgeThing omits its optional queue flag', async t => {
  const { sdk, calls, emit } = fixture();
  sdk.player.queueGet = async () => ({
    ok: true, response: { items: [{ uri: 'unsupported:track' }, { uri: 'spotify:track:Song1', title: 'First visible song' }] },
  });
  sdk.player.skipToIndex = async args => { calls.push(['skipToIndex', args]); };
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.status === 'ready');
  const queue = await bridge.list({ type: 'queue' });
  assert.equal(queue.items[0].queueIndex, 1);
  assert.doesNotMatch(listView({ type: 'queue', title: 'Queue' }, queue, state), /aria-disabled/);
  await bridge.controls('queueSelect', queue.items[0].queueIndex);
  assert.deepEqual(calls, [['skipToIndex', { index: 1 }]]);
  emit('state', { state: { ...stateReply.state, playback: { ...stateReply.state.playback, queueListAvail: false } } });
  await assert.rejects(bridge.controls('queueSelect', 0), { code: 'notSupported' });
});

test('BridgeThing adapter maps browse, favorites page offsets, and commands', async t => {
  const { sdk, calls, setCaps, emit, browseRequests } = fixture();
  const bridge = createBridgePlayback(sdk, { pollMs: 50 });
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.status === 'ready');
  const library = await bridge.list({ type: 'browse' });
  assert.equal(library.items[0].node, 'playlists');
  const playlists = await bridge.list({ type: 'browse', node: 'playlists' });
  assert.equal(browseRequests.at(-1).nodeId, 'playlists');
  assert.equal(playlists.items[0].uri, 'spotify:playlist:Saved1');
  assert.equal(playlists.items[0].artId, 'saved-cover');
  const results = await bridge.list({ type: 'search', query: 'Saved' });
  assert.equal(results.items[0].name, 'Saved Playlist');
  const liked = await bridge.list({ type: 'liked', offset: 10 });
  assert.deepEqual(liked.items.map(track => track.uri), ['spotify:track:Track1']);
  assert.equal(liked.nextOffset, 12);
  await bridge.controls('toggle');
  await bridge.controls('previous');
  await bridge.controls('enqueue', { uri: 'spotify:track:Track1' });
  await bridge.controls('play', { uri: 'spotify:track:Track1', contextUri: playlists.items[0].uri });
  assert.deepEqual(calls, [
    ['pause'],
    ['skipPrev', { allowSeeking: true }],
    ['queue', { uri: 'spotify:track:Track1', position: { type: 'append' } }],
    ['play', { uri: 'spotify:track:Track1', context: { contextUri: 'spotify:playlist:Saved1' } }],
  ]);
  setCaps({ ...capabilities, gateway: undefined });
  emit('state', stateReply);
  assert.equal(state.status, 'offline');
  assert.equal(state.track, null);
  setCaps(capabilities);
  await eventually(() => state.track?.name === 'Testing');
});

test('a library sign-in failure leaves current playback available', async t => {
  const { sdk, allowLibrary } = fixture();
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.status === 'ready');
  allowLibrary(false);
  await assert.rejects(() => bridge.list({ type: 'browse', node: 'playlists' }), { code: 'unauthorized' });
  assert.equal(state.status, 'ready');
  assert.equal(state.track.name, 'Testing');
});

test('forwards dial volume without an iPhone volume percentage or companion volume authority', async t => {
  const { sdk, calls, setCaps } = fixture();
  setCaps({ ...capabilities, authority: [] });
  sdk.player.stateGet = async () => ({
    ok: true, response: { state: { ...stateReply.state, target: { name: 'iPhone' } } },
  });
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.status === 'ready');
  assert.equal(state.volumeSupported, true);
  await bridge.controls('volume', 1);
  await bridge.controls('volume', -1);
  assert.deepEqual(calls, [['volumeUp'], ['volumeDown']]);
});

test('uses smaller absolute volume steps when the companion reports a level', async t => {
  const { sdk, calls, on, emit } = fixture();
  sdk.audio.setVolume = async payload => { calls.push(payload.level); };
  sdk.audio.onVolumeChanged = on('volume');
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.status === 'ready');
  emit('volume', { level: 0.3 });
  await bridge.controls('volume', 1);
  await bridge.controls('volume', 1);
  await bridge.controls('volume', -1);
  assert.deepEqual(calls, [.32, .34, .32]);
});

test('a player sign-in failure remains visible while old player events arrive', async t => {
  const { sdk, allowLibrary, emit } = fixture();
  const bridge = createBridgePlayback(sdk, { pollMs: 35 });
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.status === 'ready');
  allowLibrary(false);
  emit('playerError', { error: 'unauthorized' });
  emit('state', stateReply);
  await pause(75);
  assert.equal(state.status, 'auth');
  assert.equal(state.track, null);
  allowLibrary(true);
  await eventually(() => state.status === 'ready');
});

test('uses BridgeThing voice capture and only starts an unmuted microphone', async t => {
  const { sdk, calls, emit, setMicMuted } = fixture();
  const bridge = createBridgePlayback(sdk);
  t.after(() => bridge.dispose());
  let state;
  bridge.subscribe(next => { state = next; });
  await eventually(() => state.voiceSupported);
  const feedback = [];
  bridge.listenForVoice(activity => feedback.push(activity.phase), intent => feedback.push(intent.intent));
  setMicMuted(true);
  await assert.rejects(() => bridge.voice('start'), { code: 'micMuted' });
  assert.deepEqual(calls, []);
  setMicMuted(false);
  await bridge.voice('start');
  emit('voiceActivity', { phase: 'listening' });
  await bridge.voice('release');
  emit('voiceIntent', { intent: 'showView', slots: { view: 'queue' } });
  assert.deepEqual(calls, [['voiceStart'], ['voiceRelease']]);
  assert.deepEqual(feedback, ['listening', 'showView']);
});
