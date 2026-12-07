import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { validatePlan } from './core.js';
import {
  collectSpecs,
  nativeOutcome,
  writeNativeResults,
} from './native-results.js';
import type {
  NativeCaseResult,
  NativeGate,
  PlaywrightSuite,
} from './native-results.js';
import { loadNativeQuarantines } from './native-quarantine.js';
import {
  dependencyBlockReason,
  loadNativeDependencies,
} from './native-dependencies.js';

const preview = process.argv[2] === '--list' && process.argv.length === 3;
if (process.argv.length > 2 && !preview)
  throw new Error('Use --list to preview the cases.');

const {
  spec,
  story,
  sourceRevision,
  storyPlan: storyPlanPath,
  cases: selection,
} = JSON.parse(readFileSync('config/panv-63279-live.json', 'utf8')) as {
  spec: string;
  story: string;
  sourceRevision: string;
  storyPlan?: string;
  cases: (Pick<NativeCaseResult, 'caseId' | 'acIds'> & {
    testRailCase: string;
  })[];
};
const cases = selection.map(({ testRailCase }) => testRailCase);
if (
  !/^[A-Z][A-Z0-9_]*-\d+$/.test(story) ||
  typeof sourceRevision !== 'string' ||
  !sourceRevision.trim() ||
  spec !== `tests/live/${story.toLowerCase()}.spec.ts` ||
  !cases.length ||
  new Set(cases).size !== cases.length ||
  cases.some((id) => !/^C[1-9]\d*$/.test(id)) ||
  new Set(selection.map(({ caseId }) => caseId)).size !== selection.length ||
  selection.some(
    ({ caseId, acIds }) =>
      !/^[a-z0-9-]+$/.test(caseId) ||
      !Array.isArray(acIds) ||
      !acIds.length ||
      acIds.some((id) => !/^AC\d+$/.test(id)),
  )
) {
  throw new Error(
    'Expected a story spec with a reviewed source revision and unique case mappings.',
  );
}

const storyPlan =
  storyPlanPath === undefined
    ? undefined
    : validatePlan(JSON.parse(readFileSync(storyPlanPath, 'utf8')));
if (
  storyPlan &&
  (storyPlan.issueKey !== story ||
    storyPlan.sourceRevision !== sourceRevision ||
    selection.some(
      ({ caseId, acIds }) =>
        !storyPlan.cases.some(
          (testCase) =>
            testCase.id === caseId &&
            testCase.reviewed === true &&
            testCase.acIds.length === acIds.length &&
            acIds.every((id) => testCase.acIds.includes(id)),
        ),
    ))
) {
  throw new Error(
    'The aligned manifest does not match the reviewed story plan and source revision.',
  );
}

const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
const playwright = ['test', '--project=live', '--workers=1', '--forbid-only'];
const scope = (ids: string[]) => [
  spec,
  '--grep',
  `@(${ids.join('|')})(?=\\s|$)`,
];
const discovery = spawnSync(
  process.execPath,
  [cli, ...playwright, ...scope(cases), '--list', '--reporter=json'],
  {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
if (discovery.error) throw discovery.error;
if (discovery.status !== 0)
  throw new Error('Playwright case discovery failed.');
const { suites } = JSON.parse(discovery.stdout) as {
  suites: PlaywrightSuite[];
};
const specs = collectSpecs(suites);
if (
  specs.length !== cases.length ||
  cases.some(
    (id) => specs.filter(({ tags }) => tags?.includes(id)).length !== 1,
  )
) {
  throw new Error(
    `Expected exactly one live test for each case: ${cases.join(', ')}`,
  );
}
const dependenciesFor = loadNativeDependencies();
const planned = selection.map((item) => {
  const dependencies = dependenciesFor(
    story,
    { id: item.caseId, acIds: item.acIds },
    storyPlan?.dependencies,
  );
  const reason = dependencyBlockReason(dependencies);
  return {
    ...item,
    dependencies: dependencies.length ? dependencies : undefined,
    reason,
  };
});
const runnable = planned
  .filter(({ reason }) => !reason)
  .map(({ testRailCase }) => testRailCase);
console.log(`Selected ${runnable.join(', ') || 'none'}`);
for (const { testRailCase, reason } of planned)
  if (reason) console.log(`Blocked ${testRailCase}: ${reason}`);

if (!preview) {
  mkdirSync('artifacts', { recursive: true });
  const output = mkdtempSync(join('artifacts', 'panv-63279-'));
  console.log(`Reports: ${output}`);
  writeFileSync(join(output, 'selected-tests.json'), discovery.stdout);
  const summaryFile = join(output, 'summary.json');
  const quarantines = loadNativeQuarantines();
  const summary = {
    story,
    build: process.env.MX_BUILD ?? null,
    commit: process.env.GITHUB_SHA ?? null,
    readiness: 'not-run' as NativeGate,
    liveGate: 'not-run' as NativeGate,
    cases: planned.map((item) => ({
      ...item,
      story,
      sourceRevision,
      reviewed: true,
      outcome: item.reason ? 'blocked' : 'not-run',
      attempts: [],
      quarantine: quarantines.get(item.testRailCase),
    })) as (NativeCaseResult & { testRailCase: string })[],
    reports: {
      readiness: 'readiness/html/index.html',
      live: 'panv-63279/html/index.html',
    },
    blocker: undefined as string | undefined,
  };

  const browser = chromium.executablePath();
  function runStage(stage: string, targets: string[]) {
    const reportDir = join(output, stage);
    const result = spawnSync(
      process.execPath,
      [
        cli,
        ...playwright,
        ...targets,
        '--output',
        join(reportDir, 'test-results'),
      ],
      {
        env: {
          ...process.env,
          PW_EXECUTABLE_PATH: browser,
          MX_REPORT_DIR: reportDir,
        },
        stdio: 'inherit',
      },
    );
    if (result.error) throw result.error;
    const report = join(reportDir, 'playwright.json');
    const gate = existsSync(report)
      ? spawnSync(process.execPath, ['scripts/gate.mjs', report], {
          stdio: 'inherit',
        })
      : undefined;
    if (!gate) console.error(`Missing Playwright report: ${report}`);
    if (gate?.error) throw gate.error;
    return { passed: result.status === 0 && gate?.status === 0, report };
  }

  try {
    if (!runnable.length) {
      summary.blocker = 'All selected cases are blocked by dependencies.';
    } else {
      if (!existsSync(browser)) {
        summary.blocker =
          'Install full Chromium with npx playwright install chromium.';
        throw new Error(summary.blocker);
      }
      const readiness = runStage('readiness', ['tests/live/readiness.spec.ts']);
      summary.readiness = readiness.passed ? 'passed' : 'failed';
      if (readiness.passed) {
        const live = runStage('panv-63279', scope(runnable));
        const results = existsSync(live.report)
          ? collectSpecs(
              (
                JSON.parse(readFileSync(live.report, 'utf8')) as {
                  suites: PlaywrightSuite[];
                }
              ).suites,
            )
          : [];
        for (const item of summary.cases) {
          if (item.outcome === 'blocked') continue;
          Object.assign(
            item,
            nativeOutcome(results, item.testRailCase, item.quarantine),
          );
        }
        summary.liveGate =
          live.passed &&
          summary.cases.every(({ outcome }) => outcome === 'passed')
            ? 'passed'
            : 'failed';
      } else {
        summary.blocker =
          'MX QA readiness failed. Review the readiness report before retrying.';
      }
    }
    if (summary.liveGate !== 'passed') process.exitCode = 2;
  } finally {
    const nativeResults = await writeNativeResults(
      output,
      summary,
      'panv-63279',
    );
    const presentation = {
      ...summary,
      nativeResults,
      cases: summary.cases.map((item) => ({ ...item, id: item.testRailCase })),
    };
    writeFileSync(summaryFile, `${JSON.stringify(presentation, null, 2)}\n`);
    console.log(`Summary: ${summaryFile}`);
  }
}
