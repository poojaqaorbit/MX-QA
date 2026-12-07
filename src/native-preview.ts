import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readJSON, validatePlan } from './core.js';
import type { EpicPlan } from './epic.js';
import type { Jira } from './jira.js';
import {
  collectSpecs,
  nativeOutcome,
  nativeResultFormat,
  verifiesNativeReadiness,
} from './native-results.js';
import type { NativeResults, PlaywrightSuite } from './native-results.js';
import type { Mapping } from './types.js';
import { dependencyBlockReason } from './native-dependencies.js';

export function isNativeResults(value: unknown): value is NativeResults {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'format' in value &&
    value.format === nativeResultFormat,
  );
}

export async function previewNativeResults(
  report: NativeResults,
  reportPath: string,
  target: 'jira' | 'testrail',
  options: {
    epicPlan?: string;
    mapping?: string;
    jira?: Pick<Jira, 'source'>;
  } = {},
) {
  if (
    report.schemaVersion !== 1 ||
    typeof report.runId !== 'string' ||
    !report.runId.trim() ||
    (report.build !== null && typeof report.build !== 'string') ||
    report.environment !== 'https://qa-dev.panviva.io' ||
    !['passed', 'failed', 'not-run'].includes(report.readiness) ||
    !['passed', 'failed', 'not-run'].includes(report.liveGate) ||
    !Array.isArray(report.cases) ||
    !report.cases.length
  )
    throw new Error('Invalid native results header');
  const keys = new Set<string>();
  const ids = new Set<string>();
  const revisions = new Map<string, string>();
  for (const row of report.cases) {
    const {
      story,
      caseId,
      acIds,
      sourceRevision,
      outcome,
      testRailCase,
      attempts,
      reviewed,
    } = row;
    const key = `${story}:${caseId}`;
    if (
      !/^[A-Z][A-Z0-9_]*-\d+$/.test(story) ||
      !/^[a-z0-9-]+$/.test(caseId) ||
      keys.has(key) ||
      typeof sourceRevision !== 'string' ||
      !sourceRevision ||
      (revisions.has(story) && revisions.get(story) !== sourceRevision) ||
      !Array.isArray(acIds) ||
      !acIds.length ||
      acIds.some((id) => typeof id !== 'string' || !id.trim()) ||
      typeof reviewed !== 'boolean' ||
      !Array.isArray(attempts) ||
      attempts.some((attempt) => typeof attempt !== 'string') ||
      ![
        'passed',
        'failed',
        'blocked',
        'skipped',
        'flaky',
        'unreviewed',
        'not-run',
      ].includes(outcome) ||
      (testRailCase !== undefined &&
        (!/^C[1-9]\d*$/.test(testRailCase) || ids.has(testRailCase))) ||
      (row.dependencies !== undefined &&
        (!Array.isArray(row.dependencies) ||
          row.dependencies.some(
            (dependency) =>
              !dependency ||
              typeof dependency.issueKey !== 'string' ||
              !['blocked', 'verified'].includes(dependency.state),
          ))) ||
      (outcome === 'passed' &&
        (!reviewed ||
          row.quarantine ||
          attempts.length !== 1 ||
          attempts[0] !== 'passed'))
    )
      throw new Error(`Invalid or conflicting native result for ${key}`);
    keys.add(key);
    if (testRailCase) ids.add(testRailCase);
    revisions.set(story, sourceRevision);
  }

  const saved = options.epicPlan
    ? (await readJSON<EpicPlan>(options.epicPlan)).plans.map(validatePlan)
    : [];
  const loaded = options.mapping
    ? await readJSON<Mapping | Mapping[]>(options.mapping)
    : [];
  const mappings = Array.isArray(loaded) ? loaded : [loaded];
  const current = new Map<string, string>();
  if (options.jira) {
    for (const story of revisions.keys())
      current.set(story, (await options.jira.source(story)).sourceRevision);
  }
  const evidence = Object.fromEntries(
    Object.entries(report.evidence ?? {}).filter(
      ([, path]) =>
        typeof path === 'string' &&
        /^(?:readiness|live|panv-63279)\/(?:playwright\.json|html\/index\.html)$/.test(
          path,
        ) &&
        existsSync(join(dirname(reportPath), path)),
    ),
  );
  const liveSpecs = evidence.live
    ? collectSpecs(
        (
          await readJSON<{ suites: PlaywrightSuite[] }>(
            join(dirname(reportPath), evidence.live),
          )
        ).suites,
      )
    : [];
  const readinessReport =
    evidence.readiness === 'readiness/playwright.json'
      ? await readJSON<Parameters<typeof verifiesNativeReadiness>[0]>(
          join(dirname(reportPath), evidence.readiness),
        ).catch(() => undefined)
      : undefined;
  const readinessVerified = Boolean(
    report.build &&
    report.readiness === 'passed' &&
    readinessReport &&
    verifiesNativeReadiness(readinessReport, report.build),
  );

  return {
    mode: 'preview-only',
    target,
    runId: report.runId,
    recordedAt: report.recordedAt,
    environment: report.environment,
    commit: report.commit,
    build: report.build,
    readiness: report.readiness,
    readinessVerified,
    liveGate: report.liveGate,
    evidence,
    cases: report.cases.map((row) => {
      const {
        story,
        sourceRevision,
        caseId,
        testRailCase,
        acIds,
        outcome,
        reviewed,
        attempts,
        quarantine,
        dependencies,
      } = row;
      const jiraRevision = !options.jira
        ? 'unchecked'
        : current.get(story) === sourceRevision
          ? 'current'
          : 'stale';
      const plan = saved.find((candidate) => candidate.issueKey === story);
      const approved = plan?.cases.find(
        (candidate) => candidate.id === caseId && candidate.reviewed === true,
      );
      const blocking: string[] = [];
      if (!reviewed) blocking.push('QA review is missing');
      if (
        options.epicPlan &&
        (!approved ||
          plan?.sourceRevision !== sourceRevision ||
          [...approved.acIds].sort().join(',') !== [...acIds].sort().join(','))
      )
        blocking.push('Reviewed epic does not match this result');
      if (jiraRevision !== 'current')
        blocking.push(
          jiraRevision === 'stale'
            ? 'Jira revision changed after the recorded review'
            : 'Current Jira revision has not been checked',
        );
      if (!readinessVerified || !evidence.live)
        blocking.push(
          'Matching readiness and live Playwright JSON evidence is required for the recorded build',
        );
      if (quarantine) blocking.push('Quarantined coverage requires QA review');
      const dependencyBlock = dependencyBlockReason(dependencies ?? []);
      if (dependencyBlock) blocking.push(dependencyBlock);
      if (target === 'testrail') {
        const mapping = mappings.find(
          (candidate) => candidate.issueKey === story,
        );
        if (
          !testRailCase ||
          !mapping ||
          mapping.sourceRevision !== sourceRevision ||
          `C${mapping.cases[caseId]}` !== testRailCase
        )
          blocking.push(
            'A matching story, revision, and TestRail case mapping is required',
          );
        if (
          outcome !== 'passed' &&
          (outcome !== 'failed' ||
            !attempts.some(
              (attempt) => attempt === 'failed' || attempt === 'timedOut',
            ))
        )
          blocking.push(
            'An executed pass or failure is required for a result proposal',
          );
        if (
          testRailCase &&
          (outcome === 'passed' || outcome === 'failed') &&
          evidence.live
        ) {
          const recorded = nativeOutcome(
            liveSpecs,
            testRailCase,
            quarantine,
            true,
          );
          if (
            recorded.reason ||
            recorded.outcome !== outcome ||
            recorded.attempts.join(',') !== attempts.join(',')
          )
            blocking.push(
              'Playwright evidence does not match the recorded outcome and attempts',
            );
        }
      } else if (outcome === 'failed' || outcome === 'flaky') {
        blocking.push(
          'QA must classify the failure and verify reproducible product evidence before defect filing',
        );
      }
      const action =
        target === 'jira'
          ? outcome === 'failed' || outcome === 'flaky'
            ? 'triage'
            : 'no-defect-proposed'
          : blocking.length
            ? 'hold'
            : 'review-result';
      return {
        story,
        acIds,
        caseId,
        testRailCase,
        sourceRevision,
        jiraRevision,
        reviewed,
        outcome,
        attempts,
        reason: row.reason,
        quarantine,
        dependencies,
        action,
        blocking,
      };
    }),
  };
}
