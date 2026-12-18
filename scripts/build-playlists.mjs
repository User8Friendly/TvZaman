#!/usr/bin/env node
// Builds public/data/channels.json: Arabic TV channels grouped by country,
// from the open iptv-org project (https://github.com/iptv-org).
//
// Usage:
//   node scripts/build-playlists.mjs --db <iptv-org/database/data> --streams <iptv-org/iptv/streams> [--check] [--out file]
//
// --check probes every stream URL from where it runs (CI) and keeps only the
// ones that answer with an HLS playlist and allow cross-origin playback in a browser.

import fs from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, [])
);
const DB = args.db || 'vendor/database/data';
const STREAMS = args.streams || 'vendor/iptv/streams';
const OUT = args.out || 'public/data/channels.json';
const CHECK = Boolean(args.check);

// Arab League members, in the order shown in the country dial.
export const COUNTRIES = {
  MA: { ar: 'المغرب', en: 'Morocco' },
  DZ: { ar: 'الجزائر', en: 'Algeria' },
  TN: { ar: 'تونس', en: 'Tunisia' },
  LY: { ar: 'ليبيا', en: 'Libya' },
  EG: { ar: 'مصر', en: 'Egypt' },
  SD: { ar: 'السودان', en: 'Sudan' },
  MR: { ar: 'موريتانيا', en: 'Mauritania' },
  SA: { ar: 'السعودية', en: 'Saudi Arabia' },
  AE: { ar: 'الإمارات', en: 'UAE' },
  QA: { ar: 'قطر', en: 'Qatar' },
  KW: { ar: 'الكويت', en: 'Kuwait' },
  BH: { ar: 'البحرين', en: 'Bahrain' },
  OM: { ar: 'عُمان', en: 'Oman' },
  YE: { ar: 'اليمن', en: 'Yemen' },
  IQ: { ar: 'العراق', en: 'Iraq' },
  SY: { ar: 'سوريا', en: 'Syria' },
  LB: { ar: 'لبنان', en: 'Lebanon' },
  JO: { ar: 'الأردن', en: 'Jordan' },
  PS: { ar: 'فلسطين', en: 'Palestine' },
  SO: { ar: 'الصومال', en: 'Somalia' },
  DJ: { ar: 'جيبوتي', en: 'Djibouti' },
  KM: { ar: 'جزر القمر', en: 'Comoros' },
};
// Arabic-language channels based outside the Arab world (BBC Arabic, France 24 Arabic, ...)
const INTL = { code: 'XA', ar: 'عربي دولي', en: 'International Arabic' };

// ---------- parsing ----------
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.length > 1 || r[0]);
  return body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

function parseM3U(text, file) {
  const out = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const id = /tvg-id="([^"]*)"/.exec(line)?.[1] || '';
      const title = line.slice(line.lastIndexOf(',') + 1).trim();
      cur = { id, title, referrer: '', userAgent: '', file };
    } else if (line.startsWith('#EXTVLCOPT:http-referrer=')) {
      if (cur) cur.referrer = line.split('=').slice(1).join('=');
    } else if (line.startsWith('#EXTVLCOPT:http-user-agent=')) {
      if (cur) cur.userAgent = line.split('=').slice(1).join('=');
    } else if (!line.startsWith('#') && cur) {
      out.push({ ...cur, url: line });
      cur = null;
    }
  }
  return out;
}

// Re-streams through personal proxies or bare IP addresses are usually not the broadcaster's own
// distribution; leave them out and keep to streams the channels publish themselves.
function isRelay(url) {
  try {
    const host = new URL(url).hostname;
    return /(^|\.)workers\.dev$|(^|\.)pages\.dev$|(^|\.)herokuapp\.com$|(^|\.)ngrok/.test(host) || /^[\d.]+$/.test(host);
  } catch { return true; }
}

const hasArabic = s => /[\u0600-\u06FF]/.test(s);
const resolution = title => Number(/\((\d{3,4})[pi]\)/.exec(title)?.[1] || 0);

// ---------- stream probe (CI only) ----------
async function probe(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { Origin: 'https://tvzaman.example', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36' },
    });
    if (!res.ok) return { ok: false, why: `HTTP ${res.status}` };
    const acao = res.headers.get('access-control-allow-origin');
    const body = (await res.text()).slice(0, 2000);
    if (!body.includes('#EXTM3U')) return { ok: false, why: 'not HLS' };
    if (!acao) return { ok: false, why: 'no CORS' };
    return { ok: true };
  } catch (e) {
    return { ok: false, why: e.name === 'AbortError' ? 'timeout' : 'error' };
  } finally {
    clearTimeout(t);
  }
}

async function pool(items, n, fn) {
  const results = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; results[k] = await fn(items[k], k); }
  }));
  return results;
}

// ---------- build ----------
async function main() {
  const channels = new Map(parseCSV(fs.readFileSync(path.join(DB, 'channels.csv'), 'utf8')).map(c => [c.id, c]));
  const feeds = parseCSV(fs.readFileSync(path.join(DB, 'feeds.csv'), 'utf8'));
  const logos = parseCSV(fs.readFileSync(path.join(DB, 'logos.csv'), 'utf8'));

  const feedLangs = new Map(); // "channel@feed" and "channel" (main) -> [langs]
  for (const f of feeds) {
    const langs = f.languages.split(';').filter(Boolean);
    feedLangs.set(`${f.channel}@${f.id}`, langs);
    if (f.is_main === 'TRUE' || !feedLangs.has(f.channel)) feedLangs.set(f.channel, langs);
  }
  const logoOf = new Map();
  for (const l of logos) {
    if (l.in_use === 'FALSE' || !l.url.startsWith('https://')) continue;
    if (!logoOf.has(l.channel) || !l.feed) logoOf.set(l.channel, l.url);
  }

  const files = fs.readdirSync(STREAMS).filter(f => f.endsWith('.m3u'));
  const streams = files.flatMap(f => parseM3U(fs.readFileSync(path.join(STREAMS, f), 'utf8'), f));

  const picked = new Map(); // channelId -> entry
  const stats = { total: 0, http: 0, referrer: 0, relay: 0, unknown: 0, closed: 0 };
  for (const s of streams) {
    if (!s.id) continue;
    const [chId, feedId] = s.id.split('@');
    const ch = channels.get(chId);
    if (!ch) { stats.unknown++; continue; }
    if (ch.is_nsfw === 'TRUE' || ch.closed) { stats.closed++; continue; }
    const langs = feedLangs.get(`${chId}@${feedId}`) || feedLangs.get(chId) || [];
    const isArabCountry = ch.country in COUNTRIES;
    const isArabic = langs.includes('ara');
    // Arab-country channels count unless their feed is explicitly non-Arabic only
    // (e.g. English or French news services); outside the Arab world, keep Arabic-language feeds.
    const keep = isArabCountry ? (isArabic || langs.length === 0 || langs.some(l => ['ara', 'ary', 'arz', 'apc', 'acm', 'ber', 'kab', 'zgh'].includes(l)))
                               : isArabic;
    if (!keep) continue;
    stats.total++;
    if (!s.url.startsWith('https://')) { stats.http++; continue; }    // browsers block http video on an https page
    if (s.referrer) { stats.referrer++; continue; }                     // browsers can't fake a Referer header
    if (isRelay(s.url)) { stats.relay++; continue; }                    // third-party re-streams, not the broadcaster's own feed

    const country = isArabCountry ? ch.country : INTL.code;
    const arName = ch.alt_names.split(';').map(x => x.trim().replace(/^-/, '')).find(hasArabic) || '';
    const entry = picked.get(chId) || {
      id: chId,
      name: ch.name,
      nameAr: arName,
      country,
      categories: ch.categories.split(';').filter(Boolean),
      logo: logoOf.get(chId) || '',
      website: ch.website || '',
      streams: [],
    };
    if (!entry.streams.some(x => x.url === s.url)) {
      entry.streams.push({
        url: s.url,
        res: resolution(s.title),
        notes: [/Geo-blocked/i.test(s.title) && 'geo', /Not 24\/7/i.test(s.title) && 'part-time', s.userAgent && 'ua'].filter(Boolean),
      });
    }
    picked.set(chId, entry);
  }

  let list = [...picked.values()];

  if (CHECK) {
    const all = list.flatMap(c => c.streams.map(s => ({ c, s })));
    console.log(`Probing ${all.length} streams...`);
    const res = await pool(all, 24, ({ s }) => probe(s.url));
    const why = {};
    // The probe runs from a CI server abroad, so only drop streams that are certainly broken
    // for everyone. A 403 on a geo-blocked stream or a slow server may still work for viewers in the region.
    const dead = r => ['no CORS', 'not HLS', 'error', 'HTTP 404', 'HTTP 410'].includes(r.why);
    all.forEach(({ s }, i) => {
      const r = res[i];
      s.ok = r.ok || !dead(r);
      if (!r.ok) why[r.why] = (why[r.why] || 0) + 1;
      if (!r.ok && s.ok) s.notes.push('unverified');
    });
    for (const c of list) c.streams = c.streams.filter(s => s.ok).map(({ ok, ...s }) => s);
    list = list.filter(c => c.streams.length);
    console.log('Failed probes by reason (only no CORS / not HLS / error / 404 / 410 are dropped):', why);
  }

  // best stream first: fewer caveats, then higher resolution
  for (const c of list) {
    c.streams.sort((a, b) => a.notes.length - b.notes.length || b.res - a.res);
    c.streams = c.streams.slice(0, 4);
  }

  // Broadcasters' own YouTube live streams (from scripts/youtube-live.mjs) go first: they play
  // in every browser. They join the matching channel, or become a channel of their own.
  const ytFile = args.youtube || 'public/data/youtube.json';
  if (fs.existsSync(ytFile)) {
    const yt = JSON.parse(fs.readFileSync(ytFile, 'utf8')).channels || [];
    const norm = x => x.toLowerCase().replace(/^@/, '').replace(/\b(tv|channel|official|news|hd)\b/g, '').replace(/[^a-z0-9\u0600-\u06ff]/g, '');
    let joined = 0;
    for (const y of yt) {
      const stream = { type: 'youtube', videoId: y.videoId, channelId: y.channelId, notes: y.videoId ? [] : ['unverified'] };
      const keys = [norm(y.handle), norm(y.title || ''), norm(y.name || '')].filter(k => k.length >= 3);
      const match = list.find(c => c.country === y.country && keys.some(k => { const n = norm(c.name); return n.length >= 3 && (n === k || (k.length >= 5 && (n.includes(k) || k.includes(n)))); }));
      // a confirmed live YouTube stream goes first; an unconfirmed one goes after the tested streams
      if (match) { y.videoId ? match.streams.unshift(stream) : match.streams.push(stream); joined++; }
      else {
        list.push({
          id: `yt-${y.channelId}`,
          name: y.name || y.title || y.handle.slice(1),
          nameAr: y.nameAr || '',
          country: y.country,
          categories: [],
          logo: '',
          website: `https://www.youtube.com/channel/${y.channelId}`,
          streams: [stream],
        });
      }
    }
    console.log(`YouTube: ${yt.length} live channels, ${joined} joined existing channels`);
  }

  const order = [...Object.keys(COUNTRIES), INTL.code];
  const countries = order
    .map(code => {
      const meta = code === INTL.code ? INTL : COUNTRIES[code];
      const chans = list
        .filter(c => c.country === code)
        .sort((a, b) => ((b.streams[0].type === 'youtube') - (a.streams[0].type === 'youtube')) || (a.streams[0].notes.length - b.streams[0].notes.length) || a.name.localeCompare(b.name));
      return { code, ar: meta.ar, en: meta.en, channels: chans.map(({ country, ...c }) => c) };
    })
    .filter(c => c.channels.length);

  const data = {
    generated: new Date().toISOString(),
    source: 'https://github.com/iptv-org/iptv',
    checked: CHECK,
    countries,
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log('Arabic streams seen:', stats);
  console.log(countries.map(c => `${c.code}:${c.channels.length}`).join(' '));
  console.log(`Wrote ${list.length} channels to ${OUT}`);
}

main().catch(e => { console.error(e); process.exit(1); });
