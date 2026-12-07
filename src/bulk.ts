import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { positiveId, readJSON, saveJSON, validatePlan } from './core.js';
import type { EpicPlan } from './epic.js';
import type { Mapping } from './types.js';
import {
  dependencyBlockReason,
  loadNativeDependencies,
} from './native-dependencies.js';
import {
  loadNativeQuarantines,
  quarantineDescription,
} from './native-quarantine.js';
import {
  playwrightDraft,
  suggestPlaywrightChecks,
} from './playwright-draft.js';
import {
  collectSpecs,
  nativeOutcome,
  writeNativeResults,
} from './native-results.js';
import type {
  NativeGate,
  NativeOutcome,
  PlaywrightSuite,
} from './native-results.js';

function playwright(
  files: string[],
  reportDir: string,
  filters: string[] = [],
) {
  return spawnSync(
    process.execPath,
    [
      'node_modules/playwright/cli.js',
      'test',
      '--project=live',
      '--workers=1',
      `--output=${reportDir}/test-results`,
      ...filters,
      ...files,
    ],
    { env: { ...process.env, MX_REPORT_DIR: reportDir }, stdio: 'inherit' },
  ).status;
}

function passesGate(reportDir: string) {
  const report = `${reportDir}/playwright.json`;
  return (
    existsSync(report) &&
    spawnSync(process.execPath, ['scripts/gate.mjs', report], {
      stdio: 'inherit',
    }).status === 0
  );
}

try {
  const { values } = parseArgs({
    options: {
      plan: { type: 'string', default: 'work/epic/epic.json' },
      mappings: { type: 'string' },
      story: { type: 'string' },
      run: { type: 'boolean' },
      'case-index': { type: 'boolean' },
      'draft-blocked': { type: 'boolean' },
      case: { type: 'string' },
      ai: { type: 'boolean' },
    },
  });
  if (values['draft-blocked'] && (values.run || !values.story))
    throw new Error(
      '--draft-blocked requires --story and cannot be combined with --run',
    );
  if (!values['draft-blocked'] && (values.ai || values.case !== undefined))
    throw new Error('--ai and --case are available with --draft-blocked');
  if (values['case-index'] && (values.run || values['draft-blocked']))
    throw new Error(
      '--case-index cannot be combined with --run or --draft-blocked',
    );
  const mappingPath =
    values.mappings ?? 'work/testrail-story-alignment/verified-mappings.json';
  const [epic, registrations, mappings] = await Promise.all([
    readJSON<EpicPlan>(values.plan),
    readJSON<Record<string, string>>('config/native-cases.json'),
    values.mappings || existsSync(mappingPath)
      ? readJSON<Mapping[]>(mappingPath)
      : [],
  ]);
  const mappedCases = new Map<string, string>();
  const mappedIds = new Set<string>();
  for (const mapping of mappings) {
    if (!mapping.issueKey || !/^[A-Z][A-Z0-9_]*-\d+$/.test(mapping.issueKey))
      throw new Error('Each TestRail mapping needs a Jira story ID');
    for (const [id, numericId] of Object.entries(mapping.cases)) {
      const key = `${mapping.issueKey}:${id}`;
      const caseId = `C${positiveId(numericId, key)}`;
      if (mappedCases.has(key) || mappedIds.has(caseId))
        throw new Error(`Duplicate TestRail mapping for ${key} (${caseId})`);
      mappedCases.set(key, caseId);
      mappedIds.add(caseId);
    }
  }
  const nativeCases = new Map(Object.entries(registrations));
  const registeredIds = [...nativeCases.values()];
  if (
    registeredIds.some(
      (id) => typeof id !== 'string' || !/^C[1-9]\d*$/.test(id),
    ) ||
    new Set(registeredIds).size !== registeredIds.length
  )
    throw new Error(
      'Native case registrations require unique TestRail case IDs',
    );
  const plans = epic.plans.map(validatePlan);
  if (new Set(plans.map((plan) => plan.issueKey)).size !== plans.length)
    throw new Error('Duplicate stories in epic plan');
  const selected = plans.filter(
    (plan) => !values.story || plan.issueKey === values.story,
  );
  if (!selected.length) throw new Error('No matching stories in epic plan');

  const quarantines = loadNativeQuarantines();
  const dependenciesFor = loadNativeDependencies();
  const cases = selected.flatMap((plan) =>
    plan.cases.map((testCase) => {
      const key = `${plan.issueKey}:${testCase.id}`;
      const nativeId = nativeCases.get(key);
      const mappedId = mappedCases.get(key);
      if (nativeId && mappedId && nativeId !== mappedId)
        throw new Error(
          `Conflicting TestRail IDs for ${key}: ${mappedId} and ${nativeId}`,
        );
      const storySpec = `tests/live/${plan.issueKey.toLowerCase()}.spec.ts`;
      const file =
        nativeId &&
        (existsSync(storySpec)
          ? storySpec
          : `tests/live/${nativeId.toLowerCase()}.spec.ts`);
      const hasSpec = Boolean(file && existsSync(file));
      const reviewed = testCase.reviewed === true;
      const dependencies = dependenciesFor(
        plan.issueKey,
        testCase,
        plan.dependencies,
      );
      const dependencyBlock = dependencyBlockReason(dependencies);
      return {
        story: plan.issueKey,
        jiraId: plan.issueKey,
        sourceRevision: plan.sourceRevision,
        id: testCase.id,
        acIds: testCase.acIds,
        testRailCase: mappedId ?? nativeId,
        file,
        reviewed,
        dependencies,
        dependencyBlock,
        quarantine:
          reviewed && hasSpec && nativeId
            ? quarantines.get(nativeId)
            : undefined,
        status: (dependencyBlock
          ? 'blocked'
          : !reviewed
            ? 'unreviewed'
            : hasSpec
              ? 'selected'
              : 'blocked') as NativeOutcome | 'selected',
        reason:
          dependencyBlock ??
          (reviewed && !hasSpec
            ? 'Missing registered native Playwright spec'
            : undefined),
      };
    }),
  );
  const runnable = cases.filter((testCase) => testCase.status === 'selected');

  if (values['case-index']) {
    const output = values.story
      ? `work/case-index-${values.story}.json`
      : 'work/case-index.json';
    await saveJSON(output, cases);
    console.log(`Saved ${cases.length} case mappings to ${output}`);
  } else if (values['draft-blocked']) {
    const story = selected[0];
    const blocked = cases.filter(
      (testCase) =>
        testCase.status === 'blocked' &&
        !testCase.dependencyBlock &&
        (values.case === undefined || testCase.id === values.case),
    );
    if (values.case !== undefined && !blocked.length)
      throw new Error(
        `${story.issueKey}/${values.case} must be reviewed, missing a native spec, and clear of dependency blockers for an authoring draft`,
      );

    const report = {
      epic: epic.epicKey,
      plan: values.plan,
      story: story.issueKey,
      sourceRevision: story.sourceRevision,
      referenceSpecs: [
        ...new Set(
          cases.flatMap(({ file }) => (file && existsSync(file) ? [file] : [])),
        ),
      ],
      authoringInstructions: [
        'Review each draft against the current Jira source and verify its TestRail case ID before naming or registering a spec.',
        'Confirm the approved fixture, deployed build and expected outcome. Verify locators and any required setup and cleanup. Keep cases blocked while those prerequisites are unclear.',
        'Draft a typed Playwright spec for review. Register it only after its assertions and fixture are verified, then preview the bulk batch again.',
      ],
      drafts: blocked.map((testCase) => ({
        ...playwrightDraft(story, testCase.id),
        jiraId: testCase.jiraId,
        reason: testCase.reason,
        testRailCase: testCase.testRailCase,
        aiProposal: undefined as
          Awaited<ReturnType<typeof suggestPlaywrightChecks>> | undefined,
      })),
    };
    await mkdir('work', { recursive: true });
    const output = await mkdtemp('work/playwright-unblock-');
    const reportPath = `${output}/drafts.json`;
    await saveJSON(reportPath, report);
    console.log(
      `Saved ${report.drafts.length} blocked-case drafts to ${reportPath}`,
    );
    if (values.ai) {
      for (const draft of report.drafts) {
        draft.aiProposal = await suggestPlaywrightChecks(draft);
        await saveJSON(reportPath, report);
      }
      console.log(
        `Added ${report.drafts.length} AI authoring proposals to ${reportPath}`,
      );
    }
  } else if (!values.run) {
    console.table(
      cases.map(
        ({
          jiraId,
          id,
          testRailCase,
          status,
          quarantine,
          dependencies,
          dependencyBlock,
        }) => ({
          jiraId,
          id,
          testRailCase,
          status: dependencyBlock
            ? 'dependency-blocked'
            : quarantine
              ? 'quarantined'
              : status,
          defect: quarantine?.defect,
          dependencies:
            dependencies
              .map(({ issueKey, state }) => `${issueKey} (${state})`)
              .join(', ') || undefined,
        }),
      ),
    );
    const quarantineCount = runnable.filter(
      (testCase) => testCase.quarantine,
    ).length;
    console.log(
      `${runnable.length - quarantineCount} runnable and ${quarantineCount} quarantined of ${cases.length} scoped cases. Use --run to execute the batch.`,
    );
  } else {
    await mkdir('work', { recursive: true });
    const output = await mkdtemp('work/bulk-');
    let readiness: NativeGate = 'not-run';
    let playwrightExit: number | null = null;
    let liveGate: NativeGate = 'not-run';
    const observed = new Map<
      (typeof cases)[number],
      ReturnType<typeof nativeOutcome>
    >();
    const readinessDir = `${output}/readiness`;
    const liveDir = `${output}/live`;
    if (runnable.length) {
      const readinessExit = playwright(
        ['tests/live/readiness.spec.ts'],
        readinessDir,
      );
      const readinessGate = readinessExit === 0 && passesGate(readinessDir);
      readiness = readinessGate ? 'passed' : 'failed';
      if (readinessGate) {
        const caseFilters = runnable.map(({ file, story, testRailCase }) =>
          file === `tests/live/${story.toLowerCase()}.spec.ts`
            ? `@${testRailCase}(?=\\s|$)`
            : `\\b${testRailCase} `,
        );
        playwrightExit = playwright(
          [...new Set(runnable.map((testCase) => testCase.file!))],
          liveDir,
          ['--grep', caseFilters.join('|')],
        );
        liveGate =
          passesGate(liveDir) && playwrightExit === 0 ? 'passed' : 'failed';
      }

      const liveReport = `${liveDir}/playwright.json`;
      const results = existsSync(liveReport)
        ? collectSpecs(
            (await readJSON<{ suites: PlaywrightSuite[] }>(liveReport)).suites,
          )
        : [];
      for (const testCase of runnable) {
        const legacy =
          testCase.file !==
          `tests/live/${testCase.story.toLowerCase()}.spec.ts`;
        const result = nativeOutcome(
          results,
          testCase.testRailCase!,
          testCase.quarantine,
          legacy,
        );
        observed.set(testCase, result);
        if (
          result.outcome === 'not-run' ||
          (result.outcome === 'skipped' && !testCase.quarantine)
        ) {
          testCase.status = 'blocked';
          testCase.reason = readinessGate
            ? 'No executed Playwright result for this case'
            : 'MX readiness failed';
        } else {
          testCase.status =
            result.outcome === 'flaky' ? 'failed' : result.outcome;
          testCase.reason =
            result.outcome === 'skipped' && testCase.quarantine
              ? quarantineDescription(testCase.quarantine)
              : result.reason;
        }
      }
    }
    const counts = Object.fromEntries(
      ['passed', 'failed', 'skipped', 'blocked', 'unreviewed'].map((status) => [
        status,
        cases.filter((testCase) => testCase.status === status).length,
      ]),
    );
    const report = `${output}/summary.json`;
    const nativeResults = await writeNativeResults(
      output,
      {
        readiness,
        liveGate,
        cases: cases.map((row) => {
          const result = observed.get(row);
          return {
            story: row.story,
            sourceRevision: row.sourceRevision,
            caseId: row.id,
            acIds: row.acIds,
            testRailCase: row.testRailCase,
            reviewed: row.reviewed,
            outcome:
              result?.outcome === 'flaky' || result?.outcome === 'skipped'
                ? result.outcome
                : row.status === 'selected'
                  ? 'not-run'
                  : row.status,
            attempts: result?.attempts ?? [],
            quarantine: row.quarantine,
            dependencies: row.dependencies.length
              ? row.dependencies
              : undefined,
            reason: row.reason,
          };
        }),
      },
      'live',
    );
    await saveJSON(report, {
      epic: epic.epicKey,
      plan: values.plan,
      scope: values.story ?? 'epic',
      build: process.env.MX_BUILD,
      readiness,
      playwrightExit,
      liveGate,
      nativeResults,
      counts,
      reports: { readiness: readinessDir, live: liveDir },
      cases,
    });
    console.log(
      JSON.stringify(
        { counts, readiness, liveGate, report, nativeResults },
        null,
        2,
      ),
    );
    if (
      !counts.passed ||
      counts.failed ||
      counts.skipped ||
      counts.blocked ||
      liveGate !== 'passed'
    )
      process.exitCode = 2;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
