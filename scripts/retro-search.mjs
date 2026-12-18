#!/usr/bin/env node
// Builds public/data/retro.json: old Arabic TV (ads, series, cartoons, songs, programmes) from the
// 70s, 80s and 90s, found on YouTube by country and decade. No curated list: it runs YouTube searches
// in Arabic, keeps videos that look old and may be embedded, and ranks them by how well they match.
//
// Usage: node scripts/retro-search.mjs [--out public/data/retro.json] [--only MA,EG]

import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', 'public/data/retro.json');
const ONLY = arg('only', '')?.split(',').filter(Boolean);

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
  { id: 'ads', ar: 'إعلانات زمان', queries: (c, d) => [`اعلانات ${c.f} قديمة ${d}`, `اشهارات ${c.f} قديمة ${d}`] },
  { id: 'series', ar: 'مسلسلات', queries: (c, d) => [`مسلسل ${masc(c.f)} قديم ${d}`] },
  { id: 'songs', ar: 'أغاني زمان', queries: (c, d) => [`اغاني ${c.f} قديمة ${d}`] },
  { id: 'tv', ar: 'من أرشيف التلفزيون', queries: (c, d) => [`${c.tv} زمان ${d}`, `برنامج ${masc(c.f)} قديم ${d}`] },
];
// Cartoons were dubbed once and shown everywhere, so they are one shared pan-Arab channel per decade.
const CARTOONS = { id: 'cartoons', ar: 'رسوم متحركة', queries: d => [`كرتون زمان ${d} مدبلج`, `رسوم متحركة قديمة ${d}`] };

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
  if (country && (t.includes(country.ar) || t.includes(masc(country.f)) || t.includes(country.f))) s += 1;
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

async function collect(queries, decade, country, limit) {
  const pool = new Map();
  for (const q of queries) {
    const { status, videos } = await search(q);
    console.log(`  "${q}" -> HTTP ${status}, ${videos.length} results`);
    for (const v of videos) {
      const s = score(v, decade, country);
      if (s < 1.5) continue;
      const prev = pool.get(v.id);
      if (!prev || prev.s < s) pool.set(v.id, { ...v, s });
    }
    await sleep(700);
  }
  return [...pool.values()].sort((a, b) => b.s - a.s).slice(0, limit);
}

const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
const result = { generated: new Date().toISOString(), decades: {} };

for (const decade of Object.keys(DECADES)) {
  const words = DECADES[decade].words[0];
  console.log(`\n== ${decade}s ==`);
  const cartoons = await collect(CARTOONS.queries(words), decade, null, 30);
  const countries = [];
  for (const [code, c] of Object.entries(COUNTRIES)) {
    if (ONLY.length && !ONLY.includes(code)) continue;
    console.log(`${code}`);
    const channels = [];
    for (const cat of CATEGORIES) {
      const videos = await collect(cat.queries(c, words), decade, c, 25);
      if (videos.length >= 2) channels.push({ id: cat.id, ar: cat.ar, videos });
    }
    if (channels.length) countries.push({ code, ar: c.ar, channels });
  }
  // keep only videos that allow embedding
  const all = [...cartoons, ...countries.flatMap(c => c.channels.flatMap(ch => ch.videos))].map(v => v.id);
  const ok = await embeddable([...new Set(all)]);
  const clean = list => list.filter(v => ok.has(v.id)).map(({ id, title, secs, channel }) => ({ id, title, secs, channel }));
  for (const c of countries) {
    c.channels = c.channels.map(ch => ({ ...ch, videos: clean(ch.videos) })).filter(ch => ch.videos.length >= 2);
    c.channels.push({ id: 'cartoons', ar: CARTOONS.ar, videos: clean(cartoons) });
    c.channels = c.channels.filter(ch => ch.videos.length);
  }
  result.decades[decade] = countries.filter(c => c.channels.length);
  console.log(`${decade}s: ${result.decades[decade].length} countries, ${ok.size}/${new Set(all).size} embeddable`);
}

const total = Object.values(result.decades).flat().flatMap(c => c.channels).reduce((n, ch) => n + ch.videos.length, 0);
if (total < 200 && prev) {
  // YouTube refused most searches this time: keep the last good list rather than ship a thin one
  console.log(`Only ${total} videos found; keeping the previous list.`);
  process.exit(0);
}
fs.writeFileSync(OUT, JSON.stringify(result));
console.log(`\nWrote ${total} videos to ${OUT}`);
