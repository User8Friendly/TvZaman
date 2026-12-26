// Builds the site and checks the TV page and the admin panel in headless Chromium, against a pretend YouTube
// player and the data in public/data, so it needs no network. Run: node tests/ui.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { shortTitle } from '../public/titles.js';
import { shelve } from '../lib/shelf.js';
import { channelsOf } from '../lib/onair.js';
import { yearOf, programmeYear, together } from '../public/years.js';
import { partAt } from '../public/airing.js';
import { serve } from '../scripts/serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = path.join(import.meta.dirname, '../public');
execFileSync('node', [path.join(import.meta.dirname, '../scripts/build-site.mjs')], { env: { ...process.env, CF_PAGES: '' } });
let delay = 0, dataFails = false, channelsFail = false;
// what is on depends on the hour, so the pages are looked at on a Tuesday at noon, or on a day of their own (atTime)
const usual = Date.UTC(2027, 0, 5, 12, 20) - Date.now();
const { site, server } = await serve(0, {
  before: async p => {
    if (p.startsWith('/data/') && delay) await new Promise(r => setTimeout(r, delay));
    if (p.startsWith('/data/') && dataFails) return { status: 404 };
    if (p.startsWith('/api/') && channelsFail) return { status: 503 };
  },
  when: q => Date.now() + Number(q.headers['x-shift'] || usual),
});

// window.fake: { blockSound: refuse to play unless muted (tellsBlock: and say so), error: YouTube error code,
// slow: ms to buffer, slowLoads: which loads (1, 2...) hardly ever start }
const fakeYouTube = `(() => {
  const S = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
  class Player {
    constructor(el, o) { this.o = o; this.st = -1; this.m = false; const e = typeof el === 'string' ? document.getElementById(el) : el; this.f = document.createElement('iframe'); e.replaceWith(this.f); fake.player = this; setTimeout(() => o.events?.onReady?.({ target: this }), 20); }
    set(s) { this.st = s; this.o.events?.onStateChange?.({ target: this, data: s }); }
    loadVideoById(x) { fake.loads.push(x); this.go(); }
    go() { clearTimeout(this.t); this.t = setTimeout(() => {
      if (fake.dead && fake.dead(fake.loads.at(-1).videoId)) return this.o.events.onError({ data: 150 });
      if (fake.error) return this.o.events.onError({ data: fake.error });
      if (fake.blockSound && !this.m) { this.set(-1); if (fake.tellsBlock) this.o.events.onAutoplayBlocked?.({ target: this }); return; }
      const slow = fake.slowLoads?.includes(fake.loads.length) ? 60000 : fake.slow || 30;
      this.set(3); this.t = setTimeout(() => this.set(1), slow);
    }, 30); }
    playVideo() { if (this.st !== 1) this.go(); }
    stopVideo() { clearTimeout(this.t); this.st = 5; }
    destroy() { this.f.remove(); }
    mute() { this.m = true; } unMute() { if (this.m && fake.blockSound && this.st === 1) this.set(2); this.m = false; } setVolume(v) { fake.volume = v; }
    getPlayerState() { return this.st; } getCurrentTime() { return fake.time || 5; } getDuration() { return fake.length || 0; }
  }
  window.YT = { Player, PlayerState: S };
  setTimeout(() => window.onYouTubeIframeAPIReady?.());
})();`;

const browser = await chromium.launch();
const errors = [];
async function open(where = '', { fake = {}, init, offline, slow = {}, ...options } = {}) {
  const page = await (await browser.newContext(options)).newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.route(u => u.origin !== new URL(site).origin, r => (offline && r.request().url().includes('ytimg') ? r.abort() : r.fulfill(
    r.request().url().includes('iframe_api') ? { contentType: 'text/javascript', body: fakeYouTube } : { status: 200, contentType: 'text/css', body: '' })));
  // slow: { part of an address: how long it takes }
  for (const [part, ms] of Object.entries(slow)) await page.route(u => u.pathname.includes(part), async r => { await new Promise(done => setTimeout(done, ms)); await r.continue().catch(() => {}); });
  await page.addInitScript(f => { window.fake = { loads: [], ...f }; window.opened = []; window.open = u => { opened.push(u); return null; }; }, fake);
  if (init) await page.addInitScript(init);
  await page.goto(site + where);
  return page;
}
// ready, and the card open to stay: touched on a computer, opened on a phone
const ready = async p => { await p.waitForFunction(() => document.getElementById('countrySelect').options.length > 0); await p.evaluate(() => document.getElementById('program').dispatchEvent(new Event('focusin'))); await p.evaluate(() => document.querySelector('.folded #foldBtn')?.click()); };
const playing = p => p.waitForFunction(() => document.getElementById('screen').classList.contains('on') && !document.getElementById('screen').classList.contains('tuning'), null, { timeout: 12000 });
const at = p => p.evaluate(() => decodeURIComponent(location.hash));
const isOn = p => p.evaluate(() => document.getElementById('screen').classList.contains('on'));
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

let failed = 0;
// Checks run three at a time; one that changes how the server answers says it must be alone.
const queue = [];
const only = process.argv[2]; // node tests/ui.mjs dial: just the checks with "dial" in their name
const check = (name, run, alone) => only && !name.includes(only) ? undefined : (alone ? one(name, run) : void queue.push([name, run]));
async function one(name, run) {
  try {
    const r = await run();
    if (r !== true) throw new Error(`got ${JSON.stringify(r)}`);
    console.log(`ok    ${name}`);
  } catch (e) { failed++; console.log(`FAIL  ${name}: ${e.message.split('\n')[0]}`); }
}

await check('switching on before the list has loaded still tunes in', async () => {
  delay = 1200;
  const p = await open();
  await p.click('#powerBig'); delay = 0;
  await playing(p); return p.evaluate(() => fake.loads.length > 0);
}, true);
await check('a list that fails to load says so, and a press tries again', async () => {
  dataFails = true;
  const p = await open();
  await p.waitForFunction(() => document.querySelector('#offscreen p').textContent.includes('تعذّر'));
  dataFails = false;
  await p.click('#powerBig'); await ready(p); return true;
}, true);
await check('off and straight back on keeps playing', async () => {
  const p = await open(); await ready(p);
  await p.click('#powerBig'); await playing(p);
  await p.keyboard.press('p'); await p.keyboard.press('p');
  await p.waitForTimeout(900);
  if (!await isOn(p)) return 'went dark';
  await playing(p); return true;
});
// ---------- what to watch: the ticks beside the TV ----------
const tick = (p, id) => p.locator(`#setCategories input[value="${id}"]`);
const loads = p => p.evaluate(() => fake.loads.length);
// the categories (as the site's data files them) of the clip that was loaded last
const filed = JSON.parse(fs.readFileSync(path.join(root, 'data/retro.json')));
const { shelves } = shelve(filed);
const morocco90 = channelsOf(shelves['90-MA'], '90/MA');
const episodeOn = (ch, when) => ch.episodesAt(when).episodes.map(e => ({ ...e, ...partAt(e, when) })).find(e => 'offset' in e);
const atTime = (when, timezoneId = 'UTC') => ({ timezoneId, extraHTTPHeaders: { 'x-shift': String(when - Date.now()) } });
const catsOf = async (p, decade, country) => {
  const id = await p.evaluate(() => fake.loads.at(-1).videoId);
  return shelves[`${decade}-${country}`].clips.find(v => v.id === id)?.cats || [];
};
await check('every category starts ticked, once, also for someone with choices from the old settings', async () => {
  const p = await open('#80/MA', { init: () => { localStorage['tvzaman:v1'] = JSON.stringify({ v: 2, offCategories: ['ads', 'songs'], offCountries: ['MA'], offLanguages: ['fr'] }); } });
  await ready(p);
  const boxes = await p.locator('#setCategories label').evaluateAll(l => l.map(x => [x.textContent, x.querySelector('input').checked]));
  return boxes.length > 8 && boxes.every(b => b[1]) && new Set(boxes.map(b => b[0])).size === boxes.length || boxes;
});
await check('with everything ticked, the channels show different kinds of programme', async () => {
  const p = await open('#80/MA/1', atTime(Date.UTC(2027, 0, 5, 15, 30))); await ready(p);
  await p.click('#powerBig');
  const kinds = new Set();
  for (let i = 1; i <= 12; i++) { await p.locator('#presets button').nth(i - 1).click(); await playing(p); for (const c of await catsOf(p, 80, 'MA')) kinds.add(c); }
  return kinds.size >= 4 || [...kinds];
});
await check('ticking one or two categories: every channel plays only those', async () => {
  const p = await open('#80/MA/1'); await ready(p);
  await p.click('#allCategories'); await tick(p, 'ads').check(); await tick(p, 'songs').check();
  await p.click('#powerBig'); await playing(p);
  for (let i = 0; i < 12; i++) {
    const cats = await catsOf(p, 80, 'MA');
    if (!cats.some(c => ['ads', 'songs', 'music'].includes(c))) return cats;
    await p.keyboard.press('ArrowUp'); await playing(p);
  }
  await p.reload(); await ready(p);
  return await p.locator('#setCategories input:checked').count() === 2;
});
await check('clips already watched are skipped, also after a reload; flipping back finds the same clip', async () => {
  // at an hour when channel 1 has no series on, nor one starting soon
  let when = Date.UTC(2027, 0, 5);
  while (episodeOn(morocco90[0], when) || episodeOn(morocco90[0], when + 1800000)) when += 600000;
  const p = await open('#90/MA/1', atTime(when));
  const last = () => p.evaluate(() => fake.loads.at(-1).videoId);
  await ready(p); await p.click('#powerBig'); await playing(p);
  const played = [await last()];
  for (let n = 2; n <= 4; n++) {
    await p.evaluate(() => fake.player.set(0)); await p.waitForFunction(n => fake.loads.length === n, n); await p.waitForTimeout(700);
    played.push(await last());
  }
  if (new Set(played).size !== 4) return played;
  // adverts come round again, so they aren't remembered
  const watched = played.slice(0, 3).filter(id => !shelves['90-MA'].clips.find(v => v.id === id).cats.includes('ads'));
  if ((await p.evaluate(() => JSON.parse(localStorage['tvzaman:seen']).map(x => x[0]))).join() !== watched.join()) return 'not remembered';
  await p.keyboard.press('ArrowUp'); await playing(p); await p.keyboard.press('ArrowDown'); await playing(p);
  if (await last() !== played[0]) return 'flipping back changed the clip';
  await p.evaluate(() => { localStorage['tvzaman:seen'] = JSON.stringify(JSON.parse(localStorage['tvzaman:seen']).map(([id]) => [id, 0])); });
  await p.reload(); await ready(p); await p.click('#powerBig'); await playing(p);
  return !watched.includes(await last()) || 'an old clip came back';
});
await check('a series is joined partway at its hour, then the mix carries on', async () => {
  let when = Date.UTC(2027, 0, 5), k;
  while ((k = morocco90.findIndex(c => episodeOn(c, when)?.offset >= 600)) < 0) when += 600000;
  const found = { when, k, id: episodeOn(morocco90[k], when).videos[0].id };
  const tv = await open(`#90/MA/${found.k + 1}`, atTime(when));
  await ready(tv); await tv.click('#powerBig'); await playing(tv);
  const first = await tv.evaluate(() => fake.loads.at(-1));
  if (first.videoId !== found.id || first.startSeconds < 590) return { first, found };
  await tv.evaluate(() => fake.player.set(0)); await tv.waitForFunction(() => fake.loads.length > 1);
  return await tv.evaluate(() => fake.loads.at(-1).videoId) !== found.id;
});
await check('what is on follows the visitor\'s own clock', async () => {
  // the same moment on a Tuesday: five in the afternoon in Tunis, one at night in Tokyo
  const when = Date.UTC(2027, 0, 5, 16, 5), kinds = {};
  for (const zone of ['Africa/Tunis', 'Asia/Tokyo']) {
    const p = await open('#90/MA/1', atTime(when, zone)); await ready(p); await p.click('#powerBig');
    kinds[zone] = 0;
    for (let i = 0; i < 12; i++) { await playing(p); if ((await catsOf(p, 90, 'MA')).some(c => ['cartoons', 'kids'].includes(c))) kinds[zone]++; await p.keyboard.press('ArrowUp'); await p.waitForTimeout(400); }
  }
  return kinds['Africa/Tunis'] >= 7 && kinds['Asia/Tokyo'] <= 1 || kinds;
});
await check('when the hour of the cartoons is over, the next clip is of the next programme', async () => {
  const seven = Date.UTC(2027, 0, 5, 19);
  const k = morocco90.findIndex(c => !episodeOn(c, seven - 15000) && !episodeOn(c, seven + 60000));
  const p = await open(`#90/MA/${k + 1}`, { ...atTime(seven - 15000), init: () => { Math.random = () => 0; } });
  await ready(p); await p.click('#powerBig'); await playing(p);
  const ids = t => morocco90[k].programmeAt(t).videos.map(v => v.id);
  const before = await p.evaluate(() => [fake.loads.length, fake.loads.at(-1).videoId]);
  if (!ids(seven - 1).includes(before[1])) return 'not in the hour before';
  await p.waitForTimeout(19000);
  if (await loads(p) !== before[0]) return 'the clip was cut off';
  await p.evaluate(() => fake.player.set(0)); await p.waitForFunction(n => fake.loads.length > n, before[0]);
  const after = await p.evaluate(() => fake.loads.at(-1).videoId);
  return ids(seven).includes(after) || after;
});
await check('adverts come after a programme, a few at a time, also for somebody who has seen most programmes', async () => {
  const when = Date.UTC(2027, 0, 5, 12, 20);
  const known = shelves['90-MA'].clips.filter((v, i) => i % 3).map(v => [v.id, when]);
  const p = await open('#90/MA/1', { ...atTime(when), init: `localStorage['tvzaman:seen'] = '${JSON.stringify(known)}'` });
  await ready(p); await p.click('#powerBig'); await playing(p);
  let line = '', year = null;
  for (let n = 1; n <= 24; n++) {
    line += (await catsOf(p, 90, 'MA')).includes('ads') ? 'a' : '-';
    const id = await p.evaluate(() => fake.loads.at(-1).videoId), clip = shelves['90-MA'].clips.find(v => v.id === id), y = line.endsWith('-') ? programmeYear(clip, '90') : yearOf(clip);
    if (line.endsWith('-')) year = y ?? year;
    else if (!together(y, year)) return `an advert of ${y} after a programme of ${year}`;
    await p.evaluate(() => fake.player.set(0)); await p.waitForFunction(n => fake.loads.length > n, n); await playing(p);
  }
  return /-a+-/.test(line) && !/a{4}/.test(line) || line;
});
await check('flipping through the channels opens on programmes, not adverts, also for somebody who has seen most of them', async () => {
  const when = Date.UTC(2026, 11, 26, 16, 37);
  const known = shelves['90-MA'].clips.filter((v, i) => i % 10).map(v => [v.id, 0]);
  const p = await open('#90/MA/1', { ...atTime(when), init: `localStorage['tvzaman:seen'] = '${JSON.stringify(known)}'` });
  await ready(p); await p.click('#powerBig');
  for (let i = 1; i <= 12; i++) {
    await playing(p);
    if ((await catsOf(p, 90, 'MA')).includes('ads')) return `an advert on channel ${i}`;
    await p.keyboard.press('ArrowUp'); await p.waitForTimeout(400);
  }
  return true;
});
await check('back after hours away, the TV shows what is on now, not the clip from before; after a minute it carries on', async () => {
  const morning = Date.UTC(2026, 11, 26, 10, 30), HOUR = 3600000;
  const p = await open('#90/MA/1', atTime(morning)); await ready(p); await p.click('#powerBig'); await playing(p);
  const away = ms => p.evaluate(ms => {
    const turn = hidden => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
    turn(true);
    const now = Date.now; Date.now = () => now() + ms;
    turn(false);
  }, ms);
  const n = await loads(p);
  await away(60000); await p.waitForTimeout(700);
  if (await loads(p) !== n) return 'cut off after a minute';
  await p.context().setExtraHTTPHeaders({ 'x-shift': String(morning + 5 * HOUR - Date.now()) });
  await away(5 * HOUR);
  await p.waitForFunction(n => fake.loads.length > n, n); await playing(p);
  const id = await p.evaluate(() => fake.loads.at(-1).videoId);
  const now = morocco90[0], on = [...now.programmeAt(morning + 5 * HOUR).videos, ...now.episodesAt(morning + 5 * HOUR).episodes.flatMap(e => e.videos)];
  return on.some(v => v.id === id) || await catsOf(p, 90, 'MA');
});
await check('flipping back to a long film finds it where it would be by then, and not a clip from the start', async () => {
  let when = Date.UTC(2027, 0, 5);
  while (episodeOn(morocco90[0], when) || episodeOn(morocco90[0], when + 1800000)) when += 600000;
  const p = await open('#90/MA/1', atTime(when)); await ready(p); await p.click('#powerBig'); await playing(p);
  const film = await p.evaluate(() => { fake.length = 6000; fake.time = 2400; return fake.loads.at(-1).videoId; });
  await p.evaluate(() => { localStorage['tvzaman:seen'] = JSON.stringify([[fake.loads.at(-1).videoId, 0]]); });
  await p.keyboard.press('ArrowUp'); await playing(p);
  await p.keyboard.press('ArrowDown'); await playing(p);
  const back = await p.evaluate(() => fake.loads.at(-1));
  if (back.videoId !== film || back.startSeconds < 2400 || back.startSeconds > 2430) return { film, back };
  await p.evaluate(() => fake.player.set(0)); await p.waitForFunction(n => fake.loads.length > n, await loads(p));
  return await p.evaluate(() => fake.loads.at(-1).videoId) !== film;
});
await check('somebody who has watched all but one of a channel\'s clips is shown that one, and nothing is forgotten', async () => {
  let when = Date.UTC(2027, 0, 5), list;
  while (episodeOn(morocco90[0], when) || episodeOn(morocco90[0], when + 1800000)) when += 600000;
  list = morocco90[0].programmeAt(when).videos.filter(v => !v.cats.includes('ads')).map(v => v.id);
  const known = shelves['90-MA'].clips.map((v, i) => [v.id, i + 1]).filter(([id]) => id !== list[5]);
  const p = await open('#90/MA/1', { ...atTime(when), init: `localStorage['tvzaman:seen'] ||= '${JSON.stringify(known)}'` });
  await ready(p); await p.click('#powerBig'); await playing(p);
  if (await p.evaluate(() => fake.loads.at(-1).videoId) !== list[5]) return 'not the new one';
  await p.evaluate(() => fake.player.set(0)); await p.waitForFunction(() => fake.loads.length > 1); await playing(p);
  return await p.evaluate(() => JSON.parse(localStorage['tvzaman:seen']).length) === known.length + 1;
});
await check('a live channel the phone stopped for hours tunes in again; after a minute it only carries on', async () => {
  const p = await open('#live/MA/1', { init: () => {
    const real = window.fetch;
    window.fetch = (u, o) => (String(u).includes('channels.json') ? Promise.resolve(Response.json({ countries: [{ code: 'MA', ar: 'المغرب', channels: [{ id: 'x', name: 'x', streams: [{ type: 'youtube', videoId: 'aaaaaaaaaaa' }] }] }] })) : real(u, o));
  } }); await ready(p); await p.click('#powerBig'); await playing(p);
  const away = ms => p.evaluate(ms => {
    const turn = hidden => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
    turn(true); fake.player.set(2);
    const now = Date.now; Date.now = () => now() + ms;
    window.was = fake.player; turn(false);
  }, ms);
  await away(60000); await p.waitForTimeout(500);
  if (await p.evaluate(() => fake.player !== was)) return 'started again after a minute';
  await away(5 * 3600000); await p.waitForTimeout(500);
  if (await p.evaluate(() => fake.player === was)) return 'still the old one';
  await playing(p); return true;
});
await check('the picture, not the sound, fades out in a clip\'s last five seconds and the next one is at full strength; adverts don\'t fade', async () => {
  const p = await open('#90/MA/1', atTime(Date.UTC(2027, 0, 5, 12, 20))); await ready(p); await p.click('#powerBig'); await playing(p);
  const at = async t => { await p.evaluate(t => { fake.length = 600; fake.time = t; }, t); await p.waitForTimeout(700); return p.evaluate(() => [Number(getComputedStyle(document.getElementById('ytRetro')).opacity), fake.volume]); };
  const kinds = {};
  for (let n = 0; n < 12 && !(kinds.ads && kinds.other); n++) {
    await p.waitForSelector('#ytRetro:not([hidden])'); // the station's card is over
    const kind = (await catsOf(p, 90, 'MA')).includes('ads') ? 'ads' : 'other', before = await loads(p);
    const full = await at(594), half = await at(597.2);
    if (full[0] !== 1) return { kind, full };
    if (kind === 'other' && !(half[0] > 0.3 && half[0] < 0.7 && half[1] === full[1])) return { full, half };
    if (kind === 'ads' && (half[0] !== 1 || half[1] !== full[1])) return { kind, half };
    if (kind === 'other') await p.evaluate(() => { fake.time = 599.6; }); else await p.evaluate(() => fake.player.set(0));
    await p.waitForFunction(n => fake.loads.length > n, before);
    await p.evaluate(() => { fake.length = fake.time = 0; });
    kinds[kind] = true;
  }
  return !!(kinds.ads && kinds.other) || kinds;
}, true); // it measures time
await check('the page is given a few clips, not the list', async () => {
  const p = await open('#80/MA/1'); const answers = [];
  p.on('response', r => { if (/json/.test(r.headers()['content-type'] || '')) answers.push(r.text().catch(() => '').then(t => [r.url(), new Set(t.match(/"id":"[\w-]{11}"(?=,"title")/g)).size])); });
  await p.reload(); await ready(p); await p.click('#powerBig'); await playing(p);
  const got = (await Promise.all(answers)).filter(a => a[1]);
  return got.length === 1 && got[0][1] <= 30 || got; // eight clips, a dozen spare ones and the episodes
});
await check('clips keep coming after the first handful', async () => {
  const p = await open('#80/MA/1'); await ready(p); await tick(p, 'series').uncheck();
  await p.click('#powerBig'); await playing(p);
  const played = new Set();
  for (let n = 1; n <= 20; n++) {
    played.add(await p.evaluate(() => fake.loads.at(-1).videoId));
    await p.evaluate(() => fake.player.set(0)); await p.waitForFunction(n => fake.loads.length > n, n); await playing(p);
  }
  return played.size === 20 || played.size;
});
await check('when the site gives no clips: no signal, and it comes back by itself', async () => {
  const p = await open('#80/MA/1'); await ready(p);
  channelsFail = true;
  await p.click('#powerBig'); await p.waitForSelector('#nosignal:not([hidden])', { timeout: 12000 });
  channelsFail = false;
  await p.keyboard.press('ArrowUp'); await playing(p);
  return !await p.isVisible('#nosignal');
}, true);
await check('unticking what is on changes the clip; any other tick leaves it playing', async () => {
  const p = await open('#80/MA/2'); await ready(p);
  await p.click('#powerBig'); await playing(p);
  const now = (await catsOf(p, 80, 'MA')).map(c => (c === 'music' ? 'songs' : c));
  const other = ['ads', 'series', 'songs', 'news'].find(c => !now.includes(c));
  const n = await loads(p);
  await tick(p, other).uncheck(); await p.waitForTimeout(200);
  if (await loads(p) !== n) return 'interrupted';
  for (const c of now) await tick(p, c).uncheck();
  await playing(p);
  const after = await catsOf(p, 80, 'MA');
  return await loads(p) === n + 1 && !after.every(c => now.includes(c) || c === other) || [now, after];
});
await check('every country lists every category; those without clips are greyed out', async () => {
  const p = await open('#80/MA/1'); await ready(p);
  const names = () => p.locator('#setCategories label').allTextContents();
  const a = await names(), full = !await p.isVisible('#noClips');
  await p.selectOption('#countrySelect', { label: 'لبنان' });
  const b = await names(), off = await p.locator('#setCategories input:disabled').count();
  await p.click('#allCategories'); await p.click('#allCategories'); // clears and ticks only what can be ticked
  const ticked = await p.locator('#setCategories input:checked').count();
  return a.length >= 14 && a.join() === b.join() && full && off > 0 && ticked === b.length - off && await p.isVisible('#noClips') || [a, b, off, ticked];
});
await check('nothing ticked plays everything and says so', async () => {
  const p = await open('#80/MA/1'); await ready(p);
  await p.click('#allCategories'); await p.click('#powerBig'); await playing(p);
  const said = await p.evaluate(() => getComputedStyle(document.getElementById('setCategories'), '::after').content.length > 10);
  await p.click('#allCategories');
  return said && await p.locator('#setCategories input:not(:checked)').count() === 0;
});
await check('changing decade or country keeps the channel and the ticks', async () => {
  const p = await open('#70/MA/4'); await ready(p);
  await tick(p, 'songs').uncheck();
  await p.click('[data-era="80"]'); const a = await at(p);
  await p.selectOption('#countrySelect', '4'); const b = await at(p);
  return a === '#80/MA/4' && /^#80\/..\/4$/.test(b) && a !== b && !await tick(p, 'songs').isChecked() || [a, b];
});
const countryNow = p => p.evaluate(() => document.getElementById('countrySelect').selectedOptions[0].textContent);
await check('a first visit starts on the country that fits the time zone', async () => {
  const want = { 'Africa/Casablanca': 'المغرب', 'Africa/El_Aaiun': 'المغرب', 'Africa/Cairo': 'مصر', 'Asia/Kuwait': 'الكويت', 'Asia/Hebron': 'فلسطين',
    'Europe/Madrid': 'المغرب', 'Europe/Paris': 'الجزائر', 'Europe/Berlin': 'سوريا', 'America/Detroit': 'العراق',
    'Africa/Nouakchott': 'موريتانيا', 'Africa/Dakar': 'موريتانيا', 'Asia/Ulaanbaatar': 'المغرب', UTC: 'المغرب' }; // no figures, no place
  const got = {};
  for (const timezoneId of Object.keys(want)) { const p = await open('', { timezoneId }); await ready(p); got[timezoneId] = await countryNow(p); await p.context().close(); }
  return JSON.stringify(got) === JSON.stringify(want) || got;
});
await check('the country a visitor picks is kept; a link wins but is not a pick', async () => {
  const p = await open('', { timezoneId: 'Europe/Berlin' }); await ready(p);
  const visit = async where => { await p.goto('about:blank'); await p.goto(site + where); await ready(p); return countryNow(p); };
  await p.click('#powerBig'); await playing(p);
  const got = [await visit('#80/EG/2')];
  await p.click('#powerBig'); await playing(p);
  got.push(await visit(''));
  await p.selectOption('#countrySelect', { label: 'المغرب' });
  got.push(await visit(''), await visit('#80/EG/2'), await visit(''));
  return got.join() === 'مصر,سوريا,المغرب,مصر,المغرب' || got;
});
await check('a country chosen before picks were kept still counts', async () => {
  const was = country => open('', { timezoneId: 'Europe/Berlin', init: `localStorage['tvzaman:v1'] = '{"v":3,"country":"${country}"}'` });
  const a = await was('LB'), b = await was('MA'); await ready(a); await ready(b);
  return await countryNow(a) === 'لبنان' && await countryNow(b) === 'سوريا' || [await countryNow(a), await countryNow(b)];
});
await check('a new address moves the TV', async () => {
  const p = await open('#80/MA/songs'); await ready(p); // a link from before: the country still counts
  await p.click('#powerBig'); const a = await at(p);
  await p.evaluate(() => { location.hash = '#90/EG/5'; }); await p.waitForTimeout(300);
  const b = await at(p);
  return a === '#80/MA/1' && b === '#90/EG/5' && await p.evaluate(() => document.body.className === 'era-90') || [a, b];
});
await check('live: a list of stations in place of the ticks', async () => {
  const p = await open('#70/MA/1'); await ready(p);
  await p.click('[data-mode="live"]');
  const hidden = !await p.isVisible('#ticks') && !await p.isVisible('#flagBtn') && !await p.isVisible('.eras');
  await p.click('#stations li:nth-child(2) button');
  const live = await at(p) === '#live/MA/2' && await isOn(p);
  await p.click('[data-mode="retro"]');
  return hidden && live && await p.isVisible('.eras') && (await at(p)).startsWith('#70/MA/') || at(p);
});
await check('sound refused: plays muted, says so, and a tap turns it on', async () => {
  const p = await open('', { fake: { blockSound: true } }); await ready(p);
  await p.click('#powerBig'); await playing(p);
  await p.waitForSelector('#soundHint', { state: 'visible', timeout: 3000 });
  await p.evaluate(() => { fake.blockSound = false; });
  await p.click('#soundHint');
  return !await p.isVisible('#soundHint') && await p.evaluate(() => !fake.player.m);
});
await check('a slow connection is not muted', async () => {
  const p = await open('', { fake: { slow: 4000 } }); await ready(p);
  await p.click('#powerBig'); await playing(p);
  return p.evaluate(() => !fake.player.m);
});
await check('sound refused and the browser says so: a muted picture right away', async () => {
  const p = await open('', { fake: { blockSound: true, tellsBlock: true } }); await ready(p);
  const t = Date.now();
  await p.click('#powerBig'); await playing(p);
  return Date.now() - t < 3000 && await p.isVisible('#soundHint') || Date.now() - t;
});
await check('a clip that takes too long is skipped when the connection is fine', async () => {
  const p = await open('', { fake: { slowLoads: [1] } }); await ready(p);
  const t = Date.now();
  await p.click('#powerBig'); await playing(p);
  const [n, muted, bad] = await p.evaluate(() => [fake.loads.length, fake.player.m, JSON.parse(localStorage['tvzaman:v1']).badVideos.length]);
  return n === 2 && !muted && bad === 0 && Date.now() - t < 7000 || [n, muted, bad, Date.now() - t];
});
await check('with no connection to YouTube it waits for the same clip, and says why', async () => {
  const p = await open('', { offline: true, fake: { slowLoads: [1] } }); await ready(p);
  await p.click('#powerBig');
  await p.waitForSelector('#say', { state: 'visible', timeout: 8000 });
  await p.waitForTimeout(4500);
  return await p.evaluate(() => fake.loads.length) === 1;
});
const onlyCartoons = async p => { await p.click('#allCategories'); await tick(p, 'cartoons').click(); };
await check('cartoons: when every clip is slow to start, it settles on one instead of "no signal"', async () => {
  const p = await open('#90/MA/1', { fake: { slow: 12000 } }); await ready(p); await onlyCartoons(p);
  await p.click('#powerBig');
  await p.waitForFunction(() => !document.getElementById('nosignal').hidden || !document.getElementById('screen').classList.contains('tuning'), null, { timeout: 45000 });
  return !await p.isVisible('#nosignal') && await loads(p) === 3 || await loads(p);
});
await check('cartoons: a channel whose own clips are all dead borrows from the others', async () => {
  const p = await open('#90/MA/1'); await ready(p); await onlyCartoons(p);
  await p.evaluate(() => { const first = new Set(); fake.dead = id => first.size < 12 && !!first.add(id); });
  await p.click('#powerBig'); await playing(p);
  return !await p.isVisible('#nosignal') && await loads(p) === 13 || await loads(p);
});
await check('cartoons: a dead clip among watched ones: a watched one airs again', async () => {
  const p = await open('#90/MA/1'); await ready(p); await onlyCartoons(p);
  await p.click('#powerBig'); await playing(p);
  const id = await p.evaluate(() => fake.loads.at(-1).videoId);
  // everything was watched but that clip, and now it doesn't play any more
  await p.evaluate(ids => { localStorage['tvzaman:seen'] = JSON.stringify(ids.map((x, k) => [x, k + 1])); }, filed.decades[90].flatMap(c => c.channels.flatMap(ch => ch.videos.map(v => v.id))).filter(x => x !== id));
  await p.addInitScript(x => { fake.dead = y => y === x; }, id);
  await p.reload(); await ready(p); await p.click('#powerBig'); await playing(p);
  return !await p.isVisible('#nosignal') && await p.evaluate(() => fake.loads.length) <= 2;
});
await check('no signal tries again by itself', async () => {
  const p = await open('#90/MA/1', { fake: { error: 150 } }); await p.clock.install(); await ready(p);
  await p.click('#powerBig'); await p.clock.runFor(20000); await p.waitForSelector('#nosignal:not([hidden])');
  await p.evaluate(() => { fake.error = 0; }); await p.clock.runFor(35000); await playing(p);
  return !await p.isVisible('#nosignal');
});
await check('the snow is short when the clip starts quickly', async () => {
  const p = await open(); await ready(p);
  await p.click('#powerBig'); await playing(p);
  const t = Date.now(); await p.keyboard.press('ArrowUp');
  await p.waitForFunction(() => document.getElementById('screen').classList.contains('tuning')).catch(() => {});
  await playing(p);
  return Date.now() - t < 1000 || Date.now() - t;
}, true); // it measures time, so nothing else may run
await check('a visit never starts silent', async () => {
  const p = await open('#90/MA/1', { init: () => { localStorage['tvzaman:v1'] = JSON.stringify({ v: 2, volume: 0 }); } }); await ready(p);
  await p.click('#powerBig'); await playing(p);
  return await p.getAttribute('#muteBtn', 'aria-pressed') === 'false' && await p.evaluate(() => !fake.player.m);
});
await check('a paused picture carries on by itself', async () => {
  const p = await open(); await ready(p);
  await p.click('#powerBig'); await playing(p);
  await p.evaluate(() => fake.player.set(2)); await p.waitForTimeout(900);
  return p.evaluate(() => fake.player.st === 1);
});
await check('clips are not given up on for good when YouTube refuses everything', async () => {
  const p = await open('#90/MA/3', { fake: { error: 150 } }); await ready(p);
  await p.click('#powerBig'); await p.waitForSelector('#nosignal:not([hidden])');
  await p.evaluate(() => { fake.error = 0; }); await p.click('#chUp'); await playing(p); await p.click('#chDown'); await playing(p);
  return await at(p) === '#90/MA/3' && await p.evaluate(() => JSON.parse(localStorage['tvzaman:v1']).badVideos.length === 0);
});
await check('keys: Arabic layout works, Ctrl+P and Ctrl+F are the browser\'s', async () => {
  const p = await open(); await ready(p);
  await p.click('#powerBig');
  const key = o => p.evaluate(o => { const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }); document.body.dispatchEvent(e); return e.defaultPrevented; }, o);
  if (await key({ key: 'p', code: 'KeyP', ctrlKey: true }) || !await isOn(p)) return 'Ctrl+P taken';
  await key({ key: 'ح', code: 'KeyP' });
  return p.evaluate(() => document.getElementById('screen').classList.contains('turning-off'));
});
await check('iPhone: full screen works without the browser\'s own, and closes', async () => {
  const p = await open('', { ...phone, init: () => { delete Element.prototype.requestFullscreen; } }); await ready(p);
  await p.click('#powerBig'); await playing(p); await p.click('#fsBtn');
  const box = await p.locator('#screen').boundingBox();
  await p.click('.full-close');
  return box.width === 390 && box.height === 844 && !await p.evaluate(() => document.getElementById('screen').classList.contains('fill')) || box;
});
await check('YouTube\'s logo falls outside the screen, on every device and in full screen', async () => {
  for (const [width, height, full] of [[320, 568], [390, 844], [768, 1024], [1440, 900], [390, 844, 1], [844, 390, 1], [667, 375, 1], [1180, 820, 1], [1920, 1080, 1]]) {
    const p = await open('#70/MA/1', { viewport: { width, height } }); await ready(p);
    const seen = await p.evaluate(full => {
      const screen = document.getElementById('screen'), s = () => screen.getBoundingClientRect();
      if (full) screen.classList.add('fill');
      return ['yt', 'ytRetro'].map(id => {
        const host = document.getElementById(id), f = document.createElement('iframe');
        host.hidden = false; host.append(f);
        const r = f.getBoundingClientRect(), out = { below: r.bottom - s().bottom, right: r.right - s().right, gap: r.left > s().left || r.top > s().top };
        f.remove(); return out;
      });
    }, full);
    if (!seen.every(o => (o.below > 96 || o.right > 126) && !o.gap)) return [width, height, full, seen]; // where YouTube's own stylesheet puts it
    await p.close();
  }
  return true;
});
await check('the message on the screen is the channel number and a short title, nothing else', async () => {
  const p = await open('#80/MA/3'); await ready(p);
  await p.click('#powerBig'); await playing(p);
  const text = (await p.locator('#osd').innerText()).split('\n').filter(Boolean);
  return text.length === 2 && text[0] === '03' && text[1].length <= 60 || text;
});
await check('titles are cut down to what the clip is', async () => {
  const wrong = Object.entries({
    'مسلسل إخوة التراب ـ الموسم الأول ـ الحلقة 7 السابعة كاملة ـ Ikhowat Al Torab': 'إخوة التراب · الحلقة 7',
    'مسلسل أرابيسك | الحلقة الثانية والعشرون | Arabesque Series': 'أرابيسك · الحلقة 22',
    'ليالي الحلمية جـ3׃ الحلقة 24 من 30': 'ليالي الحلمية · الحلقة 24',
    'ذكريات نشرة الأخبار للقناة الثانية 2M سنة 1995 مع الاعلامية فتيحة أحباباز': 'نشرة الأخبار للقناة الثانية 2M',
    'إشهار نادر جدا لقهوة "Capriccio"  سنة 1999': 'إشهار لقهوة "Capriccio"',
    'Abdelaziz Stati - El ghaba / عبد العزيز الستاتي': 'Abdelaziz Stati - El ghaba',
    'Marimar 🌊 Episode 72 – Version Française': 'Marimar · Épisode 72',
    'توم سوير 19': 'توم سوير 19',
  }).filter(([long, short]) => shortTitle(long) !== short).map(([long]) => shortTitle(long));
  // whatever the title, something is left of it, and it fits
  const all = Object.values(filed.decades).flat().flatMap(c => c.channels.flatMap(ch => ch.videos.map(v => v.title)));
  const bad = all.filter(t => { const s = shortTitle(t); return s.length < 2 || s.length > 60; });
  return !wrong.length && !bad.length || [wrong, bad.slice(0, 3)];
});

// ---------- the sets' own controls ----------
const osd = p => p.textContent('#osdCh');
const mark = (p, dial, text) => p.locator(`#${dial} .mark`, { hasText: new RegExp(`^${text}$`) });
await check('70s dials: press a number, press the knob, turn it', async () => {
  const p = await open('#70/MA/3'); await ready(p);
  await p.click('#power'); await playing(p);
  await mark(p, 'channelDial', 9).click(); const a = await osd(p);
  await p.click('#channelKnob'); const b = await osd(p);
  const r = await p.locator('#channelDial').boundingBox();
  const to = deg => p.mouse.move(r.x + r.width / 2 + r.width * .3 * Math.sin(deg * Math.PI / 180), r.y + r.height / 2 - r.width * .3 * Math.cos(deg * Math.PI / 180));
  const n = await p.evaluate(() => fake.loads.length);
  await to(0); await p.mouse.down(); for (let d = 0; d <= 60; d += 4) await to(d);
  const during = await osd(p); await p.mouse.up(); const c = await osd(p);
  const once = await p.evaluate(() => fake.loads.length) === n + 1; // it tunes when let go, not at every click
  return a === '09' && b === '10' && during === b && c === '12' && once || [a, b, during, c, once];
});
await check('80s: a button for every channel, and it wakes the set', async () => {
  const p = await open('#80/MA/3'); await ready(p);
  await p.locator('#presets button').nth(5).click();
  return await osd(p) === '06' && await p.locator('#presets button').count() === 12 && !await p.isVisible('#chUp') || osd(p);
});
await check('70s volume dial: silent at 0, and the sound comes back', async () => {
  const p = await open('#70/MA/3'); await ready(p);
  await p.click('#power'); await playing(p);
  await mark(p, 'volumeDial', 0).click(); const a = await p.evaluate(() => fake.player.m);
  await mark(p, 'volumeDial', 6).click(); const b = await p.evaluate(() => fake.player.m);
  return a && !b && await p.evaluate(() => JSON.parse(localStorage['tvzaman:v1']).volume) === 0.6;
});
await check('90s mute button, and moving the volume brings the sound back', async () => {
  const p = await open('#90/MA/3'); await ready(p);
  await p.click('#power'); await playing(p);
  await p.click('#muteBtn'); const a = await p.evaluate(() => fake.player.m);
  await p.click('#volDown'); const b = await p.evaluate(() => fake.player.m);
  return a && !b && await p.getAttribute('#muteBtn', 'aria-pressed') === 'false' && await p.isVisible('#volbar.show');
});
await check('phone: the small controls answer a finger that lands just beside them, in every decade', async () => {
  const p = await open('#70/MA/3', phone); await ready(p);
  const near = async (sel, dx, dy) => { const r = await p.locator(sel).boundingBox(); await p.touchscreen.tap(r.x + r.width * dx, r.y + r.height * dy); };
  const volume = () => p.evaluate(() => JSON.parse(localStorage['tvzaman:v1']).volume);
  await near('#power', .5, -.25); await playing(p);
  await near('#channelKnob', .5, .5); const a = await osd(p);
  const v = await volume(); await near('#volumeKnob', .5, .5); const louder = await volume() > v || [v, await volume()];
  await p.click('[data-era="80"]'); await playing(p);
  await near('#presets button:nth-child(7)', .5, -.08); const b = await osd(p);
  await p.click('[data-era="90"]'); await playing(p);
  const c = await osd(p); await near('#chUp', .5, 1.4); const d = await osd(p);
  await near('#muteBtn', .5, -.4); const muted = await p.getAttribute('#muteBtn', 'aria-pressed');
  await near('#power', .5, 1.2);
  await p.waitForFunction(() => !document.getElementById('screen').classList.contains('on'), null, { timeout: 3000 }); // it takes a moment to go dark
  await p.click('[data-era="00"]'); await near('#power', .5, -.2); await playing(p);
  const e = await osd(p); await near('#chUp', .5, 1.3); const f = await osd(p);
  return a === '04' && louder === true && b === '07' && +d === +c % 12 + 1 && muted === 'true' && +f === +e % 12 + 1 || [a, louder, b, c, d, muted, e, f];
});
await check('phone: the four decades and the moon fit on one line, down to the smallest phones', async () => {
  for (const width of [320, 360, 390, 430]) {
    const p = await open('#00/MA/3', { ...phone, viewport: { width, height: 700 } }); await ready(p);
    const r = await p.locator('.eras button, .dark-btn').evaluateAll(l => l.map(b => b.getBoundingClientRect()).map(b => [b.left, b.right, b.top]));
    if (r.length !== 5 || r.some(([l, right, top]) => l < 4 || right > width || Math.abs(top - r[0][2]) > 4)) return [width, r];
    if (await p.evaluate(() => document.documentElement.scrollWidth) > width) return [width, 'the page is wider than the phone'];
    await p.context().close();
  }
  return true;
});
await check('the set carries only power, channel and volume', async () => {
  const p = await open('#70/MA/3'); await ready(p);
  const ids = await p.locator('#panel :is(button, input, select)').evaluateAll(l => [...new Set(l.map(b => b.id || b.parentElement.id))]);
  const real = ['channelKnob', 'channelDial', 'presets', 'chDown', 'chUp', 'volumeKnob', 'volumeDial', 'volume', 'volDown', 'volUp', 'muteBtn', 'power'];
  return ids.every(id => real.includes(id)) || ids;
});
await check('sound refused: the mute button shows it and turns the sound on', async () => {
  const p = await open('#90/MA/1', { fake: { blockSound: true } }); await ready(p);
  await p.click('#powerBig'); await playing(p);
  await p.waitForSelector('#soundHint', { state: 'visible', timeout: 3000 });
  const a = await p.getAttribute('#muteBtn', 'aria-pressed');
  await p.evaluate(() => { fake.blockSound = false; }); await p.click('#muteBtn');
  return a === 'true' && await p.evaluate(() => !fake.player.m) && await p.getAttribute('#muteBtn', 'aria-pressed') === 'false';
});
// ---------- the room, the light and the moods of the set ----------
await check('the room fills the page behind the set, which stands on its floor, in every decade and size', async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 2560, height: 1300 }, { width: 800, height: 1100 }, { width: 390, height: 844 }]) {
    const p = await open('#70/MA/1', { viewport }); await ready(p);
    for (const era of [70, 80, 90, '00']) {
      await p.click(`[data-era="${era}"]`); await p.waitForFunction(() => !document.getElementById('tv').getAnimations().length);
      const r = await p.evaluate(() => {
        const s = document.getElementById('scene').getBoundingClientRect(), t = document.getElementById('tv').getBoundingClientRect(), d = document.documentElement, feet = Number(getComputedStyle(document.getElementById('scene')).getPropertyValue('--feet'));
        return { sides: s.left <= 0 && s.right >= d.clientWidth, feet: Math.abs(s.top + s.height * feet - t.bottom) < 2, noScroll: d.scrollWidth <= d.clientWidth };
      });
      if (!r.sides || !r.feet || !r.noScroll) return [viewport, era, r];
    }
    await p.close();
  }
  return true;
}, true); // alone: it is heavy to draw, or goes by the clock
await check('each region gets its own rooms, and the set stands on its spot in every one', async () => {
  for (const options of [{ viewport: { width: 1920, height: 1080 } }, { viewport: { width: 1366, height: 768 } }, { viewport: { width: 2560, height: 1080 } }, phone]) {
    const p = await open('#80/KW/1', options); await ready(p);
    for (const [era, country, picture] of [['KW', 'gulf'], ['YE', 'gulf'], ['EG', 'egypt'], ['IQ', 'levant'], ['MA', 'maghreb'], ['MR', 'maghreb']].flatMap(([country, region]) => ['70', '80', '90', '00'].map(era => [era, country, `room-${region}-${era}`]))) {
      await p.evaluate(h => { location.hash = h; }, `${era}/${country}/1`);
      await p.waitForTimeout(100);
      await p.evaluate(() => Promise.all(document.getElementById('tv').getAnimations().map(a => a.finished))); // the set slides in
      const r = await p.evaluate(() => {
        const scene = document.getElementById('scene'), css = getComputedStyle(scene), v = k => Number(css.getPropertyValue(`--${k}`));
        const a = scene.getBoundingClientRect(), tv = document.getElementById('tv').getBoundingClientRect();
        return { image: css.backgroundImage, x: a.left + a.width * v('mid') - tv.left - tv.width / 2, y: a.top + a.height * v('feet') - tv.bottom, bare: a.left > 1 || a.right < document.documentElement.clientWidth - 1 };
      });
      if (!r.image.includes(`/${picture}-`) || Math.abs(r.x) > 2 || Math.abs(r.y) > 2 || r.bare) return [era, country, options.viewport.width, r];
    }
  }
  return true;
});
await check('the set has the shape its picture was made for, in every decade and size', async () => {
  for (const options of [{ viewport: { width: 1920, height: 1080 } }, { viewport: { width: 1100, height: 700 } }, phone, { ...phone, viewport: { width: 600, height: 900 } }]) {
    const p = await open('#70/MA/1', options); await ready(p);
    for (const era of ['70', '80', '90', '00']) {
      await p.evaluate(h => { location.hash = h; }, `${era}/MA/1`);
      await p.waitForTimeout(100);
      const [is, made] = await p.evaluate(() => { const tv = document.getElementById('tv'); return [tv.offsetHeight / tv.offsetWidth * 100, Number(getComputedStyle(tv).getPropertyValue('--tall'))]; });
      if (Math.abs(is - made) > .35) return [era, options.viewport.width, is, made];
    }
  }
  return true;
});
await check('the card folds by itself after three seconds, unless it is in use, and moves nothing else', async () => {
  for (const options of [{ viewport: { width: 1366, height: 650 } }]) {
    const p = await open('#90/MA/1', options);
    await p.waitForFunction(() => !document.documentElement.classList.contains('loading'));
    const look = () => p.evaluate(() => { const c = document.getElementById('program'), t = document.getElementById('tv').getBoundingClientRect(); return { folded: c.classList.contains('folded'), height: c.offsetHeight, ticks: document.getElementById('countrySelect').checkVisibility({ visibilityProperty: true }), tv: [t.x, t.y].join() }; });
    const start = await look();
    await p.waitForTimeout(2000); const soon = await look();
    await p.waitForTimeout(2200); const later = await look();
    await p.click('#foldBtn'); await p.waitForTimeout(3700); const again = await look();
    await p.click('#foldBtn'); await p.waitForTimeout(600); const shut = await look();
    if (start.folded || soon.folded || !soon.ticks || !later.folded || later.ticks || later.height > 90 || again.folded || !again.ticks || !shut.folded || new Set([start, later, again].map(x => x.tv)).size > 1) return [start, soon, later, again, shut];
    const q = await open('#90/MA/1', options); await ready(q); await q.waitForTimeout(4500);
    if (await q.evaluate(() => document.getElementById('program').classList.contains('folded'))) return 'folded while in use';
  }
  return true;
}, true); // alone: it goes by the clock
await check('phone: the card is folded from the first moment, and opens and folds at a press', async () => {
  const watch = () => { window.seen = new Set(); const look = () => { requestAnimationFrame(look); const c = document.getElementById('program'); if (c && document.querySelector('.curtain') && !document.documentElement.classList.contains('loading')) seen.add(c.offsetHeight); }; look(); };
  for (const viewport of [{ width: 390, height: 664 }, { width: 844, height: 390 }]) {
    const p = await open('#90/MA/1', { ...phone, viewport, init: watch });
    await p.waitForFunction(() => window.seen.size); await p.waitForTimeout(3800);
    const heights = await p.evaluate(() => [...seen]);
    const ticks = () => p.evaluate(() => document.getElementById('countrySelect').checkVisibility({ visibilityProperty: true }));
    await p.tap('#foldBtn'); await p.waitForTimeout(4200); const opened = await ticks();
    await p.tap('#foldBtn'); await p.waitForTimeout(600); const shut = await ticks();
    if (heights.length !== 1 || heights[0] > 90 || !opened || shut) return [viewport.width, heights, opened, shut];
  }
  return true;
}, true);
await check('phone: the bar of the folded card is in sight without scrolling, under a set as wide as the page', async () => {
  for (const era of [70, 80, 90, '00']) {
    const p = await open(`#${era}/MA/1`, { ...phone, viewport: { width: 390, height: 664 } }); // what the browser's own bars leave of an iPhone's screen
    await p.waitForFunction(() => document.getElementById('program').classList.contains('folded')); await p.waitForTimeout(600);
    const [bar, feet, wide] = await p.evaluate(() => { const c = document.getElementById('program').getBoundingClientRect(), t = document.getElementById('tv').getBoundingClientRect(); return [c.bottom, c.top - t.bottom, t.width]; });
    if (bar > 664 || feet < 0 || wide < 370) return [era, bar, feet, wide];
  }
  return true;
});
await check('the whole page shows at once, however slowly its pieces come, also in another room', async () => {
  // as the page is drawn, frame by frame: is it showing, and what is still missing?
  const watch = () => {
    window.early = []; window.dark = 0;
    const look = () => {
      requestAnimationFrame(look);
      const curtain = document.querySelector('.curtain');
      if (!curtain) return;
      if (getComputedStyle(curtain).opacity === '1') { window.dark++; return; }
      const css = (s, k) => getComputedStyle(document.querySelector(s)).getPropertyValue(k);
      const here = new Set(performance.getEntriesByType('resource').filter(r => r.responseEnd).map(r => r.name));
      for (const v of [css('.scene', 'background-image'), css('.tv', '--set'), css('.program', 'background-image'), css('.program', 'border-image-source')])
        for (const [, u] of v.matchAll(/url\("?([^")]+)"?\)/g)) if (!here.has(new URL(u, document.baseURI).href)) early.push(u);
      if (!document.querySelector('#setCategories input')) early.push('ticks');
    };
    look();
  };
  for (const options of [{ viewport: { width: 1400, height: 800 } }, phone]) {
    const p = await open('#70/MA/1', { ...options, init: watch, slow: { 'room-': 700, 'set-': 1100, 'guide.json': 500, walnut: 300 } });
    const shows = () => p.waitForFunction(() => !document.documentElement.classList.contains('loading') && getComputedStyle(document.querySelector('.curtain')).visibility === 'hidden');
    await shows();
    if (!await p.evaluate(() => dark)) return 'it did not wait';
    await p.evaluate(() => { location.hash = '#90/KW/1'; }); await p.waitForTimeout(50); await shows(); // nothing of it was fetched ahead
    await p.click('[data-era="80"]'); await p.click('[data-era="70"]'); await shows(); // changed one's mind
    const early = await p.evaluate(() => early);
    if (early.length) return [options.viewport.width, ...new Set(early)];
  }
  return true;
});
await check('a picture that never comes does not keep the page dark', async () => {
  const p = await open('#70/MA/1', { slow: { 'room-maghreb-70': 11000 }, init: () => { const look = () => (document.querySelector('.curtain') && !document.documentElement.classList.contains('loading') ? window.shown = performance.now() : requestAnimationFrame(look)); look(); } });
  const shown = await (await p.waitForFunction(() => window.shown)).jsonValue();
  return shown < 10800 || shown;
}, true); // it measures time, so nothing else may run
await check('the lamp is lit at night only', async () => {
  const light = async h => { const p = await open('', { init: `Date.prototype.getHours = () => ${h}` }); return p.evaluate(() => document.documentElement.dataset.light); };
  return await light(22) === 'night' && await light(6) === 'night' && await light(15) === 'day';
});
await check('the night button dims everything but the picture, by day too, and is remembered', async () => {
  const p = await open('#70/MA/1', { init: 'Date.prototype.getHours = () => 15' }); await ready(p);
  const look = () => p.evaluate(() => {
    const dim = s => getComputedStyle(document.querySelector(s)).filter !== 'none';
    const above = []; // a filter on anything around the screen would break full screen on an iPhone
    for (let e = document.getElementById('screen'); e; e = e.parentElement) if (getComputedStyle(e).filter !== 'none') above.push(e.className);
    return [document.documentElement.dataset.light, document.getElementById('darkBtn').getAttribute('aria-pressed'), getComputedStyle(document.querySelector('.program')).color, dim('.panel'), above.length].join();
  });
  const off = 'day,false,rgb(34, 26, 18),false,0', on = 'night,true,rgb(201, 189, 166),true,0', seen = [await look()];
  await p.click('#darkBtn'); seen.push(await look());
  await p.reload(); await ready(p); seen.push(await look());
  await p.keyboard.press('n'); seen.push(await look());
  return seen.join('|') === [off, on, on, off].join('|') || seen;
});
await check('the screen lights its frame and the room while it is on, in the colours of the clip', async () => {
  const p = await open(); await ready(p);
  const beam = () => p.evaluate(() => ['spill', 'glow'].map(id => Number(document.getElementById(id).style.getPropertyValue('--beam') || 0)));
  const before = await beam();
  await p.click('#powerBig'); await playing(p);
  const on = await beam();
  const id = await p.evaluate(() => fake.loads.at(-1).videoId);
  await p.keyboard.press('p'); const off = await beam();
  return before.every(b => !b) && on.every(b => b > 0.4) && off.every(b => !b) && !!id || [before, on, off];
});
await check('switching off: silent at once, a white dot, then dark', async () => {
  const p = await open('#70/MA/1'); await ready(p);
  await p.click('#power'); await playing(p);
  await p.evaluate(() => addEventListener('animationstart', e => { if (e.animationName === 'dot') window.dotShown = true; }));
  await p.click('#power');
  const quiet = await p.evaluate(() => fake.player.m);
  const dot = await p.waitForFunction(() => window.dotShown, null, { timeout: 5000 }).then(() => true, () => false);
  await p.waitForFunction(() => !document.getElementById('screen').classList.contains('on'));
  return quiet && dot || [quiet, dot];
}, true); // alone: it is heavy to draw, or goes by the clock
await check('between programmes the station card shows, and the next clip starts by itself', async () => {
  const p = await open('#80/MA/1'); await ready(p);
  await tick(p, 'ads').uncheck();
  await p.click('#powerBig'); await playing(p);
  const n = await loads(p);
  await p.evaluate(() => fake.player.set(0));
  const card = await p.isVisible('#between');
  await playing(p);
  return card && !await p.isVisible('#between') && await loads(p) === n + 1;
});
await check('adverts follow one another without the card', async () => {
  const p = await open('#80/MA/1'); await ready(p);
  await p.click('#allCategories'); await tick(p, 'ads').check();
  await p.click('#powerBig'); await playing(p);
  await p.evaluate(() => fake.player.set(0));
  return !await p.isVisible('#between');
});
await check('bad reception comes rarely, and a slap on the set fixes it without touching the clip', async () => {
  const p = await open('#70/MA/1'); await p.clock.install(); await ready(p);
  await p.click('#powerBig'); await playing(p);
  const rolling = () => p.evaluate(() => document.getElementById('screen').classList.contains('trouble'));
  const n = await loads(p);
  await p.clock.fastForward('17:00'); const early = await rolling();
  await p.clock.fastForward('18:30'); const late = await rolling();
  await p.locator('#screen').click(); const fixed = !await rolling();
  return !early && late && fixed && await isOn(p) && await loads(p) === n || [early, late, fixed];
});
await check('bad reception passes by itself', async () => {
  const p = await open('#70/MA/1'); await p.clock.install(); await ready(p);
  await p.click('#powerBig'); await playing(p);
  const rolling = () => p.evaluate(() => document.getElementById('screen').classList.contains('trouble'));
  await p.clock.fastForward('35:30'); const a = await rolling();
  await p.clock.fastForward('00:08');
  return a && !await rolling();
});
// ---------- the report form, sent to the real worker with a pretend database ----------
const { default: worker } = await import('../worker/report.js');
const reporting = { init: () => { window.REPORT_URL = 'https://report.test/'; } };
function database(broken) {
  const rows = [];
  const db = { prepare: () => ({ bind: (...v) => ({ run: async () => { if (broken) throw new Error('down'); rows.push(v); } }) }) };
  return { rows, env: { DB: db } };
}
async function mailbox(p, broken) {
  const { rows, env } = database(broken);
  await p.route('https://report.test/', async route => {
    const q = route.request();
    const a = await worker.fetch(new Request(q.url(), { method: q.method(), headers: { ...q.headers(), origin: 'https://zamantv.com' }, body: q.postData() ?? undefined }), env);
    await route.fulfill({ status: a.status, headers: { ...Object.fromEntries(a.headers), 'access-control-allow-origin': '*' }, body: await a.text() });
  });
  return rows;
}
await check('report: a visitor fills in the form and the report is saved in the database', async () => {
  const p = await open('#80/MA/1', { ...reporting, ...phone }); const rows = await mailbox(p); await ready(p);
  await p.click('#powerBig'); await playing(p);
  const id = await p.evaluate(() => fake.loads.at(-1).videoId);
  await p.click('#flagBtn'); await p.click('.report [value="wrong"]');
  await p.fill('.report textarea', 'this is not from Morocco, pmf'); await p.fill('.report [type=email]', 'viewer@example.com');
  await p.click('.report .send'); await p.waitForSelector('#say', { state: 'visible' });
  const r = rows[0];
  return rows.length === 1 && r[1] === id && r[2] === 'Wrong country, decade or category' && r[6] === 'this is not from Morocco, pmf' && r[7] === 'viewer@example.com' &&
    await isOn(p) && !await p.isVisible('.report') && await p.evaluate(() => opened.length === 0) || rows;
});
await check('report: when it cannot be sent it says so and keeps what was written', async () => {
  const p = await open('#80/MA/1', reporting); await mailbox(p, true); await ready(p);
  await p.click('#powerBig'); await playing(p);
  await p.click('#flagBtn'); await p.click('.report [value="other"]'); await p.fill('.report textarea', 'hello');
  await p.click('.report .send'); await p.waitForSelector('.report .problem', { state: 'visible' });
  return await p.inputValue('.report textarea') === 'hello';
});
await check('report: without an address for reports there is no button', async () => {
  const p = await open(); await ready(p); return !await p.isVisible('#flagBtn') || await p.evaluate(() => import('./report.js').then(m => !!m.REPORT_URL));
});
await check('report worker: refuses other sites, robots, floods and nonsense', async () => {
  const { rows, env } = database(false);
  const good = { clip: 'abcdefghijk', reason: 'broken', title: 'x\r\nBcc: a@b.c' };
  const post = (body, origin = 'https://zamantv.com', e = env) => worker.fetch(new Request('https://w/', { method: 'POST', headers: { origin }, body: typeof body === 'string' ? body : JSON.stringify(body) }), e).then(r => r.status);
  const got = [await post(good, 'https://evil.example'), await post({ ...good, website: 'spam' }), await post({ ...good, clip: 'nope' }), await post({ ...good, reason: 'toString' }), await post('{'), await post('null'), await post('x'.repeat(6000)),
    await post(good, undefined, { ...env, LIMIT: { limit: async () => ({ success: false }) } })];
  const before = rows.length;
  const ok = await post(good);
  return got.join() === '403,200,400,400,400,400,413,429' && before === 0 && ok === 200 && rows.length === 1 && !/[\r\n]/.test(rows[0][4]) || [got, before, ok];
});
await check('flagging with nothing on says why', async () => {
  const p = await open('', reporting); await ready(p);
  await p.click('#flagBtn'); return p.isVisible('#say');
});

await check('the public page says nothing about sources or running the site, not even in its code', async () => {
  const p = await open('', { init: () => { localStorage['tvzaman:review:v1'] = '{}'; } }); await ready(p);
  const text = await p.evaluate(() => document.body.innerText);
  const html = await p.content();
  return !/youtube|iptv|github|آخر تحديث/i.test(text) && !/admin|الإدارة|iptv/i.test(html) || text;
});

// ---------- admin panel ----------
const panel = async o => { const p = await open('admin/', o); await p.waitForFunction(() => /to review/.test(document.getElementById('stats').textContent));
  await p.selectOption('#fAi', 'any'); // the default list is empty once every sure clip is reviewed
  return p; };
const store = p => p.evaluate(() => JSON.parse(localStorage['tvzaman:review:v1']));
await check('panel: the Kept tab lists the kept clips', async () => {
  const p = await panel(); await p.click('[data-tab=kept]');
  return await p.locator('.strip .item').count() > 0 && await p.isVisible('#card');
});
await check('panel: with nothing to show, no old clip stays on the card', async () => {
  const p = await panel(); await p.fill('#fText', 'zzzzqqq');
  return await p.isVisible('#empty') && !await p.isVisible('#card');
});
await check('panel: changing a kept clip does not count it twice', async () => {
  const p = await panel(); await p.click('[data-tab=kept]');
  const n = () => p.evaluate(() => document.getElementById('stats').textContent.match(/(\d+) kept/)[1]);
  const a = await n(); await p.click('#decades [data-d]:not(.on)'); await p.click('#keep'); const b = await n();
  return a === b || [a, b];
});
await check('panel: ticked clips that a filter hides are let go', async () => {
  const p = await panel(); await p.click('#selectAll'); await p.fill('#fText', 'zzzzqqq');
  return !await p.isVisible('#bulk');
});
await check('panel: undo takes back an uploader intro too', async () => {
  const p = await panel(); await p.fill('#start', '7'); await p.check('#startAll'); await p.click('#keep');
  const had = Object.keys((await store(p)).intros).length; await p.click('#undo');
  return had === 1 && Object.keys((await store(p)).intros).length === 0;
});
await check('panel: an intro is remembered until the site has it', async () => {
  const p = await panel(); await p.fill('#start', '7'); await p.check('#startAll'); await p.click('#keep'); await p.click('#save');
  if (!(await p.evaluate(() => decodeURIComponent(opened[0]))).includes('intro+7:')) return 'not in the issue';
  // the site was rebuilt since, without it
  await p.evaluate(() => { const s = JSON.parse(localStorage['tvzaman:review:v1']); s.sentMeta.at = 1; localStorage['tvzaman:review:v1'] = JSON.stringify(s); });
  await p.reload(); await p.waitForFunction(() => /to review/.test(document.getElementById('stats').textContent));
  return Object.values((await store(p)).intros)[0] === 7;
});
await check('panel: Copy holds every decision', async () => {
  const p = await panel({ permissions: ['clipboard-read', 'clipboard-write'] });
  await p.click('#selectAll'); await p.click('#bulkSkip');
  const n = Object.keys((await store(p)).pending).length;
  await p.click('#copy');
  const text = await p.evaluate(() => navigator.clipboard.readText());
  return n > 50 && text.split('skip: ')[1].split(' ').length === n;
});
await check('panel: Later goes round at the end, ← goes back', async () => {
  const p = await panel(); const t = () => p.textContent('#title');
  const a = await t(); await p.keyboard.press('ArrowRight'); const b = await t(); await p.keyboard.press('ArrowLeft');
  return a !== b && a === await t();
});
await check('the site\'s emblem is drawn at every width, clear of the set, the decades and the card', async () => {
  const p = await open('#70/MA/1');
  for (const [width, height] of [[320, 568], [390, 664], [768, 1024], [1024, 768], [1200, 600], [1920, 1080]]) {
    await p.setViewportSize({ width, height }); await p.waitForTimeout(400);
    const bad = await p.evaluate(() => {
      const img = document.querySelector('.top h1 img'), l = img.getBoundingClientRect();
      if (!img.complete || !img.naturalWidth) return 'no picture';
      return ['#tv', '.eras', '#program'].filter(q => { const r = document.querySelector(q).getBoundingClientRect(); return l.left < r.right && r.left < l.right && l.top < r.bottom && r.top < l.bottom; }).join();
    });
    if (bad) return [width, bad];
  }
  return true;
});
await check('about: opens from the TV page, and its links tune the TV', async () => {
  const p = await open(); await p.click('.foot a[href="about"]'); await p.waitForSelector('.countries');
  const links = await p.$$eval('.countries a, .decades a', as => as.map(a => a.getAttribute('href')));
  const guide = JSON.parse(fs.readFileSync(path.join(root, '../dist/data/guide.json'))).decades;
  const bad = links.filter(h => { const [era, code] = h.slice(2).split('/'); return !guide[era] || (code && !guide[era].some(c => c.code === code)); });
  if (bad.length || links.length !== guide[80].length + Object.keys(guide).length) return [links.length, bad];
  await p.click('.countries a[href="/#80/EG"]'); await p.waitForFunction(() => document.getElementById('countrySelect')?.options.length);
  return await p.evaluate(() => document.body.classList.contains('era-80') && document.getElementById('countrySelect').selectedOptions[0].textContent.includes('مصر'));
});
await check('search engines: every page of the sitemap exists, names itself, and has its share picture', async () => {
  const dist = path.join(root, '../dist'), pages = [...fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
  const bad = pages.filter(u => {
    const file = path.join(dist, u === 'https://zamantv.com/' ? 'index.html' : `${new URL(u).pathname}.html`), html = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const picture = html.match(/og:image" content="https:\/\/zamantv\.com\/(.*?)"/)?.[1];
    return !html.includes(`<link rel="canonical" href="${u}">`) || !picture || !fs.existsSync(path.join(dist, picture));
  });
  return (pages.length > 1 && !bad.length) || bad;
});
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await one(...queue.shift()); }));
await check('no script errors along the way', async () => (errors.length ? errors : true), true);

await browser.close();
server.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
