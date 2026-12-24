#!/usr/bin/env node
// Writes the two tables behind a visitor's first country (public/visitor.js uses them):
//   public/zones.js   which country each time zone belongs to, from the time zone database (tzdata)
//   public/abroad.js  for every country that is not on the TV: the Arab country with the most migrants
//                     living there, from the UN's International Migrant Stock 2024 (by destination and origin)
// Run it again only when the UN publishes new figures: node scripts/visitor-countries.mjs table1.csv
// It needs a Linux machine with the tzdata and iso-codes packages.
// The CSV is sheet "Table 1", saved as CSV, of "Destination and origin" on
// https://www.un.org/development/desa/pd/content/international-migrant-stock (CC BY 3.0 IGO).
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const TZ = '/usr/share/zoneinfo/';
const YEAR = '2024';
const LEAST = 100; // fewer people than this says nothing about a country's visitors

// ---------- time zones ----------
const zones = new Map();
for (const line of fs.readFileSync(TZ + 'zone.tab', 'utf8').split('\n')) {
  if (!line || line[0] === '#') continue;
  const [code, , zone] = line.split('\t');
  zones.set(zone, code);
}
// browsers still report some old names (Asia/Calcutta, Europe/Kiev)
for (const line of fs.readFileSync(TZ + 'tzdata.zi', 'utf8').split('\n')) {
  const [kind, target, name] = line.split(' ');
  if (kind === 'L' && !zones.has(name) && zones.has(target)) zones.set(name, zones.get(target));
}
const byCountry = {};
for (const [zone, code] of zones) (byCountry[code] ||= []).push(zone);
const sorted = o => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1));
fs.writeFileSync(new URL('public/zones.js', root), `// Which country each time zone belongs to. Written by scripts/visitor-countries.mjs.
export const ZONES = {
${sorted(byCountry).map(([c, z]) => `  ${c}: '${z.sort().join(' ')}',`).join('\n')}
};
`);

// ---------- migrants ----------
if (!process.argv[2]) { console.log('zones.js written; give the UN CSV to write abroad.js too'); process.exit(); }
const parse = line => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(m => m[1].replace(/^"|"$/g, '').replace(/""/g, '"'));
const lines = fs.readFileSync(process.argv[2], 'utf8').replace(/\r/g, '').split('\n').filter(Boolean);
const top = lines.findIndex(l => l.startsWith('Index,'));
const head = parse(lines[top]);
const col = {
  to: head.indexOf('Location code of destination'), name: head.findIndex(h => h.endsWith('of destination')),
  from: head.indexOf('Location code of origin'), migrants: head.indexOf(YEAR), // the first of three: both sexes, men, women
};
// the UN's numeric country codes (ISO 3166-1) for the countries on the TV
const ARAB = { 504: 'MA', 12: 'DZ', 788: 'TN', 434: 'LY', 818: 'EG', 729: 'SD', 478: 'MR', 682: 'SA', 784: 'AE', 634: 'QA', 414: 'KW', 48: 'BH', 512: 'OM', 887: 'YE', 368: 'IQ', 760: 'SY', 422: 'LB', 400: 'JO', 275: 'PS' };
const iso = Object.fromEntries(JSON.parse(fs.readFileSync('/usr/share/iso-codes/json/iso_3166-1.json', 'utf8'))['3166-1'].map(c => [Number(c.numeric), c.alpha_2]));
const found = {};
for (const line of lines.slice(top + 1)) {
  const r = parse(line);
  const to = iso[Number(r[col.to])], from = ARAB[Number(r[col.from])], n = Number(r[col.migrants]);
  if (!to || !from || to === 'EH' || Object.values(ARAB).includes(to) || !(n >= LEAST)) continue;
  (found[to] ||= { name: r[col.name].replace(/\*$/, '').trim(), list: [] }).list.push([from, n]);
}
for (const f of Object.values(found)) f.list.sort((a, b) => b[1] - a[1]);
fs.writeFileSync(new URL('public/abroad.js', root), `// For visitors outside the TV's countries: the Arab country with the most migrants where they are.
// Source: UN DESA, International Migrant Stock 2024 (CC BY 3.0 IGO). Each line: how many, then the runner-up.
// Written by scripts/visitor-countries.mjs. A country that isn't here gets the TV's usual first country.
export const ABROAD = {
${sorted(found).map(([c, f]) => `  ${c}: '${f.list[0][0]}', // ${f.name}: ${f.list.slice(0, 2).map(([a, n]) => `${a} ${n.toLocaleString('en')}`).join(', ')}`).join('\n')}
};
`);
console.log(`${Object.keys(found).length} countries`);
