import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const protoUrl = `file:///${path.join(__dirname, '..', 'public', 'demo', 'pipeline_progress_prototype.html').replace(/\\/g, '/')}`;

test.describe('6-Stage Branched Stepper Dynamic Verification', () => {

  test('Should render 6 stages with exact branched geometry', async ({ page }) => {
    await page.goto(protoUrl);

    // 1. Verify 6 stage columns
    const stageItems = page.locator('.studio-progress-pro .stages li.stage');
    await expect(stageItems).toHaveCount(6);

    // 2. Verify Post 1-3 & 6 compact container height (86px)
    for (const postNum of [1, 2, 3, 6]) {
      const nodeContainer = page.locator(`#post-${postNum} .stage-node-container`);
      const box = await nodeContainer.boundingBox();
      expect(box).not.toBeNull();
      expect(Math.round(box.height)).toBe(86);
    }

    // 3. Verify Post 4 & 5 branched container height (128px)
    for (const postNum of [4, 5]) {
      const nodeContainer = page.locator(`#post-${postNum} .stage-node-container`);
      const box = await nodeContainer.boundingBox();
      expect(box).not.toBeNull();
      expect(Math.round(box.height)).toBe(128);
    }

    // 4. Verify central rail position (top: 64px)
    const rail = page.locator('.studio-progress-pro .rail');
    const railTop = await rail.evaluate(el => window.getComputedStyle(el).top);
    expect(railTop).toBe('64px');

    // 5. Verify Post 4 & 5 SVG branch connectors exist and have height 128
    const p4Svg = page.locator('#p4-branch-svg');
    await expect(p4Svg).toHaveAttribute('viewBox', '0 0 140 128');
    const p5Svg = page.locator('#p5-branch-svg');
    await expect(p5Svg).toHaveAttribute('viewBox', '0 0 140 128');

    // 6. Verify top satellites: label C1/C2 is placed ABOVE the circle
    const p4TopItems = page.locator('#post4-satellites-top .satellite-item');
    const topCount = await p4TopItems.count();
    expect(topCount).toBe(2);
    
    for (let i = 0; i < topCount; i++) {
      const item = p4TopItems.nth(i);
      const firstChildClass = await item.evaluate(el => el.firstElementChild.className);
      const secondChildClass = await item.evaluate(el => el.lastElementChild.className);
      expect(firstChildClass).toContain('satellite-name');
      expect(secondChildClass).toContain('satellite-dot');
    }

    // 7. Verify bottom satellites: circle is placed ABOVE label C3/C4
    const p4BottomItems = page.locator('#post4-satellites-bottom .satellite-item');
    const bottomCount = await p4BottomItems.count();
    expect(bottomCount).toBe(2);

    for (let i = 0; i < bottomCount; i++) {
      const item = p4BottomItems.nth(i);
      const firstChildClass = await item.evaluate(el => el.firstElementChild.className);
      const secondChildClass = await item.evaluate(el => el.lastElementChild.className);
      expect(firstChildClass).toContain('satellite-dot');
      expect(secondChildClass).toContain('satellite-name');
    }

    // 8. Capture screenshot at Post 4 active (4 clips)
    await page.screenshot({ path: path.join(__dirname, 'stepper_post4_verified.png') });
  });

  test('Simulation across all stages 1 to 6', async ({ page }) => {
    await page.goto(protoUrl);

    // Jump to Stage 1
    await page.click('#sim-btn-1');
    await expect(page.locator('#post-1')).toHaveClass(/current/);
    expect(await page.locator('#post-1 .dot-text').textContent()).toContain('%');

    // Jump to Stage 2
    await page.click('#sim-btn-2');
    await expect(page.locator('#post-1')).toHaveClass(/done/);
    await expect(page.locator('#post-2')).toHaveClass(/current/);

    // Jump to Stage 3
    await page.click('#sim-btn-3');
    await expect(page.locator('#post-2')).toHaveClass(/done/);
    await expect(page.locator('#post-3')).toHaveClass(/current/);

    // Jump to Stage 4 (Branches active)
    await page.click('#sim-btn-4');
    await expect(page.locator('#post-4')).toHaveClass(/current/);
    const p4DoneGreenSatellites = page.locator('#post-4 .satellite-item.done-green');
    expect(await p4DoneGreenSatellites.count()).toBe(2);

    // Jump to Stage 5 (Subs active)
    await page.click('#sim-btn-5');
    await expect(page.locator('#post-4')).toHaveClass(/done-green/);
    await expect(page.locator('#post-5')).toHaveClass(/current/);

    // Jump to Stage 6 (Completed)
    await page.click('#sim-btn-6');
    await expect(page.locator('#post-4')).toHaveClass(/done-green/);
    await expect(page.locator('#post-5')).toHaveClass(/done-green/);
    await expect(page.locator('#post-6')).toHaveClass(/done-green/);

    // Capture screenshot at Stage 6 complete
    await page.screenshot({ path: path.join(__dirname, 'stepper_stage6_complete.png') });
  });

  test('Toggle 3 clips vs 4 clips branching', async ({ page }) => {
    await page.goto(protoUrl);

    // Switch to 3 clips
    await page.click('#clip-toggle-3');
    await expect(page.locator('#clip-toggle-3')).toHaveClass(/active/);
    
    // In 3 clips: top wing has 2 satellites (C1, C2), bottom wing has 1 satellite (C3)
    const p4Top3 = page.locator('#post4-satellites-top .satellite-item');
    expect(await p4Top3.count()).toBe(2);
    const p4Bottom3 = page.locator('#post4-satellites-bottom .satellite-item');
    expect(await p4Bottom3.count()).toBe(1);

    // Switch back to 4 clips
    await page.click('#clip-toggle-4');
    await expect(page.locator('#clip-toggle-4')).toHaveClass(/active/);
    const p4Top4 = page.locator('#post4-satellites-top .satellite-item');
    expect(await p4Top4.count()).toBe(2);
    const p4Bottom4 = page.locator('#post4-satellites-bottom .satellite-item');
    expect(await p4Bottom4.count()).toBe(2);

    await page.screenshot({ path: path.join(__dirname, 'stepper_3clips_verified.png') });
  });

  test('Verify 8-clip dynamic layout and fanned-out branch curves (User Case)', async ({ page }) => {
    await page.goto(protoUrl);

    // Switch to 8 clips (the user's scenario)
    await page.click('#clip-toggle-8');
    await expect(page.locator('#clip-toggle-8')).toHaveClass(/active/);

    // 1. Top wing must have 4 satellites (C1, C2, C3, C4)
    const topItems = page.locator('#post4-satellites-top .satellite-item');
    await expect(topItems).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      expect(await topItems.nth(i).locator('.satellite-name').textContent()).toBe(`C${i + 1}`);
    }

    // 2. Bottom wing must have 4 satellites (C5, C6, C7, C8)
    const bottomItems = page.locator('#post4-satellites-bottom .satellite-item');
    await expect(bottomItems).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      expect(await bottomItems.nth(i).locator('.satellite-name').textContent()).toBe(`C${i + 5}`);
    }

    // 3. Post 4 SVG must have 8 distinct paths connecting from center (X=70) to distinct X targets
    const paths = page.locator('#p4-branch-svg path');
    await expect(paths).toHaveCount(8);

    const pathDList = await paths.evaluateAll(els => els.map(el => el.getAttribute('d')));
    
    // Top 4 paths should connect from main circle to X = 28, 56, 84, 112
    const expectedTopX = [28, 56, 84, 112];
    for (let i = 0; i < 4; i++) {
      expect(pathDList[i]).toContain(`70,46`);
      expect(pathDList[i]).toContain(`${expectedTopX[i]},35`);
    }

    // Bottom 4 paths should connect from main circle to X = 28, 56, 84, 112
    const expectedBottomX = [28, 56, 84, 112];
    for (let i = 0; i < 4; i++) {
      expect(pathDList[4 + i]).toContain(`70,82`);
      expect(pathDList[4 + i]).toContain(`${expectedBottomX[i]},93`);
    }

    // 4. Capture screenshot of 8-clip branched pipeline
    await page.screenshot({ path: path.join(__dirname, '..', 'test-results', 'stepper_8clips_verified.png') });
  });

  test('Verify 6-clip dynamic layout', async ({ page }) => {
    await page.goto(protoUrl);

    // Switch to 6 clips
    await page.click('#clip-toggle-6');
    await expect(page.locator('#clip-toggle-6')).toHaveClass(/active/);

    const topItems = page.locator('#post4-satellites-top .satellite-item');
    await expect(topItems).toHaveCount(3);

    const bottomItems = page.locator('#post4-satellites-bottom .satellite-item');
    await expect(bottomItems).toHaveCount(3);

    const paths = page.locator('#p4-branch-svg path');
    await expect(paths).toHaveCount(6);

    await page.screenshot({ path: path.join(__dirname, '..', 'test-results', 'stepper_6clips_verified.png') });
  });
});
