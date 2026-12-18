#!/usr/bin/env node
// Checks the official YouTube channels of Arabic broadcasters (data/youtube-channels.json)
// and writes public/data/youtube.json with the ones that are live right now and allow embedding.
// Many broadcasters run a 24/7 live stream on YouTube, which plays in any browser without CORS issues.
//
// Usage: node scripts/youtube-live.mjs [--in data/youtube-channels.json] [--out public/data/youtube.json]

import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const IN = arg('in', 'data/youtube-channels.json');
const OUT = arg('out', 'public/data/youtube.json');

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.8',
  Cookie: 'CONSENT=YES+cb; SOCS=CAI',
};

const decode = s => s.replace(/\\u0026/g, '&').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

async function get(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal, redirect: 'follow' });
    return { status: res.status, url: res.url, text: res.ok ? await res.text() : '' };
  } catch (e) {
    return { status: 0, url, text: '', error: e.name };
  } finally { clearTimeout(t); }
}

// One channel's live stream: the /live page of a channel redirects (or canonicalises) to the
// current live video when there is one.
async function check(entry) {
  const base = entry.channelId ? `https://www.youtube.com/channel/${entry.channelId}` : `https://www.youtube.com/${entry.handle}`;
  const page = await get(`${base}/live`);
  const html = page.text;
  const out = { ...entry, found: page.status === 200 };
  if (!out.found) return { ...out, why: `HTTP ${page.status}` };

  out.channelId = /"channelId":"(UC[\w-]{22})"/.exec(html)?.[1] || /<meta itemprop="identifier" content="(UC[\w-]{22})"/.exec(html)?.[1] || /"externalId":"(UC[\w-]{22})"/.exec(html)?.[1] || entry.channelId;
  out.title = decode(/"ownerChannelName":"([^"]+)"/.exec(html)?.[1] || /<meta property="og:title" content="([^"]+)"/.exec(html)?.[1] || /"author":"([^"]+)"/.exec(html)?.[1] || '');
  const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1] || '';
  const videoId = /[?&]v=([\w-]{11})/.exec(canonical)?.[1];
  const isLive = /"isLiveNow":true/.test(html) || /"isLive":true/.test(html);
  if (!videoId || !isLive) return { ...out, live: false, why: 'not live' };
  out.videoId = videoId;
  out.live = true;
  out.videoTitle = decode(/<meta name="title" content="([^"]+)"/.exec(html)?.[1] || '');
  out.embeddable = !/"playableInEmbed":false/.test(html);
  if (out.embeddable) {
    const o = await get(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${videoId}`);
    out.embeddable = o.status === 200;
  }
  if (!out.embeddable) out.why = 'embedding disabled';
  return out;
}

const list = JSON.parse(fs.readFileSync(IN, 'utf8'));
const results = [];
for (let i = 0; i < list.length; i += 6) {
  results.push(...await Promise.all(list.slice(i, i + 6).map(check)));
}

const good = results.filter(r => r.live && r.embeddable);
console.log('country | handle | resolved channel | channelId | status');
for (const r of results) {
  console.log([r.country, r.handle, r.title || '-', r.channelId || '-', r.live && r.embeddable ? `LIVE ${r.videoId} "${(r.videoTitle || '').slice(0, 60)}"` : r.why].join(' | '));
}
console.log(`\n${good.length}/${results.length} channels live and embeddable`);

fs.writeFileSync(OUT, JSON.stringify({
  generated: new Date().toISOString(),
  channels: good.map(r => ({ country: r.country, handle: r.handle, channelId: r.channelId, title: r.title, name: r.name || '', nameAr: r.nameAr || '', videoId: r.videoId })),
}));
