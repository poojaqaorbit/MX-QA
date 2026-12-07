import { randomUUID } from 'node:crypto';
import type { Browser, Page } from '@playwright/test';
import type {
  Plan,
  Bindings,
  Binding,
  Target,
  Env,
  RunnerTools,
  Attempt,
  TestResult,
  Report,
  Status,
} from './types.js';
import { mkdir } from 'node:fs/promises';
import { hash, validatePlan, requireValue, saveJSON } from './core.js';
import {
  dependencyBlockReason,
  loadNativeDependencies,
} from './native-dependencies.js';

const assertions = new Set([
  'visible',
  'hidden',
  'text',
  'value',
  'count',
  'css',
]);
export function validateBindings(bindings: Bindings, plan: Plan) {
  if (bindings.sourceRevision !== plan.sourceRevision)
    throw new Error(
      'Bindings are stale; revalidate assertions against the current requirements',
    );
  const ids = new Set(plan.cases.map((c) => c.id));
  for (const [id, b] of Object.entries(bindings.cases || {})) {
    if (!ids.has(id)) throw new Error(`Unknown case binding ${id}`);
    if (!Array.isArray(b.actions) || !b.actions.length)
      throw new Error('Binding actions required');
    for (const a of b.actions) {
      if (
        ![
          'goto',
          'click',
          'fill',
          'check',
          'uncheck',
          'assert',
          'api',
        ].includes(a.op)
      )
        throw new Error('Unsupported browser action');
      if (a.op === 'assert' && !assertions.has(a.kind))
        throw new Error('Unsupported assertion');
      if (a.op === 'fill' && typeof a.value !== 'string')
        throw new Error('Fill requires nonsecret synthetic text');
      if (a.op !== 'goto' && a.op !== 'api' && !a.target)
        throw new Error('Action target missing');
      if (
        a.op === 'api' &&
        (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(a.method) ||
          !a.path ||
          !a.expectedStatus)
      )
        throw new Error('API binding needs method, path and expectedStatus');
    }
    if (
      b.oracleVerified &&
      !b.actions.some((a) => a.op === 'assert' || a.op === 'api')
    )
      throw new Error('Verified binding must assert a business outcome');
    if (b.oracleVerified && !b.readyTarget)
      throw new Error(
        'Verified binding requires a live-app readiness landmark to avoid testing the sign-in/error page',
      );
  }
}
function locator(page: Page, target: Target | undefined) {
  if (!target) throw new Error('Action target missing');
  if (target.testId) return page.getByTestId(target.testId);
  if (target.role)
    return page.getByRole(target.role, { name: target.name, exact: true });
  if (target.label) return page.getByLabel(target.label, { exact: true });
  throw new Error(
    'Use an observed testId, role/name or label; arbitrary code/selectors are not supported',
  );
}
function localUrl(base: string, value: string) {
  const url = new URL(value, base);
  if (url.origin !== new URL(base).origin)
    throw new Error('Off-origin navigation blocked');
  return url.href;
}
async function attempt(
  browser: Browser,
  expect: RunnerTools['expect'],
  binding: Binding,
  env: Env,
  evidencePath: string,
): Promise<Attempt> {
  const context = await browser.newContext(
    env.MX_STORAGE_STATE ? { storageState: env.MX_STORAGE_STATE } : {},
  );
  let page: Page | undefined;
  const network: {
    method: string;
    path: string;
    status?: number;
    failed?: boolean;
  }[] = [];
  context.on?.('response', (response) => {
    const url = new URL(response.url());
    if (url.origin === env.MX_BASE_URL)
      network.push({
        method: response.request().method(),
        path: url.pathname,
        status: response.status(),
      });
  });
  context.on?.('requestfailed', (request) => {
    const url = new URL(request.url());
    if (url.origin === env.MX_BASE_URL)
      network.push({
        method: request.method(),
        path: url.pathname,
        failed: true,
      });
  });
  const capture = async () => {
    if (page && env.MX_SYNTHETIC_DATA === 'true')
      await page.screenshot({
        path: evidencePath,
        fullPage: false,
        mask: [page.locator('input,textarea,[contenteditable]')],
      });
  };
  try {
    // No model-generated JavaScript is evaluated. Third-party redirects/popups are not test targets.
    await context.route('**/*', (route) => {
      const req = route.request();
      if (
        req.isNavigationRequest() &&
        new URL(req.url()).origin !==
          new URL(requireValue(env.MX_BASE_URL, 'MX_BASE_URL')).origin
      )
        return route.abort();
      return route.continue();
    });
    page = await context.newPage();
    const landing = await page.goto(
      localUrl(
        requireValue(env.MX_BASE_URL, 'MX_BASE_URL'),
        env.MX_PORTAL_PATH || '/portal/t/vivabank',
      ),
    );
    if (landing && landing.status() >= 400)
      throw new Error('QA application unavailable');
    await locator(page, binding.readyTarget).waitFor({
      state: 'visible',
      timeout: 15000,
    });
    for (let index = 0; index < binding.actions.length; index++) {
      const a = binding.actions[index];
      if (a.op === 'goto') {
        const response = await page.goto(
          localUrl(requireValue(env.MX_BASE_URL, 'MX_BASE_URL'), a.path),
        );
        if (response && response.status() >= 400)
          throw new Error('Page unavailable');
        continue;
      }
      if (a.op === 'api') {
        const response = await context.request.fetch(
          localUrl(requireValue(env.MX_BASE_URL, 'MX_BASE_URL'), a.path),
          {
            method: a.method,
            data: a.body,
            failOnStatusCode: false,
            maxRedirects: 0,
          },
        );
        let matches = response.status() === a.expectedStatus;
        if (a.expectedJson) {
          const payload = await response.json();
          for (const [key, wanted] of Object.entries(a.expectedJson)) {
            if (['__proto__', 'constructor', 'prototype'].includes(key))
              throw new Error('Invalid JSON assertion key');
            matches =
              matches &&
              JSON.stringify(payload[key]) === JSON.stringify(wanted);
          }
        }
        if (!matches) {
          await capture();
          return {
            kind: 'assertion',
            signature: hash({ index, a }),
            observed: `API response assertion ${index + 1} failed; actual HTTP status ${response.status()}`,
            evidence:
              env.MX_SYNTHETIC_DATA === 'true' ? evidencePath : undefined,
          };
        }
        continue;
      }
      const l = locator(page, a.target);
      if (a.op === 'assert') {
        try {
          if (a.kind === 'visible') await expect(l).toBeVisible();
          if (a.kind === 'hidden') await expect(l).toBeHidden();
          if (a.kind === 'text') await expect(l).toHaveText(a.expected);
          if (a.kind === 'value') await expect(l).toHaveValue(a.expected);
          if (a.kind === 'count')
            await expect(l).toHaveCount(Number(a.expected));
          if (a.kind === 'css')
            await expect(l).toHaveCSS(a.property, a.expected);
        } catch {
          await capture();
          return {
            kind: 'assertion',
            signature: hash({ index, a }),
            observed: `Verified assertion ${index + 1} (${a.kind}) did not match the expected outcome`,
            evidence:
              env.MX_SYNTHETIC_DATA === 'true' ? evidencePath : undefined,
          };
        }
      } else if (a.op === 'click') await l.click();
      else if (a.op === 'fill') await l.fill(a.value);
      else if (a.op === 'check') await l.check();
      else if (a.op === 'uncheck') await l.uncheck();
    }
    if (
      new URL(page.url()).origin !==
      new URL(requireValue(env.MX_BASE_URL, 'MX_BASE_URL')).origin
    )
      throw new Error('Unexpected final origin');
    return { kind: 'pass' };
  } catch {
    return {
      kind: 'automation-or-environment',
      observed:
        'Action, authentication, environment or test-data setup failed. Investigate before filing a product bug.',
    };
  } finally {
    await saveJSON(`${evidencePath}.network.json`, network);
    await context.close();
  }
}
export async function runPlan(
  plan: Plan,
  bindings: Bindings,
  env: Env = process.env,
  tools?: RunnerTools,
): Promise<Report> {
  validatePlan(plan);
  validateBindings(bindings, plan);
  const build = requireValue(
    env.MX_BUILD,
    'MX_BUILD (deployed build identifier)',
  );
  const base = requireValue(env.MX_BASE_URL, 'MX_BASE_URL');
  if (base !== 'https://qa-dev.panviva.io')
    throw new Error('This pilot is limited to the supplied MX QA origin');
  const dependenciesFor = loadNativeDependencies(build);
  const runId =
    new Date().toISOString().replace(/[:.]/g, '-') +
    '-' +
    randomUUID().slice(0, 8);
  const directory = `artifacts/${runId}`;
  await mkdir(directory, { recursive: true });
  const results: TestResult[] = [];
  let browser: Browser | undefined;
  try {
    for (const c of plan.cases) {
      const b = bindings.cases?.[c.id];
      const dependencies = dependenciesFor(plan.issueKey, c, plan.dependencies);
      const dependencyBlock = dependencyBlockReason(dependencies);
      const result: TestResult = {
        status: 'blocked',
        issueKey: plan.issueKey,
        caseId: c.id,
        title: c.title,
        acIds: c.acIds,
        expected: c.expected,
        steps: c.steps,
        build,
        oracleVerified: false,
        sourceCurrent: false,
        attempts: [],
        evidence: [],
        ...(dependencies.length ? { dependencies } : {}),
      };
      if (dependencyBlock) {
        results.push({ ...result, observed: dependencyBlock });
        continue;
      }
      if (b?.knownDefect) {
        results.push({
          ...result,
          status: 'skipped',
          defectKey: b.knownDefect,
          observed: 'Known open defect; no execution. Never count as pass.',
        });
        continue;
      }
      if (c.readiness !== 'ready' || !b?.oracleVerified) {
        results.push({
          ...result,
          status: 'blocked',
          observed:
            'Needs requirement clarification or observed and validated automation binding.',
        });
        continue;
      }
      if (!browser) {
        const pw = tools || (await import('@playwright/test'));
        browser = await pw.chromium.launch({ headless: true });
        tools = pw;
      }
      result.oracleVerified = true;
      const first = await attempt(
        browser,
        tools!.expect,
        b,
        env,
        `${directory}/${c.id}-1.png`,
      );
      result.attempts.push(first);
      if (first.kind === 'pass') {
        results.push({ ...result, status: 'passed' });
        continue;
      }
      if (first.kind === 'assertion' && !b.repeatable) {
        result.status = 'failed';
        result.classification = 'needs-triage';
        result.observed =
          'First assertion failed. Diagnostic repeat blocked until independent data/reset or read-only repeatability is verified.';
        result.evidence = first.evidence ? [first.evidence] : [];
        results.push(result);
        continue;
      }
      if (first.kind === 'assertion') {
        // A second run aids classification; it cannot erase the first failure.
        const second = await attempt(
          browser,
          tools!.expect,
          b,
          env,
          `${directory}/${c.id}-2.png`,
        );
        result.attempts.push(second);
        result.evidence = result.attempts
          .map((a) => a.evidence)
          .filter((v): v is string => Boolean(v));
        result.observed = first.observed;
        result.status = 'failed';
        result.classification =
          second.kind === 'assertion' && second.signature === first.signature
            ? 'product-mismatch'
            : 'needs-triage';
      } else {
        result.status = 'blocked';
        result.observed = first.observed;
      }
      results.push(result);
    }
  } finally {
    if (browser) await browser.close();
  }
  return {
    schemaVersion: 1,
    runId,
    issueKey: plan.issueKey,
    sourceRevision: plan.sourceRevision,
    environment: base,
    build,
    results,
    counts: Object.fromEntries(
      ['passed', 'failed', 'blocked', 'skipped'].map((s) => [
        s,
        results.filter((r) => r.status === s).length,
      ]),
    ) as Record<Status, number>,
  };
}
