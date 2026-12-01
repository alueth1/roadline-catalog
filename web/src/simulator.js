const frame = document.getElementById('display');
const display = document.getElementById('display-frame');
const panel = document.querySelector('.bench-panel');
const frameOrigin = location.protocol === 'file:' || window.origin === 'null' ? '*' : window.origin;

function send(type, detail = {}) {
  frame.contentWindow.postMessage({ source: 'roadline-simulator', type, ...detail }, frameOrigin);
}

new ResizeObserver(() => {
  frame.style.transform = 'scale(' + display.clientWidth / 800 + ')';
}).observe(display);

panel.addEventListener('click', event => {
  const data = event.target.closest('button')?.dataset;
  if (data?.input) send(data.input);
  if (data?.rotate) send('rotate', { direction: Number(data.rotate) });
  if (data?.phone) send('phone', { value: data.phone });
  if (data?.parking) send('parking', { value: data.parking });
});

for (const button of panel.querySelectorAll('[data-preset]')) {
  const index = Number(button.dataset.preset);
  let timer;
  let held = false;
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    held = false;
    button.setPointerCapture(event.pointerId);
    button.dataset.held = '';
    timer = setTimeout(() => {
      held = true;
      send('hold', { index });
    }, 700);
  });
  function release() {
    clearTimeout(timer);
    delete button.dataset.held;
  }
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  button.addEventListener('click', event => {
    if (!held || event.detail === 0) send('preset', { index });
    held = false;
  });
}

document.getElementById('scenario').addEventListener('change', event => send('scenario', { value: event.target.value }));
document.getElementById('voice-demo').addEventListener('submit', event => {
  event.preventDefault();
  const phrase = String(new FormData(event.currentTarget).get('phrase') ?? '').trim();
  if (phrase) send('voice', { value: phrase });
});
window.addEventListener('keydown', event => {
  if (event.target.matches('button, select, input')) return;
  const directions = { ArrowDown: 1, ArrowRight: 1, ArrowLeft: -1, ArrowUp: -1 };
  if (directions[event.key]) send('rotate', { direction: directions[event.key] });
  else if (event.key === 'Enter') send('press');
  else if (event.key === 'Escape') send('back');
  else if (/^[1-4]$/.test(event.key)) send('preset', { index: Number(event.key) - 1 });
  else return;
  event.preventDefault();
});
