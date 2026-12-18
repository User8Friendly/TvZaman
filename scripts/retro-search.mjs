#!/usr/bin/env node
// Builds public/data/retro.json: old Arabic TV (ads, series, songs, TV archive, cartoons) from the
// 70s, 80s and 90s on YouTube, by country and decade, without a hand-made playlist.
//
// How clips are chosen, so the list is old TV and not people talking about old TV:
//  1. Arabic YouTube searches ("اعلانات مغربية قديمة الثمانينات", "اعلان مغربي 1985", ...) find candidates
//     and, more importantly, the channels that upload them.
//  2. A channel that keeps turning up with clips dated to the 70s-90s is treated as an archive channel,
//     as are the official archives listed in data/archive-channels.json (e.g. Maspero Zaman). Their
//     uploads are read directly.
//  3. A clip is kept only if its title is dated to the decade (a year like 1985 or the decade's name),
//     or it comes from an official archive. Reactions, commentary, "where are they now", top-10 lists,
//     shorts and re-mixes are dropped by title, and very short or very long videos by length.
//  4. data/blocklist.json removes any video or whole channel by hand.
//
// YouTube allows only a few requests from one machine in a row, so each run does a small batch,
// slowly, and stops as soon as YouTube pushes back. Every part is refreshed about once a week.
//
// Usage: node scripts/retro-search.mjs [--out public/data/retro.json] [--state data/retro-state.json] [--batch 40]

import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', 'public/data/retro.json');        // what the site loads: just the lineup
const STATE = arg('state', 'data/retro-state.json');      // everything found so far, kept in the repo
const BATCH = Number(arg('batch', 40));
const WEEK = 7 * 24 * 3600 * 1000;

// f = feminine adjective, tv = the old state broadcaster's popular name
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
  70: { words: ['السبعينات', 'السبعينيات', '70s', '70\'s'], from: 1970, to: 1979, mid: 1977 },
  80: { words: ['الثمانينات', 'الثمانينيات', '80s', '80\'s'], from: 1980, to: 1989, mid: 1985 },
  90: { words: ['التسعينات', 'التسعينيات', '90s', '90\'s'], from: 1990, to: 1999, mid: 1995 },
};

const CATEGORIES = [
  { id: 'ads', ar: 'إعلانات زمان', re: /اعلان|إعلان|اشهار|إشهار|دعاية|دعايات|publicit|pub |commercial|reclame/i,
    queries: (c, d) => [`اعلانات ${c.f} قديمة ${d.words[0]}`, `اعلان ${masc(c.f)} ${d.mid}`] },
  { id: 'series', ar: 'مسلسلات', re: /مسلسل|الحلقة|حلقة|تمثيلية|سهرة تلفزيونية|série|feuilleton|episode/i,
    queries: (c, d) => [`مسلسل ${masc(c.f)} قديم ${d.words[0]}`, `مسلسل ${masc(c.f)} ${d.mid}`] },
  { id: 'songs', ar: 'أغاني زمان', re: /اغنية|أغنية|اغاني|أغاني|حفلة|حفل|سهرة|طرب|كليب|موال|نشيد|chanson|concert/i,
    queries: (c, d) => [`اغاني ${c.f} قديمة ${d.words[0]}`, `حفلة ${c.tv} ${d.mid}`] },
  { id: 'tv', ar: 'من أرشيف التلفزيون', re: null,
    queries: (c, d) => [`${c.tv} زمان ${d.words[0]}`, `${c.tv} ${d.mid}`] },
];
// Arabic names for categories used in playlist names; any other category shows under its own name.
const CATEGORY_NAMES = {
  tv: 'من أرشيف التلفزيون', ads: 'إعلانات زمان', series: 'مسلسلات', songs: 'أغاني زمان', cartoons: 'رسوم متحركة',
  sports: 'رياضة', movies: 'أفلام', theater: 'مسرح', theatre: 'مسرح', news: 'أخبار', kids: 'برامج الأطفال',
  comedy: 'كوميديا', documentary: 'وثائقي', religious: 'برامج دينية', music: 'موسيقى', quiz: 'مسابقات',
};
const CATEGORY_ORDER = ['tv', 'news', 'ads', 'series', 'movies', 'theater', 'theatre', 'songs', 'music', 'sports', 'kids', 'cartoons'];

const CARTOONS = { id: 'cartoons', ar: 'رسوم متحركة', re: /كرتون|كارتون|رسوم متحركة|انمي|أنمي|cartoon|anime/i,
  queries: d => [`كرتون زمان ${d.words[0]} مدبلج`, `شارة كرتون ${d.mid}`] };

// Titles that are about old TV rather than old TV itself.
const COMMENTARY = new RegExp([
  'ردة فعل', 'رده فعل', 'react', 'تحليل', 'مراجعة', 'review', 'أين هم', 'اين هم', 'اين اصبح', 'أين أصبح', 'كيف أصبح', 'كيف اصبح',
  'شاهد كيف', 'ماذا حدث', 'ماذا حصل', 'هل تتذكر', 'هل تذكر', 'تحدي', 'challenge', 'توب', 'top ?\\d', 'أفضل \\d', 'افضل \\d', '\\d+ (?:أشياء|اشياء|اسرار|أسرار)',
  'قبل وبعد', 'بعد \\d+ سنة', 'الآن', 'حاليا', 'وفاة', 'رحيل', 'سر ', 'أسرار', 'اسرار', 'حقيقة', 'الحقيقة', 'قصة حياة', 'السيرة',
  'بودكاست', 'podcast', 'vlog', 'فلوق', 'مقابلة مع', 'لقاء مع', 'برومو', 'promo', 'trailer', 'اعلان رسمي',
  'shorts', '#short', 'ريمكس', 'remix', 'tiktok', 'تيك توك', 'ذكاء اصطناعي', 'مباشر', 'live',
].join('|'), 'i');

const toAscii = s => s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
const yearsIn = t => [...toAscii(t).matchAll(/(?<!\d)(19[5-9]\d|20[0-2]\d)(?!\d)/g)].map(m => Number(m[1]));

// Which decades a title is dated to (by year or by the decade's name).
function decadesOf(title) {
  const ys = yearsIn(title);
  if (ys.some(y => y > 2001)) return null; // dated after the 90s: not what we want
  const out = new Set();
  for (const [d, m] of Object.entries(DECADES)) {
    if (ys.some(y => y >= m.from - 1 && y <= m.to)) out.add(d);
    if (m.words.some(w => title.includes(w))) out.add(d);
  }
  return out;
}

function categoryOf(title) {
  if (CARTOONS.re.test(title)) return 'cartoons';
  for (const c of CATEGORIES) if (c.re && c.re.test(title)) return c.id;
  return 'tv';
}

function aboutOtherCountry(title, code) {
  const names = c => [c.ar.replace(/^ال/, ''), masc(c.f)];
  const mine = names(COUNTRIES[code]).some(n => title.includes(n));
  return !mine && Object.entries(COUNTRIES).some(([k, c]) => k !== code && names(c).some(n => title.includes(n)));
}

function acceptable(v) {
  if (COMMENTARY.test(v.title)) return false;
  if (v.secs && (v.secs < 15 || v.secs > 2.5 * 3600)) return false;
  return true;
}

// ---------- YouTube pages ----------
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'Accept-Language': 'ar,en;q=0.8',
  Cookie: 'CONSENT=YES+cb; SOCS=CAI',
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
class Throttled extends Error {}

async function get(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    return { status: res.status, text: res.ok ? await res.text() : '' };
  } catch {
    return { status: 0, text: '' };
  } finally { clearTimeout(t); }
}

async function page(url) {
  const r = await get(url);
  if (r.status !== 200) throw new Throttled(`HTTP ${r.status}`);
  await sleep(6000 + Math.random() * 3000);
  const m = /var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s.exec(r.text);
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
}

function* find(o, key) {
  if (!o || typeof o !== 'object') return;
  if (o[key]) yield o[key];
  for (const v of Object.values(o)) yield* find(v, key);
}

const seconds = t => (t || '').split(':').map(Number).reduce((a, b) => a * 60 + b, 0);
const text = x => (x?.runs || []).map(r => r.text).join('') || x?.simpleText || '';

async function search(q) {
  // sp=EgIQAQ== limits results to videos
  const data = await page(`https://www.youtube.com/results?sp=EgIQAQ%253D%253D&search_query=${encodeURIComponent(q)}`);
  const out = [];
  for (const v of find(data, 'videoRenderer')) {
    if (!v.videoId || v.upcomingEventData || !v.lengthText) continue; // no length: live or upcoming
    out.push({
      id: v.videoId,
      title: text(v.title),
      secs: seconds(v.lengthText?.simpleText),
      channel: v.ownerText?.runs?.[0]?.text || '',
      channelId: v.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '',
    });
  }
  return out;
}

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

// A channel's uploads, newest first (first page, up to ~100 videos).
async function uploads(channelId) {
  return playlistVideos(await page(`https://www.youtube.com/playlist?list=UU${channelId.slice(2)}`));
}

async function resolveHandle(handle) {
  const r = await get(`https://www.youtube.com/${handle}`);
  if (r.status !== 200) throw new Throttled(`HTTP ${r.status}`);
  await sleep(6000 + Math.random() * 3000);
  return {
    channelId: /<meta itemprop="identifier" content="(UC[\w-]{22})"/.exec(r.text)?.[1] || /"externalId":"(UC[\w-]{22})"/.exec(r.text)?.[1] || '',
    name: (/<meta property="og:title" content="([^"]+)"/.exec(r.text)?.[1] || '').replace(/&amp;/g, '&'),
  };
}

async function embeddable(ids) {
  const ok = new Set();
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < ids.length) {
      const id = ids[i++];
      const r = await get(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`);
      if (r.status === 200) ok.add(id);
      await sleep(150);
    }
  }));
  return ok;
}

// ---------- state ----------
const readJSON = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d);
const data = readJSON(STATE, {});
if (!data.version || data.version < 2) Object.assign(data, { version: 2, hits: {}, channels: {}, archives: {}, refreshed: {} });
const seeds = readJSON('data/archive-channels.json', []);
const block = readJSON('data/blocklist.json', { videos: [], channels: [] });
const blockedVideos = new Set(block.videos || []);
const blockedChannels = new Set(block.channels || []);

const due = key => !data.refreshed[key] || Date.now() - Date.parse(data.refreshed[key]) > WEEK;

// Archive channels: official seeds plus channels whose search hits are mostly dated old clips.
function archiveChannels() {
  const list = [];
  for (const s of seeds) if (s.channelId) list.push({ channelId: s.channelId, country: s.country, official: true, name: s.name });
  for (const [id, c] of Object.entries(data.channels)) {
    if (list.some(x => x.channelId === id) || blockedChannels.has(id)) continue;
    if (c.dated >= 3 && c.dated / c.hits >= 0.4) list.push({ channelId: id, country: c.country, official: false, name: c.name });
  }
  return list;
}

function tasks() {
  const t = [];
  for (const s of seeds) if (!s.channelId && s.handle) t.push({ key: `seed:${s.handle}`, kind: 'seed', seed: s });
  for (const a of archiveChannels()) t.push({ key: `uploads:${a.channelId}`, kind: 'uploads', archive: a });
  for (const [decade, d] of Object.entries(DECADES)) {
    CARTOONS.queries(d).forEach((q, n) => t.push({ key: `cartoons:${decade}:${n}`, kind: 'search', q, country: null }));
    for (const [code, c] of Object.entries(COUNTRIES)) {
      for (const cat of CATEGORIES) cat.queries(c, d).forEach((q, n) => t.push({ key: `${code}:${decade}:${cat.id}:${n}`, kind: 'search', q, country: code }));
    }
  }
  // seeds first, then never-done, then the oldest
  return t.filter(x => due(x.key)).sort((a, b) =>
    (a.kind === 'seed' ? -1 : 0) - (b.kind === 'seed' ? -1 : 0) || (data.refreshed[a.key] || '').localeCompare(data.refreshed[b.key] || ''));
}

// ---------- your YouTube playlists: re-read every run ----------
// Playlists on the channel in data/youtube-source.json named "TvZaman | MA | 80s | ads" are found
// automatically; data/playlists.json holds any connected by hand through the Add clips form.
const NAME = /^\s*TvZaman\s*[|｜]\s*([A-Za-z]{2})\s*[|｜]\s*(?:19)?(70|80|90)'?s?\s*[|｜]\s*(.+?)\s*$/i;
const source = readJSON('data/youtube-source.json', {});
const discovered = [];
if (source.channel) {
  try {
    const base = source.channel.startsWith('UC') ? `channel/${source.channel}` : source.channel.replace(/^https?:\/\/(www\.)?youtube\.com\//, '');
    const d = await page(`https://www.youtube.com/${base.startsWith('@') || base.startsWith('channel/') ? base : '@' + base}/playlists`);
    const lists = new Map();
    const walk = o => {
      if (!o || typeof o !== 'object') return;
      const l = o.lockupViewModel;
      if (l && /PLAYLIST/.test(l.contentType || '') && l.contentId) lists.set(l.contentId, l.metadata?.lockupMetadataViewModel?.title?.content || '');
      const g = o.gridPlaylistRenderer || o.playlistRenderer;
      if (g?.playlistId) lists.set(g.playlistId, text(g.title));
      for (const v of Object.values(o)) walk(v);
    };
    walk(d);
    for (const [id, title] of lists) {
      const m = NAME.exec(title);
      if (!m) continue;
      const category = m[3].toLowerCase().trim().replace(/\s+/g, '-');
      discovered.push({ id, title, country: m[1].toUpperCase(), decade: m[2], channel: category, auto: true });
    }
    console.log(`Your channel ${source.channel}: ${lists.size} playlists, ${discovered.length} named for TvZaman`);
  } catch (e) {
    if (!(e instanceof Throttled)) throw e;
    console.log(`YouTube pushed back on your channel's playlists (${e.message}).`);
  }
}
const manualPlaylists = readJSON('data/playlists.json', []);
const playlists = [...discovered, ...manualPlaylists.filter(p => !discovered.some(d => d.id === p.id))];
for (const p of playlists) p.videos ||= data.playlistVideos?.[p.id] || [];
for (const pl of playlists) {
  try {
    const d = await page(`https://www.youtube.com/playlist?list=${pl.id}`);
    const vids = playlistVideos(d);
    if (d) { pl.videos = vids; pl.title = d?.metadata?.playlistMetadataRenderer?.title || pl.title; }
    console.log(`  playlist ${pl.title}: ${pl.videos?.length || 0} videos`);
  } catch (e) {
    if (e instanceof Throttled) { console.log(`YouTube pushed back on playlists (${e.message}).`); break; }
    throw e;
  }
}
data.playlistVideos = Object.fromEntries(playlists.map(p => [p.id, p.videos]));
if (manualPlaylists.length) fs.writeFileSync('data/playlists.json', JSON.stringify(manualPlaylists, null, 1) + '\n');

// ---------- run a batch ----------
let done = 0;
const todo = tasks();
console.log(`${todo.length} parts due; doing up to ${BATCH}.`);
for (const t of todo.slice(0, BATCH)) {
  try {
    if (t.kind === 'seed') {
      const r = await resolveHandle(t.seed.handle);
      const ok = r.channelId && (!t.seed.expect || r.name.includes(t.seed.expect));
      console.log(`  seed ${t.seed.handle} -> ${r.name || '?'} ${ok ? r.channelId : '(not accepted)'}`);
      if (ok) { t.seed.channelId = r.channelId; t.seed.name ||= r.name; }
    } else if (t.kind === 'uploads') {
      const vids = await uploads(t.archive.channelId);
      data.archives[t.archive.channelId] = { ...t.archive, videos: vids };
      console.log(`  uploads ${t.archive.name}: ${vids.length} videos`);
    } else {
      const vids = await search(t.q);
      data.hits[t.key] = vids.map(v => ({ ...v, country: t.country }));
      for (const v of vids) {
        if (!v.channelId || !t.country) continue;
        const c = (data.channels[v.channelId] ||= { name: v.channel, country: t.country, hits: 0, dated: 0, seen: [] });
        if (c.seen.includes(v.id)) continue;
        c.seen = [...c.seen, v.id].slice(-60);
        c.hits++;
        const ds = decadesOf(v.title);
        if (ds && ds.size && acceptable(v)) c.dated++;
      }
      console.log(`  "${t.q}": ${vids.length} results`);
    }
    data.refreshed[t.key] = new Date().toISOString();
    done++;
  } catch (e) {
    if (e instanceof Throttled) { console.log(`YouTube pushed back (${e.message}); stopping this run.`); break; }
    throw e;
  }
}
if (seeds.some(s => s.channelId)) fs.writeFileSync('data/archive-channels.json', JSON.stringify(seeds, null, 2) + '\n');

// ---------- assemble the lineup ----------
// pool[decade][country][category] = Map(id -> video)
const pool = {};
const add = (decade, country, cat, v, rank) => {
  if (blockedVideos.has(v.id) || blockedChannels.has(v.channelId)) return;
  const key = cat === 'cartoons' ? 'XX' : country;
  const m = (((pool[decade] ||= {})[key] ||= {})[cat] ||= new Map());
  const prev = m.get(v.id);
  if (!prev || prev.rank < rank) m.set(v.id, { id: v.id, title: v.title, secs: v.secs, channel: v.channel || '', rank });
};

// search hits: only dated ones
for (const [key, vids] of Object.entries(data.hits)) {
  const [scope, decade, catFromQuery] = key.split(':');
  for (const v of vids) {
    if (!acceptable(v)) continue;
    const ds = decadesOf(v.title);
    if (!ds || !ds.size) continue;
    const country = scope === 'cartoons' ? null : scope;
    if (country && aboutOtherCountry(v.title, country)) continue;
    const fromArchive = data.archives[v.channelId] ? 1 : 0;
    for (const d of ds) {
      const cat = scope === 'cartoons' ? 'cartoons' : (categoryOf(v.title) === 'tv' ? catFromQuery : categoryOf(v.title));
      add(d, country, cat, v, 2 + fromArchive + (d === decade ? 1 : 0));
    }
  }
}
// archive uploads: dated ones, plus undated ones from official archives
for (const a of Object.values(data.archives)) {
  for (const v of a.videos) {
    const vv = { ...v, channel: a.name, channelId: a.channelId };
    if (!acceptable(vv) || aboutOtherCountry(v.title, a.country)) continue;
    const ds = decadesOf(v.title);
    if (!ds) continue;
    const cat = categoryOf(v.title);
    if (ds.size) for (const d of ds) add(d, a.country, cat, vv, a.official ? 5 : 4);
    else if (a.official) for (const d of Object.keys(DECADES)) add(d, a.country, cat, vv, 1);
  }
}

// keep the best of each channel, and only videos that may be embedded
const LIMIT = 40;
const chosen = {};
for (const [d, byCountry] of Object.entries(pool)) {
  for (const [c, byCat] of Object.entries(byCountry)) {
    for (const [cat, m] of Object.entries(byCat)) {
      (chosen[d] ||= {})[c] ||= {};
      chosen[d][c][cat] = [...m.values()].sort((a, b) => b.rank - a.rank).slice(0, LIMIT);
    }
  }
}
const known = data.embeddable || {};
const unknown = [...new Set(Object.values(chosen).flatMap(x => Object.values(x).flatMap(y => Object.values(y).flat())).map(v => v.id))].filter(id => !(id in known));
if (unknown.length) {
  const ok = await embeddable(unknown);
  for (const id of unknown) known[id] = ok.has(id);
}
data.embeddable = known;

data.decades = {};
for (const decade of Object.keys(DECADES)) {
  const toons = (chosen[decade]?.XX?.cartoons || []).filter(v => known[v.id]);
  data.decades[decade] = Object.entries(COUNTRIES).map(([code, c]) => {
    const channels = CATEGORIES
      .map(cat => ({ id: cat.id, ar: cat.ar, videos: (chosen[decade]?.[code]?.[cat.id] || []).filter(v => known[v.id]) }))
      .filter(ch => ch.videos.length >= 2);
    const ownToons = (chosen[decade]?.[code]?.cartoons || []).filter(v => known[v.id]);
    if (!channels.length) return null;
    const allToons = [...ownToons, ...toons.filter(v => !ownToons.some(o => o.id === v.id))];
    if (allToons.length >= 2) channels.push({ id: 'cartoons', ar: CARTOONS.ar, videos: allToons });
    for (const ch of channels) ch.videos = ch.videos.map(({ rank, ...v }) => v);
    return { code, ar: c.ar, channels };
  }).filter(Boolean);
}
// hand-picked clips (data/manual.json, added through the "Add clips" form) and videos from connected
// playlists always play first, newest additions first
const fromPlaylists = playlists.filter(pl => COUNTRIES[pl.country] && DECADES[pl.decade]).flatMap(pl => (pl.videos || []).map(v => ({ ...v, uploader: '', country: pl.country, decade: pl.decade, channel: pl.channel })));
// your playlists are re-checked every run, so a video deleted or locked since then drops out
const plUnknown = [...new Set(fromPlaylists.map(v => v.id))];
if (plUnknown.length) { const ok = await embeddable(plUnknown); for (const id of plUnknown) known[id] = ok.has(id); }
const manual = [...fromPlaylists.filter(v => known[v.id]).reverse(), ...readJSON('data/manual.json', [])];
for (const m of manual) {
  if (blockedVideos.has(m.id)) continue;
  const list = data.decades[m.decade] ||= [];
  let c = list.find(x => x.code === m.country);
  if (!c) {
    c = { code: m.country, ar: COUNTRIES[m.country]?.ar || m.country, channels: [] };
    list.push(c);
    list.sort((a, b) => Object.keys(COUNTRIES).indexOf(a.code) - Object.keys(COUNTRIES).indexOf(b.code));
  }
  let ch = c.channels.find(x => x.id === m.channel);
  if (!ch) {
    ch = { id: m.channel, ar: CATEGORY_NAMES[m.channel] || m.channel.replace(/-/g, ' '), videos: [] };
    c.channels.push(ch);
    const rank = id => { const i = CATEGORY_ORDER.indexOf(id); return i < 0 ? 50 : i; };
    c.channels.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  }
  ch.videos = [{ id: m.id, title: m.title, secs: m.secs || 0, channel: m.uploader || '', pick: true }, ...ch.videos.filter(v => v.id !== m.id)];
}

data.generated = new Date().toISOString();
fs.writeFileSync(STATE, JSON.stringify(data));
fs.writeFileSync(OUT, JSON.stringify({ generated: data.generated, decades: data.decades }));

const archives = archiveChannels();
console.log(`\n${done} requests this run; ${todo.length - done} parts still due.`);
console.log(`Archive channels: ${archives.length} (${archives.slice(0, 15).map(a => a.name).join(', ')})`);
for (const d of Object.keys(DECADES)) {
  console.log(`${d}s: ${data.decades[d].map(c => `${c.code}:${c.channels.map(ch => ch.videos.length).join('/')}`).join(' ') || '-'}`);
}
