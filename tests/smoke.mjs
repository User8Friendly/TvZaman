// Opens the live site in headless Chrome, tunes into the first channels of every country
// and reports which ones actually play. Run in CI: node tests/smoke.mjs <site-url>
import { chromium } from 'playwright';

const base = process.argv[2] || 'https://user8friendly.github.io/TvZaman/';
const route = process.argv[4] || '70';        // '70', '80', '90' for Zaman mode, or 'live'
const site = `${base}#${route}/`;
const perCountry = Number(process.argv[3] || 3);
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const log = [];
page.on('console', m => log.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', e => log.push(`PAGEERROR ${e.message}`));
page.on('requestfailed', r => log.push(`REQFAIL ${r.failure()?.errorText} ${r.url().slice(0, 120)}`));

await page.goto(site);
await page.reload();
await page.waitForFunction(() => document.getElementById('countrySelect').options.length > 0);
const countries = await page.evaluate(() => [...document.getElementById('countrySelect').options].map(o => o.textContent));
console.log('Countries:', countries.length, 'Hls supported:', await page.evaluate(() => !!(window.Hls && Hls.isSupported())));
await page.click('#powerBig');

let ok = 0, total = 0;
for (let c = 0; c < countries.length; c++) {
  for (let n = 1; n <= perCountry; n++) {
    // tune by setting the select and stepping the channel
    await page.selectOption('#countrySelect', String(c));
    for (let k = 1; k < n; k++) await page.evaluate(() => document.getElementById('chUp').click());
    const t0 = Date.now();
    const res = await page.waitForFunction(() => {
      const v = document.getElementById('video');
      const ns = !document.getElementById('nosignal').hidden;
      if (v.currentTime > 0.5 && !v.paused) return 'PLAY';
      if ((!document.getElementById('yt').hidden || getComputedStyle(document.getElementById('ytRetro')).visibility === 'visible' && !document.getElementById('ytRetro').hidden) && !document.getElementById('screen').classList.contains('tuning')) return 'PLAY (YouTube)';
      if (ns) return 'NOSIGNAL';
      return false;
    }, null, { timeout: 60000, polling: 250 }).then(h => h.jsonValue()).catch(() => 'STUCK');
    const name = await page.evaluate(() => document.getElementById('osdName').textContent);
    total++; if (res.startsWith('PLAY')) ok++;
    console.log(`${countries[c]} #${n} ${name}: ${res} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}
console.log(`\n${ok}/${total} played`);
console.log('\n--- page log (last 80) ---\n' + log.slice(-80).join('\n'));
await browser.close();
