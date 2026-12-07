import type {
  Plan,
  TestResult,
  Source,
  Bindings,
  RunnerTools,
  RemoteItem,
} from '../src/types.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  readJSON,
  validatePlan,
  coverage,
  Journal,
  defectEligible,
} from '../src/core.js';
import { HttpClient } from '../src/http.js';
import { TestRail } from '../src/testrail.js';
import { Jira } from '../src/jira.js';
import { generate } from '../src/generate.js';
import {
  playwrightDraft,
  suggestPlaywrightChecks,
} from '../src/playwright-draft.js';
import { runPlan, validateBindings } from '../src/runner.js';
import { fileDefects } from '../src/workflow.js';

const plan: Plan = {
  schemaVersion: 1,
  issueKey: 'PANV-63279',
  sourceRevision: 'rev1',
  acceptanceCriteria: [{ id: 'AC1', text: 'Correct title' }],
  cases: [
    {
      id: 'title',
      title: 'Correct title',
      acIds: ['AC1'],
      preconditions: 'QA fixture',
      steps: ['Open view'],
      expected: 'Correct title',
      readiness: 'ready',
      reviewed: true,
    },
  ],
};
const env = {
  MX_BASE_URL: 'https://qa-dev.panviva.io',
  MX_BUILD: 'test-build',
  MX_SYNTHETIC_DATA: 'true',
};
const goodResult: TestResult = {
  expected: 'Correct title',
  steps: ['Open view'],
  issueKey: plan.issueKey,
  caseId: 'title',
  title: 'Title',
  status: 'failed',
  classification: 'product-mismatch',
  oracleVerified: true,
  sourceCurrent: true,
  acIds: ['AC1'],
  build: 'build1',
  evidence: ['a.png'],
  attempts: [
    { kind: 'assertion', signature: 'same' },
    { kind: 'assertion', signature: 'same' },
  ],
};
const makeJournal = async () =>
  new Journal(
    path.join(await mkdtemp(path.join(tmpdir(), 'mx-test-')), 'journal.json'),
  ).load();

void test('seed maps all eight ACs and has no executed claims', async () => {
  const p = validatePlan(await readJSON('examples/PANV-63279.plan.json'));
  const rows = coverage(p);
  assert.equal(rows.length, 8);
  assert(
    rows.every((r) => r.cases.length && r.status === 'mapped-not-executed'),
  );
  assert.equal(p.cases.length, 10);
  assert.equal(
    p.cases.find((c) => c.acIds.includes('AC6'))?.readiness,
    'needs-clarification',
  );
});
void test('unknown ACs and duplicate case IDs are rejected', () => {
  const bad = structuredClone(plan);
  bad.cases[0].acIds = ['AC99'];
  assert.throws(() => validatePlan(bad), /Unknown AC/);
  const dup = structuredClone(plan);
  dup.cases.push(dup.cases[0]);
  assert.throws(() => validatePlan(dup), /duplicate/);
});
void test('uncovered requirements are gaps, not bugs', () => {
  const p = structuredClone(plan);
  p.acceptanceCriteria.push({ id: 'AC2', text: 'Missing' });
  assert.equal(coverage(p)[1].status, 'coverage-gap');
  assert.equal(defectEligible({ status: 'blocked' }), false);
});
void test('journal prevents duplicate successful writes', async () => {
  const j = await makeJournal();
  let calls = 0;
  const fn = async () => ({ id: ++calls });
  await j.mutation('one', fn);
  await j.mutation('one', fn);
  assert.equal(calls, 1);
});
void test('uncertain mutation is never blindly retried', async () => {
  const j = await makeJournal();
  let calls = 0;
  await assert.rejects(
    j.mutation('uncertain', async () => {
      calls++;
      throw new Error('lost response');
    }),
  );
  await assert.rejects(
    j.mutation('uncertain', async () => {
      calls++;
    }),
    /Uncertain/,
  );
  assert.equal(calls, 1);
});
void test('credentials cannot be redirected to another API origin', async () => {
  let calls = 0;
  const c = new HttpClient('https://example.com', 'secret', async () => {
    calls++;
    return Response.json({});
  });
  await assert.rejects(c.request('https://attacker.example/'), /Cross-origin/);
  assert.equal(calls, 0);
});
void test('failed POST is not automatically replayed', async () => {
  let calls = 0;
  const c = new HttpClient('https://example.com', 'secret', async () => {
    calls++;
    throw new Error('network');
  });
  await assert.rejects(
    c.request('/write', { method: 'POST', body: {} }),
    /uncertain/,
  );
  assert.equal(calls, 1);
});
void test('AI must be explicitly configured before sending requirements', async () => {
  let calls = 0;
  await assert.rejects(
    generate({} as Source, {}, async () => {
      calls++;
      return Response.json({});
    }),
    /company-approved/,
  );
  assert.equal(calls, 0);
});
void test('Playwright authoring drafts preserve the selected AC and require approval before sending it', async () => {
  const story = structuredClone(plan);
  story.acceptanceCriteria.push({ id: 'AC2', text: 'Unrelated requirement' });
  const draft = playwrightDraft(story, 'title');
  assert.equal(draft.status, 'draft');
  assert.equal(draft.sourceRevision, story.sourceRevision);
  assert.deepEqual(draft.acceptanceCriteria, [story.acceptanceCriteria[0]]);
  assert.throws(() => playwrightDraft(story, 'unknown'), /Unknown case/);

  const aiEnv = { AI_ENABLED: 'true' };
  const proposal = {
    scenarioNotes: ['Read the document title'],
    locatorChecks: ['Inspect the heading role'],
    evidenceGaps: [],
  };
  let requests = 0;
  const fetcher = async (_url: URL, options?: RequestInit) => {
    requests++;
    const body = JSON.parse(String(options?.body));
    assert.equal(body.store, false);
    assert.deepEqual(JSON.parse(body.input).acceptanceCriteria, [
      story.acceptanceCriteria[0],
    ]);
    return Response.json({
      status: 'completed',
      output: [
        { content: [{ type: 'output_text', text: JSON.stringify(proposal) }] },
      ],
    });
  };
  await assert.rejects(
    suggestPlaywrightChecks(draft, aiEnv, fetcher),
    /company-approved/,
  );
  assert.equal(requests, 0);
  assert.deepEqual(
    await suggestPlaywrightChecks(
      draft,
      {
        ...aiEnv,
        AI_DATA_SHARING_APPROVED: 'true',
        OPENAI_MODEL: 'test-model',
        OPENAI_API_KEY: 'test-key',
      },
      fetcher,
    ),
    proposal,
  );
  assert.equal(requests, 1);
});
void test('Jira reads custom AC field and all comment pages', async () => {
  const j = new Jira(
    {
      JIRA_BASE_URL: 'https://jira.example',
      JIRA_EMAIL: 'user',
      JIRA_API_TOKEN: 'key',
      JIRA_AC_FIELD: 'customfield_12500',
    },
    async (url) => {
      if (url.pathname.endsWith('/comment')) {
        const index = Number(url.searchParams.get('startAt'));
        return Response.json({
          total: 2,
          comments: [{ id: String(index), body: { text: `comment${index}` } }],
        });
      }
      return Response.json({
        fields: {
          summary: 'Story',
          description: { text: 'Description' },
          updated: 'now',
          customfield_12500: { text: 'AC1: correct' },
        },
      });
    },
  );
  const s = await j.source('PANV-63279');
  assert.equal(s.comments.length, 2);
  assert.equal(s.acceptanceText, 'AC1: correct');
  assert(s.sourceRevision);
});
void test('TestRail rejects a section from another suite before writing', async () => {
  const tr = new TestRail({
    TESTRAIL_BASE_URL: 'https://tr.example',
    TESTRAIL_EMAIL: 'u',
    TESTRAIL_API_KEY: 'k',
    TESTRAIL_SECTION_ID: '99',
  });
  tr.inspect = async () => ({
    suite: { id: 64809, project_id: 8 },
    sections: [{ id: 10 }],
    templates: [],
    fields: [],
  });
  await assert.rejects(tr.publish(plan, await makeJournal()), /Section/);
});
void test('TestRail sync maps and reuses owned cases without creating duplicates', async () => {
  const tr = new TestRail({
    TESTRAIL_BASE_URL: 'https://tr.example',
    TESTRAIL_EMAIL: 'u',
    TESTRAIL_API_KEY: 'k',
    TESTRAIL_SECTION_ID: '10',
    TESTRAIL_TEMPLATE_ID: '1',
  });
  tr.inspect = async () => ({
    suite: { id: 64809, project_id: 8 },
    sections: [{ id: 10 }],
    templates: [{ id: 1 }],
    fields: ['custom_preconds', 'custom_steps', 'custom_expected'].map(
      (system_name) => ({ system_name }),
    ),
  });
  const items: RemoteItem[] = [];
  let creates = 0;
  tr.list = async () => items;
  tr.call = async (route, payload) => {
    if (route.startsWith('add_case')) {
      creates++;
      items.push({
        ...(payload as Record<string, unknown>),
        id: 77,
        section_id: 10,
      });
      return items[0];
    }
    throw new Error(`unexpected ${route}`);
  };
  const j = await makeJournal();
  const a = await tr.publish(plan, j);
  const b = await tr.publish(plan, j);
  assert.equal(a.cases.title, 77);
  assert.equal(b.cases.title, 77);
  assert.equal(creates, 1);
});
void test('TestRail rejects unreviewed cases before inspection', async () => {
  const tr = new TestRail({
    TESTRAIL_BASE_URL: 'https://tr.example',
    TESTRAIL_EMAIL: 'u',
    TESTRAIL_API_KEY: 'k',
  });
  const draft = structuredClone(plan);
  draft.cases[0].reviewed = false;
  tr.inspect = async () => {
    throw new Error('unexpected inspection');
  };
  await assert.rejects(
    tr.publish(draft, await makeJournal()),
    /Only reviewed cases/,
  );
});
void test('stale runner bindings cannot execute', () => {
  assert.throws(
    () => validateBindings({ sourceRevision: 'old', cases: {} }, plan),
    /stale/,
  );
});
void test('missing bindings are blocked without launching browser', async () => {
  const report = await runPlan(
    plan,
    { sourceRevision: 'rev1', cases: {} },
    env,
    {
      chromium: {
        launch: () => {
          throw new Error('must not launch');
        },
      },
    } as unknown as RunnerTools,
  );
  assert.equal(report.counts.blocked, 1);
  assert.equal(report.counts.passed, 0);
});
void test('known defects remain skipped without execution', async () => {
  const report = await runPlan(
    plan,
    {
      sourceRevision: 'rev1',
      cases: {
        title: { knownDefect: 'PANV-99', actions: [{ op: 'goto', path: '/' }] },
      },
    },
    env,
  );
  assert.equal(report.counts.skipped, 1);
  assert.equal(report.results[0].defectKey, 'PANV-99');
});
function fakeBrowser(outcomes: ('fail' | 'pass')[]): RunnerTools {
  let attempt = -1;
  return {
    chromium: {
      launch: async () => ({
        newContext: async () => {
          attempt++;
          const outcome = outcomes[attempt];
          const loc = { waitFor: async () => {} };
          const page = {
            goto: async () => ({ status: () => 200 }),
            getByTestId: () => loc,
            locator: () => loc,
            url: () => env.MX_BASE_URL,
            screenshot: async () => {},
          };
          return {
            route: async () => {},
            newPage: async () => page,
            close: async () => {},
            outcome,
          };
        },
        close: async () => {},
      }),
    },
    expect: () => ({
      toBeVisible: async () => {
        if (outcomes[attempt] === 'fail') throw new Error('mismatch');
      },
    }),
  } as unknown as RunnerTools;
}
const binding: Bindings = {
  sourceRevision: 'rev1',
  cases: {
    title: {
      repeatable: true,
      oracleVerified: true,
      readyTarget: { testId: 'ready' },
      actions: [
        { op: 'assert', kind: 'visible', target: { testId: 'outcome' } },
      ],
    },
  },
};
void test('a ready JSON workflow case is held before browser launch when its Jira dependency is unverified', async () => {
  const blockedCaseId = 'ac4-acceptance';
  const report = await runPlan(
    {
      ...plan,
      issueKey: 'PANV-63283',
      acceptanceCriteria: [{ id: 'AC4', text: 'Persist Search provenance' }],
      cases: [{ ...plan.cases[0], id: blockedCaseId, acIds: ['AC4'] }],
      dependencies: [
        {
          acIds: ['AC4'],
          issueKey: 'PANV-63375',
          reason: 'Search provenance is required',
          unblockWhen: 'Verify persistence in the deployed QA build',
        },
      ],
    },
    { ...binding, cases: { [blockedCaseId]: binding.cases.title } },
    env,
    {
      ...fakeBrowser([]),
      chromium: {
        async launch() {
          assert.fail('A dependency-blocked case must not launch a browser');
        },
      },
    },
  );
  assert.equal(report.counts.blocked, 1);
  assert.equal(report.counts.passed, 0);
  const result = report.results[0];
  assert.equal(result.build, env.MX_BUILD);
  assert.deepEqual(result.attempts, []);
  assert.match(result.observed ?? '', /PANV-63375/);
  assert.equal(result.dependencies?.[0].state, 'blocked');
  assert.ok(result.dependencies?.[0].unblockWhen);
});
void test('reproduced assertion mismatch becomes a candidate, not an automatic unverified bug', async () => {
  const report = await runPlan(
    plan,
    binding,
    env,
    fakeBrowser(['fail', 'fail']),
  );
  const r = report.results[0];
  assert.equal(r.classification, 'product-mismatch');
  assert.equal(r.attempts.length, 2);
  assert.equal(defectEligible(r), false);
  assert.equal(defectEligible({ ...r, sourceCurrent: true }), true);
});
void test('retry pass remains failed and needs triage', async () => {
  const report = await runPlan(
    plan,
    binding,
    env,
    fakeBrowser(['fail', 'pass']),
  );
  assert.equal(report.results[0].status, 'failed');
  assert.equal(report.results[0].classification, 'needs-triage');
  assert.equal(
    defectEligible({ ...report.results[0], sourceCurrent: true }),
    false,
  );
});
void test('existing defect is linked instead of creating a duplicate', async () => {
  let creates = 0;
  const report = {
    issueKey: plan.issueKey,
    sourceRevision: 'rev1',
    build: 'build1',
    results: [structuredClone(goodResult)],
  };
  const jira = {
    assertCurrent: async () => {},
    findDefect: async () => ({ key: 'PANV-123' }),
    createDefect: async () => {
      creates++;
      return { key: 'PANV-NEW' };
    },
  };
  const a = await fileDefects(report, plan, jira, await makeJournal(), {
    apply: true,
    enabled: true,
  });
  assert.equal(a[0].action, 'linked-existing');
  assert.equal(report.results[0].defectKey, 'PANV-123');
  assert.equal(creates, 0);
});
void test('stale requirements stop all bug writes', async () => {
  let writes = 0;
  const jira = {
    assertCurrent: async () => {
      throw new Error('stale');
    },
    findDefect: async () => {
      writes++;
      return null;
    },
    createDefect: async () => {
      writes++;
      return { key: 'PANV-NEW' };
    },
  };
  await assert.rejects(
    fileDefects(
      {
        issueKey: plan.issueKey,
        sourceRevision: 'rev1',
        build: 'x',
        results: [goodResult],
      },
      plan,
      jira,
      await makeJournal(),
      { apply: true, enabled: true },
    ),
    /stale/,
  );
  assert.equal(writes, 0);
});
void test('skipped result without custom skip status is a comment, never a pass', async () => {
  const tr = new TestRail({
    TESTRAIL_BASE_URL: 'https://tr.example',
    TESTRAIL_EMAIL: 'u',
    TESTRAIL_API_KEY: 'k',
  });
  const payloads: { route: string; payload: Record<string, unknown> }[] = [];
  tr.call = async (route, payload) => {
    if (route === 'get_statuses') return [{ id: 1, name: 'passed' }];
    payloads.push({ route, payload: payload as Record<string, unknown> });
    return { id: 5 };
  };
  await tr.publishResults(
    {
      issueKey: plan.issueKey,
      sourceRevision: 'rev1',
      runId: 'once',
      build: 'x',
      environment: env.MX_BASE_URL,
      counts: { passed: 0, failed: 0, blocked: 0, skipped: 1 },
      results: [
        { ...goodResult, caseId: 'title', build: 'x', status: 'skipped' },
      ],
    },
    {
      sourceRevision: 'rev1',
      projectId: 8,
      suiteId: 64809,
      cases: { title: 77 },
    },
    await makeJournal(),
  );
  assert.equal(payloads[1].payload.status_id, undefined);
  assert.match(String(payloads[1].payload.comment), /skipped/);
});

void test('unreviewed repeatability prevents a second application attempt', async () => {
  const unsafe = structuredClone(binding);
  unsafe.cases.title.repeatable = false;
  const report = await runPlan(
    plan,
    unsafe,
    env,
    fakeBrowser(['fail', 'pass']),
  );
  assert.equal(report.results[0].attempts.length, 1);
  assert.equal(report.results[0].status, 'failed');
  assert.equal(report.results[0].classification, 'needs-triage');
});
void test('tampered expectation stops defect publication', async () => {
  const result = {
    ...structuredClone(goodResult),
    expected: 'Invented outcome',
  };
  const jira = {
    assertCurrent: async () => {},
    findDefect: async () => null,
    createDefect: async () => {
      throw new Error('must not write');
    },
  };
  await assert.rejects(
    fileDefects(
      {
        issueKey: plan.issueKey,
        sourceRevision: 'rev1',
        build: 'build1',
        results: [result],
      },
      plan,
      jira,
      await makeJournal(),
      { apply: true, enabled: true },
    ),
    /expectation/,
  );
});
