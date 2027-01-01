import { expect, Page, test } from '@playwright/test';

async function signIn(page: Page, role: string, path: string) {
  await page.goto(path);
  await page.getByLabel('Desk').selectOption(role);
  await page.getByLabel('Password').fill(process.env[`${role.toUpperCase()}_PASSWORD`]!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}
const show = `e2e-${Date.now().toString(36)}`;

test('director opens and queues; operator records from a separate browser; director sees it live', async ({ browser }) => {
  const director = await (await browser.newContext()).newPage();
  const operator = await (await browser.newContext()).newPage();
  await signIn(director, 'director', `/stage/${show}`);
  await director.getByRole('button', { name: 'Open show' }).click();
  await director.getByRole('button', { name: 'Queue target' }).click();
  await expect(director.getByText(/Pending instruction/)).toBeVisible();
  await signIn(operator, 'operator', `/stage/${show}`);
  await operator.getByRole('button', { name: 'Full execution' }).click();
  await expect(director.getByText(/Beat 1 of/)).toBeVisible({ timeout: 10_000 });
});

test('a pinned historical view stays pinned, disables commands and survives reload', async ({ page }) => {
  await signIn(page, 'critic', `/stage/${show}?v=2`);
  await expect(page.getByText('PINNED v2')).toBeVisible();
  await expect(page.getByText(/commands are disabled/)).toBeVisible();
  await page.reload();
  await expect(page.getByText('PINNED v2')).toBeVisible();
  await page.getByRole('button', { name: 'Go live' }).click();
  await expect(page.getByText('LIVE', { exact: true })).toBeVisible();
});

test('private preview leaves the version unchanged and sign-out returns to the login form', async ({ page }) => {
  await signIn(page, 'director', `/stage/${show}`);
  const heading = page.getByRole('heading', { name: /Show/ });
  const before = await heading.textContent();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByText('PREVIEW ONLY')).toBeVisible();
  await expect(heading).toHaveText(before!);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
});

test('a wall mark names its cubes and replay shows the totals of the chosen beat', async ({ page }) => {
  await signIn(page, 'critic', `/stage/${show}`);
  await page
    .locator('.stagebox')
    .getByRole('button', { name: /^Salt wall pixel \d dark/ })
    .first()
    .click();
  await expect(page.getByText(/Wall mark \d: now made by/)).toBeVisible();
  await page.getByRole('button', { name: 'Step back' }).click();
  await expect(page.locator('.beatline')).toContainText('Beat 0');
  await expect(page.locator('.beatline')).toContainText('Energy 0');
});

test('director moves a cue, sees the failure, accepts the concession and opens the linked show', async ({ page }) => {
  const name = `${show}-mat`;
  await signIn(page, 'director', '/editor');
  await page.getByRole('button', { name: 'orbit', exact: true }).click();
  await page.getByLabel('Beat').first().fill('1');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save new score' }).click();
  await page.getByRole('button', { name: 'Smallest concession' }).click();
  await page.getByRole('button', { name: 'Accept the concession' }).click({ timeout: 30_000 });
  await page.getByRole('link', { name: /Open the new show/ }).click();
  await expect(page.getByText(`revised from ${name}`)).toBeVisible();
  await page.getByRole('button', { name: 'Open show' }).click();
  await expect(page.getByText(/Beat 0 of/)).toBeVisible();
});

test('the light theme is remembered after a reload', async ({ page }) => {
  await signIn(page, 'critic', '/studio');
  await page.getByRole('button', { name: 'Light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('button', { name: 'Dark mode' })).toBeVisible();
});
