import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.STUDIO_BASE_URL || 'http://127.0.0.1:5175';
const output = new URL('../test-results/auto-hook/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH }
    : {}),
});
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
let processBody = '';

await context.route('**/*', async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== new URL(base).origin) return route.abort();
  if (url.pathname === '/api/config') {
    return route.fulfill({ json: { billingEnabled: false, authEnabled: false } });
  }
  if (url.pathname === '/api/history') return route.fulfill({ json: { videos: [] } });
  if (url.pathname === '/api/process') {
    processBody = request.postData() || '';
    return route.fulfill({ json: { job_id: 'auto-hook-test' } });
  }
  if (url.pathname.startsWith('/api/status/')) {
    return route.fulfill({ json: { status: 'processing', logs: [] } });
  }
  return route.continue();
});

try {
  await page.goto(`${base}/#app`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('shortscraft_auth', 'test-session-token');
    localStorage.setItem('os_sidebar_collapsed', 'false');
    localStorage.setItem('gemini_key', 'test-gemini-key');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Clip Generator', exact: true }).first().click();
  await page.getByRole('heading', { name: 'Clip Generator (9:16)' }).waitFor();

  const autoHook = page.getByRole('checkbox', { name: /Auto Hook Headline/ });
  const styleSelect = page.getByRole('button', { name: 'Auto Hook Headline Style' });
  assert.equal(await autoHook.isChecked(), true);
  assert.equal(await styleSelect.textContent(), 'Classic');

  await autoHook.uncheck();
  assert.equal(await styleSelect.count(), 0);
  await autoHook.check();
  await styleSelect.click();
  await page.getByRole('option', { name: 'Red', exact: true }).click();

  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await autoHook.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: fileURLToPath(new URL(`clip-generator-auto-hook-${width}.png`, output)),
    });
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.locator('input[type="url"]').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  const processRequest = page.waitForRequest(
    (request) => new URL(request.url()).pathname === '/api/process',
    { timeout: 5000 },
  );
  await page.getByRole('button', { name: 'Start Automatic Clip Extraction' }).click();
  try {
    processBody = (await processRequest).postData() || '';
  } catch (error) {
    throw new Error(`${error.message}\n${(await page.locator('body').innerText()).slice(-1200)}`);
  }

  const payload = JSON.parse(processBody);
  assert.equal(payload.auto_hook, '1');
  assert.equal(payload.auto_hook_style, 'red');
} finally {
  await browser.close();
}
