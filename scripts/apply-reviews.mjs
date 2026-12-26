#!/usr/bin/env node
// Saves keep / skip decisions from the review page (public/admin.html) into data/reviews.json.
// The page opens a "Review clips" issue whose body has one decision per line:
//
//   keep MA 80 ads: id1 id2 ...      keep these clips on that country's 80s "ads" channel
//   keep MA,DZ 70,80 ads,songs: id3  several countries, decades or categories: the clip airs in each
//   keep MA 00 series: id9           00 = the 2000s
//   keep XX 80 cartoons: id4         XX = every country (dubbed cartoons and the like)
//   keep MA 70 ads lang=ar,fr: id5   the clip's languages (ar, ber = Amazigh, fr, en)
//   keep MA 70 ads: id6@12           start the clip 12 seconds in, past the uploader's intro
//   intro 12: Uploader name          skip the first 12 seconds of every clip from that uploader (0 = none)
//   skip: id4 id5                    never air these
//   air-unreviewed: on | off         also air suggestions not reviewed yet, or only what was kept
//
// A later decision on the same clip replaces the earlier one, so a kept clip can be moved or skipped.
// Usage: ISSUE_BODY="..." node scripts/apply-reviews.mjs   -> prints a short summary for the issue comment

import fs from 'node:fs';

const FILE = 'data/reviews.json';
const body = (process.env.ISSUE_BODY || '').replace(/\r/g, '');
const reviews = JSON.parse(fs.readFileSync(FILE, 'utf8'));
reviews.kept ||= {};
reviews.skipped ||= {};

// titles and lengths come from the review queue the page showed
const page = fs.existsSync('public/data/review.json') ? JSON.parse(fs.readFileSync('public/data/review.json', 'utf8')) : {};
const known = new Map([...(page.queue || []), ...(page.kept || [])].map(v => [v.id, v]));
const COUNTRIES = new Set([...Object.keys(page.countries || {}), 'XX']);

const ID = /^[\w-]{11}$/;
const today = new Date().toISOString().slice(0, 10);
let keptN = 0, skippedN = 0, bad = 0;
const notes = [];

async function oembed(id) {
  const r = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`).catch(() => null);
  if (!r?.ok) return null;
  const j = await r.json().catch(() => null);
  return j && { title: j.title || '', uploader: j.author_name || '', secs: 0 };
}

for (const line of body.split('\n').map(l => l.trim())) {
  let m;
  if ((m = /^air-unreviewed:\s*(on|off)$/i.exec(line))) {
    reviews.airUnreviewed = m[1].toLowerCase() === 'on';
    notes.push(reviews.airUnreviewed ? 'Clips you have not reviewed yet air too.' : 'Only clips you kept, your playlists and hand-picked clips air now.');
  } else if ((m = /^intro\s+(\d{1,4}):\s*(.+)$/.exec(line))) {
    reviews.intros ||= {};
    const secs = Number(m[1]), who = m[2].trim();
    if (secs) reviews.intros[who] = secs; else delete reviews.intros[who];
    notes.push(secs ? `Clips from ${who} now start ${secs} s in, past its intro.` : `Clips from ${who} start at the beginning again.`);
  } else if ((m = /^keep\s+([A-Z]{2}(?:,[A-Z]{2})*)\s+((?:70|80|90|00)(?:,(?:70|80|90|00))*)\s+([\p{L}\p{N}-]{2,30}(?:,[\p{L}\p{N}-]{2,30})*)(?:\s+lang=((?:ar|ber|fr|en)(?:,(?:ar|ber|fr|en))*))?:\s*(.*)$/u.exec(line))) {
    const [countries, decades, channels] = m.slice(1, 4).map(x => [...new Set(x.split(','))]);
    const languages = m[4] ? [...new Set(m[4].split(','))] : null;
    const ids = m[5];
    const unknown = countries.filter(c => !COUNTRIES.has(c));
    if (unknown.length) { notes.push(`⚠️ unknown country ${unknown.join(', ')}`); continue; }
    for (const token of ids.split(/\s+/).filter(Boolean)) {
      const [id, at] = token.split('@');
      if (!ID.test(id) || (at && !/^\d{1,4}$/.test(at))) { bad++; continue; }
      const v = known.get(id) || await oembed(id);
      if (!v) { bad++; notes.push(`⚠️ ${id}: not found on YouTube`); continue; }
      reviews.kept[id] = {
        title: v.title, secs: v.secs || 0, uploader: v.uploader || '', countries, decades, channels,
        ...(languages ? { languages } : {}), ...(at !== undefined ? { start: Number(at) } : {}),
        ...(reviews.kept[id]?.year ? { year: reviews.kept[id].year } : {}), at: reviews.kept[id]?.at || today,
      };
      delete reviews.skipped[id];
      if (reviews.flagged) delete reviews.flagged[id]; // reviewed again: the flag is settled
      keptN++;
    }
  } else if ((m = /^skip:\s*(.*)$/i.exec(line))) {
    for (const id of m[1].split(/\s+/).filter(Boolean)) {
      if (!ID.test(id)) { bad++; continue; }
      reviews.skipped[id] = today;
      delete reviews.kept[id];
      if (reviews.flagged) delete reviews.flagged[id];
      skippedN++;
    }
  }
}

if (!keptN && !skippedN && !notes.length) { console.log('❌ No decisions found in this issue. Open it from the review page.'); process.exit(1); }
fs.writeFileSync(FILE, JSON.stringify(reviews, null, 1) + '\n');
console.log([
  `✅ Saved: ${keptN} kept, ${skippedN} skipped${bad ? `, ${bad} not understood` : ''}.`,
  ...notes,
  `In total: ${Object.keys(reviews.kept).length} kept, ${Object.keys(reviews.skipped).length} skipped.`,
].join('\n'));
