import { isPlaylistUri, PARKING_PRESET, PLAYLIST_ORDERS, STATUS, text, VERSION } from './model.js';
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
  PARKING_PRESET,
  { kind: 'screen', name: 'Voice control', page: 'voice' },
  { kind: 'screen', name: 'Save parking', page: 'parkSave' },
];

export function header(route, { drive, night }) {
  const mode = action('Dark mode', 'moon', 'night', { selected: night });
  const settings = drive ? action('Exit Driving Mode', 'settings', 'drive')
    : action('Settings', 'settings', 'navigate', { value: 'settings', selected: route.type === 'settings' });
  return mode + settings;
}

export function playbackView(state, drive) {
  const { track, context, status, playing, shuffle } = state;
  const ready = status === 'ready';
  const song = track?.name || (ready ? 'Nothing playing' : STATUS[status]);
  const detail = {
    offline: 'Open BridgeThing on your iPhone.',
    auth: 'Open BridgeThing to sign in.',
  };
  const playlist = track && isPlaylistUri(context?.uri) ? context.name?.trim() : '';
  const subtitle = playlist || track?.album || detail[status];
  const duration = track?.durationMs || 0;
  const canSeek = ready && state.seekSupported && Boolean(duration) && !drive;
  return `
    <section class="player${drive ? ' driving' : ''}" aria-label="Now Playing">
      <div class="player-hero">
        <div class="cover">
          <div class="cover-placeholder">${icon('note', 48)}</div>
          <img data-cover alt="" draggable="false" hidden>
        </div>
        <div class="song">
          <p class="album" title="${text(subtitle)}">${text(subtitle)}</p>
          <h1 class="${song.length > 34 ? 'long-title' : ''}" title="${text(song)}">${text(song)}</h1>
          <p class="artist" title="${text(track?.artist)}">${text(track?.artist)}</p>
        </div>
      </div>
      <div class="timeline-track">
        <div class="timeline-fill"></div>
        ${canSeek ? `<input type="range" min="0" max="${duration}" step="1" value="0" aria-label="Playback position" class="scrub" data-seek>` : ''}
      </div>
      <div class="transport">
        ${action(shuffle === null ? 'Shuffle' : 'Shuffle' + (shuffle ? ' on' : ' off'), 'shuffle', 'shuffle',
          { selected: shuffle ?? undefined, disabled: !state.shuffleSupported, type: 'shuffle' })}
        ${action('Previous track', 'prev', 'previous', { disabled: !ready, type: 'skip' })}
        ${action(playing ? 'Pause' : 'Play', playing ? 'pause' : 'play', 'toggle', { disabled: !ready, type: 'play' })}
        ${action('Next track', 'next', 'next', { disabled: !ready, type: 'skip' })}
        ${drive ? '' : action('Queue', 'list', 'navigate', { value: 'queue' })}
      </div>
    </section>`;
}

function artImage(id) {
  return id ? `<img data-item-art="${text(id)}" alt="" draggable="false">` : '';
}

function row({ title, subtitle, glyph, artId, queueRow, command, index, value, end, disabled = false, showChevron = true }) {
  return `<div class="row"${queueRow ? ' data-queue-row="' + index + '"' : ''}>
    <button type="button" class="row-main" data-action="${command}" ${index != null ? `data-index="${index}"` : ''}
      ${value != null ? `data-value="${text(value)}"` : ''} data-dial ${disabled ? 'disabled' : ''}>
      <span class="item-icon${artId ? ' item-cover' : ''}" aria-hidden="true">${icon(glyph, 22)}${artImage(artId)}</span>
      <span class="item-copy"><strong>${text(title)}</strong>${subtitle ? `<small>${text(subtitle)}</small>` : ''}</span>
      ${disabled || !showChevron ? '' : `<span class="row-chevron">${icon('chevron', 18)}</span>`}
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

const playlistNames = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function playlistsView(route, state, order) {
  let content;
  if (state.status !== 'ready') {
    content = note(state.status === 'auth' ? 'Connect Spotify in BridgeThing on your iPhone.' : STATUS[state.status]);
  } else if (route.loading && (order !== 'source' || !route.items.length)) {
    content = note('Loading playlists…');
  } else if (!route.items.length) {
    content = note(route.error || 'No Spotify playlists found.', true);
  } else {
    const cards = route.items.map((item, index) => ({ item, index }));
    if (order !== 'source') {
      const direction = order === 'descending' ? -1 : 1;
      cards.sort((a, b) => direction * playlistNames.compare(a.item.name, b.item.name));
    }
    content = `<div class="scroll playlist-strip" aria-label="Spotify playlists">${cards.map(({ item, index }) => `
      <button type="button" class="playlist-card" data-action="item" data-index="${index}" data-dial title="${text(item.name)}">
        <span class="playlist-cover" aria-hidden="true">${icon('list', 42)}
          ${artImage(item.artId)}
        </span>
        <strong>${text(item.name)}</strong>
      </button>`).join('')}${route.error ? '<button type="button" class="chip" data-action="retry" data-dial>Retry loading playlists</button>' : ''}</div>`;
  }
  return `<section class="page">${heading(route.title, '')}${content}</section>`;
}

export function listView(route, data, state) {
  const isQueue = route.type === 'queue';
  const isSearch = route.type === 'search';
  const isTargets = route.type === 'targets';
  const ready = state.status === 'ready';
  const inPlaylist = route.collectionItem?.kind === 'playlist';
  const extras = isQueue ? action('Recently played', 'history', 'navigate', { value: 'recent' })
    : route.collectionItem ? action('Play ' + route.title, 'play', 'playCollection', { disabled: !ready, dial: !inPlaylist }) : '';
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
    list = note(isQueue ? 'Queue is empty.' : isSearch ? 'No matches.' : 'No items.', !isQueue && !isSearch);
  } else {
    list = data.items.map((item, index) => {
      const subtitle = item.active ? 'Playing here' : item.artist || item.subtitle || (isSearch ? typeLabel[item.kind] : '');
      const canQueue = !isQueue && !isTargets && ['track', 'podcastEpisode'].includes(item.kind) && state.queueSupported;
      const end = canQueue ? action('Add ' + item.name + ' to queue', 'plus', 'enqueue', { index, type: 'add', dial: !inPlaylist }) : '';
      const disabled = isTargets && item.active;
      const glyph = isTargets ? (item.active ? 'check' : 'phone')
        : ({ folder: 'folder', playlist: 'list', album: 'album', artist: 'artist' }[item.kind] || 'note');
      return row({ title: item.name, subtitle, glyph, artId: (isQueue || inPlaylist) && item.artId,
        queueRow: isQueue, command: 'item', index, end, disabled, showChevron: !isQueue && !inPlaylist });
    }).join('');
    if (data.hasMore) list += `<button type="button" class="chip more" data-action="more" data-dial ${data.loading ? 'disabled' : ''}>${data.loading ? 'Loading…' : data.error ? 'Retry' : 'More'}</button>`;
  }
  return `<section class="page${isQueue || inPlaylist ? ' track-list' : ''}">${heading(route.title, '', extras)}${form}<div class="scroll">${list}</div></section>`;
}

function setting(label, value, command, arg) {
  return `<button type="button" class="setting" data-action="${command}"${arg != null ? ` data-value="${text(arg)}"` : ''} data-dial>
    <span>${text(label)}</span><strong>${text(value)}</strong>${icon('chevron', 18)}
  </button>`;
}

export function settingsView(prefs, state, brightness) {
  const value = brightness ? (brightness.mode === 'auto' ? 'Auto' : Math.round(brightness.level * 100) + '%') : 'Unavailable';
  return `<section class="page">${heading('Settings')}<div class="scroll settings-list">
    ${setting('Night Mode', prefs.night ? 'On' : 'Off', 'night')}
    ${setting('Message banners', prefs.messages ? 'On' : 'Off', 'messages')}
    ${setting('Playlist order', PLAYLIST_ORDERS[prefs.playlistOrder], 'playlistOrder')}
    ${setting('Brightness', value, 'navigate', 'brightness')}
    ${setting('Animations', prefs.motion ? 'On' : 'Reduced', 'motion')}
    ${setting('Clock when paused', { 0: 'Off', 60000: 'After 1 min', 300000: 'After 5 min' }[prefs.clockAfter], 'clock')}
    ${setting('Voice control', 'Press to talk', 'voice')}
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
