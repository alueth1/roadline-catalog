import { icon } from './icons.js';
import { clamp } from './model.js';
import { levelLabel, parkingDetails, PARKING_SECTIONS } from './parking.js';

const quickLevels = [-2, -1, 0, 1, 2, 3, 4, 5];

export function createParkingView(initialParking, locate, saveParking, onSaved) {
  const element = document.createElement('section');
  element.className = 'park-panel';
  element.setAttribute('aria-label', 'Parking');
  element.innerHTML = `
    <div class="park-title"><button type="button" class="key" data-action="back" aria-label="Back">${icon('back')}</button><h1>Parking</h1></div>
    <p class="park-saved"></p>
    <div class="park-heading"><strong>Level</strong><div class="park-stepper"><button type="button" class="chip" data-park-step="-1" data-dial aria-label="One level lower">−</button><output></output><button type="button" class="chip" data-park-step="1" data-dial aria-label="One level higher">+</button></div></div>
    <div class="park-options" role="group" aria-label="Ramp level">${quickLevels.map(level => `<button type="button" class="chip" data-park-level="${level}" data-dial aria-pressed="false">${levelLabel(level)}</button>`).join('')}</div>
    <strong class="park-section-label">Section</strong>
    <div class="park-options" role="group" aria-label="Ramp section">${PARKING_SECTIONS.map(section => `<button type="button" class="chip" data-park-section="${section}" data-dial aria-label="Section ${section}" aria-pressed="false">${section}</button>`).join('')}</div>
    <div class="park-footer"><button type="button" class="chip" data-park-save data-dial>Save Parking</button><p role="status" class="park-status"></p></div>`;

  const save = element.querySelector('[data-park-save]');
  const status = element.querySelector('.park-status');
  const sectionLabel = element.querySelector('.park-section-label');
  const options = element.querySelectorAll('[data-park-level], [data-park-section], [data-park-step]');
  let spot = initialParking;
  let level = null;
  let section = '';
  let opening = 0;

  function draw() {
    element.querySelector('.park-saved').textContent = [spot?.point && 'Location saved', parkingDetails(spot)].filter(Boolean).join(' · ') || 'No saved parking';
    element.querySelector('output').textContent = levelLabel(level);
    sectionLabel.textContent = section ? 'Section ' + section : 'Section';
    for (const button of options) {
      const { parkLevel, parkSection } = button.dataset;
      if (parkLevel !== undefined) button.setAttribute('aria-pressed', String(level === Number(parkLevel)));
      if (parkSection !== undefined) button.setAttribute('aria-pressed', String(section === parkSection));
    }
  }

  function setParking(next) {
    spot = next;
    draw();
  }

  async function submit({ notify = true } = {}) {
    if (save.disabled) return { saved: false, error: 'parkingBusy' };
    const attempt = opening;
    save.disabled = true;
    for (const button of options) button.disabled = true;
    status.textContent = 'Getting iPhone location…';
    try {
      const point = await locate().catch(() => null);
      if (!point && level == null && !section) {
        status.textContent = 'No precise location. Try again or select a ramp level or section.';
        return { saved: false, error: 'parkingNoLocation' };
      }
      const next = { point, level, section, savedAt: Date.now() };
      const outcome = await saveParking(next);
      if (outcome !== 'failed') setParking(next);
      const details = parkingDetails(next);
      status.textContent = {
        failed: 'Could not save parking. Try again.',
        local: 'Saved on the Car Thing. Phone sync is unavailable.',
        saved: point ? 'Parking saved.' : 'Ramp details saved without a GPS pin.',
      }[outcome];
      const message = status.textContent + (details ? ' ' + details + '.' : '');
      if (outcome === 'failed') return { saved: false, error: 'parkingSaveFailed' };
      if (notify && attempt === opening && element.isConnected) onSaved(message);
      return { saved: true, message };
    } finally {
      save.disabled = false;
      for (const button of options) button.disabled = false;
    }
  }

  save.addEventListener('click', () => void submit());

  element.addEventListener('click', event => {
    const { parkStep, parkLevel, parkSection } = event.target.closest('button')?.dataset ?? {};
    if (parkStep === undefined && parkLevel === undefined && parkSection === undefined) return;
    if (parkStep !== undefined) level = clamp((level ?? 0) + Number(parkStep), -9, 40);
    if (parkLevel !== undefined) level = level === Number(parkLevel) ? null : Number(parkLevel);
    if (parkSection !== undefined) section = section === parkSection ? '' : parkSection;
    draw();
  });

  draw();
  return { element, setParking, submit, open() {
    opening++;
    if (save.disabled) return;
    level = null;
    section = '';
    status.textContent = '';
    element.scrollTop = 0;
    draw();
  } };
}
