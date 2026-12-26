// The picture that goes with a shared link (public/img/share.jpg, 1200 x 630): a set in its room, and the name.
// Needs the internet for the letters. Run: node art/share.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const img = path.join(import.meta.dirname, '../public/img');
const data = f => `data:image/webp;base64,${fs.readFileSync(path.join(img, f)).toString('base64')}`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
// the room's numbers are those of public/style.css: 4.135 sets wide, the set's middle at .5015, its feet at .6138
const set = 560, room = set * 4.135, left = 385 - room * .5015, top = 545 - room * .5625 * .6138;
await page.setContent(`<!DOCTYPE html><html lang="ar"><link href="https://fonts.googleapis.com/css2?family=Reem+Kufi:wght@700&family=Cairo:wght@700&family=VT323&display=swap" rel="stylesheet">
<style>body{margin:0;width:1200px;height:630px;overflow:hidden;position:relative;background:#150c07}img{position:absolute}
.shade{position:absolute;inset:0;background:linear-gradient(90deg,transparent 48%,rgba(21,12,7,.93) 66%)}
.screen{position:absolute;left:150px;top:215px;width:360px;height:276px;border-radius:9%;background:radial-gradient(circle at 45% 42%,#8fb6c4,#2f5364 55%,#0d1a20)}
.words{position:absolute;right:54px;top:150px;width:400px;color:#f3e6cf;text-align:right}
b{display:block;font:700 78px/1.25 'Reem Kufi';color:#e0a040}i{display:block;font:400 46px 'VT323';letter-spacing:4px;margin:2px 0 26px}p{margin:0;font:700 32px/1.6 Cairo}</style>
<img src="${data('room-maghreb-70-day.webp')}" style="left:${left}px;top:${top}px;width:${room}px"><div class="screen"></div>
<img src="${data('set-70-wide-day.webp')}" style="left:${385 - set / 2}px;top:${545 - set * 1326 / 1792}px;width:${set}px"><div class="shade"></div>
<div class="words" dir="rtl"><b>تلفزيون زمان</b><i dir="ltr">Zaman TV</i><p>تلفزيون السبعينات<br>والثمانينات والتسعينات، على شاشتك</p></div>`, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path.join(img, 'share.jpg'), type: 'jpeg', quality: 84 });
await browser.close();
