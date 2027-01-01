// node scripts/screenshots.mjs : plays one full show through the browser and captures every view in docs/screenshots.
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const out = 'docs/screenshots';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const errors = [];
const show = process.argv[2] ?? `demo-${Date.now().toString(36)}`;
async function desk(role, size = { width: 1280, height: 860 }) {
  const page = await (await browser.newContext({ viewport: size })).newPage();
  page.on('pageerror', (e) => errors.push(`${role}: ${e.message}`));
  await page.goto(`${BASE}/stage/${show}`);
  return page;
}
async function signIn(page, role) {
  await page.getByLabel('Desk').selectOption(role);
  await page.getByLabel('Password').fill(process.env[`${role.toUpperCase()}_PASSWORD`]);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Sign out' }).waitFor();
}
const shot = async (page, name, full = true) => {
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(1300);
  await page.evaluate(() => document.querySelectorAll('.banner').forEach((b) => (b.style.visibility = 'hidden')));
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: full });
};
const d = await desk('director');
await shot(d, '01-login', false);
await signIn(d, 'director');
const o = await desk('operator');
await signIn(o, 'operator');
const c = await desk('critic');
await signIn(c, 'critic');
await d.getByRole('button', { name: 'Open show' }).click();
await d.getByText(/Beat 0 of/).waitFor();
await shot(d, '02-director-live');
await d.getByRole('button', { name: 'Preview', exact: true }).click();
await d.getByText('PREVIEW ONLY').waitFor();
await d.waitForTimeout(1200);
await d.locator('.preview').screenshot({ path: `${out}/03-private-preview.png` });
const beats = (await d.locator('.timeline button').count()) - 1;
for (let b = 1; b <= beats; b++) {
  await d.getByRole('button', { name: 'Queue target' }).click();
  await o.getByText(/Pending instruction/).waitFor();
  if (b === 1) await shot(o, '04-operator-pending', false);
  const stall = o.getByRole('button', { name: /stalled$/ });
  if (b === 1 && (await stall.count())) await stall.first().click();
  else await o.getByRole('button', { name: 'Full execution' }).click();
  await d.getByText(`Beat ${b} of`).waitFor();
  if (b === 1) {
    await d.waitForTimeout(1200);
    await d.locator('.stagebox').screenshot({ path: `${out}/05-stall-recorded.png` });
  }
}
await d.getByRole('button', { name: 'Submit for review' }).click();
await c.getByRole('button', { name: 'Verify and publish' }).click({ timeout: 15000 });
await c.getByText('can no longer change').waitFor({ timeout: 30000 });
await shot(c, '06-published');
const go = async (path, name, wait, before) => {
  await c.goto(BASE + path);
  await c.getByText(wait).first().waitFor({ timeout: 40000 });
  if (before) await before();
  await shot(c, name);
};
await go(`/stage/${show}?v=2`, '07-pinned-version', 'PINNED v2');
await go('/policy/orbit', '08-policy', 'Choose an outcome');
await go(`/journal/${show}`, '09-journal', 'Every accepted decision');
await go('/studio', '10-caretaker', 'Two exposures', () => c.getByRole('button', { name: 'A moves', exact: true }).click());
await go('/lab', '11-lighting-lab', 'Calibration');
const name = `matinee-${Date.now().toString(36)}`;
await d.goto(`${BASE}/editor`);
await d.getByRole('button', { name: 'orbit', exact: true }).click();
await d.getByLabel('Beat').first().fill('1');
await d.getByLabel('Name', { exact: true }).fill(name);
await d.getByRole('button', { name: 'Save new score' }).click();
await d.getByRole('button', { name: 'Smallest concession' }).click();
await d.getByRole('button', { name: 'Accept the concession' }).waitFor({ timeout: 100000 });
await shot(d, '12-smallest-concession');
await go(`/policy/${name}`, '13-impossible-score', 'Why it fails');
const phone = await desk('critic', { width: 390, height: 844 });
await signIn(phone, 'critic');
await phone.getByText(/Beat \d of/).waitFor();
await shot(phone, '14-phone', false);
const wide = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
console.log('show', show, '| page errors', errors, '| phone overflow px', wide);
await browser.close();
