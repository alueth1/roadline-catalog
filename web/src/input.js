const presetKeys = new Map([
  ['F1', 0], ['F2', 1], ['F3', 2], ['F4', 3],
  ['Digit1', 0], ['Digit2', 1], ['Digit3', 2], ['Digit4', 3],
]);
const turnKeys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
const backKeys = ['Escape', 'Backspace', 'BrowserBack', 'GoBack'];
const HOLD_MS = 700;

export function connectInputs(root, onInput, { device = false } = {}) {
  const held = new Map();
  const pressed = new Set();
  let start;
  let suppressClickUntil = 0;

  function releaseAll() {
    for (const entry of held.values()) clearTimeout(entry.timer);
    held.clear();
    pressed.clear();
  }

  window.addEventListener('blur', releaseAll);
  window.addEventListener('keydown', event => {
    const typing = event.target.closest?.('input, textarea, select, [contenteditable="true"]');
    const back = backKeys.includes(event.key) && (!typing || event.key !== 'Backspace');
    if (typing && !back) return;
    const key = event.code || event.key;
    const preset = presetKeys.get(key);
    if (preset !== undefined) {
      event.preventDefault();
      if (event.repeat || held.has(key) || pressed.has(preset)) return;
      const entry = { fired: false, preset };
      entry.timer = setTimeout(() => {
        entry.fired = true;
        onInput({ type: 'hold', index: preset });
      }, HOLD_MS);
      held.set(key, entry);
      pressed.add(preset);
    } else if (turnKeys[event.key]) {
      event.preventDefault();
      onInput({ type: 'rotate', direction: turnKeys[event.key] });
    } else if (back) {
      event.preventDefault();
      if (!event.repeat) onInput({ type: 'back' });
    } else if (event.key === 'Enter' && (device || event.target.closest?.('.dial-focus') || !event.target.closest?.('button, a'))) {
      event.preventDefault();
      if (!event.repeat) onInput({ type: 'press' });
    }
  });
  window.addEventListener('keyup', event => {
    const key = event.code || event.key;
    const entry = held.get(key);
    if (!entry) return;
    event.preventDefault();
    clearTimeout(entry.timer);
    held.delete(key);
    pressed.delete(entry.preset);
    if (!entry.fired) onInput({ type: 'preset', index: entry.preset });
  });

  if (device) {
    root.addEventListener('wheel', event => {
      const delta = event.deltaY || event.deltaX;
      if (!delta) return;
      event.preventDefault();
      onInput({ type: 'rotate', direction: Math.sign(delta) });
    }, { passive: false });
  }

  root.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClickUntil = 0;
    const row = event.target.closest('[data-queue-row]');
    if (!row) {
      if (!event.target.closest('.player') || event.target.closest('button, input')) return;
      root.setPointerCapture(event.pointerId);
    }
    start = { x: event.clientX, y: event.clientY, id: event.pointerId, row };
  });
  function cancelSwipe(event) {
    if (start?.id === event.pointerId) start = null;
  }
  root.addEventListener('pointercancel', cancelSwipe);
  root.addEventListener('lostpointercapture', cancelSwipe);
  root.addEventListener('click', event => {
    if (event.detail > 0 && performance.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!event.pointerType && event.detail <= 0) return;
    const button = event.target.closest('button');
    // A hardware key can reveal keyboard focus on the last tapped button.
    if (button && root.ownerDocument.activeElement === button) button.blur();
  }, true);
  root.addEventListener('pointerup', event => {
    if (start?.id !== event.pointerId) return;
    const { x, y, row } = start;
    const dx = event.clientX - x;
    const dy = event.clientY - y;
    start = null;
    if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (row) {
        suppressClickUntil = performance.now() + 400;
        if (dx < 0 && row.isConnected) onInput({ type: 'queueSwipe', index: Number(row.dataset.queueRow) });
      } else onInput({ type: 'swipe', direction: dx < 0 ? 1 : -1 });
    }
  });
}
