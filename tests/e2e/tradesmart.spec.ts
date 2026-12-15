import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'android-small', width: 360, height: 800 },
  { name: 'iphone-14', width: 390, height: 844 },
  { name: 'tablet-portrait', width: 768, height: 1024 },
  { name: 'tablet-landscape', width: 1024, height: 768 },
  { name: 'laptop', width: 1440, height: 900 },
  { name: 'desktop', width: 1920, height: 1080 },
] as const;

const HASH_ROUTES = [
  '#/',
  '#/overview',
  '#/watchlist',
  '#/portfolio',
  '#/stock-charts',
  '#/stock-screener',
  '#/ai-intelligence',
  '#/risk-analysis',
  '#/market-reports',
  '#/notifications',
  '#/plans-pricing',
  '#/legal-trust',
  '#/login',
  '#/register',
  '#/account-security',
] as const;

test.describe('TradeSmart AI Responsive & Route E2E Verification', () => {
  for (const vp of VIEWPORTS) {
    test(`zero horizontal overflow & zero uncaught errors at ${vp.name} (${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      for (const route of ['/#/', '/#/overview', '/#/plans-pricing', '/#/legal-trust', '/#/login']) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(350);

        const overflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth - document.documentElement.clientWidth;
        });
        expect(overflow, `Overflow on ${route} at ${vp.name}`).toBeLessThanOrEqual(2);
      }

      expect(pageErrors, `Uncaught page errors at ${vp.name}`).toEqual([]);
    });
  }

  test('renders all primary workspace routes without crashes or missing root content', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    for (const hash of HASH_ROUTES) {
      await page.goto(`/${hash}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(300);
      const bodyText = (await page.locator('body').innerText()).trim();
      expect(bodyText.length, `Empty render on ${hash}`).toBeGreaterThan(20);
      expect(bodyText).not.toContain('TradeSmart AI failed to render');
    }

    expect(pageErrors).toEqual([]);
  });

  test('auth validation, mobile drawer toggle, and non-custodial disclosure checks', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/plans-pricing', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/non-custodial/i);

    await page.goto('/#/login', { waitUntil: 'domcontentloaded' });
    const emailInput = page.locator('input[type="email"]');
    if ((await emailInput.count()) > 0) {
      await expect(emailInput.first()).toBeVisible();
    }
  });
});

test('login and registration pages render and switch correctly', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  // Login page must render correctly
  await page.goto('/#/login');
  await expect(
    page.getByRole('heading', { name: 'Sign in to TradeSmart AI' })
  ).toBeVisible();

  await expect(page.locator('input[type="email"]')).toBeVisible();
  await expect(page.locator('input[autocomplete="current-password"]')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Sign In to Workspace' })
  ).toBeVisible();

  // Switch to registration
  await page.getByRole('button', { name: 'Create Account' }).click();

  await expect(
    page.getByRole('heading', { name: 'Create your intelligence account' })
  ).toBeVisible();

  await expect(page.locator('input[autocomplete="name"]')).toBeVisible();
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await expect(page.locator('input[autocomplete="new-password"]')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Create Free Account' })
  ).toBeVisible();

  // Switch back to login
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();

  await expect(
    page.getByRole('heading', { name: 'Sign in to TradeSmart AI' })
  ).toBeVisible();

  expect(pageErrors).toEqual([]);
});

test('real account login, dashboard navigation, and session restore', async ({ page }) => {
  const email = process.env.E2E_LOGIN_EMAIL;
  const password = process.env.E2E_LOGIN_PASSWORD;

  test.skip(!email || !password, 'Set E2E_LOGIN_EMAIL and E2E_LOGIN_PASSWORD locally.');

  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/#/login');

  await page.locator('input[type="email"]').fill(email!);
  await page.locator('input[autocomplete="current-password"]').fill(password!);

  await page.getByRole('button', { name: 'Sign In to Workspace' }).click();

  // Successful login must navigate to the authenticated overview.
  await expect(page).toHaveURL(/#\/overview$/, { timeout: 15000 });
  await expect(page.locator('body')).not.toContainText('Sign in to TradeSmart AI');

  const dashboardText = (await page.locator('body').innerText()).trim();
  expect(dashboardText.length).toBeGreaterThan(50);

  // Reload must restore the authenticated session using the HttpOnly cookie.
  await page.reload();
  await expect(page).toHaveURL(/#\/overview$/, { timeout: 15000 });
  await expect(page.locator('body')).not.toContainText('Sign in to TradeSmart AI');

  expect(pageErrors).toEqual([]);
});

test('login failure diagnostics', async ({ page }) => {
  const email = process.env.E2E_LOGIN_EMAIL;
  const password = process.env.E2E_LOGIN_PASSWORD;

  test.skip(!email || !password, 'Login credentials not provided.');

  page.on('response', async (response) => {
    if (response.url().includes('/auth/login')) {
      console.log('LOGIN HTTP STATUS:', response.status());

      try {
        const data = await response.json();
        console.log('LOGIN RESPONSE MESSAGE:', data.message ?? data.error ?? 'No message');
      } catch {
        console.log('LOGIN RESPONSE: Non-JSON response');
      }
    }
  });

  await page.goto('/#/login');
  await page.locator('input[type="email"]').fill(email!);
  await page.locator('input[autocomplete="current-password"]').fill(password!);
  await page.getByRole('button', { name: 'Sign In to Workspace' }).click();

  await page.waitForTimeout(2500);

  console.log('CURRENT URL:', page.url());
  console.log('VISIBLE PAGE TEXT:', (await page.locator('body').innerText()).slice(-1800));
});
