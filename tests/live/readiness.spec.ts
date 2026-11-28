import { test, expect } from '@playwright/test';
test.beforeAll(() => {
  if (!process.env.MX_STORAGE_STATE)
    throw new Error(
      'BLOCKED: authorized MX_STORAGE_STATE has not been configured.',
    );
  if (!process.env.MX_BUILD)
    throw new Error('BLOCKED: deployed MX_BUILD required.');
  if (!process.env.MX_READY_TEST_ID)
    throw new Error('BLOCKED: observed MX_READY_TEST_ID required.');
});
// Actual MX access check, not acceptance coverage. Missing access fails visibly rather than skipping green.
test('MX authenticated collaboration readiness @smoke', async ({
  page,
}, info) => {
  const response = await page.goto(
    'https://qa-dev.panviva.io/portal/t/vivabank/collaboration',
    { waitUntil: 'domcontentloaded' },
  );
  expect(response?.status()).toBeLessThan(400);

  if (page.url().startsWith('https://dev.login.panviva.io/')) {
    throw new Error(
      'BLOCKED: MX_STORAGE_STATE is expired or unauthenticated. Run `npm run auth`, sign in manually, and retry.',
    );
  }

  await expect(page).toHaveURL(
    /https:\/\/qa-dev\.panviva\.io\/portal\/t\/vivabank\/collaboration/,
  );

  await expect(
    page.getByTestId(process.env.MX_READY_TEST_ID!).first(),
  ).toBeVisible({ timeout: 15000 });
  await info.attach('build', {
    body: JSON.stringify({
      build: process.env.MX_BUILD,
      kind: 'readiness-only',
    }),
    contentType: 'application/json',
  });
});
