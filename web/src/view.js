import { LIBRARY_COLLECTIONS, STATUS, text, VERSION } from './model.js';
import { icon } from './icons.js';

function action(label, glyph, command, { type = '', selected, disabled, value, index, dial = false } = {}) {
  const modifiers = [type, selected ? 'selected' : ''].filter(Boolean).join(' ');
  return `<button type="button" class="key ${modifiers}" data-action="${command}"${value != null ? ` data-value="${text(value)}"` : ''}
    ${index != null ? `data-index="${index}"` : ''} ${dial ? 'data-dial' : ''}
    aria-label="${text(label)}" title="${text(label)}"${selected != null ? ` aria-pressed="${selected}"` : ''}
    ${disabled ? ' disabled' : ''}>${icon(glyph)}</button>`;
}

const typeLabel = {
  track: 'Song', album: 'Album', playlist: 'Playlist', artist: 'Artist',
  podcastEpisode: 'Episode', show: 'Podcast', folder: 'Folder', station: 'Station',
};

export const presetChoices = [
  { kind: 'screen', name: 'Liked Songs', page: 'liked' },
  { kind: 'screen', name: 'Queue', page: 'queue' },
  { kind: 'screen', name: 'Library', page: 'library' },
  { kind: 'screen', name: 'Driving Mode', page: 'drive' },
  { kind: 'screen', name: 'Now Playing', page: 'now' },
];

export function header(route, drive) {
  const active = ['library', 'browse', 'liked', 'search'].includes(route.type) ? 'library'
    : route.type === 'recent' ? 'queue' : route.type;
  const nav = (label, glyph, destination) => action(label, glyph, 'navigate', {
    value: destination, selected: active === destination,
  });
  return `
    ${action('Voice control', 'mic', 'voice', { type: 'voice-key' })}
    <nav class="header-tools" aria-label="Views">
      ${drive ? action('Exit Driving Mode', 'drive', 'drive', { selected: true })
        : `${nav('Now Playing', 'brand', 'now')}${nav('Library', 'library', 'library')}
           ${nav('Queue', 'list', 'queue')}${nav('Settings', 'settings', 'settings')}`}
    </nav>`;
}

export function playbackView(state, drive) {
  const { track, status, playing, shuffle } = state;
  const ready = status === 'ready';
  const song = track?.name || (ready ? 'Nothing playing' : STATUS[status]);
  const detail = {
    offline: 'Open BridgeThing on your iPhone.',
    auth: 'Open BridgeThing to sign in.',
  };
  const duration = track?.durationMs || 0;
  const canSeek = ready && state.seekSupported && Boolean(duration) && !drive;
  return `
    <section class="player${drive ? ' driving' : ''}" aria-label="Now Playing">
      <div class="player-hero">
        <div class="cover">
          <div class="cover-placeholder">${icon('note', 48)}</div>
          <img data-cover alt="" hidden>
        </div>
        <div class="song">
          <p class="artist" title="${text(track?.artist)}">${text(track?.artist)}</p>
          <h1 class="${song.length > 34 ? 'long-title' : ''}" title="${text(song)}">${text(song)}</h1>
          <p class="album" title="${text(track?.album)}">${text(track?.album || detail[status])}</p>
        </div>
      </div>
      <div class="timeline-track">
        <div class="timeline-fill"></div>
        ${canSeek ? `<input type="range" min="0" max="${duration}" step="1" value="0" aria-label="Playback position" class="scrub" data-seek>` : ''}
      </div>
      <div class="transport">
        ${action('Shuffle' + (shuffle ? ' on' : ' off'), 'shuffle', 'shuffle', { selected: shuffle === true, disabled: !state.shuffleSupported })}
        ${action('Previous track', 'prev', 'previous', { disabled: !ready })}
        ${action(playing ? 'Pause' : 'Play', playing ? 'pause' : 'play', 'toggle', { disabled: !ready, type: 'play' })}
        ${action('Next track', 'next', 'next', { disabled: !ready })}
      </div>
    </section>`;
}

function row({ title, subtitle, glyph, command, index, value, end, disabled = false }) {
  return `<div class="row">
    <button type="button" class="row-main" data-action="${command}" ${index != null ? `data-index="${index}"` : ''}
      ${value != null ? `data-value="${text(value)}"` : ''} data-dial ${disabled ? 'disabled' : ''}>
      <span class="item-icon">${icon(glyph, 22)}</span>
      <span class="item-copy"><strong>${text(title)}</strong>${subtitle ? `<small>${text(subtitle)}</small>` : ''}</span>
      ${disabled ? '' : `<span class="row-chevron">${icon('chevron', 18)}</span>`}
    </button>${end || ''}</div>`;
}

function heading(title, hint, extra = '', back = true) {
  return `<div class="page-title">
    ${back ? action('Go back', 'back', 'back', { type: 'back' }) : ''}
    <div class="page-copy"><h1>${text(title)}</h1>${hint ? `<p>${text(hint)}</p>` : ''}</div>
    ${extra}</div>`;
}

function note(message, retry = false) {
  return `<div class="empty-view" role="status"><p>${text(message)}</p>${retry ? '<button type="button" class="chip" data-action="retry" data-dial>Try again</button>' : ''}</div>`;
}

export function listView(route, data, state) {
  const isRoot = route.type === 'library';
  const isQueue = route.type === 'queue';
  const isSearch = route.type === 'search';
  const isTargets = route.type === 'targets';
  const ready = state.status === 'ready';
  const extras = isRoot ? action('Search', 'search', 'navigate', { value: 'search', dial: true })
    : isQueue ? action('Recently played', 'history', 'navigate', { value: 'recent', dial: true })
    : route.collectionItem ? action('Play ' + route.title, 'play', 'playCollection', { disabled: !ready, dial: true }) : '';
  const collections = isRoot ? `<nav class="collections" aria-label="Spotify library">
    ${LIBRARY_COLLECTIONS.map(([node, label]) => `<button type="button" data-action="collection" data-value="${node}"
      data-dial aria-pressed="${node === route.collection}">${label}</button>`).join('')}
  </nav>` : '';
  const form = isSearch && ready ? `<form data-search class="search-form">
    <input type="search" placeholder="Search Spotify" aria-label="Search Spotify" name="query" value="${text(route.query)}" maxlength="120">
    <button class="key" type="submit" aria-label="Search">${icon('search', 22)}</button>
  </form>` : '';
  let list = '';
  if (!ready) {
    list = note(state.status === 'auth' ? 'Connect Spotify in BridgeThing on your iPhone.' : STATUS[state.status]);
  } else if (data.error && !data.items.length) {
    list = note(data.error, true);
  } else if (data.loading && !data.items.length) {
    list = note('Loading…');
  } else if (isSearch && !route.query) {
    list = '';
  } else if (!data.items.length && !data.hasMore) {
    const selected = LIBRARY_COLLECTIONS.find(([node]) => node === route.collection)?.[1];
    list = note(isQueue ? 'Queue is empty.' : isSearch ? 'No matches.'
      : selected ? `Spotify returned no ${selected.toLowerCase()}.` : 'No items.', !isQueue && !isSearch);
  } else {
    list = data.items.map((item, index) => {
      const subtitle = item.active ? 'Playing here' : item.artist || item.subtitle || (isSearch ? typeLabel[item.kind] : '');
      const canQueue = !isQueue && !isTargets && ['track', 'podcastEpisode'].includes(item.kind) && state.queueSupported;
      const end = canQueue ? action('Add ' + item.name + ' to queue', 'plus', 'enqueue', { index, type: 'add', dial: true }) : '';
      const disabled = (isQueue && !state.queueEditSupported) || (isTargets && item.active);
      const glyph = isTargets ? (item.active ? 'check' : 'phone')
        : ({ folder: 'folder', playlist: 'list', album: 'album', artist: 'artist' }[item.kind] || 'note');
      return row({ title: item.name, subtitle, glyph, command: 'item', index, end, disabled });
    }).join('');
    if (data.hasMore) list += `<button type="button" class="chip more" data-action="more" data-dial ${data.loading ? 'disabled' : ''}>${data.loading ? 'Loading…' : data.error ? 'Retry' : 'More'}</button>`;
  }
  return `<section class="page">${heading(route.title, '', extras, !isRoot && !isQueue)}${form}${collections}<div class="scroll">${list}</div></section>`;
}

function setting(label, value, command, arg) {
  return `<button type="button" class="setting" data-action="${command}"${arg != null ? ` data-value="${text(arg)}"` : ''} data-dial>
    <span>${text(label)}</span><strong>${text(value)}</strong>${icon('chevron', 18)}
  </button>`;
}

export function settingsView(prefs, state, brightness) {
  const value = brightness ? (brightness.mode === 'auto' ? 'Auto' : Math.round(brightness.level * 100) + '%') : 'Unavailable';
  return `<section class="page">${heading('Settings', '', '', false)}<div class="scroll settings-list">
    ${setting('Night Mode', prefs.night ? 'On' : 'Off', 'night')}
    ${setting('Brightness', value, 'navigate', 'brightness')}
    ${setting('Animations', prefs.motion ? 'On' : 'Reduced', 'motion')}
    ${setting('Clock when paused', { 0: 'Off', 60000: 'After 1 min', 300000: 'After 5 min' }[prefs.clockAfter], 'clock')}
    ${setting('Dial on Now Playing', prefs.dial === 'volume' ? 'Volume' : 'Tracks', 'dial')}
    ${setting('Presets', '', 'navigate', 'presets')}
    ${setting('Driving Mode', 'Off', 'drive')}
    ${state.track?.canSave ? setting('Liked Songs', state.track.saved ? 'Remove current song' : 'Save current song', 'favorite') : ''}
    ${state.repeatSupported ? setting('Repeat', { off: 'Off', all: 'All', one: 'One' }[state.repeat], 'repeat') : ''}
    <div class="setting readout"><span>Connection</span><strong>${text(STATUS[state.status])}</strong></div>
    ${state.targetsSupported
      ? setting('Playback device', state.target?.name || 'Select device', 'navigate', 'targets')
      : `<div class="setting readout"><span>Playback device</span><strong>${text(state.target?.name || '—')}</strong></div>`}
    <div class="setting readout"><span>Roadline</span><strong>${VERSION}</strong></div>
  </div></section>`;
}

export function presetsView(prefs) {
  return `<section class="page">${heading('Presets')}<div class="scroll settings-list">
    ${prefs.presets.map((preset, index) => setting('Preset ' + (index + 1), preset?.name || 'Unassigned', 'presetPicker', index)).join('')}
  </div></section>`;
}

export function presetPickerView(index, candidate, assigned) {
  return `<section class="page">${heading('Set Preset ' + (index + 1), '')}<div class="scroll settings-list">
    ${assigned ? setting(assigned.kind === 'music' ? 'Play preset' : 'Open preset', assigned.name, 'playPreset', index) : ''}
    ${candidate ? setting('Use ' + candidate.name, 'Music', 'assignCandidate') : ''}
    ${presetChoices.map((choice, index) => setting(choice.name, 'Shortcut', 'assignShortcut', index)).join('')}
    ${setting('Choose music from Library', '', 'assignFromLibrary')}
    ${assigned ? setting('Clear preset', assigned.name, 'clearPreset') : ''}
  </div></section>`;
}

export function brightnessView(brightness) {
  const level = Math.round((brightness?.level ?? .65) * 100);
  return `<section class="page">${heading('Brightness')}<div class="scroll settings-list">
    ${setting('Automatic brightness', brightness?.mode === 'auto' ? 'On' : 'Off', 'autoBrightness')}
    <label class="brightness-setting">
      <span>${icon('brightness', 23)} Manual level</span>
      <input data-brightness type="range" min="10" max="100" step="5" value="${level}" aria-label="Manual brightness">
      <strong data-brightness-label>${level}%</strong>
    </label>
  </div></section>`;
}
