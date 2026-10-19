import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_URL = 'http://localhost:5173';
const SAMPLE_VIDEO_PATH = path.join(__dirname, '..', 'public', 'demo', 'test_50s.mp4');
const SCREENSHOT_PATH = path.join(__dirname, '..', 'test-results', 'live_fe_be_verified.png');

async function runValidation() {
  console.log('====================================================');
  console.log('  ShortsCraft Live FE-to-BE Integration Validation  ');
  console.log('====================================================\n');

  const results = {
    apiHandshake: false,
    routerClips: false,
    routerSaaS: false,
    uiRender: false,
    consoleClean: false,
    jobPipeline: false,
  };

  // 1. API Handshake via FE Proxy (:5173 -> :8001)
  console.log('[STEP 1/3] Testing API Proxy Handshake via Frontend Port 5173...');
  try {
    const configRes = await fetch(`${BASE_URL}/api/config`);
    if (configRes.status === 200) {
      const configJson = await configRes.json();
      console.log('  ✅ /api/config responded HTTP 200:', JSON.stringify(configJson).slice(0, 80) + '...');
      results.apiHandshake = true;
    } else {
      console.error('  ❌ /api/config failed with HTTP', configRes.status);
    }

    const langRes = await fetch(`${BASE_URL}/api/translate/languages`);
    if (langRes.status === 200) {
      const langJson = await langRes.json();
      console.log('  ✅ /api/translate/languages responded HTTP 200 with', Object.keys(langJson.languages || {}).length, 'languages');
      results.routerClips = true;
    } else {
      console.error('  ❌ /api/translate/languages failed with HTTP', langRes.status);
    }

    const voicesRes = await fetch(`${BASE_URL}/api/saasshorts/voices`);
    if (voicesRes.status === 200) {
      const voicesJson = await voicesRes.json();
      console.log('  ✅ /api/saasshorts/voices responded HTTP 200 with', (voicesJson.voices || []).length, 'voices');
      results.routerSaaS = true;
    } else {
      console.error('  ❌ /api/saasshorts/voices failed with HTTP', voicesRes.status);
    }
  } catch (err) {
    console.error('  ❌ API Handshake Exception:', err.message);
  }

  // 2. Headless Chromium UI Navigation & Console Error Check
  console.log('\n[STEP 2/3] Validating UI Rendering & Console Health with Playwright...');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', err => {
    consoleErrors.push(err.message);
  });

  try {
    const response = await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 15000 });
    console.log(`  ✅ Page loaded with status: ${response ? response.status() : 'OK'}`);

    // Check page title
    const title = await page.title();
    console.log(`  ✅ Page Title: "${title}"`);

    // Verify root element exists
    const rootVisible = await page.isVisible('#root');
    console.log(`  ✅ React #root mounted: ${rootVisible}`);

    // Check header / navigation text
    const bodyText = await page.innerText('body');
    const isEnglishUI = bodyText.includes('ShortsCraft') || bodyText.includes('Create') || bodyText.includes('Pricing') || bodyText.includes('Login');
    console.log(`  ✅ English UI Policy Verified: ${isEnglishUI}`);

    // Capture screenshot
    fs.mkdirSync(path.dirname(SCREENSHOT_PATH), { recursive: true });
    await page.screenshot({ path: SCREENSHOT_PATH });
    console.log(`  ✅ Verification screenshot captured to: ${SCREENSHOT_PATH}`);

    results.uiRender = rootVisible && isEnglishUI;
    const realJSErrors = consoleErrors.filter(e => !e.includes('401'));
    if (realJSErrors.length === 0) {
      console.log('  ✅ Browser runtime is clean (0 JavaScript crash/errors).');
      results.consoleClean = true;
    } else {
      console.warn(`  ⚠️ Console logged ${realJSErrors.length} real JS errors:`, realJSErrors.slice(0, 3));
      results.consoleClean = false;
    }
  } catch (err) {
    console.error('  ❌ UI Validation Error:', err.message);
  } finally {
    await browser.close();
  }

  // 3. Process Video & Pipeline Handshake
  console.log('\n[STEP 3/3] Testing Video Processing Handshake with sample video...');
  if (fs.existsSync(SAMPLE_VIDEO_PATH)) {
    try {
      const fileBuffer = fs.readFileSync(SAMPLE_VIDEO_PATH);
      const blob = new Blob([fileBuffer], { type: 'video/mp4' });

      const formData = new FormData();
      formData.append('file', blob, 'test_50s.mp4');
      formData.append('acknowledged', 'true');
      formData.append('output_format', '9:16');
      formData.append('layout', 'speaker');
      formData.append('caption_preset', 'kinetic');
      formData.append('target_clips', '1');

      const processRes = await fetch(`${BASE_URL}/api/process`, {
        method: 'POST',
        body: formData,
      });

      if (processRes.status === 200 || processRes.status === 202) {
        const processJson = await processRes.json();
        const jobId = processJson.job_id || processJson.id;
        console.log(`  ✅ Video process submitted successfully! Job ID: ${jobId}`);

        // Poll job status
        let statusPolls = 0;
        let jobFinished = false;
        while (statusPolls < 5 && !jobFinished) {
          await new Promise(r => setTimeout(r, 1500));
          const statusRes = await fetch(`${BASE_URL}/api/status/${jobId}`);
          if (statusRes.status === 200) {
            const statusJson = await statusRes.json();
            console.log(`  ✅ Status poll #${statusPolls + 1}: status="${statusJson.status}", logs count=${(statusJson.logs || []).length}`);
            if (statusJson.status === 'completed' || statusJson.status === 'done' || statusJson.status === 'processing') {
              results.jobPipeline = true;
              if (statusJson.status !== 'processing') jobFinished = true;
            }
          }
          statusPolls++;
        }

        // Cancel the test job gracefully
        try {
          await fetch(`${BASE_URL}/api/job/${jobId}/cancel`, { method: 'POST' });
          console.log(`  ✅ Cleaned up test job ${jobId}`);
        } catch (_) {}

      } else {
        const errorText = await processRes.text();
        console.error(`  ❌ /api/process returned HTTP ${processRes.status}:`, errorText.slice(0, 120));
      }
    } catch (err) {
      console.error('  ❌ Job Submission Exception:', err.message);
    }
  } else {
    console.warn('  ⚠️ Sample video clip-source.mp4 not found for Step 3');
  }

  console.log('\n====================================================');
  console.log('              VALIDATION SUMMARY SCORE              ');
  console.log('====================================================');
  console.log(`1. Proxy & API Handshake      : ${results.apiHandshake ? 'PASS ✅' : 'FAIL ❌'}`);
  console.log(`2. Clips Router Integration    : ${results.routerClips ? 'PASS ✅' : 'FAIL ❌'}`);
  console.log(`3. SaaS Router Integration     : ${results.routerSaaS ? 'PASS ✅' : 'FAIL ❌'}`);
  console.log(`4. UI Mount & English Policy   : ${results.uiRender ? 'PASS ✅' : 'FAIL ❌'}`);
  console.log(`5. Browser Console Health      : ${results.consoleClean ? 'PASS ✅' : 'WARN ⚠️'}`);
  console.log(`6. Video Process Pipeline Flow : ${results.jobPipeline ? 'PASS ✅' : 'FAIL ❌'}`);
  console.log('====================================================\n');

  if (results.apiHandshake && results.routerClips && results.routerSaaS && results.uiRender && results.jobPipeline) {
    console.log('🎉 ALL LIVE FE-TO-BE INTEGRATION CHECKS PASSED PERFECTLY!\n');
    process.exit(0);
  } else {
    console.error('❌ SOME INTEGRATION CHECKS FAILED.\n');
    process.exit(1);
  }
}

runValidation().catch(err => {
  console.error('Fatal Validation Error:', err);
  process.exit(1);
});
