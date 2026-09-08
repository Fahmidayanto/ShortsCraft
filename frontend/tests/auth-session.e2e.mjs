import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.AUTH_BASE_URL || 'http://localhost:5175';
const email = `auth-e2e-${randomUUID()}@example.com`;
const password = randomUUID();
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
try {
  await page.goto(`${base}/#/sign-up`);
  await page.getByLabel('Your name', { exact: true }).fill('Studio Test');
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.waitForURL('**/#app');
  assert.equal((await (await context.request.get(`${base}/api/me`)).json()).user.name, 'Studio Test');
  const cookie = (await context.cookies()).find(c => c.name === 'shortscraft_session');
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.sameSite, 'Strict');
  assert.equal(await page.evaluate(() => localStorage.getItem('shortscraft_auth')), null);
  await page.reload();
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/#/sign-in');
  assert.equal((await context.request.get(`${base}/api/me`)).status(), 401);
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Sign in to your studio' }).click();
  await page.waitForURL('**/#app');
  assert.ok((await context.cookies()).find(c => c.name === 'shortscraft_session').expires > Date.now() / 1000 + 29 * 86400);
  console.log('PASS: browser sign-up, database profile, HttpOnly cookie, reload persistence, logout, returning login, remember me.');
} finally {
  await browser.close();
  // Only this generated fixture is removed; its sessions/credential cascade.
  execFileSync('docker', ['exec', 'shortscraft-web-backend', 'python', '-c',
    'import sys, hashlib; from dotenv import load_dotenv; load_dotenv("/app/.env"); import psycopg; email=sys.argv[1]; assert email.startswith("auth-e2e-") and email.endswith("@example.com"); c=psycopg.connect(); c.execute("DELETE FROM users WHERE email = %s", (email,)); c.execute("DELETE FROM password_attempts WHERE email_hash = %s", (hashlib.sha256(email.encode()).hexdigest(),)); c.commit(); c.close()', email], { stdio: 'pipe' });
}
