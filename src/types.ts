import type { BrowserType, Page, expect } from '@playwright/test';
import type {
  NativeDependency,
  PlanDependency,
} from './native-dependencies.js';
export type Env = Record<string, string | undefined>;
export type Fetcher = (url: URL, options?: RequestInit) => Promise<Response>;
export interface Criterion {
  id: string;
  text: string;
}
export interface TestCase {
  id: string;
  title: string;
  acIds: string[];
  preconditions: string;
  steps: string[];
  expected: string;
  readiness: 'ready' | 'needs-clarification' | 'manual';
  reviewed?: boolean;
}
export interface Plan {
  schemaVersion: 1;
  issueKey: string;
  sourceRevision: string;
  title?: string;
  acceptanceCriteria: Criterion[];
  cases: TestCase[];
  dependencies?: PlanDependency[];
  clarifications?: string[];
}
export interface Source {
  issueKey: string;
  title: string;
  sourceRevision: string;
  description: string;
  acceptanceText: string;
  updated: string;
  comments: { id: string; text: string; updated?: string }[];
}
export interface Target {
  testId?: string;
  role?: Parameters<Page['getByRole']>[0];
  name?: string;
  label?: string;
}
export type Action =
  | { op: 'goto'; path: string }
  | {
      op: 'api';
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      path: string;
      body?: unknown;
      expectedStatus: number;
      expectedJson?: Record<string, unknown>;
    }
  | { op: 'click' | 'check' | 'uncheck'; target: Target }
  | { op: 'fill'; target: Target; value: string }
  | { op: 'assert'; target: Target; kind: 'visible' | 'hidden' }
  | { op: 'assert'; target: Target; kind: 'text' | 'value'; expected: string }
  | { op: 'assert'; target: Target; kind: 'count'; expected: number }
  | {
      op: 'assert';
      target: Target;
      kind: 'css';
      property: string;
      expected: string;
    };
export interface Binding {
  repeatable?: boolean;
  oracleVerified?: boolean;
  knownDefect?: string;
  readyTarget?: Target;
  actions: Action[];
}
export interface Bindings {
  sourceRevision: string;
  cases: Record<string, Binding>;
}
export interface Attempt {
  kind: 'pass' | 'assertion' | 'automation-or-environment';
  signature?: string;
  observed?: string;
  evidence?: string;
}
export type Status = 'passed' | 'failed' | 'blocked' | 'skipped';
export interface TestResult {
  issueKey: string;
  caseId: string;
  title: string;
  acIds: string[];
  expected: string;
  steps: string[];
  build: string;
  oracleVerified: boolean;
  sourceCurrent: boolean;
  attempts: Attempt[];
  evidence: string[];
  status: Status;
  observed?: string;
  classification?: 'product-mismatch' | 'needs-triage';
  defectKey?: string;
  dependencies?: NativeDependency[];
}
export interface Report {
  schemaVersion?: 1;
  runId: string;
  issueKey: string;
  sourceRevision: string;
  environment: string;
  build: string;
  results: TestResult[];
  counts: Record<Status, number>;
}
export interface Mapping {
  issueKey?: string;
  sourceRevision: string;
  projectId: number;
  suiteId: number;
  cases: Record<string, number>;
}
export interface RemoteItem {
  id: number;
  parent_id?: number;
  description?: string;
  project_id?: number;
  section_id?: number;
  custom_preconds?: string;
  system_name?: string;
  name?: string;
}
export interface Suite {
  id: number;
  project_id: number;
}
export interface Metadata {
  suite: Suite;
  sections: RemoteItem[];
  templates: RemoteItem[];
  fields: { system_name: string }[];
  caseTypes?: RemoteItem[];
  statuses?: RemoteItem[];
}
export interface Defect {
  key: string;
  fields?: { summary?: string };
}
export type DefectMatch =
  | (Defect & { needsReview?: false })
  | { needsReview: true; candidates: { key: string; summary?: string }[] }
  | null;
export interface JiraPort {
  assertCurrent(plan: Plan): Promise<void>;
  findDefect(
    marker: string,
    issueKey?: string,
    title?: string,
  ): Promise<DefectMatch>;
  createDefect(result: TestResult, label: string): Promise<Defect>;
}
export interface RunnerTools {
  chromium: Pick<BrowserType, 'launch'>;
  expect: typeof expect;
}
