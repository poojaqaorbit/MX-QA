import { test, expect } from '../fixtures/local.js';
import { FeedbackFixture } from '../pages/feedback-fixture.js';
test('LOCAL fixture: UI create then API persistence @smoke', async ({
  page,
  service,
  session,
  runId,
}) => {
  await page.context().addCookies((await session.storageState()).cookies);
  await page.goto(`${service.url}/?run=${runId}`);
  await new FeedbackFixture(page).submit('Synthetic local regression');
  await expect(page.getByRole('status')).toHaveText(/^Saved /);
  const rows = await (
    await session.get(`/fixture/feedback?run=${runId}`)
  ).json();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    details: 'Synthetic local regression',
    status: 'New',
    run: runId,
  });
  await page.reload();
  expect(
    await (await session.get(`/fixture/feedback/${rows[0].id}`)).json(),
  ).toEqual(rows[0]);
});
test('LOCAL fixture: empty details rejected without creating data @smoke', async ({
  page,
  service,
  session,
  runId,
}) => {
  await page.context().addCookies((await session.storageState()).cookies);
  await page.goto(`${service.url}/?run=${runId}`);
  await new FeedbackFixture(page).submit('');
  await expect(page.getByRole('alert')).toHaveText(
    'Details and synthetic run namespace required',
  );
  expect(
    await (await session.get(`/fixture/feedback?run=${runId}`)).json(),
  ).toEqual([]);
});
