import { readFileSync } from 'node:fs';
import type { Plan, TestCase } from './types.js';

interface DependencyRule {
  issueKey: string;
  reason: string;
  unblockWhen: string;
}

type Verification = { build: string; evidence: string; scope?: 'global' };
interface Dependency extends DependencyRule {
  verified?: Verification;
}

export type PlanDependency = DependencyRule &
  ({ acIds: string[]; caseIds?: never } | { caseIds: string[]; acIds?: never });

export interface NativeDependency extends Dependency {
  state: 'blocked' | 'verified';
}

const jiraKey = /^[A-Z][A-Z0-9_]*-\d+$/;
const nonempty = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

export function validatePlanDependencies(plan: Plan) {
  if (plan.dependencies === undefined) return;
  if (!Array.isArray(plan.dependencies))
    throw new Error(`${plan.issueKey}: expected a list of plan dependencies`);
  const issues = new Set<string>();
  const acIds = new Set(plan.acceptanceCriteria.map(({ id }) => id));
  const caseIds = new Set(plan.cases.map(({ id }) => id));
  for (const rule of plan.dependencies) {
    if (
      !rule ||
      !nonempty(rule.issueKey) ||
      !jiraKey.test(rule.issueKey) ||
      rule.issueKey === plan.issueKey ||
      issues.has(rule.issueKey) ||
      !nonempty(rule.reason) ||
      !nonempty(rule.unblockWhen) ||
      'verified' in rule ||
      (rule.acIds === undefined) === (rule.caseIds === undefined)
    ) {
      throw new Error(`${plan.issueKey}: invalid or duplicate plan dependency`);
    }
    const ids = rule.acIds ?? rule.caseIds;
    const allowed = rule.acIds === undefined ? caseIds : acIds;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !allowed.has(id))
    ) {
      throw new Error(`${plan.issueKey}: invalid scope for ${rule.issueKey}`);
    }
    issues.add(rule.issueKey);
  }
}

function optionalList(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return [];
  }
}

function evidenceIndex(input: unknown) {
  if (!Array.isArray(input)) throw new Error('Expected a list of QA evidence');
  const evidence = new Map<string, Verification>();
  for (const entry of input) {
    if (
      !entry ||
      !nonempty(entry.issueKey) ||
      !jiraKey.test(entry.issueKey) ||
      !nonempty(entry.build) ||
      !nonempty(entry.evidence)
    ) {
      throw new Error(
        'Dependency evidence requires a prerequisite Jira key, a build and a reference',
      );
    }
    const {
      scope,
      story,
      issueKey,
      unblockWhen,
      build,
      evidence: reference,
    } = entry;
    const global = scope === 'global';
    if (
      global
        ? story !== undefined || !nonempty(unblockWhen)
        : scope !== undefined ||
          !nonempty(story) ||
          !jiraKey.test(story) ||
          story === issueKey
    ) {
      throw new Error(
        'Global dependency evidence requires scope "global" and an unblock condition, without a story; story evidence requires a distinct story Jira key',
      );
    }
    const key = JSON.stringify(
      global
        ? ['global', issueKey, build, unblockWhen]
        : [story, issueKey, build],
    );
    if (evidence.has(key))
      throw new Error(`Duplicate dependency evidence for ${key}`);
    evidence.set(
      key,
      global
        ? { build, evidence: reference, scope: 'global' }
        : { build, evidence: reference },
    );
  }
  return evidence;
}

export function dependencyIndex(config: unknown) {
  if (!Array.isArray(config))
    throw new Error('Expected a list of native test dependencies');
  const index = new Map<string, Dependency[]>();
  for (const entry of config as (Dependency & {
    story: string;
    caseIds: string[];
  })[]) {
    if (
      !entry ||
      !jiraKey.test(entry.story) ||
      !jiraKey.test(entry.issueKey) ||
      entry.story === entry.issueKey ||
      !Array.isArray(entry.caseIds) ||
      !entry.caseIds.length ||
      entry.caseIds.some((id) => !/^[a-z0-9-]+$/.test(id)) ||
      !nonempty(entry.reason) ||
      !nonempty(entry.unblockWhen) ||
      (entry.verified !== undefined &&
        (!nonempty(entry.verified?.build) ||
          !nonempty(entry.verified?.evidence)))
    ) {
      throw new Error(
        'A native dependency requires distinct Jira keys, case IDs, a reason, and an unblock condition. Verification requires a build and evidence.',
      );
    }
    const { story, caseIds, ...dependency } = entry;
    for (const id of caseIds) {
      const key = `${story}:${id}`;
      const previous = index.get(key) ?? [];
      if (previous.some(({ issueKey }) => issueKey === dependency.issueKey))
        throw new Error(
          `Duplicate dependency ${dependency.issueKey} for ${key}`,
        );
      index.set(key, [...previous, dependency]);
    }
  }
  return index;
}

export function loadNativeDependencies(build = process.env.MX_BUILD) {
  const index = dependencyIndex(
    JSON.parse(readFileSync('config/native-dependencies.json', 'utf8')),
  );
  const evidence = evidenceIndex(
    optionalList('config/dependency-evidence.json'),
  );
  return (
    story: string,
    testCase: Pick<TestCase, 'id' | 'acIds'>,
    rules?: PlanDependency[],
  ) => {
    const declared: Dependency[] =
      rules === undefined
        ? (index.get(`${story}:${testCase.id}`) ?? [])
        : rules
            .filter(
              ({ acIds, caseIds }) =>
                caseIds?.includes(testCase.id) ||
                acIds?.some((id) => testCase.acIds.includes(id)),
            )
            .map(({ issueKey, reason, unblockWhen }) => ({
              issueKey,
              reason,
              unblockWhen,
            }));
    return dependenciesForBuild(
      declared.map((dependency) => {
        const { issueKey, unblockWhen } = dependency;
        const verified =
          evidence.get(JSON.stringify([story, issueKey, build])) ??
          evidence.get(
            JSON.stringify(['global', issueKey, build, unblockWhen]),
          ) ??
          dependency.verified;
        return { ...dependency, verified };
      }),
      build,
    );
  };
}

export function dependenciesForBuild(
  dependencies: Dependency[],
  build?: string,
): NativeDependency[] {
  return dependencies.map((dependency) => ({
    ...dependency,
    state:
      build && dependency.verified?.build === build ? 'verified' : 'blocked',
  }));
}

export function dependencyBlockReason(dependencies: NativeDependency[]) {
  const outstanding = dependencies.filter(({ state }) => state === 'blocked');
  return outstanding.length
    ? `QA build verification pending for ${outstanding.map(({ issueKey }) => issueKey).join(', ')}`
    : undefined;
}
