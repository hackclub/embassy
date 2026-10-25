import { chromium } from '/nm/playwright-core/index.mjs';
import { readFileSync } from 'fs';
const html = readFileSync('/home/cloudglides/embassy/tmp_card.html','utf8');
const browser = await chromium.launch({ executablePath: '/etc/profiles/per-user/cloudglides/bin/chromium', args:['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
await page.setContent(html);
await page.screenshot({ path: '/home/cloudglides/embassy/tmp_card.png' });
await browser.close();
console.log('done');
