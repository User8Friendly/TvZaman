// Checks the TV page and the admin panel in headless Chromium, against a pretend YouTube player and the
// data in public/data, so it needs no network. Run: node tests/ui.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = path.join(import.meta.dirname, '../public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
let delay = 0, dataFails = false;
const server = http.createServer(async (q, a) => {
  const p = new URL(q.url, 'http://x').pathname;
  const f = path.join(root, p === '/' ? 'index.html' : p);
  if (p.startsWith('/data/') && delay) await new Promise(r => setTimeout(r, delay));
  if (!f.startsWith(root) || !fs.existsSync(f) || p.startsWith('/data/') && dataFails) { a.statusCode = 404; return a.end(); }
  a.setHeader('content-type', types[path.extname(f)] || 'text/plain');
  fs.createReadStream(f).pipe(a);
});
await new Promise(r => server.listen(0, r));
const site = `http://localhost:${server.address().port}/`;

// window.fake: { blockSound: refuse to play unless muted, error: YouTube error code, slow: ms to buffer }
const fakeYouTube = `(() => {
  const S = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
  class Player {
    constructor(el, o) { this.o = o; this.st = -1; this.m = false; const e = typeof el === 'string' ? document.getElementById(el) : el; this.f = document.createElement('iframe'); e.replaceWith(this.f); fake.player = this; setTimeout(() => o.events?.onReady?.({ target: this }), 20); }
    set(s) { this.st = s; this.o.events?.onStateChange?.({ target: this, data: s }); }
    loadVideoById(x) { fake.loads.push(x); this.go(); }
    go() { clearTimeout(this.t); this.t = setTimeout(() => {
      if (fake.error) return this.o.events.onError({ data: fake.error });
      if (fake.blockSound && !this.m) return this.set(-1);
      this.set(3); this.t = setTimeout(() => this.set(1), fake.slow || 30);
    }, 30); }
    playVideo() { if (this.st !== 1) this.go(); }
    stopVideo() { clearTimeout(this.t); this.st = 5; }
    destroy() { this.f.remove(); }
    mute() { this.m = true; } unMute() { this.m = false; } setVolume() {}
    getPlayerState() { return this.st; } getCurrentTime() { return 5; }
  }
  window.YT = { Player, PlayerState: S };
  setTimeout(() => window.onYouTubeIframeAPIReady?.());
})();`;

const browser = await chromium.launch();
const errors = [];
async function open(where = '', { fake = {}, init, ...options } = {}) {
  const page = await (await browser.newContext(options)).newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.route(u => u.origin !== new URL(site).origin, r => r.fulfill(
    r.request().url().includes('iframe_api') ? { contentType: 'text/javascript', body: fakeYouTube } : { status: 200, contentType: 'text/css', body: '' }));
  await page.addInitScript(f => { window.fake = { loads: [], ...f }; window.opened = []; window.open = u => { opened.push(u); return null; }; }, fake);
  if (init) await page.addInitScript(init);
  await page.goto(site + where);
  return page;
}
const ready = p => p.waitForFunction(() => document.getElementById('countrySelect').options.length > 0);
const playing = p => p.waitForFunction(() => document.getElementById('screen').classList.contains('on') && !document.getElementById('screen').classList.contains('tuning'), null, { timeout: 12000 });
const at = p => p.evaluate(() => decodeURIComponent(location.hash));
const isOn = p => p.evaluate(() => document.getElementById('screen').classList.contains('on'));
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

let failed = 0;
async function check(name, run) {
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
});
await check('a list that fails to load says so, and a press tries again', async () => {
  dataFails = true;
  const p = await open();
  await p.waitForFunction(() => document.querySelector('#offscreen p').textContent.includes('تعذّر'));
  dataFails = false;
  await p.click('#powerBig'); await ready(p); return true;
});
await check('off and straight back on keeps playing', async () => {
  const p = await open(); await ready(p);
  await p.click('#powerBig'); await playing(p);
  await p.keyboard.press('p'); await p.keyboard.press('p');
  await p.waitForTimeout(900);
  if (!await isOn(p)) return 'went dark';
  await playing(p); return true;
});
await check('changing decade or country keeps the kind of channel', async () => {
  const p = await open('#70/MA/songs'); await ready(p);
  await p.click('#powerBig'); await playing(p);
  await p.click('[data-era="80"]'); const a = await at(p);
  await p.selectOption('#countrySelect', '4'); const b = await at(p);
  return a === '#80/MA/songs' && /^#80\/..\/songs$/.test(b) && !b.includes('MA') || [a, b];
});
await check('old numbered links still work, and a new address moves the TV', async () => {
  const p = await open('#80/MA/3'); await ready(p);
  await p.click('#powerBig'); const a = await at(p);
  await p.evaluate(() => { location.hash = '#90/EG/series'; }); await p.waitForTimeout(300);
  const b = await at(p);
  return a === '#80/MA/ads' && b === '#90/EG/series' && await p.evaluate(() => document.body.className === 'era-90') || [a, b];
});
await check('the guide follows the country with the TV off', async () => {
  const p = await open('#70/MA'); await ready(p);
  await p.selectOption('#countrySelect', '4');
  return p.evaluate(() => { const o = document.getElementById('countrySelect').selectedOptions[0].textContent; return document.getElementById('guideTitle').textContent.includes(o); });
});
await check('a settings tick that does not touch the channel leaves it playing', async () => {
  const p = await open('#80/MA/songs'); await ready(p);
  await p.click('#powerBig'); await playing(p);
  await p.click('#settingsBtn');
  const n = await p.evaluate(() => fake.loads.length);
  await p.click('#setCountries label:nth-child(3)'); await p.click('#setCategories label:nth-child(1)');
  await p.waitForTimeout(200);
  return await p.evaluate(() => fake.loads.length) === n && await at(p) === '#80/MA/songs' || [n, await p.evaluate(() => fake.loads.length), await at(p)];
});
await check('clear all countries, pick one: only that one is left', async () => {
  const p = await open('#80/MA/songs'); await ready(p);
  await p.click('#settingsBtn'); await p.click('#allCountries'); await p.click('#setCountries label:nth-child(5)');
  return await p.evaluate(() => document.getElementById('countrySelect').options.length) === 1;
});
await check('clearing one group leaves the other ticks alone', async () => {
  const p = await open('#80/MA/songs'); await ready(p);
  await p.click('#settingsBtn'); await p.click('#allCountries'); await p.click('#setCountries label:nth-child(5)');
  await p.click('#allCategories'); await p.click('#allLanguages');
  return await p.evaluate(() => document.getElementById('countrySelect').options.length) === 1;
});
await check('sound refused: plays muted, says so, and a tap turns it on', async () => {
  const p = await open('', { fake: { blockSound: true } }); await ready(p);
  await p.click('#powerBig'); await playing(p);
  if (!await p.isVisible('#soundHint')) return 'no hint';
  await p.evaluate(() => { fake.blockSound = false; });
  await p.click('#soundHint');
  return !await p.isVisible('#soundHint') && await p.evaluate(() => !fake.player.m);
});
await check('a slow connection is not muted', async () => {
  const p = await open('', { fake: { slow: 4000 } }); await ready(p);
  await p.click('#powerBig'); await playing(p);
  return p.evaluate(() => !fake.player.m);
});
await check('a paused picture carries on by itself', async () => {
  const p = await open(); await ready(p);
  await p.click('#powerBig'); await playing(p);
  await p.evaluate(() => fake.player.set(2)); await p.waitForTimeout(900);
  return p.evaluate(() => fake.player.st === 1);
});
await check('clips are not given up on for good when YouTube refuses everything', async () => {
  const p = await open('#90/MA/quiz', { fake: { error: 150 } }); await ready(p);
  await p.click('#powerBig'); await p.waitForSelector('#nosignal:not([hidden])');
  await p.evaluate(() => { fake.error = 0; }); await p.click('#chUp'); await playing(p); await p.click('#chDown'); await playing(p);
  return await at(p) === '#90/MA/quiz' && await p.evaluate(() => JSON.parse(localStorage['tvzaman:v1']).badVideos.length === 0);
});
await check('keys: Arabic layout works, Ctrl+P and Ctrl+F are the browser\'s', async () => {
  const p = await open(); await ready(p);
  await p.click('#powerBig');
  const key = o => p.evaluate(o => { const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...o }); document.body.dispatchEvent(e); return e.defaultPrevented; }, o);
  if (await key({ key: 'p', code: 'KeyP', ctrlKey: true }) || !await isOn(p)) return 'Ctrl+P taken';
  await key({ key: 'ل', code: 'KeyG' });
  return p.isVisible('#guide');
});
await check('Escape and opening one panel close the other', async () => {
  const p = await open(); await ready(p);
  await p.click('#settingsBtn'); await p.keyboard.press('g');
  const one = await p.isVisible('#guide') && !await p.isVisible('#settings');
  await p.keyboard.press('Escape');
  return one && !await p.isVisible('#guide');
});
await check('phone: picking in the guide uncovers the TV', async () => {
  const p = await open('', phone); await ready(p);
  await p.click('#guideBtn'); await p.click('#guideList li:nth-child(2) button'); await playing(p);
  return !await p.isVisible('#guide');
});
await check('iPhone: full screen works without the browser\'s own, and closes', async () => {
  const p = await open('', { ...phone, init: () => { delete Element.prototype.requestFullscreen; } }); await ready(p);
  await p.click('#powerBig'); await playing(p); await p.click('#fsBtn');
  const box = await p.locator('#screen').boundingBox();
  await p.click('.full-close');
  return box.width === 390 && box.height === 844 && !await p.evaluate(() => document.getElementById('screen').classList.contains('fill')) || box;
});
// ---------- the sets' own controls ----------
const osd = p => p.textContent('#osdCh');
const mark = (p, dial, text) => p.locator(`#${dial} .mark`, { hasText: new RegExp(`^${text}$`) });
await check('70s dials: press a number, press the knob, turn it', async () => {
  const p = await open('#70/MA/ads'); await ready(p);
  await p.click('#power'); await playing(p);
  await mark(p, 'channelDial', 9).click(); const a = await osd(p);
  await p.click('#channelKnob'); const b = await osd(p);
  const r = await p.locator('#channelDial').boundingBox();
  const to = deg => p.mouse.move(r.x + r.width / 2 + r.width * .3 * Math.sin(deg * Math.PI / 180), r.y + r.height / 2 - r.width * .3 * Math.cos(deg * Math.PI / 180));
  const n = await p.evaluate(() => fake.loads.length);
  await to(0); await p.mouse.down(); for (let d = 0; d <= 68; d += 4) await to(d);
  const during = await osd(p); await p.mouse.up(); const c = await osd(p);
  const once = await p.evaluate(() => fake.loads.length) === n + 1; // it tunes when let go, not at every click
  await mark(p, 'countryDial', 'EG').click(); const d = await at(p);
  return a === 'CH 09' && b === 'CH 10' && during === b && c === 'CH 13' && once && d.startsWith('#70/EG/') || [a, b, during, c, once, d];
});
await check('80s: a preset wakes the set, +/- step channel and country', async () => {
  const p = await open('#80/MA/ads'); await ready(p);
  await p.locator('#presets button').nth(5).click(); const a = await osd(p);
  await p.click('#chDown'); const b = await osd(p);
  const c = await at(p); await p.click('#countryNext'); const d = await at(p); await p.click('#countryPrev');
  return a === 'CH 06' && b === 'CH 05' && c !== d && (await at(p)).startsWith('#80/MA/') || [a, b, c, d];
});
await check('mute button, and moving the volume brings the sound back', async () => {
  const p = await open('#90/MA/ads'); await ready(p);
  await p.click('#power'); await playing(p);
  await p.click('#muteBtn'); const a = await p.evaluate(() => fake.player.m);
  await p.click('#volDown'); const b = await p.evaluate(() => fake.player.m);
  return a && !b && await p.getAttribute('#muteBtn', 'aria-pressed') === 'false' && await p.isVisible('#volbar.show');
});
await check('sound refused: the mute button shows it and turns the sound on', async () => {
  const p = await open('', { fake: { blockSound: true } }); await ready(p);
  await p.click('#powerBig'); await playing(p);
  const a = await p.getAttribute('#muteBtn', 'aria-pressed');
  await p.evaluate(() => { fake.blockSound = false; }); await p.click('#muteBtn');
  return a === 'true' && await p.evaluate(() => !fake.player.m) && await p.getAttribute('#muteBtn', 'aria-pressed') === 'false';
});
await check('live switch on the set', async () => {
  const p = await open('#70/MA/ads'); await ready(p);
  await p.click('#power'); await p.click('[data-mode="live"]');
  return (await at(p)).startsWith('#live/MA') || at(p);
});
await check('flagging with nothing on says why', async () => {
  const p = await open(); await ready(p);
  await p.click('#flagBtn'); return p.isVisible('#say');
});

// ---------- admin panel ----------
const panel = async o => { const p = await open('admin.html', o); await p.waitForFunction(() => /to review/.test(document.getElementById('stats').textContent)); return p; };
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
await check('no script errors along the way', async () => (errors.length ? errors : true));

await browser.close();
server.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
