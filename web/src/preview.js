import { startApp } from './app.js';
import { createMockPlayback, DEMO_PRESETS } from './mock.js';

const playback = createMockPlayback();
let preciseLocation = true;
const parkingService = { async locate() { return preciseLocation ? { lat: 44.970, lon: -93.155 } : null; } };
const { input } = startApp(playback, { startingPresets: DEMO_PRESETS, parkingService });

window.addEventListener('message', event => {
  if (window.parent === window || event.source !== window.parent) return;
  if (window.location.href !== 'about:srcdoc' && event.origin !== window.origin) return;
  const action = event.data;
  if (action?.source !== 'roadline-simulator') return;
  if (action.type === 'scenario') playback.setScenario(action.value);
  if (action.type === 'phone') playback.simulatePhone(action.value);
  if (action.type === 'parking') preciseLocation = action.value === 'gps';
  if (action.type === 'voice' && typeof action.value === 'string') playback.simulateVoice(action.value.slice(0, 200));
  if (['back', 'press'].includes(action.type)) input({ type: action.type });
  if (action.type === 'rotate' && [-1, 1].includes(action.direction)) input(action);
  if (['hold', 'preset'].includes(action.type) && [0, 1, 2, 3].includes(action.index)) input(action);
});
