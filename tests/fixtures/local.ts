import { test as base, expect, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { startSyntheticService } from './synthetic-service.js';
export const test = base.extend<{
  service: { url: string };
  runId: string;
  session: APIRequestContext;
}>({
  service: async ({}, use) => {
    const service = await startSyntheticService();
    try {
      await use(service);
    } finally {
      await service.close();
    }
  },
  runId: async ({}, use) => {
    await use(`mx-local-${randomUUID()}`);
  },
  session: async ({ playwright, service, runId }, use) => {
    const api = await playwright.request.newContext({ baseURL: service.url });
    expect((await api.post('/fixture/session')).ok()).toBeTruthy();
    try {
      await use(api);
    } finally {
      const records = (await (
        await api.get(`/fixture/feedback?run=${runId}`)
      ).json()) as { id: string }[];
      for (const record of records)
        expect(
          (
            await api.delete(`/fixture/feedback/${record.id}?run=${runId}`)
          ).status(),
        ).toBe(200);
      expect(
        await (await api.get(`/fixture/feedback?run=${runId}`)).json(),
      ).toEqual([]);
      await api.dispose();
    }
  },
});
export { expect };
