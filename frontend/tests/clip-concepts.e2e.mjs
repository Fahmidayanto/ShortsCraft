import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({headless:true});
const output = new URL('../test-results/clip-concepts/', import.meta.url);
await mkdir(output,{recursive:true});
const files = ['01-cutroom','02-paper','03-focus','04-production','05-screening'];
const checks=[];
try {
  for (const file of files) {
    const page=await browser.newPage({viewport:{width:1440,height:1100},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(new URL(`../public/clip-concepts/${file}.html`,import.meta.url).href);
    assert.equal(await page.locator('h1').count(),1);
    const theme = await page.evaluate(()=>{
      const style=getComputedStyle(document.body);
      const luminance=color=>{
        const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
        return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
      };
      const ink=luminance(style.color),bg=luminance(style.backgroundColor);
      return (Math.max(ink,bg)+.05)/(Math.min(ink,bg)+.05);
    });
    assert(theme>=4.5,`${file}: body text contrast ${theme}`);
    assert.equal(await page.locator('nav.concept-nav a').count(),5);
    for(const link of await page.locator('nav.concept-nav a').all()){
      const destination=await link.getAttribute('href');
      assert(files.some(name=>`${name}.html`===destination));
    }
    const wizard=file==='03-focus';
    if(wizard){await page.locator('#next').click();assert.match(await page.locator('#wizard-error').innerText(),/Add a video/);}
    else{await page.locator('#generate').click();assert.match(await page.locator('#source-error').innerText(),/Add a source/);}
    await page.locator('#source-url').fill('https://youtube.com.evil.example/watch?v=abcdefghijk');
    await page.locator('#load-url').click();
    assert.match(await page.locator('#source-error').innerText(),/valid HTTPS/);
    await page.locator('#source-url').fill('https://www.youtube.com/watch?v=abcdefghijk');
    await page.locator('#source-url').press('Enter');
    assert.match(await page.locator('#source-name').innerText(),/abcdefghijk/);
    await page.locator('#load-sample').click();
    await page.waitForFunction(()=>document.getElementById('video').readyState>=1);
    await page.locator('#play').click();
    await page.waitForFunction(()=>!document.getElementById('video').paused);
    await page.locator('#play').click();
    await page.locator('#seek').fill('30');
    if(wizard) await page.locator('#next').click();
    for(const ratio of ['1:1','16:9','9:16']){
      await page.locator(`[data-ratio="${ratio}"]`).click();
      assert.equal(await page.locator('#ratio-label').innerText(),ratio);
    }
    await page.locator('#captions').selectOption('none');
    assert.equal(await page.locator('#caption').isVisible(),false);
    await page.locator('#captions').selectOption('clean');
    await page.locator('#captions').selectOption('bold');
    await page.locator('#framing').selectOption('contain');
    assert.equal(await page.locator('#video').evaluate(el=>el.style.objectFit),'contain');
    await page.locator('#framing').selectOption('cover');
    await page.locator('#count').selectOption('5');
    await page.locator('#duration').selectOption('15–30 seconds');
    await page.locator('#hook').uncheck();
    await page.locator('summary').click();
    await page.locator('#language').selectOption('Spanish');
    await page.locator('#topic').fill('Useful editing advice');
    await page.locator('summary').click();
    if(wizard){await page.locator('#next').click();await page.locator('#previous').click();await page.locator('[data-step="2"]').click();}
    await page.locator('#generate').click();
    await page.locator('#result').waitFor({state:'visible'});
    assert.match(await page.locator('#result-description').innerText(),/5 clips/);
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#download-plan').click()]);
    const stream=await download.createReadStream();let json='';for await(const chunk of stream)json+=chunk;
    const plan=JSON.parse(json);assert.equal(plan.clips,5);assert.equal(plan.language,'Spanish');assert.equal(plan.openingHook,false);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#result').isVisible(),false);
    await page.locator('#generate').click();await page.locator('#result').waitFor({state:'visible'});await page.locator('#close-result').click();
    if(wizard)await page.locator('[data-step="0"]').click();
    await page.locator('#source-file').setInputFiles(fileURLToPath(new URL('../public/demo/clip-source.mp4',import.meta.url)));
    await page.waitForFunction(()=>document.getElementById('video').readyState>=1);
    await page.locator('#source-file').setInputFiles({name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from('invalid')});
    assert.match(await page.locator('#source-error').innerText(),/supported video/);
    await page.locator('#load-sample').click();
    await page.waitForFunction(()=>document.getElementById('video').readyState>=2);
    await page.locator('#video').evaluate(video=>{video.currentTime=.2;});
    if(wizard)await page.locator('#next').click();
    for(const width of [375,768,1024,1440]){
      await page.setViewportSize({width,height:1100});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${file}: overflow at ${width}`);
      if(width===375||width===1440)await page.screenshot({path:fileURLToPath(new URL(`${file}-${width}.png`,output)),fullPage:true});
    }
    await page.keyboard.press('Tab');
    assert(await page.evaluate(()=>document.activeElement!==document.body));
    assert.deepEqual(errors,[]);
    checks.push({file,status:'PASS',widths:[375,768,1024,1440],checks:'source validation, local upload, playback, seek, formats, settings, wizard, modal, JSON download, Escape, tab focus, overflow, console'});
    await page.close();
  }
  await writeFile(new URL('checks.json',output),JSON.stringify(checks,null,2));
  console.log(JSON.stringify(checks,null,2));
} finally {await browser.close();}
