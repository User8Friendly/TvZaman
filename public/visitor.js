// Which country the TV starts on for someone who hasn't picked one.
import { ZONES } from './zones.js';
import { ABROAD } from './abroad.js';

export const USUAL = 'MA';
const FEW = 100; // clips of its own, all decades together, that a country needs to be a first impression

// Where the visitor is, as a two-letter code, or '' when unknown. The browser's time zone tells, without
// asking an outside service. To go by IP address instead, this is the only function to replace.
export function whereabouts() {
  let zone;
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {}
  return zone && Object.keys(ZONES).find(c => ZONES[c].split(' ').includes(zone)) || '';
}

// The country to start on. retro: { 70: [countries], 80: [...], 90: [...] }, or null without Zaman mode.
export function firstCountry(retro, place = whereabouts()) {
  if (place === 'EH') place = 'MA'; // phones in Laayoune have a time zone of their own
  if (!retro) return ABROAD[place] || place || USUAL;
  const all = Object.values(retro).flat();
  const code = all.some(c => c.code === place) ? place : ABROAD[place];
  // cartoons are the same in every country, so they don't count
  const own = new Set(all.filter(c => c.code === code).flatMap(c => c.cats.filter(x => x.id !== 'cartoons').flatMap(x => x.videos.map(v => v.id))));
  return own.size >= FEW ? code : USUAL;
}
