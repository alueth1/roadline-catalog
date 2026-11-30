import {
  clamp, contextPreset, durationLabel, emptyPlayback, friendlyError, PLAYLIST_ORDERS, position, presetFrom,
  readPreferences, savePreferences,
} from './model.js';
import { connectInputs } from './input.js';
import { connectPhoneUI } from './phone.js';
import { createNavigation } from './navigation.js';
import { createMapsView } from './maps-view.js';
import { PARKING, TRIP_STATUS, parseParking } from './trip-sync.js';
import {
  brightnessView, header, listView, playbackView, playlistsView, presetChoices, presetPickerView, presetsView, settingsView,
} from './view.js';

const titles = {
  now: 'Now Playing', library: 'Library', queue: 'Queue', liked: 'Liked Songs',
  recent: 'Recently played', search: 'Search', targets: 'Playback devices',
};
const listTypes = ['library', 'browse', 'queue', 'liked', 'recent', 'search', 'targets'];
const libraryViews = ['library', 'browse', 'liked', 'search'];
const playerCommands = ['toggle', 'next', 'previous', 'shuffle', 'repeat', 'favorite'];
const browsableKinds = ['playlist', 'album', 'artist', 'show'];

function makeRoute(type, extra = {}) {
  return {
    type, title: titles[type], items: [], offset: 0, loading: false, hasMore: false,
    request: 0, error: null, query: '', scrollTop: 0, scrollLeft: 0, dialIndex: -1, ...extra,
  };
}

function playbackKey(state, route) {
  if (route === 'now') {
    const { status, track, context, playing, shuffle, shuffleSupported, seekSupported } = state;
    return JSON.stringify([status, track?.name, track?.artist, track?.album, track?.durationMs,
      context?.uri, context?.name, playing, shuffle, shuffleSupported, seekSupported]);
  }
  return JSON.stringify([
    state.status, state.queueSupported, state.queueEditSupported, state.targetsSupported,
    route === 'settings' ? [state.target?.name, state.track?.canSave, state.track?.saved, state.repeat] : null,
  ]);
}

function artworkTint(img) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 8;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(img, 0, 0, 8, 8);
  const pixels = context.getImageData(0, 0, 8, 8).data;
  const sum = [0, 0, 0];
  let weightTotal = 0;
  for (let p = 0; p < pixels.length; p += 4) {
    const rgb = [pixels[p], pixels[p + 1], pixels[p + 2]];
    const weight = 1 + 3 * (Math.max(...rgb) - Math.min(...rgb)) / 255;
    for (let channel = 0; channel < 3; channel++) sum[channel] += rgb[channel] * weight;
    weightTotal += weight;
  }
  const color = sum.map(value => value / weightTotal);
  const luminance = .2126 * color[0] + .7152 * color[1] + .0722 * color[2];
  const strength = Math.min(1.45, 120 / Math.max(1, luminance));
  return color.map(value => Math.round(clamp(value * strength, 12, 213))).join(' ');
}

export function startApp(backend, { startingPresets, maps, tripSync } = {}) {
  const app = document.getElementById('app');
  app.innerHTML = `<div class="screen">
    <header class="screen-header"></header>
    <main></main>
    <p class="voice-status" role="status" hidden></p>
    <div class="toast" role="status"></div>
    <button class="clock" type="button" data-action="wake" aria-label="Dismiss clock" hidden><strong></strong><span></span></button>
    <aside class="message-banner" aria-label="Message notification" hidden></aside>
    <section class="phone-call" role="dialog" aria-modal="true" aria-labelledby="call-label caller-name" tabindex="-1" hidden></section>
  </div>`;
  const screen = app.firstElementChild;
  const top = screen.querySelector('header');
  const main = screen.querySelector('main');
  const toast = screen.querySelector('.toast');
  const voiceStatus = screen.querySelector('.voice-status');
  const clock = screen.querySelector('.clock');
  const phoneUI = connectPhoneUI(screen, backend.phone);
  const navigation = maps && createNavigation(maps);
  let storage;
  let parking;
  try {
    storage = window.localStorage;
    parking = parseParking(storage.getItem(PARKING));
  } catch { /* Settings still work for this session. */ }
  const mapsView = navigation && createMapsView(navigation, parking, saveParking);
  let phoneTrip;
  let parkingWrites = Promise.resolve();
  let prefs = readPreferences(storage, startingPresets);
  let prefRevision = 0;
  let writePrefs = Promise.resolve();
  let state = emptyPlayback();
  let stateKey = '';
  let routeHistory = [makeRoute('now')];
  let renderedRoute;
  let artObserver;
  let assignment;
  let brightness;
  let lastInput = Date.now();
  let messageTimeout;
  let artId;
  let displayedCover;
  let displayedTint;
  let missingArtTimer;
  let artRequest = 0;
  let lastTrack;
  let warmArtKey;
  let voicePhase = 'idle';
  let voiceTimer;
  const view = () => routeHistory.at(-1);

  function saveParking(spot) {
    const value = JSON.stringify(spot);
    let savedLocally = false;
    try {
      storage.setItem(PARKING, value);
      savedLocally = true;
    } catch { /* The BridgeThing document can save it independently. */ }
    if (savedLocally) parking = spot;
    if (!tripSync) return Promise.resolve(savedLocally ? 'saved' : 'failed');
    const write = parkingWrites.then(() => tripSync.set(PARKING, spot));
    parkingWrites = write.catch(() => {});
    return write.then(() => {
      if (!parking || spot.savedAt >= parking.savedAt) parking = spot;
      return 'saved';
    }, () => savedLocally ? 'local' : 'failed');
  }

  function message(value) {
    clearTimeout(messageTimeout);
    toast.textContent = value;
    toast.classList.add('visible');
    messageTimeout = setTimeout(() => toast.classList.remove('visible'), 2400);
  }

  function drawVoice() {
    const button = main.querySelector('[data-action="voice"]');
    const listening = voicePhase === 'listening';
    if (button) {
      button.setAttribute('aria-pressed', String(listening));
      button.querySelector('strong').textContent = listening ? 'Finish speaking' : 'Press to talk';
    }
    voiceStatus.hidden = voicePhase === 'idle';
    voiceStatus.textContent = { starting: 'Starting mic…', listening: 'Listening…', thinking: 'Working…' }[voicePhase] || '';
  }

  function setVoicePhase(phase) {
    clearTimeout(voiceTimer);
    voicePhase = phase;
    drawVoice();
  }

  async function voiceCommand(command) {
    try {
      await backend.voice(command);
    } catch (error) {
      setVoicePhase('idle');
      message(friendlyError(error));
    }
  }

  async function toggleVoice() {
    if (!backend.voice) return message('Voice is available on the Car Thing.');
    if (voicePhase === 'listening') {
      setVoicePhase('thinking');
      voiceTimer = setTimeout(() => setVoicePhase('idle'), 18_000);
      await voiceCommand('release');
    } else if (voicePhase === 'idle') {
      setVoicePhase('starting');
      voiceTimer = setTimeout(() => {
        setVoicePhase('idle');
        void backend.voice('cancel').catch(() => {});
        message('No voice response from BridgeThing.');
      }, 10_000);
      await voiceCommand('start');
    }
  }

  function updatePrefs(patch) {
    prefs = { ...prefs, ...patch };
    prefRevision++;
    const localSaved = savePreferences(storage, prefs);
    if (backend.savePreferences) {
      const json = JSON.stringify(prefs);
      writePrefs = writePrefs.then(() => backend.savePreferences(json)).catch(() => {
        if (!localSaved) message('Settings could not be saved.');
      });
    } else if (!localSaved) message('Settings could not be saved.');
    render();
  }

  function activity() {
    lastInput = Date.now();
    clock.hidden = true;
  }

  function updateClock() {
    const idle = Date.now() - lastInput;
    const show = !phoneUI.hasCall() && !prefs.drive && view().type === 'now' && !state.playing && state.status === 'ready' &&
      Boolean(prefs.clockAfter) && idle >= prefs.clockAfter;
    clock.hidden = !show;
    if (show) {
      const now = new Date();
      clock.querySelector('strong').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      clock.querySelector('span').textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    }
  }

  function drawPosition() {
    const fill = main.querySelector('.timeline-fill');
    if (!fill || !state.track) return;
    const duration = state.track.durationMs;
    const slider = main.querySelector('[data-seek]');
    const editing = slider?.dataset.editing === 'yes';
    const current = editing ? Number(slider.value) : position(state);
    if (slider) {
      if (!editing) slider.value = String(current);
      slider.setAttribute('aria-valuetext', durationLabel(current) + ' of ' + durationLabel(duration));
    }
    fill.style.width = duration ? clamp(current / duration * 100, 0, 100) + '%' : '0%';
  }

  function displayArt() {
    const slot = main.querySelector('.cover');
    if (!slot) return;
    const image = slot.querySelector('[data-cover]');
    if (displayedCover && image !== displayedCover) {
      image.replaceWith(displayedCover);
    } else if (!displayedCover) {
      image.hidden = true;
      image.removeAttribute('src');
    }
    if (displayedTint) screen.style.setProperty('--art-tint', displayedTint);
    else screen.style.removeProperty('--art-tint');
  }

  async function requestArtwork(retry = false) {
    const next = state.track?.artId || null;
    const track = state.track && (state.track.uri || state.track.persistentId || state.track.name);
    if (next === artId && track === lastTrack && !retry) return;
    artId = next;
    lastTrack = track;
    const request = ++artRequest;
    clearTimeout(missingArtTimer);
    const clear = () => {
      displayedCover = displayedTint = undefined;
      displayArt();
    };
    if (!track) return clear();
    if (displayedCover?.dataset.artId === next) return;
    // Keep the previous cover on screen while the phone supplies the next one.
    missingArtTimer = setTimeout(clear, 3000);
    if (!next) return;
    try {
      const url = await backend.artwork(next);
      if (!url || request !== artRequest) return;
      const image = new Image();
      image.alt = '';
      image.draggable = false;
      image.dataset.cover = '';
      image.dataset.artId = next;
      image.src = url;
      await image.decode();
      if (request !== artRequest) return;
      clearTimeout(missingArtTimer);
      displayedCover = image;
      try { displayedTint = artworkTint(image); } catch { displayedTint = undefined; }
      displayArt();
    } catch { /* The timed placeholder covers missing assets. */ }
  }

  function warmUpcoming(ids) {
    const key = (ids ?? []).join('\n');
    if (key === warmArtKey) return;
    warmArtKey = key;
    for (const id of ids ?? []) void backend.artwork(id).catch(() => {});
  }

  async function loadItemArt(img) {
    if (img.dataset.loading !== undefined || img.dataset.loaded !== undefined) return;
    img.dataset.loading = '';
    img.dataset.requested = '';
    try {
      const url = await backend.artwork(img.dataset.itemArt);
      if (img.isConnected && url) {
        img.onload = () => { img.dataset.loaded = ''; };
        img.src = url;
      }
    } catch { /* Keep the placeholder if the companion has no cover. */ }
    finally { delete img.dataset.loading; }
  }

  function observeItemArt(scroller) {
    const images = scroller.querySelectorAll('[data-item-art]');
    if (!images.length) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting || !entry.target.isConnected) continue;
        observer.unobserve(entry.target);
        void loadItemArt(entry.target);
      }
    }, { root: scroller, rootMargin: '55px' });
    for (const img of images) observer.observe(img);
    artObserver = observer;
  }

  function dialItems() {
    return Array.from(main.querySelectorAll('[data-dial]:not(:disabled)'));
  }

  function render() {
    const route = view();
    const sameRoute = renderedRoute === route;
    const focused = document.activeElement;
    const prior = focused?.dataset;
    const searchInput = sameRoute && focused?.name === 'query' ? focused.value : null;
    const oldScroller = main.querySelector('.scroll');
    if (renderedRoute && oldScroller) {
      renderedRoute.scrollTop = oldScroller.scrollTop;
      renderedRoute.scrollLeft = oldScroller.scrollLeft;
    }
    artObserver?.disconnect();
    screen.dataset.theme = prefs.theme;
    screen.dataset.night = String(prefs.night);
    phoneUI.setMessagesEnabled(prefs.messages);
    screen.classList.toggle('reduce-motion', !prefs.motion || prefs.drive);
    screen.classList.toggle('now-screen', route.type === 'now');
    const headerMarkup = header(route, prefs, Boolean(mapsView));
    if (top.markup !== headerMarkup) {
      top.innerHTML = top.markup = headerMarkup;
    }

    switch (route.type) {
      case 'now':
        main.innerHTML = playbackView(state, prefs.drive);
        displayArt();
        drawPosition();
        break;
      case 'maps':
        if (main.firstElementChild !== mapsView.element) main.replaceChildren(mapsView.element);
        mapsView.redraw();
        break;
      case 'library':
        main.innerHTML = playlistsView(route, state, prefs.playlistOrder);
        break;
      case 'settings':
        main.innerHTML = settingsView(prefs, state, brightness);
        break;
      case 'brightness':
        main.innerHTML = brightnessView(brightness);
        break;
      case 'presets':
        main.innerHTML = presetsView(prefs);
        break;
      case 'presetPicker':
        main.innerHTML = presetPickerView(route.index, route.candidate, prefs.presets[route.index]);
        break;
      default:
        main.innerHTML = listView(route, route, state);
        break;
    }
    drawVoice();
    const scroller = main.querySelector('.scroll');
    if (scroller) {
      scroller.scrollTop = route.scrollTop;
      scroller.scrollLeft = route.scrollLeft;
      observeItemArt(scroller);
    }
    if (searchInput !== null) {
      const input = main.querySelector('input[name="query"]');
      if (input) {
        input.value = searchInput;
        input.focus({ preventScroll: true });
      }
    } else if (sameRoute && prior?.action) {
      const matches = Array.from(screen.querySelectorAll('[data-action]:not(:disabled)'));
      matches.find(candidate => ['action', 'index', 'value'].every(key => candidate.dataset[key] === prior[key]))
        ?.focus({ preventScroll: true });
    }
    const items = dialItems();
    if (items.length) {
      route.dialIndex = Math.min(route.dialIndex, items.length - 1);
      if (['library', 'queue'].includes(route.type) && route.dialIndex < 0 && items[0].dataset.action === 'item') route.dialIndex = 0;
      items[route.dialIndex]?.classList.add('dial-focus');
    }
    stateKey = playbackKey(state, route.type);
    renderedRoute = route;
    navigation?.setVisible(route.type === 'maps');
    updateClock();
  }

  async function populate(route = view(), more = false) {
    if (!listTypes.includes(route.type) || state.status !== 'ready') return;
    if (route.type === 'search' && !route.query) return;
    if (more && route.loading) return;
    const isLibrary = route.type === 'library';
    const refreshQueue = route.type === 'queue' && route.items.length > 0;
    const request = ++route.request;
    route.loading = true;
    route.error = null;
    if (!more) {
      if (!refreshQueue) route.items = [];
      route.hasMore = false;
      route.offset = 0;
    }
    if (view() === route && !refreshQueue) render();
    try {
      const type = isLibrary ? 'browse' : route.type;
      const node = isLibrary ? 'playlists' : route.node;
      do {
        const result = await backend.list({ type, node, query: route.query, offset: route.offset });
        if (route.request !== request || state.status !== 'ready') return;
        const items = isLibrary ? result.items.filter(item => item.kind === 'playlist') : result.items;
        route.items = refreshQueue ? items : route.items.concat(items);
        const next = result.nextOffset ?? route.offset + result.items.length;
        route.hasMore = result.hasMore && next > route.offset;
        route.offset = next;
        if (isLibrary && route.hasMore && prefs.playlistOrder === 'source' && view() === route) render();
      } while (isLibrary && route.hasMore && routeHistory.includes(route));
    } catch (error) {
      if (route.request === request) route.error = friendlyError(error);
    } finally {
      if (route.request === request) {
        route.loading = false;
        if (view() === route) render();
      }
    }
  }

  async function updateBrightness() {
    try {
      brightness = await backend.brightness();
      if (['settings', 'brightness'].includes(view().type)) render();
    } catch { /* Hardware status can be unavailable until BridgeThing starts. */ }
  }

  function go(type, extra) {
    if ((type === 'maps' && !mapsView) || (prefs.drive && !['now', 'maps'].includes(type))) return;
    if (type === 'now') routeHistory = [makeRoute('now')];
    else if (type !== view().type || extra) routeHistory = [...routeHistory.slice(-15), makeRoute(type, extra)];
    render();
    void populate();
    if (['settings', 'brightness'].includes(type)) void updateBrightness();
  }

  function back(physical = false) {
    const { type } = view();
    if (type === 'maps' && mapsView.hideKeyboard()) return;
    if (type === 'maps' && mapsView.closeParking()) return;
    if (prefs.drive && type !== 'maps') return;
    if (type === 'queue') return go('now');
    if (physical && type === 'now') return go('library');
    if (physical && libraryViews.includes(type)) {
      assignment = null;
      return go('now');
    }
    if (type === 'library' && assignment != null) assignment = null;
    if (routeHistory.length > 1) routeHistory.pop();
    render();
    const route = view();
    if (listTypes.includes(route.type) && !route.loading && !route.items.length) void populate(route);
  }

  function setDrive() {
    assignment = null;
    routeHistory = [makeRoute('now')];
    updatePrefs({ drive: !prefs.drive });
  }

  async function run(command, value) {
    if (state.status !== 'ready') return false;
    try {
      const result = await backend.controls(command, value);
      if (command === 'volume' && Number.isFinite(result)) message('Volume · ' + result + '%');
      return true;
    } catch (error) {
      message(friendlyError(error));
      return false;
    }
  }

  function assign(index, preset) {
    const next = prefs.presets.slice();
    next[index] = preset;
    updatePrefs({ presets: next });
    message(preset ? 'Preset ' + (index + 1) + ' · ' + preset.name : 'Preset ' + (index + 1) + ' cleared');
  }

  function selectedCandidate() {
    const itemButton = dialItems()[view().dialIndex];
    const focusIndex = itemButton?.dataset.index ?? document.activeElement?.dataset.index;
    if (listTypes.includes(view().type) && focusIndex != null) return presetFrom(view().items[Number(focusIndex)]);
    return contextPreset(state);
  }

  function usePreset(index, hold = false) {
    if (!Number.isInteger(index) || index < 0 || index > 3) return;
    if (prefs.drive && hold) return;
    const preset = prefs.presets[index];
    if (hold) {
      const candidate = selectedCandidate();
      if (candidate) assign(index, candidate);
      else go('presetPicker', { index });
    } else if (preset?.kind === 'screen') {
      if (prefs.drive) return;
      if (preset.page === 'drive') setDrive();
      else go(preset.page);
      message('Preset ' + (index + 1) + ' · ' + preset.name);
    } else if (preset?.kind === 'music') {
      if (state.status !== 'ready') return message('Reconnect Spotify to use this preset.');
      void run('play', preset).then(ok => { if (ok) message('Preset ' + (index + 1) + ' · ' + preset.name); });
    } else if (!prefs.drive) {
      go('presetPicker', { index, candidate: selectedCandidate() });
    }
  }

  async function chooseItem(item) {
    if (!item) return;
    const route = view();
    if (item.kind === 'folder') return go('browse', { node: item.node, title: item.name });
    if (assignment != null) {
      const preset = presetFrom(item);
      if (!preset) return message('Choose a song, artist, album, playlist or podcast.');
      assign(assignment, preset);
      assignment = null;
      go('now');
    } else if (route.type === 'targets') {
      await run('transfer', item.id);
    } else if (route.type === 'queue') {
      if (state.queueEditSupported && await run('queueSelect', item.queueIndex)) {
        if (view() === route) void populate(route);
      }
    } else if (browsableKinds.includes(item.kind)) {
      go('browse', { node: item.uri, title: item.name, collectionItem: item });
    } else if (await run('play', { ...item, contextUri: route.collectionItem?.uri })) {
      if (view() === route) go('now');
    }
  }

  async function setBrightness(next) {
    try {
      await backend.setBrightness(next);
      brightness = next;
      if (backend.demo) screen.style.setProperty('--demo-dim', next.mode === 'manual' ? (1 - next.level) * .65 : 0);
      if (['settings', 'brightness'].includes(view().type)) render();
    } catch (error) {
      message(friendlyError(error));
    }
  }

  function click(command, value, index) {
    const route = view();
    if (playerCommands.includes(command)) {
      void run(command);
      return;
    }
    switch (command) {
      case 'navigate':
        if (assignment != null && !['library', 'search', 'liked', 'recent'].includes(value)) assignment = null;
        go(value);
        if (value === 'search') main.querySelector('input')?.focus();
        break;
      case 'back': back(); break;
      case 'drive': setDrive(); break;
      case 'playPreset': usePreset(Number(value)); break;
      case 'playCollection':
        if (route.collectionItem) void run('play', route.collectionItem).then(ok => {
          if (ok && view() === route) go('now');
        });
        break;
      case 'item': void chooseItem(route.items[index]); break;
      case 'enqueue': {
        const item = route.items[index];
        if (item) void run('enqueue', item).then(ok => {
          if (ok) message(backend.demo ? 'Added to queue' : 'Queue request sent');
        });
        break;
      }
      case 'retry': void populate(route, route.type === 'library' && route.hasMore); break;
      case 'more': if (!route.loading && route.hasMore) void populate(route, true); break;
      case 'night': updatePrefs({ night: !prefs.night }); break;
      case 'messages': updatePrefs({ messages: !prefs.messages }); break;
      case 'playlistOrder': {
        const orders = Object.keys(PLAYLIST_ORDERS);
        for (const page of routeHistory) {
          if (page.type === 'library') {
            page.scrollLeft = 0;
            page.dialIndex = -1;
          }
        }
        updatePrefs({ playlistOrder: orders[(orders.indexOf(prefs.playlistOrder) + 1) % orders.length] });
        break;
      }
      case 'voice': void toggleVoice(); break;
      case 'motion': updatePrefs({ motion: !prefs.motion }); break;
      case 'clock': updatePrefs({ clockAfter: { 0: 60_000, 60000: 300_000, 300000: 0 }[prefs.clockAfter] }); break;
      case 'presetPicker': go('presetPicker', { index: Number(value), candidate: contextPreset(state) }); break;
      case 'assignCandidate': assign(route.index, route.candidate); back(); break;
      case 'assignShortcut': assign(route.index, presetChoices[Number(value)]); back(); break;
      case 'clearPreset': assign(route.index, null); back(); break;
      case 'assignFromLibrary':
        assignment = route.index;
        go('library', { title: 'Choose music for Preset ' + (assignment + 1) });
        break;
      case 'autoBrightness':
        void setBrightness({ mode: brightness?.mode === 'auto' ? 'manual' : 'auto', level: brightness?.level ?? .65 });
        break;
      case 'wake': activity(); break;
    }
  }

  function input(event) {
    const sleeping = !clock.hidden;
    activity();
    if (phoneUI.handleInput(event) || sleeping) return;
    const route = view();
    switch (event.type) {
      case 'rotate':
        if (route.type === 'now') {
          if (state.volumeSupported) void run('volume', event.direction);
        } else {
          const items = dialItems();
          if (!items.length) break;
          const firstRow = route.dialIndex < 0 && event.direction > 0 && libraryViews.includes(route.type)
            ? items.findIndex(item => item.dataset.action === 'item') : -1;
          const nextIndex = firstRow >= 0 ? firstRow : clamp(route.dialIndex + event.direction, 0, items.length - 1);
          const selected = items[nextIndex];
          if (route.collectionItem?.kind === 'playlist' && selected.dataset.action === 'more' && !route.error) {
            void populate(route, true);
            break;
          }
          items[route.dialIndex]?.classList.remove('dial-focus');
          route.dialIndex = nextIndex;
          selected.classList.add('dial-focus');
          selected.focus({ preventScroll: true });
          selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        break;
      case 'press':
        if (route.type === 'now') void run('toggle');
        else {
          const items = dialItems();
          (items[route.dialIndex] ?? items[0])?.click();
        }
        break;
      case 'back': back(true); break;
      case 'preset': usePreset(event.index); break;
      case 'hold': usePreset(event.index, true); break;
      case 'swipe':
        if (route.type === 'now') void run(event.direction > 0 ? 'next' : 'previous');
        break;
      case 'queueSwipe': {
        const item = route.type === 'queue' && route.items[event.index];
        if (!item || route.removing) break;
        if (!state.queueRemoveSupported) {
          message('Remove queued songs in Spotify on your iPhone.');
          break;
        }
        route.removing = true;
        void run('queueRemove', item).then(ok => {
          if (ok && view() === route) return populate(route);
        }).finally(() => { route.removing = false; });
        break;
      }
    }
  }

  screen.addEventListener('click', event => {
    activity();
    const button = event.target.closest('[data-action]');
    if (button && !button.disabled) {
      const { action, value, index } = button.dataset;
      click(action, value, Number(index));
    }
  });
  screen.addEventListener('pointerdown', event => {
    if (event.target.matches('[data-seek]')) event.target.dataset.editing = 'yes';
    lastInput = Date.now();
  });
  screen.addEventListener('pointercancel', event => {
    if (event.target.matches('[data-seek]')) delete event.target.dataset.editing;
  });
  window.addEventListener('pointerup', () => {
    const slider = main.querySelector('[data-seek]');
    if (slider) delete slider.dataset.editing;
  });
  screen.addEventListener('input', event => {
    if (event.target.matches('[data-seek]')) {
      event.target.dataset.editing = 'yes';
      drawPosition();
    }
    if (event.target.matches('[data-brightness]')) {
      main.querySelector('[data-brightness-label]').textContent = event.target.value + '%';
    }
  });
  screen.addEventListener('change', event => {
    if (event.target.matches('[data-seek]')) {
      delete event.target.dataset.editing;
      void run('seek', Number(event.target.value));
    }
    if (event.target.matches('[data-brightness]')) {
      void setBrightness({ mode: 'manual', level: Number(event.target.value) / 100 });
    }
  });
  screen.addEventListener('submit', event => {
    if (!event.target.matches('[data-search]')) return;
    event.preventDefault();
    activity();
    view().query = String(new FormData(event.target).get('query') || '').trim();
    view().items = [];
    view().hasMore = false;
    view().request++;
    view().loading = false;
    view().error = null;
    if (view().query) void populate();
    else render();
  });

  backend.subscribe(next => {
    const previousStatus = state.status;
    state = next;
    const route = view();
    void requestArtwork();
    warmUpcoming(next.upcomingArt);
    if (previousStatus !== next.status && next.status !== 'ready') {
      for (const page of routeHistory) {
        page.request++;
        page.items = [];
        page.loading = false;
        page.hasMore = false;
        page.error = null;
      }
    }
    if (playbackKey(next, route.type) !== stateKey) render();
    else drawPosition();
    if (previousStatus !== next.status && next.status === 'ready') void populate(route);
  });
  backend.listenForErrors(error => message(friendlyError(error)));
  backend.listenForVoice?.(({ phase, error }) => {
    if (phase === 'listening') {
      const startedHere = voicePhase === 'starting';
      activity();
      setVoicePhase('listening');
      if (startedHere) voiceTimer = setTimeout(() => void toggleVoice(), 12_000);
    } else if (phase === 'thinking') {
      setVoicePhase('thinking');
      voiceTimer = setTimeout(() => setVoicePhase('idle'), 18_000);
    } else if (['done', 'idle', 'failed'].includes(phase)) {
      setVoicePhase('idle');
      if (phase === 'failed') message(error?.code === 'noCompanion' ? 'Reconnect BridgeThing on your iPhone.' : 'Voice command failed.');
    }
  }, ({ intent, slots }) => {
    if (intent === 'search' && typeof slots?.target === 'string' && slots.target.trim()) {
      go('search', { query: slots.target.trim().slice(0, 120) });
    } else if (intent === 'showView') {
      const page = { nowPlaying: 'now', library: 'library', playlists: 'library', songs: 'liked', queue: 'queue', presets: 'presets' }[slots?.view];
      if (page) go(page);
    }
  });
  window.addEventListener('pagehide', () => {
    navigation?.setVisible(false);
    navigation?.stop();
    if (voicePhase === 'listening' || voicePhase === 'starting') void backend.voice?.('cancel').catch(() => {});
  });
  backend.listen?.(event => {
    if (event === 'art:' + artId && displayedCover?.dataset.artId !== artId) void requestArtwork(true);
    const route = view();
    if (event.startsWith('art:')) {
      for (const img of main.querySelectorAll('[data-item-art][data-requested]')) {
        if (event === 'art:' + img.dataset.itemArt) void loadItemArt(img);
      }
    }
    if (event === route.type && ['queue', 'targets', 'liked'].includes(event) && !route.loading) void populate();
  });
  if (tripSync && navigation) {
    tripSync.onConnect(async () => {
      try {
        const stored = parseParking(await tripSync.get(PARKING));
        if (stored && (!parking || stored.savedAt > parking.savedAt)) {
          parking = stored;
          mapsView.setParking(stored);
        } else if (parking && (!stored || stored.savedAt < parking.savedAt)) {
          parkingWrites = parkingWrites.then(() => tripSync.set(PARKING, parking)).catch(() => {});
        }
      } catch { /* The device keeps its most recent local spot. */ }
    });
    const receipt = (id, status, message) => void tripSync.set(TRIP_STATUS, { id, status, message }).catch(() => {});
    navigation.subscribe(({ destination, status, error, gpsError }) => {
      if (!phoneTrip) return;
      const trip = phoneTrip;
      const complete = ['navigating', 'arrived', 'failed'].includes(status);
      if (destination === trip.place && (complete || status === 'waiting') && trip.status !== status) {
        trip.status = status;
        if (complete) phoneTrip = undefined;
        const message = status === 'failed' ? error : status === 'waiting' ? gpsError || 'Waiting for precise iPhone location.' : 'Route on the Car Thing.';
        receipt(trip.id, complete ? status : 'pending', message);
      } else if (destination !== trip.place) {
        phoneTrip = undefined;
        receipt(trip.id, 'cancelled', 'Route cancelled on the Car Thing.');
      }
    });
    tripSync.onDestination(trip => {
      mapsView.hideKeyboard();
      mapsView.closeParking();
      if (view().type !== 'maps') go('maps');
      phoneTrip = trip;
      void navigation.start(trip.place);
    });
  }
  backend.loadPreferences?.().then(value => {
    if (value && !prefRevision) {
      prefs = readPreferences({ getItem: () => value }, startingPresets);
      savePreferences(storage, prefs);
      render();
    }
  }).catch(() => { /* The browser cache remains available if the daemon is still booting. */ });
  connectInputs(screen, input, { device: !backend.demo });
  setInterval(drawPosition, 250);
  setInterval(() => {
    updateClock();
    phoneUI.drawDuration();
    navigation?.tick();
  }, 1000);
  return { input };
}
