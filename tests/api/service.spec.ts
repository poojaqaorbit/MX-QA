import { test, expect } from '../fixtures/local.js';
test('LOCAL HTTP: create persists Details and New status @smoke', async ({
  session,
  runId,
}) => {
  const response = await session.post('/fixture/feedback', {
    data: { run: runId, details: 'Synthetic API verification' },
  });
  expect(response.status()).toBe(201);
  const item = await response.json();
  expect(
    await (await session.get(`/fixture/feedback/${item.id}`)).json(),
  ).toEqual({
    id: item.id,
    run: runId,
    details: 'Synthetic API verification',
    status: 'New',
  });
});
test('LOCAL HTTP: invalid Details rejected without mutation @smoke', async ({
  session,
  runId,
}) => {
  expect(
    (
      await session.post('/fixture/feedback', {
        data: { run: runId, details: '' },
      })
    ).status(),
  ).toBe(422);
  expect(
    await (await session.get(`/fixture/feedback?run=${runId}`)).json(),
  ).toEqual([]);
});
test('LOCAL HTTP: anonymous authentication denied @smoke', async ({
  request,
  service,
}) => {
  const response = await request.get(
    `${service.url}/fixture/feedback?run=mx-local-anonymous`,
  );
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({
    error: 'Synthetic session required',
  });
});
test('LOCAL HTTP: cleanup checks ownership and removes only owned data', async ({
  session,
  runId,
}) => {
  const created = await session.post('/fixture/feedback', {
    data: { run: runId, details: 'Owned data' },
  });
  expect(created.status()).toBe(201);
  const record = await created.json();
  expect(
    (
      await session.delete(
        `/fixture/feedback/${record.id}?run=mx-local-foreign`,
      )
    ).status(),
  ).toBe(403);
  expect((await session.get(`/fixture/feedback/${record.id}`)).status()).toBe(
    200,
  );
  expect(
    (
      await session.delete(`/fixture/feedback/${record.id}?run=${runId}`)
    ).status(),
  ).toBe(200);
  expect((await session.get(`/fixture/feedback/${record.id}`)).status()).toBe(
    404,
  );
});
