import { chromium } from 'playwright';
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
page.on('console', m => m.text().startsWith('[yt-test]') && console.log(m.text()));
await page.goto(process.argv[2] || 'https://user8friendly.github.io/TvZaman/yt-test.html');
await page.waitForSelector('#done:has-text("Done")', { timeout: 300000 });
await browser.close();
