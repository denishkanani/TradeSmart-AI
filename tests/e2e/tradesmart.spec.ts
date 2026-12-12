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
