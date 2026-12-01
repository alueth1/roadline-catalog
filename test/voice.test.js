import assert from 'node:assert/strict';
import test from 'node:test';
import { connectVoice, findVoiceMusic, voiceAction } from '../web/src/voice.js';

const rejected = transcript => ({
  phase: 'failed', intent: 'NO_INTENT', error: { code: 'notDispatchable' }, transcript,
});

test('Roadline interprets explicit playback, shuffle, music, preset and parking phrases', () => {
  const actions = [
    ['Pause the music', 'pause', undefined], ['Resume', 'resume', undefined], ['Next track', 'next', undefined],
    ['Previous track', 'previous', undefined], ['Restart this song', 'seek', 0], ['Volume up', 'volume', 1],
    ['Turn down the volume', 'volume', -1], ['Turn shuffle on', 'shuffle', true], ['Turn shuffle off', 'shuffle', false],
    ['Hey BridgeThing, save parking.', 'parking', undefined],
  ];
  for (const [phrase, command, value] of actions) {
    assert.deepEqual(voiceAction(rejected(phrase)), { type: 'control', command, value });
  }
  assert.deepEqual(voiceAction(rejected('Play playlist Night Drive')), { type: 'play', kind: 'playlist', name: 'Night Drive', artist: '' });
  assert.deepEqual(voiceAction(rejected('Play song Soft Focus by Northline')), { type: 'play', kind: 'track', name: 'Soft Focus', artist: 'Northline' });
  assert.deepEqual(voiceAction(rejected('Roadline shortcut two')), { type: 'preset', index: 1 });
  assert.deepEqual(voiceAction({ phase: 'done', target: 'display', intent: 'SHOW_VIEW', slots: { view: 'queue' } }), { type: 'screen', screen: 'queue' });
  assert.equal(voiceAction(rejected('Should we save parking somewhere else?')), null);
  assert.equal(voiceAction({ ...rejected('next track'), error: { code: 'staleTurn' } }), null);
});

test('voice music lookup prefers saved playlists and requires the stated song and artist', async () => {
  const playlist = { name: 'Night Drive', kind: 'playlist' };
  const matchingSong = { name: 'Soft Focus', artist: 'Northline, Glass Harbor', kind: 'track' };
  const requests = [];
  const backend = { async list(request) {
    requests.push(request);
    if (request.type === 'browse') {
      if (request.offset === 0) return { items: [{ name: 'Focus', kind: 'playlist' }], nextOffset: 50, hasMore: true };
      return { items: [playlist], hasMore: false };
    }
    return { items: [{ ...matchingSong, artist: 'Northliner' }, matchingSong] };
  } };
  assert.equal(await findVoiceMusic(backend, { kind: 'playlist', name: 'Night Drive' }, () => true), playlist);
  assert.deepEqual(requests.map(request => request.offset), [0, 50]);
  assert.equal(await findVoiceMusic(backend, { kind: 'track', name: 'Soft Focus', artist: 'Northline' }, () => true), matchingSong);
  assert.equal(await findVoiceMusic(backend, { kind: 'track', name: 'Soft Focus', artist: 'Juniper Hours' }, () => true), null);
});

test('an explicit parking request survives a generic BridgeThing outcome', () => {
  const parking = { type: 'control', command: 'parking', value: undefined };
  assert.deepEqual(voiceAction({ phase: 'done', target: 'device', transcript: 'Could you save my parking location?' }), parking);
  assert.deepEqual(voiceAction({ phase: 'failed', error: { code: 'internal' }, transcript: 'Remember where I parked.' }), parking);
  assert.deepEqual(voiceAction({ phase: 'failed', transcript: 'Save my parking spot.' }), parking);
  assert.equal(voiceAction({ phase: 'failed', error: { code: 'staleTurn' }, transcript: 'Save parking' }), null);
});

test('a display intent can start parking before the final activity and saves once', async t => {
  let activity;
  let intent;
  const actions = [];
  const commands = [];
  const voice = connectVoice({
    listenForVoice(onActivity, onIntent) { activity = onActivity; intent = onIntent; },
    async voice(command) { commands.push(command); },
  }, {
    update() {}, wake() {},
    async execute(action) { actions.push(action); return 'Parking saved.'; },
  });
  t.after(voice.dismiss);
  activity({ phase: 'listening', streamId: 'park', reason: 'wakeWord' });
  await voice.toggle();
  assert.deepEqual(commands, ['release']);
  intent({ intent: 'search', transcript: 'Search for save parking' });
  assert.equal(actions.length, 1);
  activity({ phase: 'done', streamId: 'park', target: 'display', intent: 'SEARCH', transcript: 'Search for save parking' });
  await Promise.resolve();
  assert.deepEqual(actions.map(action => action.command), ['parking']);
});

test('the voice panel executes a failed command once and leaves successful native playback alone', async t => {
  let emit;
  const results = [];
  const actions = [];
  const voice = connectVoice({ listenForVoice(listener) { emit = listener; } }, {
    update: state => results.push(state), wake() {},
    async execute(action) { actions.push(action); return 'Next track'; },
  });
  t.after(voice.dismiss);
  emit({ phase: 'listening', streamId: 'one', reason: 'wakeWord' });
  emit({ phase: 'thinking', streamId: 'one' });
  emit({ ...rejected('next track'), streamId: 'one' });
  emit({ ...rejected('next track'), streamId: 'one' });
  await Promise.resolve();
  assert.equal(results.at(-1).title, 'Next track');
  emit({ phase: 'done', streamId: 'two', target: 'playback', intent: 'NEXT', transcript: 'next track' });
  assert.deepEqual(actions.map(action => action.command), ['next']);
  assert.deepEqual(results.map(result => result.phase), ['listening', 'thinking', 'executing', 'done', 'done']);
});
