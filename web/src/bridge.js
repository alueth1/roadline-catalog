import { clamp, emptyPlayback, fault, isPlaylistUri, makeSignal, position, validUri } from './model.js';
import { isConnectedCall, isIncomingCall, trackCall } from './phone.js';

const PAGE_SIZE = 10;
const LIBRARY_REQUEST = { timeoutMs: 30_000 };
const PREFS_KEY = 'roadline.preferences.v1';
const ASSET_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']);

function deadline(promise, ms = 5_000) {
  let timer;
  const timedOut = new Promise((_, reject) => {
    timer = setTimeout(() => reject(fault('requestTimeout')), ms);
  });
  return Promise.race([promise, timedOut]).finally(() => clearTimeout(timer));
}

async function response(promise, timeout) {
  const result = await deadline(promise, timeout);
  if (!result.ok) throw fault(errorCode(result.error?.error ?? result.error));
  return result.response;
}

function errorCode(error) {
  return typeof error === 'string' ? error : error?.type ?? 'unavailable';
}

function uriOf(id, kind) {
  if (validUri(id)) return id;
  return typeof id === 'string' && /^[a-zA-Z0-9]+$/.test(id) ? 'spotify:' + kind + ':' + id : null;
}

function libraryItem({ type, data } = {}) {
  if (!data) return null;
  if (type === 'folder') {
    return typeof data.nodeId === 'string'
      ? { kind: type, node: data.nodeId, name: data.title || 'Folder', subtitle: data.subtitle }
      : null;
  }
  const uri = uriOf(data.uri ?? data.id, type === 'podcastEpisode' ? 'episode' : type);
  if (!uri) return null;
  return {
    kind: type, uri, name: data.name || 'Untitled',
    artist: data.artists?.map(artist => artist.name).filter(Boolean).join(', ') || data.artist?.name,
    album: data.album?.name,
    subtitle: data.showName || data.ownerName || data.publisher,
    artId: data.imageId || data.artworkId || data.album?.artworkId || null,
    durationMs: data.durationMs,
  };
}

function queueItem(item, queueIndex) {
  if (!validUri(item?.uri)) return null;
  return {
    kind: item.uri.startsWith('spotify:episode:') ? 'podcastEpisode' : 'track',
    uri: item.uri, name: item.title || 'Untitled', artist: item.artist,
    album: item.album, artId: item.artworkId ?? null, durationMs: item.durationMs, queueIndex,
  };
}

function upcomingArt(items, current) {
  return [...new Set((items ?? []).map(item => item.artworkId).filter(id => id && id !== current))].slice(0, 2);
}

function listPage(raw, convert, offset, hasMore) {
  if (!Array.isArray(raw)) throw fault('unexpectedReply');
  return { items: raw.map(convert).filter(Boolean), hasMore, nextOffset: offset + raw.length };
}

function connectPhone(client) {
  const phone = client.phone;
  const notifications = client.notifications;
  const calls = new Map();
  const signal = makeSignal({ calls: [], canAnswerWaiting: false });
  const listeners = new Set();
  const errors = new Set();
  const off = [];
  let canAnswerWaiting = false;
  let gateway;
  let snapshot;
  let needsSnapshot = true;

  function publish() {
    signal.publish({ calls: [...calls.values()], canAnswerWaiting });
  }

  function notify(event, notification) {
    for (const listener of listeners) listener(event, notification);
  }

  function clear() {
    snapshot = undefined;
    needsSnapshot = true;
    calls.clear();
    canAnswerWaiting = false;
    publish();
    notify('clear');
  }

  function remove({ callId }) {
    snapshot?.add(callId);
    if (calls.delete(callId)) publish();
  }

  function update(call) {
    if (call.status === 'disconnected') return remove(call);
    snapshot?.add(call.callId);
    calls.set(call.callId, trackCall(call, calls.get(call.callId)));
    publish();
  }

  function syncCalls() {
    if (!phone || !needsSnapshot || snapshot) return;
    const changes = new Set();
    snapshot = changes;
    void response(phone.stateGet()).then(({ state }) => {
      if (snapshot !== changes) return;
      const current = new Map(calls);
      calls.clear();
      for (const call of state.activeCalls) {
        if (call.status !== 'disconnected' && !changes.has(call.callId)) {
          calls.set(call.callId, trackCall(call, current.get(call.callId)));
        }
      }
      // Call events that arrived after the request was sent take precedence.
      for (const id of changes) if (current.has(id)) calls.set(id, current.get(id));
      needsSnapshot = false;
      publish();
    }).catch(() => {}).finally(() => {
      if (snapshot === changes) snapshot = undefined;
    });
  }

  if (phone) {
    off.push(phone.onCallStarted(update), phone.onCallUpdated(update), phone.onCallEnded(remove));
    off.push(phone.onCommunicationsChanged(({ state }) => {
      const next = state.holdAndAcceptAvailable === true;
      if (next === canAnswerWaiting) return;
      canAnswerWaiting = next;
      publish();
    }));
    off.push(phone.onErrorEvent(() => {
      for (const listener of errors) listener();
    }));
  }
  if (notifications) {
    off.push(notifications.onPosted(item => notify('posted', item)),
      notifications.onUpdated(item => notify('updated', item)), notifications.onRemoved(item => notify('removed', item)));
  }
  if (client.on) off.push(client.on(({ type }) => {
    if (type === 'close') clear();
    if (type === 'open') syncCalls();
  }));

  return {
    subscribe: signal.subscribe,
    listenForError: listener => errors.add(listener),
    listenForNotifications: listener => listeners.add(listener),
    setGateway(address) {
      if (gateway && gateway !== address) clear();
      gateway = address;
      if (gateway) syncCalls();
    },
    async control(action, callId) {
      const call = calls.get(callId);
      if (!phone || !call) throw fault('callNotFound');
      if (action === 'answer' && isIncomingCall(call)) {
        const waiting = [...calls.values()].some(other => other.callId !== callId && isConnectedCall(other));
        if (!waiting) return deadline(phone.answer({ callId }));
        if (canAnswerWaiting) return deadline(phone.accept({ callId, action: 'accept' }));
      } else if (action === 'decline' && isIncomingCall(call)) {
        return deadline(phone.decline({ callId }));
      } else if (action === 'end' && !isIncomingCall(call) && call.status !== 'disconnecting') {
        return deadline(phone.end({ callId }));
      }
      throw fault('unavailable');
    },
    dispose() {
      for (const unsubscribe of off) unsubscribe();
      clear();
    },
  };
}

function shuffleState(playback) {
  if (playback.shuffleMode === 'off') return false;
  if (['songs', 'albums'].includes(playback.shuffleMode)) return true;
  return typeof playback.shuffle === 'boolean' ? playback.shuffle : null;
}

function reportedFields(update) {
  return Object.fromEntries(Object.entries(update ?? {}).filter(([, value]) => value != null));
}

function differentTrack(track, update) {
  if (update.persistentId && track?.persistentId) return update.persistentId !== track.persistentId;
  if (update.uri && track?.uri) return update.uri !== track.uri;
  return Boolean((update.title && update.title !== track?.title) || (update.artist && track?.artist && update.artist !== track.artist));
}

export function translatePlayback({ state }, capabilities, now = Date.now()) {
  if (!capabilities?.gateway) return emptyPlayback('offline');
  if (capabilities.musicProvider !== 'spotify') return emptyPlayback('auth');
  if (!state) return emptyPlayback('connecting');
  const { playback = {}, track, options, context, target, queue } = state;
  const uri = validUri(track?.uri) ? track.uri : null;
  const kind = uri?.startsWith('spotify:episode:') ? 'podcastEpisode' : 'track';
  const shuffle = shuffleState(playback);
  return {
    ...emptyPlayback('ready'),
    track: track ? {
      kind, uri, name: track.title || 'Untitled', artist: track.artist || track.albumArtist || '',
      album: track.album || '', artId: track.artworkId ?? null,
      durationMs: Math.max(0, track.durationMs || 0),
      saved: typeof track.liked === 'boolean' ? track.liked : null,
      canSave: Boolean(uri) && track.isLikeSupported !== false,
      persistentId: track.persistentId,
    } : null,
    context: validUri(context?.uri) ? { name: context.name, uri: context.uri } : null,
    target: target ?? { name: capabilities.gateway.name || 'iPhone' },
    playing: playback.state === 'playing',
    positionMs: Math.max(0, playback.positionMs || 0),
    observedAt: now - Math.max(0, playback.positionAgeMs || 0),
    speed: options?.speed > 0 ? options.speed : 1,
    shuffle,
    repeat: ['off', 'all', 'one'].includes(playback.repeat) ? playback.repeat : null,
    seekSupported: Boolean(track?.durationMs) && playback.setElapsedTimeAvailable !== false,
    // The daemon routes relative volume through the companion or iAP2 media keys.
    volumeSupported: true,
    shuffleSupported: shuffle !== null,
    repeatSupported: ['off', 'all', 'one'].includes(playback.repeat),
    queueSupported: playback.queueListAvail !== false,
    upcomingArt: upcomingArt(queue, track?.artworkId),
    targetsSupported: capabilities.available?.playbackTargets === true,
    voiceSupported: capabilities.available?.voice === true,
  };
}

export function createBridgePlayback(client, { pollMs = 5_000 } = {}) {
  const playback = makeSignal(emptyPlayback());
  const phone = connectPhone(client);
  const errors = new Set();
  const events = new Set();
  const unsubs = [];
  const artwork = new Map();
  const artworkRequests = new Map();
  let capabilities;
  let latest;
  let playlistName;
  let capabilityRevision = 0;
  let playerRevision = 0;
  let authenticationRequired = false;
  let inFlight = false;
  let refreshPending = false;
  let refreshAt = Infinity;
  let refreshSoon;
  let disposed = false;
  let currentVolume;
  let lastVolumeRequest;

  function emit(event) {
    for (const listener of events) listener(event);
  }

  function offline(status) {
    latest = undefined;
    playlistName = undefined;
    currentVolume = lastVolumeRequest = undefined;
    playback.publish(emptyPlayback(status));
  }

  function publishLatest() {
    const state = translatePlayback(latest.reply, capabilities, latest.receivedAt);
    const { context } = state;
    if (playlistName?.uri !== context?.uri) playlistName = undefined;
    if (!state.track || !isPlaylistUri(context?.uri)) {
      playback.publish(state);
      return;
    }
    if (context.name?.trim()) {
      playlistName = { uri: context.uri, name: context.name };
    } else if (!playlistName && client.library.resolveContext) {
      const lookup = { uri: context.uri };
      playlistName = lookup;
      void libraryResponse(client.library.resolveContext({ uri: lookup.uri }, LIBRARY_REQUEST)).then(({ name }) => {
        if (disposed || lookup !== playlistName || !name?.trim()) return;
        lookup.name = name;
        publishLatest();
      }).catch(() => { /* Keep the album subtitle if the playlist name is unavailable. */ });
    }
    playback.publish(playlistName?.name ? { ...state, context: { ...context, name: playlistName.name } } : state);
  }

  function accept(reply, receivedAt = Date.now()) {
    if (!capabilities?.gateway || authenticationRequired || disposed) return;
    const previous = latest?.reply.state;
    if (previous?.target?.id !== reply.state?.target?.id) {
      currentVolume = lastVolumeRequest = undefined;
    } else if (previous && reply.state?.playback && shuffleState(reply.state.playback) === null) {
      const shuffle = shuffleState(previous.playback ?? {});
      if (shuffle !== null) {
        reply = { ...reply, state: { ...reply.state, playback: { ...reply.state.playback, shuffle } } };
      }
    }
    latest = { reply, receivedAt };
    publishLatest();
  }

  function acceptDelta({ mediaItem, playback: changes } = {}) {
    if (!capabilities?.gateway || authenticationRequired || disposed) return;
    const trackFields = reportedFields(mediaItem);
    const { positionMs, playing, shuffle, shuffleMode, playbackSpeed, ...playbackFields } = reportedFields(changes);
    const shuffleChange = shuffleState({ shuffle, shuffleMode });
    const state = latest?.reply.state;
    if (!state) {
      scheduleRefresh(0);
      return;
    }
    const hasTrackUpdate = Object.entries(trackFields).some(([key, value]) => state.track?.[key] !== value);
    const changedTrack = hasTrackUpdate && differentTrack(state.track, trackFields);
    const shuffleUpdated = shuffleChange !== null && (shuffleChange !== shuffleState(state.playback ?? {}) ||
      (shuffleMode !== undefined && shuffleMode !== state.playback?.shuffleMode));
    const playerChanged = hasTrackUpdate || shuffleUpdated ||
      (playing !== undefined && playing !== (state.playback?.state === 'playing')) ||
      (playbackSpeed > 0 && playbackSpeed !== state.options?.speed) ||
      Object.entries(playbackFields).some(([key, value]) => state.playback?.[key] !== value);
    if (!playerChanged && positionMs === undefined) return;
    const now = Date.now();
    const nextPlayback = {
      ...state.playback, ...playbackFields,
      positionMs: positionMs ?? (changedTrack ? 0 : position(playback.get(), now)),
      positionAgeMs: 0,
    };
    if (playing !== undefined) nextPlayback.state = playing ? 'playing' : 'paused';
    if (shuffleUpdated) {
      nextPlayback.shuffle = shuffleChange;
      nextPlayback.shuffleMode = shuffleMode;
    }
    if (playerChanged) playerRevision++;
    accept({
      ...latest.reply,
      state: {
        ...state,
        track: hasTrackUpdate ? { ...(changedTrack ? undefined : state.track), ...trackFields } : state.track,
        playback: nextPlayback,
        options: playbackSpeed > 0 ? { ...state.options, speed: playbackSpeed } : state.options,
      },
    }, now);
    if (changedTrack || (hasTrackUpdate && !state.track) || shuffleUpdated ||
      (playbackFields.queueIndex != null && playbackFields.queueIndex !== state.playback?.queueIndex)) scheduleRefresh(300);
  }

  function updateCapabilities(next) {
    const previousGateway = capabilities?.gateway?.address;
    const previousProvider = capabilities?.musicProvider;
    capabilities = next;
    phone.setGateway(next?.gateway?.address);
    if (!next?.gateway) return offline('offline');
    if (next.musicProvider !== 'spotify') return offline('auth');
    if (previousGateway !== next.gateway.address || previousProvider !== next.musicProvider) {
      offline(authenticationRequired ? 'auth' : 'connecting');
      scheduleRefresh(100);
    } else if (latest) {
      publishLatest();
    }
  }

  function report(code, affectsPlayback = true) {
    if (code === 'unauthorized' && affectsPlayback) {
      authenticationRequired = true;
      playerRevision++;
      offline('auth');
    }
    if (code === 'noGateway') {
      capabilityRevision++;
      capabilities = undefined;
      phone.setGateway(undefined);
      offline('offline');
    }
    if (code === 'requestTimeout' && affectsPlayback) offline('network');
    for (const listener of errors) listener(fault(code));
  }

  async function refresh() {
    if (inFlight || disposed) return;
    inFlight = true;
    const startingCapabilityRevision = capabilityRevision;
    const startingPlayerRevision = playerRevision;
    try {
      const result = await response(client.capabilities.get());
      if (startingCapabilityRevision === capabilityRevision && !disposed) updateCapabilities(result.capabilities);
      if (!capabilities?.gateway || capabilities.musicProvider !== 'spotify' || disposed) return;
      const connectionRevision = capabilityRevision;
      if (authenticationRequired) {
        await libraryResponse(client.library.browse({ nodeId: 'playlists', limit: 1, offset: 0 }, LIBRARY_REQUEST));
        if (connectionRevision !== capabilityRevision || disposed) return;
        authenticationRequired = false;
      }
      const snapshotRevision = playerRevision;
      const snapshot = await response(client.player.stateGet());
      if (connectionRevision === capabilityRevision && snapshotRevision === playerRevision && !disposed) {
        accept(snapshot);
      }
    } catch (error) {
      if (capabilityRevision === startingCapabilityRevision && playerRevision === startingPlayerRevision && !disposed) {
        if (error.code === 'unauthorized') authenticationRequired = true;
        if (!authenticationRequired) capabilities = undefined;
        offline(authenticationRequired ? 'auth' : 'network');
      }
    } finally {
      inFlight = false;
      if (refreshPending) {
        refreshPending = false;
        scheduleRefresh(0);
      }
    }
  }

  function scheduleRefresh(ms = 350) {
    const when = Date.now() + ms;
    if (disposed || when >= refreshAt) return;
    clearTimeout(refreshSoon);
    refreshAt = when;
    refreshSoon = setTimeout(() => {
      refreshAt = Infinity;
      if (inFlight) refreshPending = true;
      else void refresh();
    }, ms);
  }

  function releaseArtwork(id) {
    const url = artwork.get(id);
    if (url) URL.revokeObjectURL(url);
    artwork.delete(id);
  }

  unsubs.push(
    client.capabilities.onUpdate(({ capabilities: next }) => {
      capabilityRevision++;
      updateCapabilities(next);
    }),
    client.player.onSnapshot(reply => {
      if (capabilities?.gateway && !authenticationRequired) {
        playerRevision++;
        accept(reply);
      }
    }),
    client.player.onQueueChanged(({ current: playing, items } = {}) => {
      if (playing && differentTrack(latest?.reply.state?.track, playing)) scheduleRefresh(150);
      if (items && playback.get().status === 'ready') {
        const current = playback.get();
        playback.publish({ ...current, upcomingArt: upcomingArt(items, current.track?.artId) });
      }
      emit('queue');
    }),
    client.player.onTargetsChanged(() => emit('targets')),
    client.player.onErrorEvent(({ error }) => report(errorCode(error))),
    client.library.onErrorEvent(({ error }) => report(errorCode(error), false)),
    client.audio.onErrorEvent(({ error }) => report(errorCode(error), false)),
    client.library.onFavoriteChanged(({ uri, liked }) => {
      const current = playback.get();
      if (current.track?.uri === uri) {
        playerRevision++;
        if (latest?.reply.state?.track?.uri === uri) {
          const { reply } = latest;
          latest.reply = { ...reply, state: { ...reply.state, track: { ...reply.state.track, liked } } };
        }
        playback.publish({ ...current, track: { ...current.track, saved: liked } });
      }
      emit('liked');
    }),
    client.asset.onReady(({ id }) => emit('art:' + id)),
    client.asset.onCleared(({ id }) => releaseArtwork(id)),
  );
  if (client.player.onDelta) unsubs.push(client.player.onDelta(acceptDelta));
  if (client.on) {
    unsubs.push(client.on(({ type }) => {
      if (type === 'open') scheduleRefresh(0);
      if (type === 'close') {
        capabilityRevision++;
        playerRevision++;
        capabilities = undefined;
        phone.setGateway(undefined);
        offline('network');
      }
    }));
  }
  if (client.audio.onVolumeChanged) {
    unsubs.push(client.audio.onVolumeChanged(({ level }) => {
      if (Number.isFinite(level) && level >= 0 && level <= 1) currentVolume = level;
    }));
  }

  const poll = setInterval(refresh, pollMs);
  void refresh();

  async function libraryResponse(promise) {
    try {
      return await response(promise, LIBRARY_REQUEST.timeoutMs + 500);
    } catch (error) {
      if (error.kind === 'request-timed-out') throw fault('requestTimeout');
      throw error;
    }
  }

  function requireReady() {
    const state = playback.get();
    if (state.status !== 'ready') throw fault(state.status === 'auth' ? 'unauthorized' : 'noGateway');
    return state;
  }

  async function list({ type, node, query, kind, offset = 0 }) {
    const state = requireReady();
    const options = { limit: node === 'playlists' ? 50 : PAGE_SIZE, offset };
    const library = client.library;
    switch (type) {
      case 'recent':
      case 'browse': {
        const nodeId = type === 'recent' ? 'recently-played' : node;
        const request = nodeId ? { ...options, nodeId } : { ...options, nodeId: null, preview: 0 };
        const { result } = await libraryResponse(library.browse(request, LIBRARY_REQUEST));
        return listPage(result?.entries, entry => libraryItem(entry?.type === 'item' ? entry.data : entry ?? undefined), offset, result?.hasMore);
      }
      case 'search': {
        const { result } = await libraryResponse(library.search({ ...options, query, kinds: kind ? [kind] : null }, LIBRARY_REQUEST));
        return listPage(result?.items, libraryItem, offset, result?.hasMore);
      }
      case 'liked': {
        const { page } = await libraryResponse(library.favoritesList(options, LIBRARY_REQUEST));
        return listPage(page?.items, item => item?.type === 'track' ? libraryItem(item) : null, offset, page?.hasMore);
      }
      case 'queue': {
        if (!state.queueSupported) throw fault('notSupported');
        const { items } = await response(client.player.queueGet());
        return listPage(items ?? [], queueItem, 0, false);
      }
      case 'targets': {
        if (!state.targetsSupported) throw fault('notSupported');
        const { targets } = await response(client.player.targetsGet());
        return {
          items: targets.map(target => ({ ...target, active: target.isActive })),
          hasMore: false,
        };
      }
      default:
        throw fault('notSupported');
    }
  }

  async function controls(action, value) {
    const state = requireReady();
    const player = client.player;
    let command;
    switch (action) {
      case 'toggle':
        command = state.playing ? player.pause() : player.resume();
        break;
      case 'pause':
        command = player.pause();
        break;
      case 'resume':
        command = player.resume();
        break;
      case 'next':
        command = player.skipNext();
        break;
      case 'previous':
        command = player.skipPrev({ allowSeeking: value !== false });
        break;
      case 'seek':
        if (state.seekSupported) command = player.seekTo({ positionMs: Math.round(value) });
        break;
      case 'shuffle':
        if (state.shuffleSupported) command = player.setShuffle({ on: value ?? !state.shuffle });
        break;
      case 'repeat':
        if (state.repeatSupported) {
          const mode = { off: 'all', all: 'one', one: 'off' }[state.repeat];
          command = player.setRepeat({ mode });
        }
        break;
      case 'favorite':
        if (state.track?.canSave) {
          const { uri, kind, persistentId, saved } = state.track;
          const item = { uri, kind, persistentId };
          command = client.library.favoritesSet({ item, liked: saved !== true });
        }
        break;
      case 'volume': {
        if (!Number.isFinite(value) || value === 0) throw fault('notSupported');
        const targetVolume = state.target?.volumePercent;
        const measured = currentVolume ?? (Number.isFinite(targetVolume) ? clamp(targetVolume / 100, 0, 1) : undefined);
        if (client.audio.setVolume && capabilities?.authority?.includes('volume') && measured !== undefined) {
          const now = Date.now();
          const baseline = lastVolumeRequest && now - lastVolumeRequest.at < 600 ? lastVolumeRequest.level : measured;
          const level = clamp(Math.round((baseline + Math.sign(value) * .02) * 100) / 100, 0, 1);
          lastVolumeRequest = { at: now, level };
          await deadline(client.audio.setVolume({ level }));
          return Math.round(level * 100);
        }
        return deadline(value > 0 ? client.audio.volumeUp() : client.audio.volumeDown());
      }
      case 'play':
        if (validUri(value.uri)) {
          const context = validUri(value.contextUri) ? { contextUri: value.contextUri } : null;
          command = player.play({ uri: value.uri, context });
        }
        break;
      case 'enqueue':
        if (validUri(value.uri)) command = player.queue({ uri: value.uri, position: { type: 'append' } });
        break;
      case 'queueSelect':
        if (state.queueSupported && Number.isInteger(value) && value >= 0) command = player.skipToIndex({ index: value });
        break;
      case 'transfer':
        if (state.targetsSupported) command = player.transferTo({ targetId: value });
        break;
    }
    if (!command) throw fault('notSupported');
    await deadline(command);
    scheduleRefresh();
  }

  return {
    subscribe: playback.subscribe,
    phone: {
      ...phone,
      async playMessageSound() {
        if (!capabilities?.gateway || disposed) return;
        const name = capabilities.audio?.earcons?.find(name => /^(?:notification|message|chime|ping|ding)(?:[-_ ]?tone)?$/i.test(name));
        if (name) return deadline(client.audio.earcon({ name }));
        if (capabilities.available?.audioTts) {
          return deadline(client.audio.tts({ id: 'roadline-message-' + Date.now(), text: 'Message' }));
        }
      },
    },
    listenForErrors(listener) {
      errors.add(listener);
      return () => errors.delete(listener);
    },
    listen(listener) {
      events.add(listener);
      return () => events.delete(listener);
    },
    async artwork(id) {
      if (artwork.has(id)) {
        const url = artwork.get(id);
        artwork.delete(id);
        artwork.set(id, url);
        return url;
      }
      if (!artworkRequests.has(id)) {
        const requestId = globalThis.crypto?.randomUUID?.() ?? 'roadline-art-' + Date.now() + '-' + Math.random();
        const pending = response(client.asset.get({ id, requestId })).then(({ bytes, mime }) => {
          if (disposed || !bytes?.length || bytes.length > 4_000_000) return null;
          const url = URL.createObjectURL(new Blob([bytes], { type: ASSET_MIME.has(mime) ? mime : 'image/jpeg' }));
          artwork.set(id, url);
          // Keep the visible rows plus the current and next covers within a bounded cache.
          if (artwork.size > 14) releaseArtwork(artwork.keys().next().value);
          return url;
        }).catch(() => null).finally(() => artworkRequests.delete(id));
        artworkRequests.set(id, pending);
      }
      return artworkRequests.get(id);
    },
    async list(request) {
      try {
        return await list(request);
      } catch (error) {
        if (error.code === 'noGateway') report(error.code);
        if (['liked', 'browse', 'search', 'recent'].includes(request.type)) {
          if (['unimplemented', 'unsupported', 'malformed'].includes(error.code)) throw fault('unexpectedReply');
          if (error.code === 'notSupported' || error.code === 'handlerFailed') throw fault('libraryUnavailable');
        }
        throw error;
      }
    },
    controls,
    listenForVoice(activity, intent) {
      if (!client.voice) return;
      unsubs.push(client.voice.onActivity(activity));
      if (intent) unsubs.push(client.voice.onIntent(intent));
    },
    async voice(command) {
      const voice = client.voice;
      if (!voice || client.connectionState && client.connectionState !== 'open') throw fault('voiceUnavailable');
      if (command === 'start') {
        if (!capabilities?.available?.voice) throw fault('voiceUnavailable');
        const { state } = await response(voice.stateGet({ timeoutMs: 4500 }));
        if (state.muted) throw fault('micMuted');
        if (state.capturing || state.phase === 'thinking') throw fault('voiceBusy');
        await deadline(voice.pushToTalk());
      } else {
        await deadline(command === 'release' ? voice.release() : voice.cancel());
      }
    },
    async brightness() {
      const { state } = await response(client.hardware.stateGet());
      return state.brightness;
    },
    async setBrightness({ mode, level }) {
      await deadline(client.hardware.displaySetMode({ mode }));
      if (mode === 'manual') await deadline(client.hardware.displaySetLevel({ level }));
    },
    async loadPreferences() {
      const { value } = await response(client.store.get({ key: PREFS_KEY }));
      return value ?? null;
    },
    async savePreferences(value) {
      await response(client.store.put({ key: PREFS_KEY, value }));
    },
    dispose() {
      disposed = true;
      phone.dispose();
      clearInterval(poll);
      clearTimeout(refreshSoon);
      for (const off of unsubs) off();
      for (const id of artwork.keys()) releaseArtwork(id);
    },
  };
}
