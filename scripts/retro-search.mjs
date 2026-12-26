#!/usr/bin/env node
// Builds public/data/retro.json: old Arabic TV (ads, series, songs, TV archive, cartoons) from the
// 70s, 80s, 90s and 2000s on YouTube, by country and decade, without a hand-made playlist.
//
// How clips are chosen, so the list is old TV and not people talking about old TV:
//  1. Arabic YouTube searches ("اعلانات مغربية قديمة الثمانينات", "اعلان مغربي 1985", ...) find candidates
//     and, more importantly, the channels that upload them.
//  2. A channel that keeps turning up with clips dated to those decades is treated as an archive channel,
//     as are the official archives listed in data/archive-channels.json (e.g. Maspero Zaman). Their
//     uploads are read directly.
//  3. A clip is kept only if its title is dated to the decade (a year like 1985 or the decade's name),
//     or it comes from an official archive. Reactions, commentary, "where are they now", top-10 lists,
//     shorts and re-mixes are dropped by title, and very short or very long videos by length.
//     A 2000s year in a title is often only the day of a home video or an upload, so a clip of the 2000s ('00')
//     also waits off the air until it is researched or kept.
//  3b. data/search-terms.json adds searches by name: singers, series, plays, films, shows, cartoons.
//     A clip found that way needs the name in its title rather than a date; the name gives its decade.
//     A term with "dated": true (a show that ran for years) also needs a year or decade in the title.
//     A term with "aired": ["MA"] is a foreign show that ran on Moroccan TV: it is searched with Morocco and
//     its clips go to Morocco as well as to the show's own country.
//     A term with "dubbed": true (a series that aired dubbed) needs a sign of the dub in the title, or a theme song.
//     A term with "classic": true (an old cinema cartoon shown on TV later) needs a year before 1970 in the title.
//  3c. Every clip is checked again over time, and videos that were removed or blocked drop out. With YT_API_KEY
//     set, so do age-restricted videos and ones spoken in English (songs and themes excepted), and videos that
//     probably carry ads go to the end of the review queue.
//  4. data/blocklist.json removes any video or whole channel by hand.
//  4b. data/ai-suggestions.json (written by scripts/classify-clips.mjs, or by Claude in a session) says which
//     country a clip really belongs to, its decade and category, and why. It moves the clip to those
//     channels, and a clip marked "skip" with high confidence is kept out of the airing lineup. Both still
//     show on the review page, with the reasoning, so nothing is hidden from the owner.
//  5. Nothing found this way airs by itself: it goes to the review queue (public/data/review.json),
//     where the owner keeps or skips each clip and puts it in a category on admin.html. Decisions are
//     kept in data/reviews.json. Set "airUnreviewed": true there to also air clips not reviewed yet.
//
// With a YouTube Data API key in the YT_API_KEY environment variable, clips are also checked for age limits,
// spoken English and likely ads, and if YouTube refuses its pages, the run goes on through the official API
// (a few searches per run, to stay within the free daily quota).
//
// YouTube allows only a few requests from one machine in a row, so each run does a small batch,
// slowly, and stops as soon as YouTube pushes back. Every part is refreshed about once a week.
//
// Usage: node scripts/retro-search.mjs [--out public/data/retro.json] [--state data/retro-state.json] [--batch 40]
//        [--review public/data/review.json] [--reviews data/reviews.json]

import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', 'public/data/retro.json');        // what the site loads: just the lineup
const STATE = arg('state', 'data/retro-state.json');      // everything found so far, kept in the repo
const BATCH = Number(arg('batch', 40));
const REVIEW = arg('review', 'public/data/review.json');  // the review queue admin.html loads
const REVIEWS = arg('reviews', 'data/reviews.json');      // the owner's keep / skip decisions
const API_KEY = process.env.YT_API_KEY || '';
const API_SEARCHES = 4; // per run; a search costs 100 of the 10,000 free daily units, and runs are hourly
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
  '00': { words: ['الألفينات', 'الالفينات', 'الألفينيات', '2000s'], from: 2000, to: 2009, mid: 2004 },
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
  if (ys.some(y => y > 2009)) return null; // dated after the 2000s: not what we want
  if (ys.some(y => y > 2001) && ys.some(y => y < 2000)) return null; // an old clip put online later, or a story told later: unclear
  const out = new Set();
  for (const [d, m] of Object.entries(DECADES)) {
    if (ys.some(y => y >= m.from - (d === '00' ? 0 : 1) && y <= m.to)) out.add(d);
    if (m.words.some(w => title.includes(w))) out.add(d);
  }
  return out;
}

// The clip's language, from research when there is some, else a guess from the title's script and words:
// Arabic script -> ar; French words or accents -> fr; other Latin script -> en. The owner corrects it on the panel.
function langOf(id, title) {
  const l = ai[id]?.l;
  if (l?.length) return l.length === 1 ? l[0] : l;
  if (/[\u0600-\u06FF]/.test(title)) return 'ar';
  if (/[éèêàçùâôî]|\b(le|la|les|du|des|sur|et|pour|avec|une|au|aux|en|série|chanson)\b/i.test(title)) return 'fr';
  if (/[a-z]/i.test(title)) return 'en';
  return 'ar';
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

// A series that aired dubbed: the title must say so, or be the theme song (those aired as they were).
const DUBBED = /(?<![a-z])vf(?![a-z])|version fran|french version|arabic version|fran[cç]ais|doubl[ée]e? en|مدبلج|بالفرنسية/i;
const THEME = /g[ée]n[ée]rique|th[eè]me|opening|closing|intro|soundtrack|song|chanson|entrada|شارة|جنريك|جينيريك|تتر|مقدمة|أغنية|اغنية/i;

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

let clientVersion = '';
async function page(url) {
  const r = await get(url);
  if (r.status !== 200) throw new Throttled(`HTTP ${r.status}`);
  await sleep(6000 + Math.random() * 3000);
  clientVersion = /"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/.exec(r.text)?.[1] || clientVersion;
  const m = /var ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s.exec(r.text);
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
}

// With an API key, a page YouTube refuses is not the end of the run: the rest goes through the API.
let pagesRefused = false;
async function pageOr(url) {
  try { return await page(url); } catch (e) {
    if (!API_KEY || !(e instanceof Throttled)) throw e;
    console.log(`YouTube pages refused (${e.message}); using the API for the rest of this run.`);
    pagesRefused = true;
    return null;
  }
}

function* find(o, key) {
  if (!o || typeof o !== 'object') return;
  if (o[key]) yield o[key];
  for (const v of Object.values(o)) yield* find(v, key);
}

const seconds = t => (t || '').split(':').map(Number).reduce((a, b) => a * 60 + b, 0);
const text = x => (x?.runs || []).map(r => r.text).join('') || x?.simpleText || '';

// ---------- YouTube Data API (optional, with YT_API_KEY) ----------
let apiSearches = 0;
async function api(path, params) {
  const u = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  for (const [k, v] of Object.entries({ ...params, key: API_KEY })) u.searchParams.set(k, v);
  const r = await fetch(u).catch(() => null);
  if (!r?.ok) throw new Throttled(`API ${r?.status || 'error'}${r?.status === 403 ? ' (quota used up or key not allowed)' : ''}`);
  return r.json();
}
const isoSecs = d => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d || '') || []; return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0); };
// Fills in lengths (1 unit per 50 videos) and drops live, upcoming and unembeddable videos.
async function apiDetails(items) {
  const out = [];
  for (let i = 0; i < items.length; i += 50) {
    const chunk = items.slice(i, i + 50);
    const d = await api('videos', { part: 'contentDetails,status,snippet', id: chunk.map(v => v.id).join(','), maxResults: 50 });
    const byId = new Map((d.items || []).map(x => [x.id, x]));
    for (const v of chunk) {
      const x = byId.get(v.id);
      if (!x || x.snippet?.liveBroadcastContent !== 'none' || x.status?.embeddable === false) continue;
      out.push({ ...v, secs: isoSecs(x.contentDetails?.duration) });
    }
  }
  return out;
}
const unescape = s => (s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
async function apiSearch(q) {
  if (apiSearches >= API_SEARCHES) throw new Throttled('API search budget for this run used');
  apiSearches++;
  const d = await api('search', { part: 'snippet', type: 'video', maxResults: 50, q, relevanceLanguage: 'ar' });
  return apiDetails((d.items || []).map(x => ({
    id: x.id.videoId, title: unescape(x.snippet.title), channel: x.snippet.channelTitle, channelId: x.snippet.channelId,
  })));
}
async function apiUploads(channelId) {
  const d = await api('playlistItems', { part: 'snippet', playlistId: `UU${channelId.slice(2)}`, maxResults: 50 });
  return apiDetails((d.items || []).map(x => ({ id: x.snippet.resourceId.videoId, title: x.snippet.title })));
}

async function search(q) {
  if (pagesRefused) return apiSearch(q);
  // sp=EgIQAQ== limits results to videos
  const data = await pageOr(`https://www.youtube.com/results?sp=EgIQAQ%253D%253D&search_query=${encodeURIComponent(q)}`);
  if (pagesRefused) return apiSearch(q);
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

// The next part of a long list (a playlist past its first ~100 videos), as the YouTube page itself asks for it.
const nextToken = data => {
  for (const r of find(data, 'continuationItemRenderer')) for (const c of find(r, 'continuationCommand')) if (c.token) return c.token;
  return '';
};
async function more(token) {
  if (!token || !clientVersion) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST', signal: ctrl.signal,
      headers: { ...HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion, hl: 'ar' } }, continuation: token }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
    await sleep(6000 + Math.random() * 3000);
  }
}

// A channel's uploads, newest first: up to UPLOAD_PAGES pages of ~100 videos for channels of the focus
// countries, so long archives are read past their newest videos (one slow request per page).
const UPLOAD_PAGES = Number(arg('upload-pages', '6'));
async function uploads(channelId, deep) {
  if (pagesRefused) return apiUploads(channelId);
  let data = await pageOr(`https://www.youtube.com/playlist?list=UU${channelId.slice(2)}`);
  if (pagesRefused) return apiUploads(channelId);
  const out = playlistVideos(data);
  for (let i = 1; deep && i < UPLOAD_PAGES; i++) {
    data = await more(nextToken(data));
    const vids = data ? playlistVideos(data).filter(v => !out.some(o => o.id === v.id)) : [];
    if (!vids.length) break;
    out.push(...vids);
  }
  return out;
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

// Which of these videos can be embedded. "unsure" collects those YouTube gave no clear answer for (a network
// error, or too many requests), so a passing problem never drops a clip that worked before.
async function embeddable(ids, unsure = new Set()) {
  const ok = new Set();
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < ids.length) {
      const id = ids[i++];
      const r = await get(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`);
      if (r.status === 200) ok.add(id);
      else if (![400, 401, 403, 404].includes(r.status)) unsure.add(id);
      await sleep(150);
    }
  }));
  return ok;
}

// Videos get removed, blocked or age-restricted after they were found. Each run checks the ones not checked for
// longest again; one that fails is off until a later check finds it playable.
const RECHECK = Number(arg('recheck', '300'));
const today = new Date().toISOString().slice(0, 10);
async function recheck(known) {
  const checks = (data.checks ||= {}); // id -> { at, age, ads, en }
  const ids = Object.keys(known).sort((a, b) => (checks[a]?.at || '').localeCompare(checks[b]?.at || ''))
    .filter(id => checks[id]?.at !== today).slice(0, API_KEY ? 5000 : RECHECK);
  if (!ids.length) return;
  if (!API_KEY) {
    const unsure = new Set();
    const ok = await embeddable(ids, unsure);
    if (unsure.size > ids.length / 4) { console.log('recheck: YouTube is not answering well, trying again next run'); return; }
    for (const id of ids) if (!unsure.has(id)) { known[id] = ok.has(id) && !checks[id]?.age; checks[id] = { ...checks[id], at: today }; }
    return;
  }
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    let d;
    try { d = await api('videos', { part: 'contentDetails,status,snippet', id: chunk.join(','), maxResults: 50 }); } catch (e) { console.log(`recheck stopped: ${e.message}`); return; }
    const byId = new Map((d.items || []).map(x => [x.id, x]));
    for (const id of chunk) {
      const x = byId.get(id);
      const age = x?.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted';
      known[id] = !!x && x.status?.embeddable !== false && !age;
      // YouTube does not say which videos carry ads; ones claimed by a rights owner often do
      checks[id] = { at: today, ...(age ? { age: true } : {}), ...(x?.contentDetails?.licensedContent ? { ads: true } : {}), ...(/^en/i.test(x?.snippet?.defaultAudioLanguage || '') ? { en: true } : {}) };
    }
  }
}
// spoken in English: aired only as a song or a theme, or if you kept it yourself
const inEnglish = (v, cat) => data.checks?.[v.id]?.en && !['songs', 'music'].includes(cat) && !THEME.test(v.title);

// ---------- state ----------
const readJSON = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d);
const data = readJSON(STATE, {});
if (!data.version || data.version < 2) Object.assign(data, { version: 2, hits: {}, channels: {}, archives: {}, refreshed: {} });
const seeds = readJSON('data/archive-channels.json', []);
const block = readJSON('data/blocklist.json', { videos: [], channels: [] });
const blockedVideos = new Set(block.videos || []);
const blockedChannels = new Set(block.channels || []);
const termsFile = readJSON('data/search-terms.json', { terms: [] });
const terms = termsFile.terms || [];
// "focus" in data/search-terms.json: search only these countries for now (cartoons, shared by all, still run)
const FOCUS = new Set(termsFile.focus || []);
const inFocus = c => !FOCUS.size || !c || c === 'XX' || FOCUS.has(c);
data.termHits ||= {};
const ai = readJSON('data/ai-suggestions.json', {}).items || {};
const BASE_CATEGORIES = new Set(['ads', 'series', 'songs', 'tv', 'cartoons']); // the channels unreviewed clips air in
const reviews = readJSON(REVIEWS, {});
const kept = reviews.kept || {};       // id -> { title, secs, uploader, countries, decades, channels, languages, start, year (when the title doesn't say it), at }
const intros = reviews.intros || {};   // uploader -> seconds of channel intro to skip at the start of each clip
const skipped = reviews.skipped || {}; // id -> date
// id -> { count, reasons, owner, title, uploader, country, decade, channel, at }: clips flagged on the TV
// go back to the top of the review queue; one the owner flagged stays off the air until reviewed again
const flagged = reviews.flagged || {};
const offAir = id => !!flagged[id]?.owner;

const due = key => !data.refreshed[key] || Date.now() - Date.parse(data.refreshed[key]) > WEEK;

// Archive channels: official seeds plus channels whose search hits are mostly dated old clips.
// A seed with "official": false only fixes the country of a channel that searches found under the wrong one.
function archiveChannels() {
  const list = [];
  for (const s of seeds) if (s.channelId) list.push({ channelId: s.channelId, country: s.country, official: s.official !== false, name: s.name });
  for (const [id, c] of Object.entries(data.channels)) {
    if (list.some(x => x.channelId === id) || blockedChannels.has(id)) continue;
    if (c.dated >= 3 && c.dated / c.hits >= 0.4) list.push({ channelId: id, country: c.country, official: false, name: c.name });
  }
  return list;
}

function tasks() {
  const t = [];
  for (const s of seeds) if (!s.channelId && s.handle) t.push({ key: `seed:${s.handle}`, kind: 'seed', seed: s });
  for (const term of terms) t.push({ key: `term:${term.q}`, kind: 'term', term });
  for (const a of archiveChannels()) t.push({ key: `${FOCUS.has(a.country) ? 'uploads-deep' : 'uploads'}:${a.channelId}`, kind: 'uploads', archive: a });
  for (const [decade, d] of Object.entries(DECADES)) {
    CARTOONS.queries(d).forEach((q, n) => t.push({ key: `cartoons:${decade}:${n}`, kind: 'search', q, country: null }));
    for (const [code, c] of Object.entries(COUNTRIES)) {
      for (const cat of CATEGORIES) cat.queries(c, d).forEach((q, n) => t.push({ key: `${code}:${decade}:${cat.id}:${n}`, kind: 'search', q, country: code }));
    }
  }
  // seeds first, then never-done, then the oldest
  const country = x => x.term?.aired?.find(c => FOCUS.has(c)) || x.term?.country || x.archive?.country || x.seed?.country || x.country;
  return t.filter(x => due(x.key) && inFocus(country(x))).sort((a, b) =>
    (a.kind === 'seed' ? -1 : 0) - (b.kind === 'seed' ? -1 : 0) || (data.refreshed[a.key] || '').localeCompare(data.refreshed[b.key] || ''));
}

// ---------- your YouTube playlists: re-read every run ----------
// Playlists on the channel in data/youtube-source.json named "TvZaman | MA | 80s | ads" are found
// automatically; data/playlists.json holds any connected by hand through the Add clips form.
const NAME = /^\s*TvZaman\s*[|｜]\s*([A-Za-z]{2})\s*[|｜]\s*(?:19|20)?(70|80|90|00)'?s?\s*[|｜]\s*(.+?)\s*$/i;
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
  if (pagesRefused && apiSearches >= API_SEARCHES && (t.kind === 'search' || t.kind === 'term')) continue; // next run
  try {
    if (t.kind === 'seed') {
      const r = await resolveHandle(t.seed.handle);
      const ok = r.channelId && (!t.seed.expect || r.name.includes(t.seed.expect));
      console.log(`  seed ${t.seed.handle} -> ${r.name || '?'} ${ok ? r.channelId : '(not accepted)'}`);
      if (ok) { t.seed.channelId = r.channelId; t.seed.name ||= r.name; }
    } else if (t.kind === 'uploads') {
      const vids = await uploads(t.archive.channelId, FOCUS.has(t.archive.country));
      data.archives[t.archive.channelId] = { ...t.archive, videos: vids };
      console.log(`  uploads ${t.archive.name}: ${vids.length} videos`);
    } else if (t.kind === 'term') {
      const vids = await search(t.term.q);
      data.termHits[t.term.q] = vids;
      console.log(`  name "${t.term.q}": ${vids.length} results`);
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
const addRaw = (decade, country, cat, v, rank) => {
  if (blockedVideos.has(v.id) || blockedChannels.has(v.channelId) || kept[v.id] || skipped[v.id]) return;
  const key = cat === 'cartoons' ? 'XX' : country;
  const m = (((pool[decade] ||= {})[key] ||= {})[cat] ||= new Map());
  const prev = m.get(v.id);
  if (!prev || prev.rank < rank) m.set(v.id, { id: v.id, title: v.title, secs: v.secs, channel: v.channel || '', rank, via: v.via || prev?.via, hide: !!v.hide || offAir(v.id) });
};
// With research on a clip, it goes where the research says; "skip" (high confidence) keeps it off the air.
// A clip from a term with "aired" (a foreign show that ran on those countries' TV) goes there too, ranked
// just ahead so that the review queue lists it under the country it aired in.
const add = (decade, country, cat, v, rank) => {
  for (const c of v.aired || []) if (c !== country) place(decade, c, cat, v, rank + 0.5, true);
  place(decade, country, cat, v, rank);
};
const place = (decade, country, cat, v, rank, fixed) => {
  if (inEnglish(v, cat)) return;
  const a = ai[v.id];
  if (!a) return addRaw(decade, country, cat, decade === '00' ? { ...v, hide: true } : v, rank);
  if (a.skip && a.conf === 'high') return addRaw(decade, country, cat, { ...v, hide: true }, rank);
  // strict research said the era isn't proven: keep it off the air until you keep it
  if (a.sure === false) return addRaw(decade, country, cat, { ...v, hide: true }, rank);
  for (const c of a.c?.length && !fixed ? a.c : [country]) {
    for (const d of a.d?.length ? a.d : [decade]) {
      for (const k of a.k?.length ? a.k.map(x => (BASE_CATEGORIES.has(x) ? x : 'tv')) : [cat]) addRaw(d, c, k, v, rank);
    }
  }
};

const known = data.embeddable || {};
await recheck(known);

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
// searches by name: the title must contain the name; a year in the title overrides the term's decade
const plain = t => t.replace(/\s+/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
for (const term of terms) {
  const words = (term.match || [term.q]).map(plain);
  for (const v of data.termHits[term.q] || []) {
    if (!acceptable(v) || !words.some(w => plain(v.title).includes(w)) || (term.not || []).some(w => plain(v.title).includes(plain(w)))) continue;
    const ds = decadesOf(v.title);
    if (!ds || (term.dated && !ds.size)) continue;
    if (term.classic && !/(?<!\d)19[2-6]\d(?!\d)/.test(v.title)) continue;
    if (term.dubbed && !DUBBED.test(v.title) && !THEME.test(v.title)) continue;
    // a singer of the 70s in a concert of 2005 is not what the 70s term looks for
    const when = [...ds].filter(d => d !== '00' || term.decade === '00');
    if (ds.size && !when.length) continue;
    const fromArchive = data.archives[v.channelId] ? 1 : 0;
    for (const d of when.length ? when : [term.decade]) add(d, term.country, term.channel, { ...v, via: term.q, aired: term.aired }, 2 + fromArchive + (d === term.decade ? 1 : 0));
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
    else if (a.official) for (const d of ['70', '80', '90']) add(d, a.country, cat, vv, 1);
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
const unknown = [...new Set(Object.values(chosen).flatMap(x => Object.values(x).flatMap(y => Object.values(y).flat())).map(v => v.id))].filter(id => !(id in known));
if (unknown.length) {
  const ok = await embeddable(unknown);
  for (const id of unknown) known[id] = ok.has(id);
}
data.embeddable = known;

// the review queue: the best suggestions not yet kept or skipped, best first. Only the best 40 of each
// channel air, but for the focus countries (and the cartoons they share) every clip found goes to the queue.
const forQueue = {};
for (const [d, byCountry] of Object.entries(pool)) {
  for (const [c, byCat] of Object.entries(byCountry)) {
    for (const [cat, m] of Object.entries(byCat)) {
      ((forQueue[d] ||= {})[c] ||= {})[cat] = FOCUS.has(c) || (FOCUS.size && c === 'XX') ? [...m.values()] : chosen[d][c][cat];
    }
  }
}
const deeper = [...new Set(Object.values(forQueue).flatMap(x => Object.values(x).flatMap(y => Object.values(y).flat())).map(v => v.id))].filter(id => !(id in known));
if (deeper.length) {
  const ok = await embeddable(deeper);
  for (const id of deeper) known[id] = ok.has(id);
}
const queue = new Map();
for (const [d, byCountry] of Object.entries(forQueue)) {
  for (const [c, byCat] of Object.entries(byCountry)) {
    for (const [cat, vids] of Object.entries(byCat)) {
      for (const v of vids) {
        if (!known[v.id] || (queue.get(v.id)?.rank ?? -Infinity) >= v.rank) continue;
        const a = ai[v.id];
        if (a?.skip && a.conf === 'high') continue; // research is sure it's not worth airing: not shown, not aired
        queue.set(v.id, {
          id: v.id, title: v.title, secs: v.secs, uploader: v.channel, country: c, decade: d, channel: cat, rank: v.rank - (data.checks?.[v.id]?.ads ? 10 : 0),
          ...(v.via ? { via: v.via } : {}),
          ...(a ? { ai: { c: a.c || [], d: a.d || [], k: a.k || [], conf: a.conf || 'low', why: a.why || '', skip: !!a.skip, ...(a.sure != null ? { sure: !!a.sure } : {}) } } : {}),
          lang: langOf(v.id, v.title),
          ...(intros[(v.channel || '').replace(/\s+/g, ' ').trim()] ? { start: intros[(v.channel || '').replace(/\s+/g, ' ').trim()] } : {}),
        });
      }
    }
  }
}

// the same clip uploaded twice (same title, about the same length) is shown once, and not at all if
// you already kept or skipped a copy of it
const sameTitle = t => (t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const copies = new Map(); // title -> lengths already seen
const seen = (title, secs) => (copies.get(sameTitle(title)) || []).some(s => !s || !secs || Math.abs(s - secs) <= Math.max(5, secs * 0.05));
const remember = (title, secs) => copies.set(sameTitle(title), [...(copies.get(sameTitle(title)) || []), secs || 0]);
for (const k of Object.values(kept)) remember(k.title, k.secs);
// titles of clips shown for review, so a copy of one you skip later is recognised too
data.titles = Object.fromEntries(Object.entries(data.titles || {}).filter(([id]) => skipped[id]));
for (const q of queue.values()) data.titles[q.id] = { title: q.title, secs: q.secs || 0 };
for (const id of Object.keys(skipped)) { const t = data.titles[id]; if (t) remember(t.title, t.secs); }
for (const q of [...queue.values()].sort((a, b) => b.rank - a.rank || (b.ai ? 1 : 0) - (a.ai ? 1 : 0))) {
  if (seen(q.title, q.secs)) queue.delete(q.id); else remember(q.title, q.secs);
}

// flagged clips go first, kept ones included, with what you chose before
for (const [id, f] of Object.entries(flagged)) {
  if (skipped[id] && !kept[id]) continue;
  const k = kept[id];
  const q = queue.get(id) || {
    id, title: k?.title || f.title || '', secs: k?.secs || 0, uploader: k?.uploader || f.uploader || '',
    country: k?.countries?.[0] || f.country || 'MA', decade: k?.decades?.[0] || f.decade || '80', channel: k?.channels?.[0] || f.channel || 'tv',
    lang: langOf(id, k?.title || f.title || ''),
    ...(ai[id] ? { ai: { c: ai[id].c || [], d: ai[id].d || [], k: ai[id].k || [], conf: ai[id].conf || 'low', why: ai[id].why || '', skip: !!ai[id].skip, ...(ai[id].sure != null ? { sure: !!ai[id].sure } : {}) } } : {}),
  };
  if (k) q.was = { countries: k.countries, decades: k.decades, channels: k.channels, languages: k.languages, start: k.start };
  q.flag = { count: f.count || 1, reasons: f.reasons || [], owner: !!f.owner, at: f.at };
  q.rank = 1000 + (f.owner ? 1 : 0);
  queue.set(id, q);
}

data.decades = {};
for (const decade of reviews.airUnreviewed ? Object.keys(DECADES) : []) {
  const toons = (chosen[decade]?.XX?.cartoons || []).filter(v => known[v.id] && !v.hide);
  data.decades[decade] = Object.entries(COUNTRIES).map(([code, c]) => {
    const channels = CATEGORIES
      .map(cat => ({ id: cat.id, ar: cat.ar, videos: (chosen[decade]?.[code]?.[cat.id] || []).filter(v => known[v.id] && !v.hide) }))
      .filter(ch => ch.videos.length >= 2);
    const ownToons = (chosen[decade]?.[code]?.cartoons || []).filter(v => known[v.id] && !v.hide);
    if (!channels.length) return null;
    const allToons = [...ownToons, ...toons.filter(v => !ownToons.some(o => o.id === v.id))];
    if (allToons.length >= 2) channels.push({ id: 'cartoons', ar: CARTOONS.ar, videos: allToons });
    for (const ch of channels) ch.videos = ch.videos.map(({ rank, via, hide, ...v }) => v);
    return { code, ar: c.ar, channels };
  }).filter(Boolean);
}
// hand-picked clips (data/manual.json, added through the "Add clips" form) and videos from connected
// playlists always play first, newest additions first
const fromPlaylists = playlists.filter(pl => COUNTRIES[pl.country] && DECADES[pl.decade]).flatMap(pl => (pl.videos || []).map(v => ({ ...v, uploader: '', country: pl.country, decade: pl.decade, channel: pl.channel })));
// your playlists are re-checked every run, so a video deleted or locked since then drops out
const plUnknown = [...new Set(fromPlaylists.map(v => v.id))];
if (plUnknown.length) { const ok = await embeddable(plUnknown); for (const id of plUnknown) known[id] = ok.has(id); }
// clips kept on the review page air too, after the hand-picked ones
// a kept clip airs in every combination of its countries, decades and categories
const many = (k, list, one) => k[list] || (k[one] ? [k[one]] : []);
const keptList = Object.entries(kept).sort((a, b) => (a[1].at || '').localeCompare(b[1].at || '')).flatMap(([id, k]) =>
  many(k, 'countries', 'country').flatMap(country => many(k, 'decades', 'decade').flatMap(decade => many(k, 'channels', 'channel').map(channel =>
    ({ id, title: k.title, secs: k.secs, uploader: k.uploader, country, decade, channel, review: true,
      lang: k.languages?.length ? (k.languages.length === 1 ? k.languages[0] : k.languages) : undefined, start: k.start, year: k.year })))));
const keptUnknown = [...new Set(keptList.map(k => k.id))].filter(id => !(id in known));
if (keptUnknown.length) { const ok = await embeddable(keptUnknown); for (const id of keptUnknown) known[id] = ok.has(id); }
// a kept clip with country XX (e.g. a dubbed cartoon) airs in every country of its decade
for (const decade of Object.keys(DECADES)) {
  const here = new Set([...(data.decades[decade] || []).map(c => c.code), ...keptList.filter(k => k.decade === decade && k.country !== 'XX').map(k => k.country)]);
  for (const k of keptList.filter(k => k.decade === decade && k.country === 'XX')) {
    keptList.push(...[...here].map(country => ({ ...k, country })));
  }
}
const manual = [
  ...keptList.filter(k => known[k.id] && COUNTRIES[k.country] && !offAir(k.id)),
  ...fromPlaylists.filter(v => known[v.id]).reverse(),
  ...readJSON('data/manual.json', []),
];
for (const m of manual) {
  if (blockedVideos.has(m.id) || offAir(m.id) || (skipped[m.id] && !m.review)) continue;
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
  ch.videos = [{ id: m.id, title: m.title, secs: m.secs || 0, channel: m.uploader || '', ...(m.review ? {} : { pick: true }), ...(m.lang ? { lang: m.lang } : {}), ...(m.start ? { start: m.start } : {}), ...(m.year ? { year: m.year } : {}) }, ...ch.videos.filter(v => v.id !== m.id)];
}
// every clip gets its language, and skips its uploader's intro unless the owner set its own start
for (const list of Object.values(data.decades)) {
  for (const c of list) {
    for (const ch of c.channels) {
      for (const v of ch.videos) {
        v.lang ||= langOf(v.id, v.title);
        const skip = v.start ?? intros[(v.channel || '').replace(/\s+/g, ' ').trim()];
        if (skip > 0) v.start = skip; else delete v.start;
      }
    }
  }
}
for (const decade of Object.keys(DECADES)) data.decades[decade] ||= [];

data.generated = new Date().toISOString();
fs.writeFileSync(STATE, JSON.stringify(data));
fs.writeFileSync(OUT, JSON.stringify({ generated: data.generated, decades: data.decades }));

const categories = new Map(Object.entries(CATEGORY_NAMES).filter(([id]) => id !== 'theatre')); // same as theater
for (const ch of [...playlists.map(p => p.channel), ...Object.values(kept).flatMap(k => many(k, 'channels', 'channel'))]) {
  if (ch && !categories.has(ch)) categories.set(ch, ch.replace(/-/g, ' '));
}
// Take turns between uploaders (best clip of each, then the second best of each, ...) so one prolific
// channel doesn't fill the queue; flagged clips stay first.
function mixUploaders(list) {
  const who = v => (v.uploader || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const flagged = list.filter(v => v.flag);
  const turn = new Map();
  const rest = list.filter(v => !v.flag).map((v, i) => {
    const n = turn.get(who(v)) || 0;
    turn.set(who(v), n + 1);
    return { v, n, i };
  });
  return [...flagged, ...rest.sort((a, b) => a.n - b.n || a.i - b.i).map(x => x.v)];
}
fs.writeFileSync(REVIEW, JSON.stringify({
  generated: data.generated,
  airUnreviewed: !!reviews.airUnreviewed,
  countries: Object.fromEntries(Object.entries(COUNTRIES).map(([k, c]) => [k, c.ar])),
  intros,
  categories: Object.fromEntries(categories),
  skipped: Object.keys(skipped).length,
  skippedIds: Object.keys(skipped), // so the panel can tell which of its sent decisions arrived
  flagged: Object.keys(flagged).length,
  waiting: queue.size,
  researched: [...queue.values()].filter(q => q.ai).length,
  queue: mixUploaders([...queue.values()].sort((a, b) => b.rank - a.rank)),
  kept: Object.entries(kept).map(([id, k]) => ({ id, ...k })).sort((a, b) => (b.at || '').localeCompare(a.at || '')),
}));

const archives = archiveChannels();
console.log(`\n${done} requests this run; ${todo.length - done} parts still due.`);
console.log(`Review queue: ${queue.size} waiting (${[...queue.values()].filter(q => q.ai).length} researched), ${Object.keys(kept).length} kept, ${Object.keys(skipped).length} skipped; unreviewed clips ${reviews.airUnreviewed ? 'air' : 'do not air'}.`);
console.log(`Archive channels: ${archives.length} (${archives.slice(0, 15).map(a => a.name).join(', ')})`);
for (const d of Object.keys(DECADES)) {
  console.log(`${d}s: ${data.decades[d].map(c => `${c.code}:${c.channels.map(ch => ch.videos.length).join('/')}`).join(' ') || '-'}`);
}
