#!/usr/bin/env node
// Adds hand-picked YouTube clips to data/manual.json from the body of an "Add clips" issue
// (see .github/ISSUE_TEMPLATE/add-clips.yml). Hand-picked clips always play first on their channel.
//
// Usage: ISSUE_BODY="..." node scripts/add-clips.mjs   -> prints a short summary for the issue comment

import fs from 'node:fs';

const body = process.env.ISSUE_BODY || '';
const field = name => {
  const m = new RegExp(`###\\s*${name}\\s*\\n([\\s\\S]*?)(?=\\n###|$)`, 'i').exec(body);
  return (m?.[1] || '').trim();
};
const country = field('Country').split(/\s+/)[0];
const decade = field('Decade').replace(/\D/g, '');
const channel = field('Channel').split(/\s+/)[0];
const ids = [...field('Links').matchAll(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/g)].map(m => m[1]);

const fail = msg => { console.log(`❌ ${msg}`); process.exit(1); };
if (!/^[A-Z]{2}$/.test(country)) fail('Pick a country.');
if (!['70', '80', '90'].includes(decade)) fail('Pick a decade.');
if (!['ads', 'series', 'songs', 'tv', 'cartoons'].includes(channel)) fail('Pick a channel.');
if (!ids.length) fail('No YouTube links found.');

async function info(id) {
  // oEmbed says whether the video exists and may be embedded, and gives its title
  let meta;
  try {
    const o = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`);
    if (!o.ok) return null;
    meta = await o.json();
  } catch { return null; }
  let secs = 0;
  try {
    const w = await (await fetch(`https://www.youtube.com/watch?v=${id}`, { headers: { 'Accept-Language': 'en' } })).text();
    secs = Number(/"lengthSeconds":"(\d+)"/.exec(w)?.[1] || 0);
  } catch {}
  return { title: meta.title, channel: meta.author_name, secs };
}

const file = 'data/manual.json';
const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
const lines = [];
for (const id of [...new Set(ids)]) {
  if (list.some(v => v.id === id && v.country === country && v.decade === decade && v.channel === channel)) { lines.push(`• ${id}: already there`); continue; }
  const i = await info(id);
  if (!i) { lines.push(`• ${id}: ⚠️ not added (video missing or embedding turned off by its owner)`); continue; }
  list.push({ id, title: i.title, secs: i.secs, channel: channel, uploader: i.channel, country, decade, added: new Date().toISOString().slice(0, 10) });
  lines.push(`• ${i.title}: ✅ added`);
}
fs.writeFileSync(file, JSON.stringify(list, null, 1) + '\n');
console.log(`${country} · ${decade}s · ${channel}\n${lines.join('\n')}`);
