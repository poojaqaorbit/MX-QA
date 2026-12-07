import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { saveJSON } from './core.js';
import type { NativeQuarantine } from './native-quarantine.js';
import type { NativeDependency } from './native-dependencies.js';

export const nativeResultFormat = 'mx-native-playwright';
export type NativeOutcome =
  | 'passed'
  | 'failed'
  | 'blocked'
  | 'skipped'
  | 'flaky'
  | 'unreviewed'
  | 'not-run';
export type NativeGate = 'passed' | 'failed' | 'not-run';
export interface NativeCaseResult {
  story: string;
  sourceRevision: string;
  caseId: string;
  acIds: string[];
  testRailCase?: string;
  reviewed: boolean;
  outcome: NativeOutcome;
  attempts: string[];
  quarantine?: NativeQuarantine;
  dependencies?: NativeDependency[];
  reason?: string;
}

export interface NativeResults {
  format: typeof nativeResultFormat;
  schemaVersion: 1;
  runId: string;
  recordedAt: string;
  build: string | null;
  environment: string;
  commit?: string;
  readiness: NativeGate;
  liveGate: NativeGate;
  evidence: { readiness?: string; live?: string; html?: string };
  cases: NativeCaseResult[];
}

interface PlaywrightTest {
  status: string;
  results: {
    status: string;
    attachments?: { name: string; contentType: string; body?: string }[];
  }[];
}
export interface PlaywrightSpec {
  title: string;
  tags?: string[];
  tests: PlaywrightTest[];
}
export interface PlaywrightSuite {
  specs?: PlaywrightSpec[];
  suites?: PlaywrightSuite[];
}

export function collectSpecs(suites: PlaywrightSuite[]): PlaywrightSpec[] {
  return suites.flatMap(({ specs, suites }) => [
    ...(specs ?? []),
    ...collectSpecs(suites ?? []),
  ]);
}

export function verifiesNativeReadiness(
  report: {
    suites: PlaywrightSuite[];
    stats?: {
      expected?: number;
      skipped?: number;
      unexpected?: number;
      flaky?: number;
    };
    errors?: unknown[];
  },
  build: string,
) {
  if (
    !Array.isArray(report.suites) ||
    report.stats?.expected !== 1 ||
    report.stats?.skipped !== 0 ||
    report.stats?.unexpected !== 0 ||
    report.stats?.flaky !== 0 ||
    report.errors?.length
  )
    return false;
  const [spec, ...others] = collectSpecs(report.suites);
  if (
    others.length ||
    spec?.title !== 'MX authenticated collaboration readiness @smoke' ||
    spec.tests.length !== 1
  )
    return false;
  const [test] = spec.tests;
  const [attempt] = test.results;
  if (
    test.status !== 'expected' ||
    test.results.length !== 1 ||
    attempt?.status !== 'passed'
  )
    return false;
  const evidence = attempt.attachments?.find(
    ({ name, contentType }) =>
      name === 'build' && contentType === 'application/json',
  );
  if (!evidence?.body) return false;
  try {
    const actual = JSON.parse(
      Buffer.from(evidence.body, 'base64').toString('utf8'),
    ) as { build?: string; kind?: string };
    return actual?.kind === 'readiness-only' && actual.build === build;
  } catch {
    return false;
  }
}

export function nativeOutcome(
  specs: PlaywrightSpec[],
  id: string,
  quarantine?: NativeQuarantine,
  legacyTitle = false,
) {
  const tests = specs
    .filter(
      ({ title, tags }) =>
        tags?.includes(id) || (legacyTitle && title.startsWith(`${id} `)),
    )
    .flatMap(({ tests }) => tests);
  const attempts = tests.flatMap(({ results }) =>
    results.map(({ status }) => status),
  );
  if (tests.length > 1)
    return {
      outcome: 'failed' as const,
      attempts,
      reason: 'Multiple Playwright tests map to this case',
    };
  if (!tests.length) return { outcome: 'not-run' as const, attempts };
  const status = tests[0].status;
  if (quarantine && attempts.some((attempt) => attempt !== 'skipped'))
    return {
      outcome: 'failed' as const,
      attempts,
      reason: 'The configured quarantine did not prevent execution',
    };
  if (
    status === 'skipped' &&
    attempts.every((attempt) => attempt === 'skipped')
  )
    return { outcome: 'skipped' as const, attempts };
  if (!attempts.length) return { outcome: 'not-run' as const, attempts };
  if (
    status === 'expected' &&
    attempts.length === 1 &&
    attempts[0] === 'passed'
  )
    return { outcome: 'passed' as const, attempts };
  return {
    outcome: status === 'flaky' ? ('flaky' as const) : ('failed' as const),
    attempts,
  };
}

export async function writeNativeResults(
  output: string,
  run: Pick<NativeResults, 'cases' | 'readiness' | 'liveGate'>,
  liveDirectory: string,
) {
  const path = join(output, 'native-results.json');
  const available = (relativePath: string) =>
    existsSync(join(output, relativePath)) ? relativePath : undefined;
  const report: NativeResults = {
    format: nativeResultFormat,
    schemaVersion: 1,
    runId: basename(output),
    recordedAt: new Date().toISOString(),
    build: process.env.MX_BUILD ?? null,
    environment: 'https://qa-dev.panviva.io',
    commit: process.env.GITHUB_SHA,
    readiness: run.readiness,
    liveGate: run.liveGate,
    evidence: {
      readiness: available('readiness/playwright.json'),
      live: available(`${liveDirectory}/playwright.json`),
      html: available(`${liveDirectory}/html/index.html`),
    },
    cases: run.cases,
  };
  await saveJSON(path, report);
  return path;
}
