import { settings } from '@bridgething/client/settings';
import { PARKING, parkingDetails, parseParking } from './parking.js';

const label = document.getElementById('parking');
const link = document.getElementById('parking-link');
let revision = 0;

function showParking(value) {
  const spot = parseParking(value);
  label.textContent = spot
    ? [parkingDetails(spot), new Date(spot.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })].filter(Boolean).join(' · ')
    : 'Save a spot using Parking on the Car Thing.';
  link.hidden = !spot?.point;
  if (spot?.point) {
    link.href = 'https://maps.apple.com/?ll=' + spot.point.lat + ',' + spot.point.lon + '&q=Parked%20Car';
  } else {
    link.removeAttribute('href');
  }
}

async function refresh() {
  const request = ++revision;
  try {
    const { value } = await settings.doc.get(PARKING);
    if (request === revision) showParking(value);
  } catch {
    if (request === revision) {
      showParking(null);
      label.textContent = 'Connect the Car Thing in BridgeThing to see your saved spot.';
    }
  }
}

settings.onDocChanged((key, value) => {
  if (key === PARKING) {
    revision++;
    showParking(value);
  }
});
settings.onRefresh(refresh);
void refresh();
