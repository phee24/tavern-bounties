/* Browser render test for the Tavern Bounties frontend in headless Chrome.
 * Prerequisites: python http.server running on 127.0.0.1:8000 (this folder),
 * and the local RPC proxy running on 127.0.0.1:26657 (forwards to Onyx).
 * Run: NODE_PATH=~/workspace/prism-record/node_modules node browser-test.cjs
 */
const { chromium } = require('playwright-core');

(async () => {
  const browser = await chromium.launch({
    executablePath: '/home/hatch/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('requestfailed', (r) => errors.push('reqfail: ' + r.url() + ' ' + (r.failure() || {}).errorText));

  await page.goto('http://127.0.0.1:8000/?rpc=http://127.0.0.1:26658', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(4000);
  const listText = await page.evaluate(() => document.body.innerText);
  console.log('---RENDERED TEXT (list)---\n' + listText);

  // Click the first bounty, check the detail view.
  const card = await page.$('.bounty');
  if (card) {
    await card.click();
    await page.waitForTimeout(4000);
    const detailText = await page.evaluate(() => document.getElementById('detail-body').innerText + '\n[AKSI]\n' + document.getElementById('detail-actions').innerText);
    console.log('---DETAIL TEXT---\n' + detailText);
  } else {
    console.log('NO BOUNTY CARD RENDERED');
  }

  console.log('---CONSOLE/REQUEST ERROR---\n' + (errors.join('\n') || 'none'));
  await page.screenshot({ path: 'screenshot.png', fullPage: true });
  console.log('screenshot saved: screenshot.png');
  await browser.close();
})().catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
