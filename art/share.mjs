// The picture that goes with a shared link (public/img/share.jpg, 1200 x 630): a set in its room, and the name.
// Needs the internet for the letters. Run: node art/share.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const img = path.join(import.meta.dirname, '../public/img');
const data = f => `data:image/${f.endsWith('.svg') ? 'svg+xml' : 'webp'};base64,${fs.readFileSync(path.join(img, f)).toString('base64')}`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
// the room's numbers are those of public/style.css: 4.135 sets wide, the set's middle at .5015, its feet at .6138
const set = 560, room = set * 4.135, left = 385 - room * .5015, top = 545 - room * .5625 * .6138;
await page.setContent(`<!DOCTYPE html><html lang="ar"><link href="https://fonts.googleapis.com/css2?family=Cairo:wght@700&display=swap" rel="stylesheet">
<style>body{margin:0;width:1200px;height:630px;overflow:hidden;position:relative;background:#150c07}img{position:absolute}
.shade{position:absolute;inset:0;background:linear-gradient(90deg,transparent 48%,rgba(21,12,7,.93) 66%)}
.screen{position:absolute;left:150px;top:215px;width:360px;height:276px;border-radius:9%;background:radial-gradient(circle at 45% 42%,#8fb6c4,#2f5364 55%,#0d1a20)}
.words{position:absolute;right:54px;top:112px;width:400px;color:#f3e6cf;text-align:right}
.words img{position:static;display:block;width:330px;margin:0 0 24px}p{margin:0;font:700 32px/1.6 Cairo}</style>
<img src="${data('room-maghreb-70-day.webp')}" style="left:${left}px;top:${top}px;width:${room}px"><div class="screen"></div>
<img src="${data('set-70-wide-day.webp')}" style="left:${385 - set / 2}px;top:${545 - set * 1326 / 1792}px;width:${set}px"><div class="shade"></div>
<div class="words" dir="rtl"><img src="${data('logo.svg')}"><p>تلفزيون السبعينات<br>والثمانينات والتسعينات<br>على شاشتك</p></div>`, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path.join(img, 'share.jpg'), type: 'jpeg', quality: 84 });
// the logo as pictures: the icon of a phone's home screen, and a square one for profiles (Facebook, YouTube and so on)
for (const [out, size, file, width] of [[path.join(img, 'icon.png'), 180, 'icon.svg', 176], [path.join(import.meta.dirname, 'build/profile.png'), 1080, 'logo.svg', 800]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:#150c07"><img src="${data(file)}" style="width:${width}px">`);
  await page.screenshot({ path: out });
}
await browser.close();
