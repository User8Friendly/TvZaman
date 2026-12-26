#!/usr/bin/env node
// Saves a clip flagged on the TV (the ⚑ button) into data/reviews.json, so it goes back to the top of
// the review queue on the admin panel. Anyone can flag; a clip the owner flags also stops airing until
// it is reviewed again. Keeping or skipping it on the panel settles the flag.
// The ⚑ button opens a "Flag clip" issue whose body holds:
//
//   flag: <video id>
//   where: MA 80 ads
//   title: <title>
//   uploader: <uploader>
//   reason: <free text>
//
// Usage: ISSUE_BODY="..." IS_OWNER=true|false node scripts/apply-flags.mjs   -> prints a reply for the issue

import fs from 'node:fs';

const FILE = 'data/reviews.json';
const body = (process.env.ISSUE_BODY || '').replace(/\r/g, '');
const owner = process.env.IS_OWNER === 'true';
const field = k => new RegExp(`^${k}:[ \\t]*(.*)$`, 'mi').exec(body)?.[1].trim() || '';

const id = field('flag') || /(?:youtu\.be\/|[?&]v=)([\w-]{11})/.exec(body)?.[1] || '';
if (!/^[\w-]{11}$/.test(id)) {
  console.log('❌ No clip in this flag. Use the ⚑ button on the TV while the clip is playing.');
  process.exit(1);
}

// only clips the TV can show: on the air now, kept, or in the review queue
const read = f => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
const reviews = read(FILE);
const lineup = read('public/data/retro.json');
const queue = read('public/data/review.json');
const onAir = Object.values(lineup.decades || {}).some(list => list.some(c => c.channels.some(ch => ch.videos.some(v => v.id === id))));
if (!onAir && !reviews.kept?.[id] && !(queue.queue || []).some(v => v.id === id)) {
  console.log(`❌ ${id} is not on TvZaman, so there is nothing to flag.`);
  process.exit(1);
}

const [country, decade, channel] = field('where').split(/\s+/);
const reason = field('reason').replace(/\s+/g, ' ').slice(0, 200);
const prev = reviews.flagged?.[id];
(reviews.flagged ||= {})[id] = {
  ...prev,
  count: (prev?.count || 0) + 1,
  reasons: [...(prev?.reasons || []), ...(reason ? [reason] : [])].slice(-5),
  owner: owner || !!prev?.owner,
  title: field('title').slice(0, 200) || prev?.title || '',
  uploader: field('uploader').slice(0, 100) || prev?.uploader || '',
  ...(/^[A-Z]{2}$/.test(country || '') ? { country } : {}),
  ...(/^(70|80|90|00)$/.test(decade || '') ? { decade } : {}),
  ...(/^[\p{L}\p{N}-]{2,30}$/u.test(channel || '') ? { channel } : {}),
  at: new Date().toISOString().slice(0, 10),
};
fs.writeFileSync(FILE, JSON.stringify(reviews, null, 1) + '\n');
console.log(owner
  ? `⚑ Flagged ${id}. It is off the air and waits at the top of the review panel.`
  : `⚑ Thanks! ${id} goes back to the owner for review. شكراً، سيراجع المقطع.`);
