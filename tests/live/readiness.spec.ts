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
  const collaboration = new URL(
    'https://qa-dev.panviva.io/portal/t/vivabank/collaboration',
  );
  const response = await page.goto(collaboration.href, {
    waitUntil: 'domcontentloaded',
  });
  expect(response?.status()).toBeLessThan(400);

  const target = page.getByTestId(process.env.MX_READY_TEST_ID!).first();
  let signIn = false;
  await expect
    .poll(
      async () => {
        const current = new URL(page.url());
        signIn = current.origin === 'https://dev.login.panviva.io';
        if (signIn) return true;
        return (
          current.origin === collaboration.origin &&
          (current.pathname === collaboration.pathname ||
            current.pathname.startsWith(`${collaboration.pathname}/`)) &&
          (await target.isVisible())
        );
      },
      {
        timeout: 15000,
        message:
          'The authenticated collaboration surface must show the configured readiness target',
      },
    )
    .toBe(true);

  if (signIn) {
    throw new Error(
      'BLOCKED: MX_STORAGE_STATE is expired or unauthenticated. Run `npm run auth`, sign in manually, and retry.',
    );
  }

  await info.attach('build', {
    body: JSON.stringify({
      build: process.env.MX_BUILD,
      kind: 'readiness-only',
    }),
    contentType: 'application/json',
  });
});
