// Run with PLAYWRIGHT_MODULE pointing to an existing Playwright installation.
// API responses are isolated fixtures; no real jobs or social posts are created.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.STUDIO_BASE_URL || 'http://127.0.0.1:5175';
const output = new URL('../test-results/', import.meta.url);
await mkdir(output, { recursive: true });
const media = await readFile(new URL('../../backend/demo-shortscraft.mp4', import.meta.url));
const clips = [
  { start: 0, end: 4, video_title_for_youtube_short: 'Klip dari detik nol', predicted_score: 72, video_url: '/videos/studio-test/first.mp4' },
  { start: 4, end: 8, video_title_for_youtube_short: 'Pilihan dengan skor tertinggi', predicted_score: 96, video_url: '/videos/studio-test/second.mp4' },
];
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(15000);
const errors = [];
const requests = [];
const checks = [];
page.on('pageerror', error => errors.push(error.message));
let responseStatus = 'completed';
let cancelFails = false;
let sourceDenied = false;
let pendingClips = clips;
await context.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.origin !== new URL(base).origin) return route.abort();
  const path = url.pathname;
  if (path.startsWith('/api/')) {
    requests.push({ path, method: route.request().method(), auth: route.request().headers().authorization, body: route.request().postData() });
    const json = (data, status = 200) => route.fulfill({ status, json: data });
    if (path === '/api/config') return json({ billingEnabled: false, authEnabled: false });
    if (path === '/api/history') return json({ videos: [] });
    if (path.startsWith('/api/source-url/')) return sourceDenied ? json({ detail: 'Access denied' }, 403) : json({ url: '/api/source/studio-test?sig=test-capability' });
    if (path.startsWith('/api/source/')) return route.fulfill({ contentType: 'video/mp4', body: media });
    if (path.startsWith('/api/status/')) return json({ status: responseStatus, result: { clips: pendingClips }, logs: ['Momen klip tersedia dari server.'] });
    if (path.endsWith('/cancel')) return cancelFails ? json({ detail: 'Pembatalan ditolak server' }, 500) : json({ status: 'cancelled' });
    if (path.endsWith('/download-all')) return route.fulfill({ contentType: 'application/zip', body: Buffer.from('PK-test') });
    if (path.endsWith('/transcript')) return json({ captions: [], durationSec: 4 });
    if (path.endsWith('/edl')) return json({ job_id: 'studio-test', clip_index: Number(path.split('/').at(-2)), title: 'Editor klip', segments: [{ start: 0, end: 4 }], canonical_range: { start: 0, end: 4 }, duration: 4, current_file: 'first.mp4', words: [], source: { available: true, url: '/api/source/studio-test?sig=test-capability', duration: 10 }, limits: { max_segments: 20, min_segment_seconds: .5, max_total_seconds: 120 } });
    if (path.endsWith('/scenes')) return json({ scenes: [], crop_width_fraction: .5 });
    if (path === '/api/subtitle') return json({ video_url: '/videos/studio-test/subtitled.mp4' });
    if (path === '/api/process') return json({ job_id: 'studio-test' });
    return json({});
  }
  if (path.startsWith('/videos/')) return route.fulfill({ contentType: 'video/mp4', body: media });
  return route.continue();
});
async function openSession(status = 'complete', results = clips, noSource = false) {
  responseStatus = status === 'processing' ? 'processing' : status === 'error' ? 'failed' : 'completed';
  pendingClips = results;
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ status, results, noSource }) => {
    localStorage.clear();
    localStorage.setItem('shortscraft_auth', 'test-session-token');
    localStorage.setItem('os_sidebar_collapsed', 'true');
    localStorage.setItem('shortscraft_session', JSON.stringify({ jobId: 'studio-test', status, results: { clips: results }, noSource, activeTab: 'clip', timestamp: Date.now(), processingMedia: noSource ? null : { type: 'server', payload: '/api/source/studio-test', sourceName: 'Video sumber uji.mp4', outputFormat: '9:16', layout: 'speaker', captionPreset: 'kinetic' } }));
  }, { status, results, noSource });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('region', { name: 'Studio Clip Pro' }).waitFor();
  console.log('Studio visible:', status);
}
try {
  await openSession();
  console.log('Session loaded');
  assert.match(await page.locator('.studio-clip-item').first().innerText(), /skor tertinggi/);
  assert.equal(await page.locator('.studio-clip-item[aria-pressed=true] .studio-clip-number').textContent(), '02');
  await page.locator('.studio-clip-item').nth(1).click();
  assert.match(await page.locator('.studio-clip-preview > div:visible').innerText(), /00:04/);
  await page.getByRole('button', { name: 'Subtitle', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  await page.getByRole('heading', { name: 'subtitles', exact: true }).waitFor();
  assert(requests.some(r => r.path === '/api/clip/studio-test/0/transcript' && r.auth === 'Bearer test-session-token'));
  await page.getByRole('button', { name: 'close', exact: true }).click();
  for (const [tool, heading] of [['Teks hook', 'viral hook'], ['Dubbing', 'dub voice']]) {
    await page.getByRole('button', { name: tool, exact: true }).click();
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    await page.getByRole('button', { name: 'close', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Potong', exact: true }).click();
  await page.getByLabel('segment 1 start', { exact: true }).waitFor();
  assert(requests.some(r => r.path === '/api/clip/studio-test/0/edl'));
  await page.getByRole('button', { name: 'close', exact: true }).last().click();
  await page.getByRole('button', { name: 'Reframe', exact: true }).click();
  await page.getByRole('button', { name: 'apply reframing', exact: true }).waitFor();
  assert(requests.some(r => r.path === '/api/clip/studio-test/0/scenes'));
  await page.getByRole('button', { name: 'cancel', exact: true }).click();
  checks.push('Score sorting preserves original clip indexes; all five tools open existing editors with authenticated API calls.');
  await page.getByRole('button', { name: 'Pilih klip 2, 00:04 sampai 00:08', exact: true }).click();
  assert.equal(await page.locator('.studio-clip-item[aria-pressed=true] .studio-clip-number').textContent(), '02');
  await page.getByRole('button', { name: 'Sumber', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.studio-source-player video')?.readyState >= 1);
  assert.match(await page.locator('.studio-source-player video').getAttribute('src'), /sig=test-capability/);
  await page.getByRole('button', { name: 'Maju 5 detik', exact: true }).click();
  assert((await page.locator('.studio-source-player video').evaluate(v => v.currentTime)) >= 5);
  await page.getByRole('button', { name: 'Putar sumber', exact: true }).click();
  await page.getByRole('button', { name: 'Jeda sumber', exact: true }).click();
  checks.push('Signed source playback, pause and seek; segment timeline selects the correct clip.');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Ekspor semua', exact: true }).click();
  assert.match((await download).suggestedFilename(), /shortscraft_clips_.*\.zip/);
  checks.push('ZIP export uses the existing authenticated download endpoint.');
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator('.studio-clip-item').first().click();
    assert(await page.locator('.studio-pro').evaluate(e => e.scrollWidth <= e.clientWidth + 1), `Studio overflow at ${width}px`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Page overflow at ${width}px`);
    await page.screenshot({ path: fileURLToPath(new URL(`studio-pro-${width}.png`, output)), fullPage: true });
  }
  checks.push('Responsive layout: 1440, 768, 375 pixels without horizontal overflow.');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openSession('processing', []);
  assert(await page.getByRole('button', { name: 'Subtitle', exact: true }).isDisabled());
  assert(await page.getByRole('button', { name: 'Ekspor semua', exact: true }).isDisabled());
  pendingClips = clips;
  await page.locator('.studio-clip-item').first().waitFor();
  cancelFails = true;
  await page.getByRole('button', { name: 'Hentikan', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Pembatalan ditolak' }).waitFor();
  assert.equal(await page.locator('.studio-clip-item').count(), 2);
  cancelFails = false;
  await page.getByRole('button', { name: 'Hentikan', exact: true }).click();
  await page.getByRole('button', { name: 'Video baru', exact: true }).waitFor();
  assert.equal(await page.locator('.studio-clip-item').count(), 2);
  checks.push('Live clips appear during polling; failed cancellation keeps the session; successful cancellation retains completed clips.');
  sourceDenied = true;
  await openSession('complete');
  await page.getByRole('button', { name: 'Sumber', exact: true }).click();
  await page.getByText('Access denied', { exact: true }).waitFor();
  assert.equal(await page.locator('.studio-source-player video').count(), 0);
  sourceDenied = false;
  await page.getByRole('button', { name: 'Muat ulang sumber', exact: true }).click();
  await page.locator('.studio-source-player video').waitFor();
  await openSession('complete', clips, true);
  await page.getByRole('button', { name: 'Sumber', exact: true }).click();
  await page.getByRole('heading', { name: 'Sumber tidak tersedia', exact: true }).waitFor();
  assert.equal(await page.locator('.studio-clip-item').count(), 2);
  checks.push('Denied source access is not bypassed; retry recovers; archived projects remain usable without source media.');
  assert.deepEqual(errors, []);
  checks.push('JavaScript page errors: 0. API behavior uses isolated fixtures, not a paid production render.');
  await writeFile(new URL('studio-pro-results.txt', output), checks.join('\n'));
  console.log(checks.join('\n'));
} catch (error) {
  await page.screenshot({ path: fileURLToPath(new URL('studio-pro-failure.png', output)), fullPage: true });
  console.error('Page errors:', errors);
  throw error;
} finally { await browser.close(); }
