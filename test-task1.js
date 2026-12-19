const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage();

  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

  // Test 1: Root homepage
  console.log('=== Test 1: Root homepage ===');
  await page.goto('http://localhost:8080/index.html', { waitUntil: 'networkidle' });
  console.log('URL:', page.url());
  console.log('Title:', await page.title());
  const scripts = await page.evaluate(() =>
    Array.from(document.querySelectorAll('script[src]')).map(s => s.src).filter(s => s.includes('i18n') || s.includes('lang-redirect'))
  );
  console.log('i18n/lang-redirect scripts:', scripts);
  const hreflangs = await page.evaluate(() =>
    Array.from(document.querySelectorAll('link[rel="alternate"][hreflang]')).map(l => l.getAttribute('hreflang') + '=' + l.getAttribute('href'))
  );
  console.log('hreflang links:', hreflangs);
  await page.waitForTimeout(1500);
  console.log('Console errors (404/i18n/lang-redirect):', errors.filter(e => e.includes('404') || e.includes('i18n') || e.includes('lang-redirect')));

  // Test 2: Spanish page
  console.log('\n=== Test 2: Spanish page ===');
  await page.goto('http://localhost:8080/es/index.html', { waitUntil: 'networkidle' });
  console.log('URL:', page.url());
  const esLang = await page.evaluate(() => document.documentElement.lang);
  const esCanonical = await page.evaluate(() => document.querySelector('link[rel="canonical"]').href);
  console.log('html lang:', esLang, '| canonical:', esCanonical);
  const esI18n = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-i18n]')).map(e => e.getAttribute('data-i18n') + '=' + e.textContent.trim()).slice(0, 8)
  );
  console.log('data-i18n samples:', esI18n);
  await page.waitForTimeout(1500);
  const es404s = errors.filter(e => e.includes('404') || e.includes('i18n') || e.includes('lang-redirect'));
  console.log('Console errors:', es404s);

  // Test 3: Arabic page (RTL)
  console.log('\n=== Test 3: Arabic page ===');
  await page.goto('http://localhost:8080/ar/index.html', { waitUntil: 'networkidle' });
  const arLang = await page.evaluate(() => document.documentElement.lang);
  const arDir = await page.evaluate(() => document.documentElement.dir);
  console.log('html lang:', arLang, '| dir:', arDir);

  // Test 4: Chinese page
  console.log('\n=== Test 4: Chinese page ===');
  await page.goto('http://localhost:8080/zh/index.html', { waitUntil: 'networkidle' });
  const zhLang = await page.evaluate(() => document.documentElement.lang);
  console.log('html lang:', zhLang);

  // Test 5: English page
  console.log('\n=== Test 5: English page ===');
  await page.goto('http://localhost:8080/en/index.html', { waitUntil: 'networkidle' });
  const enLang = await page.evaluate(() => document.documentElement.lang);
  console.log('html lang:', enLang);

  // Test 6: Manifest network responses
  console.log('\n=== Test 6: Manifest network ===');
  const manifests = [];
  page.on('response', resp => {
    if (resp.url().includes('/assets/i18n/')) manifests.push(resp.url() + ' -> ' + resp.status());
  });
  await page.goto('http://localhost:8080/es/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  console.log('Manifest fetches:', manifests);

  // Screenshot Spanish page
  await page.screenshot({ path: '/artifacts/task1-es-homepage.png', fullPage: true });
  console.log('\nScreenshot saved to /artifacts/task1-es-homepage.png');

  await browser.close();
  console.log('\n=== ALL TESTS COMPLETE ===');
})();
