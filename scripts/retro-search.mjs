#!/usr/bin/env node
// Builds public/data/retro.json: old Arabic TV (ads, series, cartoons, songs, programmes) from the
// 70s, 80s and 90s, found on YouTube by country and decade. No curated list: it runs YouTube searches
// in Arabic, keeps videos that look old and may be embedded, and ranks them by how well they match.
//
// YouTube allows only a few searches from one machine in a row, so each run does a small batch of
// searches, slowly, and stops as soon as YouTube pushes back. It refreshes the oldest parts of the list
// first and merges into the existing file, so the whole list fills in over a few runs.
//
// Usage: node scripts/retro-search.mjs [--out public/data/retro.json] [--batch 12]

import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', 'public/data/retro.json');
const BATCH = Number(arg('batch', 12));

// f = feminine adjective (ads, songs), m = masculine (series), tv = the old state broadcaster's popular name
const COUNTRIES = {
  MA: { ar: 'المغرب', f: 'مغربية', tv: 'التلفزة المغربية' },
  DZ: { ar: 'الجزائر', f: 'جزائرية', tv: 'التلفزيون الجزائري' },
  TN: { ar: 'تونس', f: 'تونسية', tv: 'التلفزة التونسية' },
  LY: { ar: 'ليبيا', f: 'ليبية', tv: 'التلفزيون الليبي' },
  EG: { ar: 'مصر', f: 'مصرية', tv: 'التلفزيون المصري' },
  SD: { ar: 'السودان', f: 'سودانية', tv: 'التلفزيون السوداني' },
  MR: { ar: 'موريتانيا', f: 'موريتانية', tv: 'التلفزة الموريتانية' },
  SA: { ar: 'السعودية', f: 'سعودية', tv: 'التلفزيون السعودي' },
  AE: { ar: 'الإمارات', f: 'إماراتية', tv: 'تلفزيون دبي' },
  QA: { ar: 'قطر', f: 'قطرية', tv: 'تلفزيون قطر' },
  KW: { ar: 'الكويت', f: 'كويتية', tv: 'تلفزيون الكويت' },
  BH: { ar: 'البحرين', f: 'بحرينية', tv: 'تلفزيون البحرين' },
  OM: { ar: 'عُمان', f: 'عمانية', tv: 'تلفزيون عمان' },
  YE: { ar: 'اليمن', f: 'يمنية', tv: 'التلفزيون اليمني' },
  IQ: { ar: 'العراق', f: 'عراقية', tv: 'تلفزيون العراق' },
  SY: { ar: 'سوريا', f: 'سورية', tv: 'التلفزيون السوري' },
  LB: { ar: 'لبنان', f: 'لبنانية', tv: 'تلفزيون لبنان' },
  JO: { ar: 'الأردن', f: 'أردنية', tv: 'التلفزيون الأردني' },
  PS: { ar: 'فلسطين', f: 'فلسطينية', tv: 'تلفزيون فلسطين' },
};
const masc = f => f.replace(/ة$/, '');

const DECADES = {
  70: { words: ['السبعينات', 'السبعينيات'], from: 1965, to: 1981 },
  80: { words: ['الثمانينات', 'الثمانينيات'], from: 1978, to: 1991 },
  90: { words: ['التسعينات', 'التسعينيات'], from: 1988, to: 2001 },
};

// Each category is a channel on the TV.
const CATEGORIES = [
  { id: 'ads', ar: 'إعلانات زمان', queries: (c, d) => [`اعلانات ${c.f} قديمة ${d}`] },
  { id: 'series', ar: 'مسلسلات', queries: (c, d) => [`مسلسل ${masc(c.f)} قديم ${d}`] },
  { id: 'songs', ar: 'أغاني زمان', queries: (c, d) => [`اغاني ${c.f} قديمة ${d}`] },
  { id: 'tv', ar: 'من أرشيف التلفزيون', queries: (c, d) => [`${c.tv} زمان ${d}`] },
];
// Cartoons were dubbed once and shown everywhere, so they are one shared pan-Arab channel per decade.
const CARTOONS = { id: 'cartoons', ar: 'رسوم متحركة', queries: d => [`كرتون زمان ${d} مدبلج`] };

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'Accept-Language': 'ar,en;q=0.8',
  Cookie: 'CONSENT=YES+cb; SOCS=CAI',
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    return { status: res.status, text: res.ok ? await res.text() : '' };
  } catch (e) {
    return { status: 0, text: '' };
  } finally { clearTimeout(t); }
}

function initialData(html) {
  const m = /var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s.exec(html);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

function* walk(o) {
  if (!o || typeof o !== 'object') return;
  if (o.videoRenderer) yield o.videoRenderer;
  for (const v of Object.values(o)) yield* walk(v);
}

const seconds = t => (t || '').split(':').map(Number).reduce((a, b) => a * 60 + b, 0);

async function search(q) {
  // sp=EgIQAQ== limits results to videos
  const r = await get(`https://www.youtube.com/results?sp=EgIQAQ%253D%253D&search_query=${encodeURIComponent(q)}`);
  const data = initialData(r.text);
  if (!data) return { status: r.status, videos: [] };
  const videos = [];
  for (const v of walk(data)) {
    if (!v.videoId || v.upcomingEventData || v.badges?.some(b => /LIVE/.test(b.metadataBadgeRenderer?.style || ''))) continue;
    videos.push({
      id: v.videoId,
      title: (v.title?.runs || []).map(x => x.text).join('') || v.title?.simpleText || '',
      secs: seconds(v.lengthText?.simpleText),
      channel: v.ownerText?.runs?.[0]?.text || '',
      views: Number((v.viewCountText?.simpleText || '').replace(/[^\d]/g, '')) || 0,
    });
  }
  return { status: r.status, videos };
}

// Score how likely a result is old TV from that decade.
function score(v, decade, country) {
  const t = v.title;
  const years = [...t.matchAll(/\b(19[5-9]\d|20[0-2]\d)\b/g)].map(m => Number(m[1]));
  const d = DECADES[decade];
  if (years.some(y => y > 2001)) return -1;                       // dated after the 90s
  if (/مباشر|live|shorts|#short|ريمكس|remix|tiktok|تيك توك|ردة فعل|reaction/i.test(t)) return -1;
  if (v.secs && (v.secs < 20 || v.secs > 3 * 3600)) return -1;
  let s = 0;
  if (years.some(y => y >= d.from && y <= d.to)) s += 3;
  else if (years.length) s -= 2;                                   // dated in another decade
  if (d.words.some(w => t.includes(w)) || t.includes(String(decade).slice(0, 1) + '0s')) s += 2;
  if (/قديم|زمان|نادر|الزمن الجميل|ذكريات|نوستالجيا|nostalgia|vintage|retro|old/i.test(t)) s += 2;
  if (country) {
    const names = c => [c.ar.replace(/^ال/, ''), masc(c.f)];
    const mine = names(country).some(n => t.includes(n));
    const other = Object.values(COUNTRIES).some(c => c !== country && names(c).some(n => t.includes(n)));
    if (other && !mine) return -1;                                  // about another country
    if (mine) s += 1;
  }
  s += Math.min(2, Math.log10(1 + v.views) / 3);
  return s;
}

async function embeddable(ids) {
  const ok = new Set();
  let i = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < ids.length) {
      const id = ids[i++];
      const r = await get(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`);
      if (r.status === 200) ok.add(id);
    }
  }));
  return ok;
}

class Throttled extends Error {}

async function collect(queries, decade, country, limit) {
  const pool = new Map();
  for (const q of queries) {
    const { status, videos } = await search(q);
    console.log(`  "${q}" -> HTTP ${status}, ${videos.length} results`);
    if (status !== 200) throw new Throttled(`HTTP ${status}`);
    for (const v of videos) {
      const s = score(v, decade, country);
      if (s < 1.5) continue;
      const prev = pool.get(v.id);
      if (!prev || prev.s < s) pool.set(v.id, { ...v, s });
    }
    await sleep(6000 + Math.random() * 3000);
  }
  return [...pool.values()].sort((a, b) => b.s - a.s).slice(0, limit);
}

// ---------- incremental refresh ----------
const data = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
data.raw ||= {};        // key -> videos, key = "MA:80:ads" or "cartoons:80"
data.refreshed ||= {};  // key -> ISO time of the last successful search

const tasks = [];
for (const decade of Object.keys(DECADES)) {
  tasks.push({ key: `cartoons:${decade}`, decade, queries: CARTOONS.queries(DECADES[decade].words[0]), country: null, limit: 30 });
  for (const [code, c] of Object.entries(COUNTRIES)) {
    for (const cat of CATEGORIES) {
      tasks.push({ key: `${code}:${decade}:${cat.id}`, decade, queries: cat.queries(c, DECADES[decade].words[0]), country: c, limit: 25 });
    }
  }
}
// never searched first, then the longest ago
tasks.sort((a, b) => (data.refreshed[a.key] || '').localeCompare(data.refreshed[b.key] || ''));

let done = 0;
for (const t of tasks.slice(0, BATCH)) {
  try {
    const found = await collect(t.queries, t.decade, t.country, t.limit);
    const ok = await embeddable(found.map(v => v.id));
    data.raw[t.key] = found.filter(v => ok.has(v.id)).map(({ id, title, secs, channel }) => ({ id, title, secs, channel }));
    data.refreshed[t.key] = new Date().toISOString();
    done++;
    console.log(`  ${t.key}: ${data.raw[t.key].length} videos. ${data.raw[t.key].slice(0, 3).map(v => v.title.slice(0, 45)).join(' | ')}`);
  } catch (e) {
    if (e instanceof Throttled) { console.log(`YouTube pushed back (${e.message}); stopping this run.`); break; }
    throw e;
  }
}

// ---------- assemble the lineup the app reads ----------
data.decades = {};
for (const decade of Object.keys(DECADES)) {
  const toons = data.raw[`cartoons:${decade}`] || [];
  data.decades[decade] = Object.entries(COUNTRIES).map(([code, c]) => {
    const channels = CATEGORIES
      .map(cat => ({ id: cat.id, ar: cat.ar, videos: data.raw[`${code}:${decade}:${cat.id}`] || [] }))
      .filter(ch => ch.videos.length >= 2);
    if (!channels.length) return null;
    if (toons.length) channels.push({ id: 'cartoons', ar: CARTOONS.ar, videos: toons });
    return { code, ar: c.ar, channels };
  }).filter(Boolean);
}
data.generated = new Date().toISOString();
fs.writeFileSync(OUT, JSON.stringify(data));
const covered = tasks.filter(t => data.refreshed[t.key]).length;
console.log(`\n${done} searches this run; ${covered}/${tasks.length} parts of the list filled.`);
for (const d of Object.keys(DECADES)) console.log(`${d}s: ${data.decades[d].map(c => `${c.code}:${c.channels.length}`).join(' ') || '-'}`);
