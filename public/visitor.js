// Which country the TV starts on for someone who hasn't picked one.
import { ZONES } from './zones.js';
import { ABROAD } from './abroad.js';

export const USUAL = 'MA'; // when the place is unknown or has no figures

// Where the visitor is, as a two-letter code, or '' when unknown. The browser's time zone tells, without
// asking an outside service.
function whereabouts() {
  let zone;
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {}
  return zone && Object.keys(ZONES).find(c => ZONES[c].split(' ').includes(zone)) || '';
}

// The visitor's own country, or the one that fits where they live abroad.
export function firstCountry() {
  const place = whereabouts();
  if (place === 'EH') return 'MA'; // phones in Laayoune have a time zone of their own
  return ABROAD[place] || place || USUAL;
}
