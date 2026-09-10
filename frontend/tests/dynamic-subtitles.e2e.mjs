// Uses a supplied local Playwright installation; no production API requests.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.STUDIO_BASE_URL || 'http://127.0.0.1:5175';
const output = new URL('../test-results/dynamic-subtitles/', import.meta.url);
const plan = JSON.parse(await readFile(new URL('fixture.json', output), 'utf8'));
const captions = plan.phrases.flatMap(p => p.words.map((w, i) => ({
  text: w.text, startMs: w.startMs, endMs: Math.min(w.endMs, p.words[i + 1]?.startMs ?? w.endMs),
})));
const media = await readFile(process.env.SUBTITLE_TEST_VIDEO);
const clips = [0, 1].map(i => ({ start: i * 10, end: (i + 1) * 10,
  video_title_for_youtube_short: `Klip subtitle ${i + 1}`, predicted_score: 90 - i,
  video_url: `/videos/dynamic-test/subtitled_1_clip${i}.mp4` }));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [], burns = [];
let failPreview = false;
page.on('pageerror', e => errors.push(e.message));
await page.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.origin !== new URL(base).origin) return route.abort();
  const path = url.pathname;
  const json = (data, status = 200) => route.fulfill({ json: data, status });
  if (path === '/api/config') return json({ billingEnabled: false, authEnabled: false });
  if (path === '/api/history') return json({ videos: [] });
  if (path.startsWith('/api/status/')) return json({ status: 'completed', result: { clips } });
  if (path.endsWith('/transcript')) return json({ captions, durationSec: 10 });
  if (path === '/api/subtitle/preview') {
    const body = route.request().postDataJSON();
    assert.equal(route.request().headers().authorization, 'Bearer subtitle-test');
    assert.equal(body.words.length, captions.length);
    if (failPreview) return json({ detail: 'preview unavailable' }, 503);
    return json(plan);
  }
  if (path === '/api/subtitle') {
    const body = route.request().postDataJSON();
    burns.push(body);
    return json({ new_video_url: `/videos/dynamic-test/subtitled_2_clip${body.clip_index}.mp4` });
  }
  if (path.startsWith('/api/')) return json({});
  if (path.startsWith('/videos/')) return route.fulfill({ contentType: 'video/mp4', body: media });
  return route.continue();
});
try {
  await page.goto(base);
  await page.evaluate(clips => {
    localStorage.setItem('shortscraft_auth', 'subtitle-test');
    localStorage.setItem('os_sidebar_collapsed', 'true');
    window.history.replaceState(null, '', '#app');
    localStorage.setItem('shortscraft_session', JSON.stringify({ jobId: 'dynamic-test', status: 'complete',
      results: { clips }, noSource: true, activeTab: 'clip', timestamp: Date.now() }));
  }, clips);
  await page.reload();
  await page.getByRole('region', { name: 'Studio Clip Pro' }).waitFor();
  await page.getByRole('button', { name: 'Subtitle', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const apply = page.getByRole('button', { name: 'apply to this clip', exact: true });
  await page.getByRole('button', { name: 'Dynamic', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Dynamic', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.waitForFunction(() => document.querySelector('[data-caption-variant="stack"] [data-caption-word]'));
  const seen = new Set();
  for (const variant of ['stack', 'tilt', 'underline', 'badge']) {
    const phrase = plan.phrases.find(p => p.variant === variant);
    await page.waitForFunction(({ variant, count }) =>
      document.querySelectorAll(`[data-caption-variant="${variant}"] [data-caption-word]`).length === count,
      { variant, count: phrase.words.length });
    seen.add(variant);
    await dialog.screenshot({ path: fileURLToPath(new URL(`preview-${variant}.png`, output)) });
  }
  assert.equal(seen.size, 4);
  await apply.click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(burns[0].style, 'karaoke');
  assert.equal(burns[0].effect, 'dynamic');
  assert.deepEqual(burns[0].words, captions);
  await page.getByRole('button', { name: 'Subtitle', exact: true }).click();
  await page.getByRole('button', { name: 'apply this style to all 2 clips', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(burns.slice(1).map(b => [b.clip_index, b.effect]), [[0, 'dynamic'], [1, 'dynamic']]);
  assert(burns.slice(1).every(b => !b.words)); // Each clip uses its own transcript.
  await page.getByRole('button', { name: 'Subtitle', exact: true }).click();
  failPreview = true;
  await page.getByRole('radio', { name: 'middle', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Preview subtitle belum tersedia' }).waitFor();
  assert(await apply.isDisabled());
  await page.getByRole('button', { name: 'Classic', exact: true }).click();
  assert(await apply.isEnabled());
  assert.equal(await page.locator('[data-caption-variant]').count(), 0);
  await apply.click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(burns.at(-1).style, 'classic');
  assert.equal(errors.length, 0, errors.join('\n'));
  await writeFile(new URL('browser-checks.json', output), JSON.stringify({ variants: [...seen],
    singleClip: true, bulkOwnTranscripts: true, previewFailure: true, legacyClassic: true, errors }, null, 2));
  console.log('PASS: 4 preview layouts, single/bulk export, preview failure, classic preset, no browser errors.');
} catch (error) {
  await page.screenshot({ path: fileURLToPath(new URL('browser-failure.png', output)) });
  console.log((await page.locator('body').innerText()).slice(-2300));
  console.log('Burn requests:', burns.length);
  console.log(errors);
  throw error;
} finally {
  await browser.close();
}
