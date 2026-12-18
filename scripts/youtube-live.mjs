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

function playerResponse(html) {
  const m = /var ytInitialPlayerResponse\s*=\s*(\{.+?\});\s*(?:var |<\/script>)/s.exec(html);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

// Step 1: the channel page gives the channel's id and name.
// Step 2: the channel's /live page shows its current live video, if any. The video's owner must be
// that same channel, so a recommended video from someone else is never picked up.
async function check(entry) {
  const out = { ...entry };
  if (!out.channelId) {
    const page = await get(`https://www.youtube.com/${entry.handle}`);
    if (page.status !== 200) return { ...out, why: `HTTP ${page.status}` };
    out.channelId = /<meta itemprop="identifier" content="(UC[\w-]{22})"/.exec(page.text)?.[1] || /"externalId":"(UC[\w-]{22})"/.exec(page.text)?.[1];
    out.title = decode(/<meta property="og:title" content="([^"]+)"/.exec(page.text)?.[1] || '');
    if (!out.channelId) return { ...out, why: 'no channel id' };
  }
  const live = await get(`https://www.youtube.com/channel/${out.channelId}/live`);
  const pr = playerResponse(live.text);
  const vd = pr?.videoDetails;
  if (!vd || vd.channelId !== out.channelId) {
    // YouTube often asks datacenter visitors to sign in and hides the player data. The /live page
    // still redirects to the live video, so take its id from the canonical link and confirm
    // through oEmbed that the video belongs to this channel and may be embedded.
    const vid = /<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/.exec(live.text)?.[1]
      || /<meta property="og:url" content="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/.exec(live.text)?.[1]
      || /"currentVideoEndpoint":\{.{0,400}?"videoId":"([\w-]{11})"/s.exec(live.text)?.[1]
      || (pr?.playabilityStatus?.status === 'LOGIN_REQUIRED' && /"videoId":"([\w-]{11})"/.exec(live.text)?.[1]);
    if (vid && entry.handle) {
      const o = await get(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${vid}`);
      let meta = null;
      try { meta = JSON.parse(o.text); } catch {}
      if (o.status === 200 && meta?.author_url?.toLowerCase().endsWith(`/${entry.handle.toLowerCase()}`)) {
        return { ...out, title: out.title || meta.author_name, videoId: vid, videoTitle: meta.title, live: true, embeddable: true };
      }
    }
    const status = pr?.playabilityStatus?.status;
    return { ...out, live: false, why: `not live (HTTP ${live.status}, ${live.url.replace('https://www.youtube.com', '')}, status=${status}, canonical=${vid || '-'})` };
  }
  out.title ||= vd.author;
  out.videoId = vd.videoId;
  out.videoTitle = vd.title;
  out.live = Boolean(vd.isLive || pr.playabilityStatus?.liveStreamability);
  out.embeddable = pr.playabilityStatus?.playableInEmbed !== false;
  if (!out.live) return { ...out, why: vd.isUpcoming ? 'upcoming only' : 'not live' };
  if (out.embeddable) {
    const o = await get(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${out.videoId}`);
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

// Only streams confirmed live and embeddable are used: YouTube's "current live stream of a channel"
// embed no longer plays, so a video id is needed.
const good = results.filter(r => r.live && r.embeddable && r.videoId);
console.log('country | handle | resolved channel | channelId | status');
for (const r of results) {
  console.log([r.country, r.handle, r.title || '-', r.channelId || '-', r.live && r.embeddable ? `LIVE ${r.videoId} "${(r.videoTitle || '').slice(0, 60)}"` : r.why].join(' | '));
}
console.log(`\n${good.length}/${results.length} channels live and embeddable`);

fs.writeFileSync(OUT, JSON.stringify({
  generated: new Date().toISOString(),
  channels: good.map(r => ({ country: r.country, handle: r.handle, channelId: r.channelId, title: r.title, name: r.name || '', nameAr: r.nameAr || '', videoId: r.videoId })),
}));
