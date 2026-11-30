import { startApp } from './app.js';
import { createMockPlayback, DEMO_PRESETS } from './mock.js';
import { createMockMaps } from './mock-maps.js';

const playback = createMockPlayback();
const maps = createMockMaps();
const { input } = startApp(playback, { startingPresets: DEMO_PRESETS, maps });

window.addEventListener('message', event => {
  if (window.parent === window || event.source !== window.parent) return;
  if (window.location.href !== 'about:srcdoc' && event.origin !== window.origin) return;
  const action = event.data;
  if (action?.source !== 'roadline-simulator') return;
  if (action.type === 'scenario') playback.setScenario(action.value);
  if (action.type === 'phone') playback.simulatePhone(action.value);
  if (action.type === 'maps') maps.simulate(action.value);
  if (['back', 'press'].includes(action.type)) input({ type: action.type });
  if (action.type === 'rotate' && [-1, 1].includes(action.direction)) input(action);
  if (['hold', 'preset'].includes(action.type) && [0, 1, 2, 3].includes(action.index)) input(action);
});
