const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const page = await browser.newPage();

  const notFound = [];
  page.on('response', resp => {
    if (resp.status() === 404) {
      notFound.push(resp.url());
    }
  });

  console.log('=== Root homepage 404s ===');
  await page.goto('http://localhost:8080/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  notFound.forEach(u => console.log('  404:', u));
  console.log('  Total 404s:', notFound.length);

  console.log('\n=== Spanish page 404s ===');
  const es404 = [];
  page.on('response', resp => {
    if (resp.status() === 404) es404.push(resp.url());
  });
  await page.goto('http://localhost:8080/es/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  es404.forEach(u => console.log('  404:', u));
  console.log('  Total ES 404s:', es404.length);

  await browser.close();
})();
