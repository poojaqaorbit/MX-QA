import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readJSON, saveJSON, validatePlan } from '../src/core.js';
import type { Plan } from '../src/types.js';
import { previewNativeResults } from '../src/native-preview.js';
import { nativeOutcome, writeNativeResults } from '../src/native-results.js';
import type { NativeResults } from '../src/native-results.js';
import {
  dependenciesForBuild,
  dependencyBlockReason,
  dependencyIndex,
} from '../src/native-dependencies.js';
import { resolve } from 'node:path';

const id = 'C18022367';
const baseSpec = { title: `${id} viewer test`, tags: [id] };
const passing = {
  ...baseSpec,
  tests: [{ status: 'expected', results: [{ status: 'passed' }] }],
};

void test('dependency blockers prevent registered cases from launching and retain their evidence in native reports', async () => {
  const out = await mkdtemp(join(tmpdir(), 'mx-dependencies-'));
  const dep = {
    story: 'PANV-63283',
    caseIds: ['ac4-acceptance'],
    issueKey: 'PANV-63375',
    reason: 'Search provenance is required',
    unblockWhen: 'Observe QA persistence',
    verified: { build: 'previous-build', evidence: 'qa-report' },
  };
  const declared = dependencyIndex([dep]).get('PANV-63283:ac4-acceptance')!;
  assert.equal(
    dependencyBlockReason(dependenciesForBuild(declared, 'previous-build')),
    undefined,
  );
  assert.match(
    dependencyBlockReason(dependenciesForBuild(declared))!,
    /PANV-63375/,
  );
  assert.throws(() => dependencyIndex([dep, dep]), /Duplicate dependency/);
  await saveJSON(join(out, 'config/native-dependencies.json'), [dep]);
  await saveJSON(join(out, 'config/native-cases.json'), {
    'PANV-63283:ac4-acceptance': 'C123',
  });
  await saveJSON(join(out, 'config/native-quarantine.json'), {});
  await saveJSON(join(out, 'tests/live/panv-63283.spec.ts'), {});
  const epic = {
    epicKey: 'PANV-63274',
    plans: [
      {
        schemaVersion: 1,
        issueKey: 'PANV-63283',
        sourceRevision: 'local revision',
        acceptanceCriteria: [{ id: 'AC4', text: 'Persist provenance' }],
        cases: [
          {
            id: 'ac4-acceptance',
            title: 'Search provenance',
            acIds: ['AC4'],
            preconditions: 'Synthetic Search data',
            steps: ['Verify provenance'],
            expected: 'Provenance is shown',
            readiness: 'ready',
            reviewed: true,
          },
        ],
      },
    ],
  };
  const epicPath = join(out, 'work/epic/epic.json');
  await saveJSON(epicPath, epic);
  const bulk = spawnSync(
    process.execPath,
    [resolve('dist/src/bulk.js'), '--run'],
    {
      cwd: out,
      env: { ...process.env, MX_BUILD: 'current-build' },
      encoding: 'utf8',
    },
  );
  assert.equal(bulk.status, 2, bulk.stderr);
  const reportPath = join(out, JSON.parse(bulk.stdout).nativeResults);
  const report = await readJSON<NativeResults>(reportPath);
  assert.equal(report.readiness, 'not-run');
  assert.equal(report.cases[0].outcome, 'blocked');
  assert.deepEqual(report.cases[0].attempts, []);
  assert.equal(report.cases[0].dependencies?.[0].issueKey, 'PANV-63375');
  const preview = await previewNativeResults(report, reportPath, 'testrail');
  assert.equal(preview.cases[0].action, 'hold');
  assert.ok(
    preview.cases[0].blocking.some((reason) => reason.includes('PANV-63375')),
  );

  const original = validatePlan(epic.plans[0]);
  const { issueKey, reason, unblockWhen } = dep;
  const rule = { issueKey, reason, unblockWhen, acIds: ['AC4'] };
  const plan: Plan = {
    ...original,
    acceptanceCriteria: [
      ...original.acceptanceCriteria,
      { id: 'AC5', text: 'Other criterion' },
    ],
    dependencies: [rule],
    cases: [
      ...original.cases,
      { ...original.cases[0], id: 'ac4-new-case' },
      { ...original.cases[0], id: 'ac5-unrelated', acIds: ['AC5'] },
    ],
  };
  assert.throws(
    () =>
      validatePlan({ ...plan, dependencies: [{ ...rule, acIds: ['AC99'] }] }),
    /invalid scope/,
  );
  await saveJSON(epicPath, { ...epic, plans: [plan] });

  async function indexFor(build: string, planPath = epicPath) {
    const preview = spawnSync(
      process.execPath,
      [resolve('dist/src/bulk.js'), '--plan', planPath, '--case-index'],
      {
        cwd: out,
        env: { ...process.env, MX_BUILD: build },
        encoding: 'utf8',
      },
    );
    assert.equal(preview.status, 0, preview.stderr);
    return readJSON<
      {
        id: string;
        dependencyBlock?: string;
        dependencies: { state: string; verified?: { scope?: string } }[];
      }[]
    >(join(out, 'work/case-index.json'));
  }

  const before = await indexFor('previous-build');
  assert.deepEqual(
    before.filter(({ dependencyBlock }) => dependencyBlock).map(({ id }) => id),
    ['ac4-acceptance', 'ac4-new-case'],
  );
  assert.deepEqual(
    before.find(({ id }) => id === 'ac5-unrelated')?.dependencies,
    [],
  );

  await saveJSON(join(out, 'config/dependency-evidence.json'), [
    {
      story: plan.issueKey,
      issueKey,
      build: 'verified-build',
      evidence: 'qa-report',
    },
  ]);
  assert.ok((await indexFor('other-build'))[0].dependencyBlock);
  const after = await indexFor('verified-build');
  assert.equal(after[0].dependencies[0].state, 'verified');
  assert.equal(after[1].dependencies[0].state, 'verified');
  assert.ok(after.every(({ dependencyBlock }) => !dependencyBlock));

  const otherEpicPath = join(out, 'work/other-epic.json');
  const otherStory = { ...plan, issueKey: 'PANV-70101' };
  const differentCondition = {
    ...plan,
    issueKey: 'PANV-70102',
    dependencies: [{ ...rule, unblockWhen: 'Verify a different behavior' }],
  };
  await saveJSON(otherEpicPath, {
    epicKey: 'PANV-70100',
    plans: [otherStory, differentCondition],
  });
  assert.ok(
    (await indexFor('verified-build', otherEpicPath))[0].dependencyBlock,
  );

  await saveJSON(join(out, 'config/dependency-evidence.json'), [
    {
      scope: 'global',
      issueKey,
      unblockWhen,
      build: 'shared-build',
      evidence: 'shared-qa-report',
    },
  ]);
  assert.equal(
    (await indexFor('shared-build'))[0].dependencies[0].verified?.scope,
    'global',
  );
  const crossEpic = await indexFor('shared-build', otherEpicPath);
  assert.equal(crossEpic[0].dependencies[0].state, 'verified');
  assert.equal(crossEpic[0].dependencyBlock, undefined);
  assert.deepEqual(crossEpic[2].dependencies, []);
  assert.ok(crossEpic[3].dependencyBlock);
  assert.ok((await indexFor('new-build', otherEpicPath))[0].dependencyBlock);
});

void test('native outcomes keep failed attempts, reject duplicate registrations, and record skips', () => {
  assert.equal(nativeOutcome([passing, passing], id).outcome, 'failed');
  assert.deepEqual(
    nativeOutcome(
      [
        {
          ...baseSpec,
          tests: [
            {
              status: 'flaky',
              results: [{ status: 'failed' }, { status: 'passed' }],
            },
          ],
        },
      ],
      id,
    ),
    { outcome: 'flaky', attempts: ['failed', 'passed'] },
  );
  assert.equal(
    nativeOutcome(
      [
        {
          ...baseSpec,
          tests: [{ status: 'skipped', results: [{ status: 'skipped' }] }],
        },
      ],
      id,
    ).outcome,
    'skipped',
  );
  assert.equal(nativeOutcome([], id).outcome, 'not-run');
});

void test('native previews hold stale or mismatched evidence and the CLI rejects apply', async () => {
  const out = await mkdtemp(join(tmpdir(), 'mx-native-'));
  await saveJSON(join(out, 'live', 'playwright.json'), {
    suites: [{ specs: [passing] }],
  });
  const path = await writeNativeResults(
    out,
    {
      readiness: 'passed',
      liveGate: 'passed',
      cases: [
        {
          story: 'PANV-63279',
          caseId: 'ac3-acceptance',
          sourceRevision: 'reviewed-revision',
          reviewed: true,
          acIds: ['AC3'],
          testRailCase: id,
          outcome: 'passed',
          attempts: ['passed'],
        },
      ],
    },
    'live',
  );
  const report = await readJSON<NativeResults>(path);
  report.build = 'synthetic-build';
  const mapping = join(out, 'mapping.json');
  await saveJSON(mapping, {
    issueKey: 'PANV-63279',
    projectId: 97,
    suiteId: 64881,
    sourceRevision: 'reviewed-revision',
    cases: { 'ac3-acceptance': 18022367 },
  });
  const jiraSource = (sourceRevision: string) => ({
    source: async () => ({
      sourceRevision,
      issueKey: 'PANV-63279',
      title: '',
      description: '',
      acceptanceText: '',
      updated: '',
      comments: [],
    }),
  });

  assert.equal(
    (await previewNativeResults(report, path, 'testrail', { mapping })).cases[0]
      .action,
    'hold',
  );
  assert.equal(
    (
      await previewNativeResults(report, path, 'testrail', {
        mapping,
        jira: jiraSource('new-revision'),
      })
    ).cases[0].jiraRevision,
    'stale',
  );
  const options = { mapping, jira: jiraSource('reviewed-revision') };
  assert.equal(
    (await previewNativeResults(report, path, 'testrail', options)).cases[0]
      .action,
    'hold',
  );
  const readinessPath = join(out, 'readiness', 'playwright.json');
  report.evidence.readiness = 'readiness/playwright.json';
  const readiness = (build: string) => ({
    suites: [
      {
        specs: [
          {
            title: 'MX authenticated collaboration readiness @smoke',
            tests: [
              {
                status: 'expected',
                results: [
                  {
                    status: 'passed',
                    attachments: [
                      {
                        name: 'build',
                        contentType: 'application/json',
                        body: Buffer.from(
                          JSON.stringify({ build, kind: 'readiness-only' }),
                        ).toString('base64'),
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    stats: { expected: 1, skipped: 0, unexpected: 0, flaky: 0 },
  });
  await saveJSON(readinessPath, readiness('wrong-build'));
  assert.equal(
    (await previewNativeResults(report, path, 'testrail', options))
      .readinessVerified,
    false,
  );
  await saveJSON(readinessPath, readiness('synthetic-build'));
  assert.equal(
    (await previewNativeResults(report, path, 'testrail', options)).cases[0]
      .action,
    'review-result',
  );
  await saveJSON(join(out, 'live', 'playwright.json'), { suites: [] });
  assert.match(
    (
      await previewNativeResults(report, path, 'testrail', options)
    ).cases[0].blocking.join(' '),
    /evidence does not match/,
  );

  for (const command of ['publish-results', 'file-bugs']) {
    const apply = spawnSync(
      process.execPath,
      ['dist/src/cli.js', command, '--report', path, '--apply'],
      { encoding: 'utf8' },
    );
    assert.equal(apply.status, 1);
    assert.match(apply.stderr, /preview only/);
  }
});
