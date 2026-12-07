import type { Plan, TestResult } from './types.js';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, open } from 'node:fs/promises';
import path from 'node:path';
import { validatePlanDependencies } from './native-dependencies.js';
import type { PlanDependency } from './native-dependencies.js';

export const hash = (value: unknown) =>
  createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(value))
    .digest('hex');
export const fingerprint = (issue: string, id: string) =>
  `mx-agent-${hash(`${issue}:${id}`).slice(0, 24)}`;
export function requireValue<T>(
  value: T | null | undefined,
  label: string,
): NonNullable<T> {
  if (!value) throw new Error(`Missing ${label}`);
  return value;
}
export function positiveId(value: unknown, name: string) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Invalid ${name}`);
  return n;
}
export function plain(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string')
    return value
      .replace(/<\/(?:p|div|h[1-6]|li)>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .trim();
  if (typeof value !== 'object') return '';
  const node = value as { type?: string; text?: string; content?: unknown[] };
  const own = node.text || '';
  return [own, ...(node.content || []).map(plain)]
    .filter(Boolean)
    .join(
      ['doc', 'bulletList', 'orderedList', 'listItem'].includes(node.type || '')
        ? '\n'
        : ' ',
    );
}
export async function readJSON<T = unknown>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8'));
}
export async function saveJSON(file: string, data: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  await rename(temp, file);
}
export async function locked<T>(fn: () => Promise<T>): Promise<T> {
  await mkdir('.state', { recursive: true });
  let lock;
  try {
    lock = await open('.state/writer.lock', 'wx');
  } catch {
    throw new Error(
      'Another writer is active or a lock remains. Inspect .state/writer.lock before removing it.',
    );
  }
  try {
    return await fn();
  } finally {
    await lock.close();
    await (await import('node:fs/promises')).unlink('.state/writer.lock');
  }
}
export class Journal {
  file: string;
  data: Record<
    string,
    { state: 'pending'; at: string } | { state: 'done'; value: unknown }
  >;
  constructor(file = '.state/journal.json') {
    this.file = file;
    this.data = {};
  }
  async load() {
    try {
      this.data = await readJSON(this.file);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    return this;
  }
  async mutation<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prior = this.data[key];
    if (prior?.state === 'done') return prior.value as T;
    if (prior?.state === 'pending')
      throw new Error(
        `Uncertain prior write ${key}. Reconcile remote state before retry; do not delete the journal blindly.`,
      );
    this.data[key] = { state: 'pending', at: new Date().toISOString() };
    await saveJSON(this.file, this.data);
    const value = await fn();
    this.data[key] = { state: 'done', value };
    await saveJSON(this.file, this.data);
    return value;
  }
}
export function validatePlan(input: unknown): Plan {
  if (!input || typeof input !== 'object') throw new Error('Invalid plan');
  const plan = input as Plan;
  if (plan.schemaVersion !== 1 || !/^[A-Z][A-Z0-9_]*-\d+$/.test(plan.issueKey))
    throw new Error('Invalid plan header');
  requireValue(plan.sourceRevision, 'sourceRevision');
  if (
    !Array.isArray(plan.acceptanceCriteria) ||
    !plan.acceptanceCriteria.length
  )
    throw new Error('Acceptance criteria missing');
  for (const ac of plan.acceptanceCriteria)
    if (
      !ac ||
      typeof ac.id !== 'string' ||
      typeof ac.text !== 'string' ||
      !ac.text.trim()
    )
      throw new Error('Invalid acceptance criterion');
  const acs = new Set(plan.acceptanceCriteria.map((a) => a.id));
  if (acs.size !== plan.acceptanceCriteria.length)
    throw new Error('Duplicate acceptance criterion ID');
  if (!Array.isArray(plan.cases) || !plan.cases.length)
    throw new Error('No test cases');
  const ids = new Set();
  for (const c of plan.cases) {
    if (!/^[a-z0-9-]+$/.test(c.id) || ids.has(c.id))
      throw new Error('Invalid/duplicate case ID');
    ids.add(c.id);
    if (!c.acIds?.length || c.acIds.some((id) => !acs.has(id)))
      throw new Error(`Unknown AC on ${c.id}`);
    for (const k of ['title', 'preconditions', 'expected'] as const)
      requireValue(c[k], `${c.id}.${k}`);
    if (
      !c.steps?.length ||
      c.steps.some((s) => typeof s !== 'string' || !s.trim())
    )
      throw new Error(`Missing steps on ${c.id}`);
    if (!['ready', 'needs-clarification', 'manual'].includes(c.readiness))
      throw new Error('Invalid readiness');
    if (c.reviewed !== undefined && typeof c.reviewed !== 'boolean')
      throw new Error(`Invalid review flag on ${c.id}`);
  }
  validatePlanDependencies(plan);
  return plan;
}
export function reviewedPlan(plan: Plan): Plan {
  validatePlan(plan);
  const cases = plan.cases.filter((c) => c.reviewed === true);
  const reviewedIds = new Set(cases.map(({ id }) => id));
  const dependencies = plan.dependencies?.flatMap<PlanDependency>((rule) => {
    if (!rule.caseIds) return [rule];
    const caseIds = rule.caseIds.filter((id) => reviewedIds.has(id));
    return caseIds.length ? [{ ...rule, caseIds }] : [];
  });
  return { ...plan, cases, dependencies };
}
export function coverage(input: unknown) {
  const plan = validatePlan(input);
  return plan.acceptanceCriteria.map((ac) => ({
    acId: ac.id,
    requirement: ac.text,
    cases: plan.cases
      .filter((c) => c.acIds.includes(ac.id))
      .map((c) => ({ id: c.id, readiness: c.readiness })),
    status: plan.cases.some((c) => c.acIds.includes(ac.id))
      ? 'mapped-not-executed'
      : 'coverage-gap',
  }));
}
export function defectEligible(result: Partial<TestResult>) {
  return (
    result.status === 'failed' &&
    result.classification === 'product-mismatch' &&
    result.oracleVerified === true &&
    result.sourceCurrent === true &&
    result.attempts?.length === 2 &&
    Boolean(result.attempts[0]?.signature) &&
    result.attempts.every(
      (a) =>
        a.kind === 'assertion' &&
        a.signature === result.attempts?.[0]?.signature,
    ) &&
    (result.acIds?.length ?? 0) > 0 &&
    Boolean(result.build) &&
    Boolean(result.evidence?.length)
  );
}
export const adf = (text: string) => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
