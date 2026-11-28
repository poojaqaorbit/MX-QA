import { test, expect } from '../fixtures/local.js';
import { draftSource } from '../../src/epic.js';
import { TestRail } from '../../src/testrail.js';
import { Jira } from '../../src/jira.js';
import { Journal, hash, fingerprint } from '../../src/core.js';
import { fileDefects } from '../../src/workflow.js';
import type {
  Report,
  TestResult,
  RemoteItem,
  Source,
} from '../../src/types.js';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Real browser + local fixture. Jira/TestRail responses and defects are MOCKED; no external writes.
test('LOCAL browser workflow: requirement → case → browser → result → duplicate-safe mock defect', async ({
  page,
  service,
  session,
  runId,
}, info) => {
  const raw = {
    issueKey: 'LOCAL-1',
    title: 'Synthetic fixture submission',
    description: 'Local contract only',
    acceptanceText:
      'AC 1 - Persist synthetic feedback\nGiven an authenticated synthetic viewer\nWhen Details is submitted\nThen the saved marker appears and the API retains the Details',
    updated: 'fixture-v1',
    comments: [],
  };
  const source: Source = { ...raw, sourceRevision: hash(raw) };
  const plan = draftSource(source);
  // draftSource creates review-pending cases by default. This fixture exercises
  // the successful publish path, so explicitly approve its synthetic case.
  plan.cases[0] = { ...plan.cases[0], reviewed: true };
  expect(plan.cases).toHaveLength(1);
  const journal = await new Journal(
    path.join(
      await mkdtemp(path.join(tmpdir(), 'mx-workflow-')),
      'journal.json',
    ),
  ).load();
  const cases: RemoteItem[] = [];
  const results: Record<string, unknown>[] = [];
  const tr = new TestRail({
    TESTRAIL_BASE_URL: 'https://mock.testrail.example',
    TESTRAIL_EMAIL: 'synthetic',
    TESTRAIL_API_KEY: 'synthetic',
    TESTRAIL_SECTION_ID: '10',
    TESTRAIL_TEMPLATE_ID: '1',
    TESTRAIL_PASSED_STATUS: '1',
    TESTRAIL_FAILED_STATUS: '5',
  });
  tr.inspect = async () => ({
    suite: { id: 64809, project_id: 8 },
    sections: [{ id: 10 }],
    templates: [{ id: 1 }],
    fields: ['custom_preconds', 'custom_steps', 'custom_expected'].map(
      (system_name) => ({ system_name }),
    ),
  });
  tr.list = async () => cases;
  tr.call = async (route, body) => {
    if (route.startsWith('add_case/')) {
      const record = { ...(body as object), id: 101, section_id: 10 };
      cases.push(record);
      return record;
    }
    if (route === 'add_run/8') return { id: 200 };
    if (route === 'get_statuses')
      return [
        { id: 1, name: 'passed' },
        { id: 5, name: 'failed' },
      ];
    if (route.startsWith('add_result_for_case/')) {
      results.push(body as Record<string, unknown>);
      return { id: 300 };
    }
    throw new Error(`Unexpected MOCK TestRail route ${route}`);
  };
  const mapping = await tr.publish(plan, journal);
  await page.context().addCookies((await session.storageState()).cookies);
  await page.goto(`${service.url}/?run=${runId}`);
  await page.getByLabel('Details').fill('Synthetic workflow coverage');
  await page.getByRole('button', { name: 'Submit feedback' }).click();
  await expect(page.getByRole('status')).toHaveText(/^Saved /);
  const records = await (
    await session.get(`/fixture/feedback?run=${runId}`)
  ).json();
  expect(records[0].details).toBe('Synthetic workflow coverage');
  const result: TestResult = {
    issueKey: plan.issueKey,
    caseId: plan.cases[0].id,
    title: plan.cases[0].title,
    acIds: ['AC1'],
    expected: plan.cases[0].expected,
    steps: plan.cases[0].steps,
    build: 'LOCAL-FIXTURE-NOT-MX',
    oracleVerified: true,
    sourceCurrent: true,
    attempts: [{ kind: 'pass' }],
    evidence: [],
    status: 'passed',
  };
  const report: Report = {
    runId,
    issueKey: plan.issueKey,
    sourceRevision: plan.sourceRevision,
    environment: 'local-synthetic-fixture',
    build: result.build,
    results: [result],
    counts: { passed: 1, failed: 0, blocked: 0, skipped: 0 },
  };
  await tr.publishResults(report, mapping, journal);
  expect(results[0].status_id).toBe(1);
  // Inject a local oracle mismatch twice to exercise defect classification/publication. Never an MX bug.
  const evidence: string[] = [];
  for (let i = 0; i < 2; i++) {
    const observed = await page.getByRole('status').innerText();
    expect(observed).not.toBe('INJECTED-FAILURE');
    const file = info.outputPath(`injected-${i}.png`);
    await page.screenshot({ path: file });
    evidence.push(file);
    await info.attach(`synthetic-failure-${i}`, {
      path: file,
      contentType: 'image/png',
    });
  }
  const failed: TestResult = {
    ...result,
    status: 'failed',
    classification: 'product-mismatch',
    observed: 'Deliberately injected mismatch on local fixture only',
    evidence,
    attempts: [
      { kind: 'assertion', signature: 'injected' },
      { kind: 'assertion', signature: 'injected' },
    ],
  };
  const jira = new Jira({
    JIRA_BASE_URL: 'https://mock.jira.example',
    JIRA_EMAIL: 'synthetic',
    JIRA_API_TOKEN: 'synthetic',
  });
  jira.assertCurrent = async () => {};
  let bug: { key: string } | null = null;
  let creations = 0;
  jira.findDefect = async (marker) => {
    expect(marker).toBe(fingerprint(plan.issueKey, result.caseId));
    return bug;
  };
  jira.createDefect = async () => {
    creations++;
    bug = { key: 'LOCAL-BUG-1' };
    return bug;
  };
  const defectReport = {
    ...report,
    results: [failed],
    counts: { passed: 0, failed: 1, blocked: 0, skipped: 0 },
  };
  expect(
    (
      await fileDefects(defectReport, plan, jira, journal, {
        apply: true,
        enabled: true,
      })
    )[0].action,
  ).toBe('created');
  expect(
    (
      await fileDefects(defectReport, plan, jira, journal, {
        apply: true,
        enabled: true,
      })
    )[0].action,
  ).toBe('linked-existing');
  expect(creations).toBe(1);
  await info.attach('workflow-record', {
    body: JSON.stringify({
      source: 'synthetic contract',
      mapping,
      browserPersistence: 'passed',
      mockResults: results.length,
      mockDefects: creations,
      liveWrites: 0,
    }),
    contentType: 'application/json',
  });
});
