#!/usr/bin/env node
// Adds hand-picked YouTube clips to data/manual.json from the body of an "Add clips" issue
// (see .github/ISSUE_TEMPLATE/add-clips.yml). Hand-picked clips always play first on their channel.
//
// A YouTube playlist link connects that playlist to the channel instead (data/playlists.json):
// everything saved to it on YouTube is picked up by the hourly refresh.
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
const links = field('Links').split(/\s+/).filter(Boolean);
const playlistIds = [...new Set(links.map(l => /[?&]list=([\w-]{10,})/.exec(l)?.[1]).filter(Boolean))];
// a link inside a playlist (watch?v=..&list=..) counts as the playlist
const ids = links.filter(l => !/[?&]list=/.test(l)).map(l => /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/.exec(l)?.[1]).filter(Boolean);

const fail = msg => { console.log(`❌ ${msg}`); process.exit(1); };
if (!/^[A-Z]{2}$/.test(country)) fail('Pick a country.');
if (!['70', '80', '90'].includes(decade)) fail('Pick a decade.');
if (!['ads', 'series', 'songs', 'tv', 'cartoons'].includes(channel)) fail('Pick a channel.');
if (!ids.length && !playlistIds.length) fail('No YouTube links found.');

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

// ---------- playlists ----------
// Videos on a playlist page. YouTube has used two layouts: playlistVideoRenderer and, newer, lockupViewModel.
function playlistVideos(data) {
  const out = [];
  const seen = new Set();
  const firstOf = (o, test) => {
    if (!o || typeof o !== 'object') return undefined;
    const hit = test(o);
    if (hit !== undefined) return hit;
    for (const v of Object.values(o)) { const r = firstOf(v, test); if (r !== undefined) return r; }
    return undefined;
  };
  const walk = o => {
    if (!o || typeof o !== 'object') return;
    if (o.playlistVideoRenderer) {
      const v = o.playlistVideoRenderer;
      if (v.videoId && v.lengthSeconds && !seen.has(v.videoId)) {
        seen.add(v.videoId);
        out.push({ id: v.videoId, title: (v.title?.runs || []).map(x => x.text).join('') || v.title?.simpleText || '', secs: Number(v.lengthSeconds) || 0 });
      }
      return;
    }
    if (o.lockupViewModel) {
      const l = o.lockupViewModel;
      const id = l.contentId || firstOf(l, x => x.watchEndpoint?.videoId);
      const title = l.metadata?.lockupMetadataViewModel?.title?.content || '';
      const len = firstOf(l.contentImage, x => (typeof x.text === 'string' && /^\d+(:\d\d){1,2}$/.test(x.text) ? x.text : undefined));
      if (id && len && !seen.has(id)) { // no length: live, upcoming or a deleted video
        seen.add(id);
        out.push({ id, title, secs: len.split(':').map(Number).reduce((a, b) => a * 60 + b, 0) });
      }
      return;
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(data);
  return out;
}

async function playlist(id) {
  const r = await fetch(`https://www.youtube.com/playlist?list=${id}`, { headers: { 'Accept-Language': 'ar,en', Cookie: 'CONSENT=YES+cb; SOCS=CAI' } }).catch(() => null);
  if (!r?.ok) return null;
  const html = await r.text();
  const m = /var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s.exec(html);
  let data; try { data = JSON.parse(m[1]); } catch { return null; }
  const out = playlistVideos(data);
  const title = data?.metadata?.playlistMetadataRenderer?.title || id;
  return { title, videos: out };
}
const pfile = 'data/playlists.json';
const pls = fs.existsSync(pfile) ? JSON.parse(fs.readFileSync(pfile, 'utf8')) : [];
for (const id of playlistIds) {
  const p = await playlist(id);
  if (!p) { lines.push(`• playlist ${id}: ⚠️ couldn't read it. Make sure it is Public or Unlisted, not Private.`); continue; }
  const existing = pls.find(x => x.id === id);
  if (existing) Object.assign(existing, { country, decade, channel, title: p.title, videos: p.videos });
  else pls.push({ id, title: p.title, country, decade, channel, videos: p.videos, added: new Date().toISOString().slice(0, 10) });
  lines.push(`• playlist "${p.title}": ✅ connected, ${p.videos.length} videos. Anything you save to it on YouTube appears on the TV within about an hour.`);
}
fs.writeFileSync(pfile, JSON.stringify(pls, null, 1) + '\n');
console.log(`${country} · ${decade}s · ${channel}\n${lines.join('\n')}`);
