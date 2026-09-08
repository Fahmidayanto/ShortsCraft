// Run: node studio-clip-preview.check.cjs
// Set PLAYWRIGHT_MODULE to an existing Playwright installation if needed.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs');

(async () => {
  const browser = await chromium.launch({headless:true});
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const out = path.join(__dirname, 'studio-clip-preview-qa');
  fs.mkdirSync(out, {recursive:true});
  const url = pathToFileURL(path.join(__dirname, 'studio-clip-concepts.html')).href;
  const results = [];
  try {
    for (const width of [1440,768,375]) {
      await page.setViewportSize({width,height:1000});
      for (const concept of ['pro','focus','desk','story','batch']) {
        await page.goto(url+'#'+concept);
        for (const state of ['processing','complete','empty','error']) {
          await page.selectOption('#demo-state',state);
          await page.locator('#app.'+concept).waitFor();
          const bounds = await page.evaluate(() => ({width:innerWidth,scroll:document.documentElement.scrollWidth,images:[...document.images].filter(i=>!i.complete||!i.naturalWidth).length}));
          assert.ok(bounds.scroll <= bounds.width+1, `${concept}/${state}/${width}: horizontal overflow ${bounds.scroll}`);
          assert.equal(bounds.images,0,`${concept}: missing image`);
          results.push(`${concept}/${state}/${width}: OK`);
          if(state==='processing') await page.screenshot({path:path.join(out,`${concept}-${width}.png`),fullPage:true});
        }
      }
    }
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(url+'#desk');
    await page.selectOption('#demo-state','processing');
    await page.click('[data-action="pause"]');
    assert.match(await page.locator('.status-copy').innerText(),/dijeda/);
    await page.click('[data-action="pause"]');
    await page.click('[data-action="filter:best"]');
    assert.equal(await page.locator('.clip-card').count(),2);
    await page.click('[data-action="filter:all"]');
    await page.click('[data-action="edit:1"]');
    await page.fill('#clip-title','');
    await page.click('[data-action="save:1"]');
    assert.equal(await page.locator('dialog').count(),1,'blank title must keep dialog open');
    await page.fill('#clip-title','Aman <img src=x onerror=alert(1)> & jelas');
    await page.click('[data-action="save:1"]');
    assert.match(await page.locator('.clip-card h3').first().innerText(),/Aman <img/);
    assert.equal(await page.locator('img[src="x"]').count(),0,'title must be text, not HTML');
    await page.click('[data-action="export"] >> nth=0');
    const downloadPromise = page.waitForEvent('download');
    await page.click('[data-action="download-list"]');
    const download=await downloadPromise;
    assert.equal(download.suggestedFilename(),'studio-clip-pilihan.txt');
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({state:'detached'});
    assert.equal(await page.locator('dialog').count(),0);
    await page.goto(url+'#story');
    await page.fill('#transcript-search','tidak-ada-kalimat');
    assert.equal(await page.locator('#search-empty').isVisible(),true);
    await page.fill('#transcript-search','percaya');
    assert.equal(await page.locator('.transcript-line:visible').count(),1);
    await page.fill('#transcript-search','');
    for(const box of await page.locator('.quote-check').all()) await box.uncheck();
    await page.click('[data-action="make-clip"] >> nth=1');
    assert.equal(await page.locator('dialog').count(),0);
    await page.locator('.quote-check').first().check();
    await page.click('[data-action="make-clip"] >> nth=1');
    assert.equal(await page.locator('dialog').count(),1);
    await page.selectOption('#caption-style','none');
    assert.equal(await page.locator('dialog .caption').isVisible(),false);
    await page.selectOption('#clip-ratio','1/1');
    const ratio=await page.locator('dialog .media').evaluate(e=>getComputedStyle(e).aspectRatio);
    assert.equal(ratio,'1 / 1');
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({state:'detached'});
    await page.goto(url+'#batch');
    await page.click('[data-action="approve:1"]');
    assert.equal(await page.locator('#approved-cards .board-card').count(),1);
    await page.click('[data-action="unapprove:1"]');
    assert.equal(await page.locator('#approved-cards .board-card').count(),0);
    await page.selectOption('#board-sort','duration');
    assert.match(await page.locator('#review-cards .board-card').first().innerText(),/Temukan cara/);
    await page.selectOption('#demo-state','error');
    await page.locator('[data-action="retry"]').first().click();
    assert.equal(await page.locator('#demo-state').inputValue(),'processing');
    await page.goto(url+'#focus');
    await page.locator('.media-play').first().click();
    await page.waitForFunction(()=>document.querySelector('video').currentTime>0);
    await page.locator('.media-play').first().click();
    assert.equal(await page.locator('video').first().evaluate(v=>v.paused),true);
    assert.deepEqual(errors,[]);
    results.push('Interactions: pause/resume, filters, title validation/escaping, download, dialog Escape, transcript search/selection, subtitle/ratio, approve/undo, sort, retry, real video playback: OK');
    results.push('JavaScript page errors: 0. Visual regression: no baseline; manual screenshot inspection required.');
    fs.writeFileSync(path.join(out,'results.txt'),results.join('\n'));
    console.log(results.join('\n'));
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
