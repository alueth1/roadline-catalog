import { friendlyError } from './model.js';

const screens = new Map([
  ['nowPlaying', 'now'], ['library', 'library'], ['playlists', 'library'], ['songs', 'liked'],
  ['queue', 'queue'], ['presets', 'presets'],
]);
const spokenScreens = new Map([
  ['now playing', 'now'], ['library', 'library'], ['playlists', 'library'], ['liked songs', 'liked'],
  ['queue', 'queue'], ['presets', 'presets'], ['parking', 'parking'], ['settings', 'settings'],
]);
const presetNumbers = ['one', 'two', 'three', 'four'];
const commands = [
  [/^(?:pause|pause (?:the )?(?:music|playback)|stop (?:the )?music)$/i, 'pause'],
  [/^(?:play|resume|(?:play|resume) (?:the )?(?:music|playback))$/i, 'resume'],
  [/^(?:skip|skip (?:this|the) (?:song|track)|next(?: (?:song|track))?)$/i, 'next'],
  [/^(?:go back (?:a track|one song)|previous(?: (?:song|track))?)$/i, 'previous'],
  [/^restart(?: (?:this |the )?(?:song|track))?$/i, 'seek', 0],
  [/^(?:volume up|turn (?:the )?volume up|turn up (?:the )?volume|louder)$/i, 'volume', 1],
  [/^(?:volume down|turn (?:the )?volume down|turn down (?:the )?volume|quieter)$/i, 'volume', -1],
  [/^(?:(?:turn )?shuffle on|turn on shuffle|enable shuffle)$/i, 'shuffle', true],
  [/^(?:(?:turn )?shuffle off|turn off shuffle|disable shuffle)$/i, 'shuffle', false],
];
const parkingPhrase = /^(?:save|mark|remember) (?:(?:my|the|this) )?(?:parking(?: (?:spot|location))?|where i parked)$/i;
const retryable = new Set(['notDispatchable', 'unsupported', 'badSlots', 'playbackFailed']);

function spokenText(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
}

export function voiceAction({ phase, target, intent, slots, transcript, error }) {
  if (phase !== 'done' && phase !== 'failed') return null;
  if (['staleTurn', 'noCompanion'].includes(error?.code)) return null;
  const words = spokenText(transcript).replace(/^(?:(?:hey )?bridge[ -]?thing[, ]+)?(?:(?:please|can you|could you) )*/i, '')
    .replace(/(?:,? please)?[.!?]*$/i, '').trim();
  // Parking belongs to Roadline even when BridgeThing reports a generic outcome.
  if (parkingPhrase.test(words) || /^search(?: for)? save parking$/i.test(words)) {
    return { type: 'control', command: 'parking', value: undefined };
  }
  // The daemon sends its terminal activity after dispatching. Replaying a successful
  // native command would skip twice or change volume twice.
  if (phase === 'done' && target !== 'display') return null;
  if (phase === 'failed' && error?.code && !retryable.has(error.code)) return null;

  const preset = words.match(/^(?:(?:open|use|play|go to) )?(?:roadline )?(?:shortcut|preset)(?: (?:number|slot))? ([1-4]|one|two|three|four)$/i);
  if (preset) {
    const index = /^\d$/.test(preset[1]) ? Number(preset[1]) - 1 : presetNumbers.indexOf(preset[1].toLowerCase());
    return { type: 'preset', index };
  }
  const open = words.match(/^(?:open|show(?: me)?|go to) (?:the )?(.+)$/i);
  const screen = open && spokenScreens.get(open[1].toLowerCase());
  if (screen) return { type: 'screen', screen };
  if (intent === 'SHOW_VIEW' && screens.has(slots?.view)) return { type: 'screen', screen: screens.get(slots.view) };

  const match = commands.find(([pattern]) => pattern.test(words));
  if (match) return { type: 'control', command: match[1], value: match[2] };

  const play = words.match(/^play (.+)$/i);
  if (play) {
    const [, kindWord, name] = play[1].match(/^(?:(?:the |my )?(playlist|song|track|album) )?(.+)$/i) ?? [];
    if (!name) return null;
    const kind = { playlist: 'playlist', song: 'track', track: 'track', album: 'album' }[kindWord?.toLowerCase()]
      ?? (['playlist', 'album', 'track'].includes(slots?.targetType) ? slots.targetType : 'track');
    const titleAndArtist = kind === 'track' && name.match(/^(.+?) by (.+)$/i);
    return {
      type: 'play', kind, name: titleAndArtist ? titleAndArtist[1] : name,
      artist: titleAndArtist ? titleAndArtist[2] : '',
    };
  }
  const search = spokenText(slots?.target || words.match(/^search(?: for)? (.+)$/i)?.[1]);
  if (search && (intent === 'SEARCH' || /^search\b/i.test(words))) return { type: 'search', query: search };
  return null;
}

function musicName(value) {
  return spokenText(value).normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export async function findVoiceMusic(backend, { kind, name, artist }, current) {
  const title = musicName(name);
  const performer = musicName(artist);
  if (!title || (artist && !performer)) return null;
  const matches = item => item.kind === kind && musicName(item.name) === title &&
    (!performer || (' ' + musicName(item.artist) + ' ').includes(' ' + performer + ' '));

  if (kind === 'playlist') {
    try {
      let offset = 0;
      while (current()) {
        const page = await backend.list({ type: 'browse', node: 'playlists', offset });
        const found = page.items.find(matches);
        if (found) return found;
        const next = page.nextOffset ?? offset + page.items.length;
        if (!page.hasMore || next <= offset) break;
        offset = next;
      }
    } catch (error) {
      if (!['libraryUnavailable', 'unexpectedReply', 'notSupported'].includes(error.code)) throw error;
    }
  }
  const queries = artist ? [name + ' ' + artist, name] : [name];
  for (const query of queries) {
    if (!current()) return null;
    const page = await backend.list({ type: 'search', query, kind });
    const found = page.items.find(matches);
    if (found && current()) return found;
  }
  return null;
}

const success = new Map([
  ['PLAY', 'Playing'], ['PAUSE', 'Paused'], ['NEXT', 'Next track'], ['PREVIOUS', 'Previous track'],
  ['SET_VOLUME', 'Volume adjusted'], ['ADD_TO_QUEUE', 'Added to queue'], ['THUMBS_UP', 'Updated Liked Songs'],
]);

function nativeFeedback({ intent, slots, target }) {
  if (intent === 'SET_SHUFFLE') return slots?.enabled ? 'Shuffle on' : 'Shuffle off';
  if (intent === 'PLAY' && slots?.target) return 'Playing ' + spokenText(slots.target);
  return success.get(intent) ?? (target === 'display' ? 'This view is unavailable in Roadline' : 'Done');
}

function voiceError({ error, stage, transcript }) {
  if (error?.code === 'noCompanion') return 'Open BridgeThing on your iPhone and reconnect';
  if (!spokenText(transcript)) return 'No speech received. Check the mic and iPhone connection';
  if (stage === 'noModel') return 'Set up the voice model in BridgeThing on your iPhone';
  if (error?.code === 'playbackFailed') return 'Playback failed. Check Spotify on your iPhone';
  return 'Try “next track”, “play playlist …”, or “save parking”';
}

export function connectVoice(backend, { update, wake, execute }) {
  let phase = 'idle';
  let timer;
  let transcript = '';
  let streamId;
  let revision = 0;
  const finished = new Set();

  function set(next, title = '', timeout = 0, onTimeout = () => set('idle')) {
    clearTimeout(timer);
    phase = next;
    if (next === 'idle') transcript = '';
    update({ phase, title, transcript });
    if (timeout) timer = setTimeout(onTimeout, timeout);
  }

  function remember(id) {
    if (id == null) return;
    finished.add(id);
    if (finished.size > 16) finished.delete(finished.values().next().value);
  }

  function dismiss() {
    const capturing = phase === 'listening' || phase === 'starting';
    revision++;
    remember(streamId);
    streamId = undefined;
    set('idle');
    if (capturing && backend.voice) void backend.voice('cancel').catch(() => {});
  }

  function timeout() {
    dismiss();
    set('failed', 'No response from BridgeThing', 5000);
  }

  async function command(action) {
    const request = revision;
    try {
      await backend.voice(action);
    } catch (error) {
      if (request === revision && ['starting', 'thinking'].includes(phase)) {
        set('failed', friendlyError(error), 5000);
      }
    }
  }

  function toggle() {
    if (phase === 'listening') {
      set('thinking', 'Working…', 18_000, timeout);
      return command('release');
    }
    if (['starting', 'thinking', 'executing'].includes(phase)) return;
    revision++;
    transcript = '';
    if (!backend.voice) return set('failed', 'Voice is unavailable', 5000);
    set('starting', 'Opening mic…', 10_000, timeout);
    return command('start');
  }

  async function onActivity(event) {
    const { phase: next, streamId: id } = event;
    if (id != null && finished.has(id)) return;
    if (next === 'listening') {
      if (id != null && streamId === id) return;
      const manual = phase === 'starting' || event.reason === 'pushToTalk';
      revision++;
      remember(streamId);
      streamId = id;
      transcript = '';
      wake();
      set('listening', 'Listening…', 12_000, manual ? toggle : timeout);
      return;
    }
    if (id != null && streamId != null && id !== streamId) return;
    if (next === 'thinking') {
      if (id != null) streamId = id;
      transcript = spokenText(event.transcript) || transcript;
      set('thinking', 'Working…', 18_000, timeout);
      return;
    }
    if (next === 'idle') {
      if (['listening', 'thinking'].includes(phase)) dismiss();
      return;
    }
    if (next !== 'done' && next !== 'failed') return;
    if (event.error?.code === 'staleTurn') return;
    remember(id ?? streamId);
    streamId = undefined;
    if (next === 'done' && !event.intent && !event.transcript && !transcript) {
      if (['listening', 'thinking'].includes(phase)) dismiss();
      return;
    }
    transcript = spokenText(event.transcript) || transcript;
    const action = voiceAction({ ...event, transcript });
    if (action) return run(action);
    set(next, next === 'done' ? nativeFeedback(event) : voiceError(event), next === 'done' ? 2600 : 5200);
  }

  async function run(action) {
    const request = ++revision;
    const current = () => request === revision;
    set('executing', 'Working…');
    try {
      const title = await execute(action, current);
      if (current()) set('done', title, 2600);
    } catch (error) {
      if (current()) set('failed', friendlyError(error), 5200);
    }
  }

  function onDisplayIntent({ intent, slots, transcript: heard }) {
    if (!['listening', 'thinking'].includes(phase)) return;
    const displayIntent = { search: 'SEARCH', showView: 'SHOW_VIEW' }[intent];
    if (!displayIntent) return;
    const action = voiceAction({ phase: 'done', target: 'display', intent: displayIntent, slots, transcript: heard });
    if (!action) return;
    transcript = spokenText(heard) || transcript;
    remember(streamId);
    streamId = undefined;
    void run(action);
  }

  backend.listenForVoice?.(event => void onActivity(event), onDisplayIntent);
  return { get phase() { return phase; }, toggle, dismiss };
}
