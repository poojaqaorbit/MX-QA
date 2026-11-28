import { writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const file = 'tests/api/diagnostic.temporary.spec.ts';
if (existsSync(file))
  throw new Error('Diagnostic file already exists; inspect before continuing');
try {
  writeFileSync(
    file,
    `import {test,expect} from '../fixtures/local.js';
  test('TEMPORARY deliberately wrong local API status',async({session,runId})=>{
    const response=await session.post('/fixture/feedback',{data:{run:runId,details:'Synthetic diagnostic'}});
    expect(response.status(),'DELIBERATE_LOCAL_DIAGNOSTIC').toBe(200);
  });`,
  );
  const run = spawnSync(
    process.execPath,
    [
      'node_modules/@playwright/test/cli.js',
      'test',
      '--project=local-api',
      file,
      '--output=test-results/diagnostic',
    ],
    {
      stdio: 'inherit',
      env: { ...process.env, MX_REPORT_DIR: 'artifacts/diagnostic' },
    },
  );
  const report = JSON.parse(
    readFileSync('artifacts/diagnostic/playwright.json', 'utf8'),
  );
  function collect(suite) {
    return [
      ...(suite.specs || []).flatMap((spec) => spec.tests || []),
      ...(suite.suites || []).flatMap(collect),
    ];
  }
  const tests = report.suites.flatMap(collect);
  const outcomes = tests.flatMap((t) => t.results || []);
  const traces = outcomes
    .flatMap((r) => r.attachments || [])
    .filter((a) => a.name === 'trace' && existsSync(a.path));
  const messages = outcomes
    .flatMap((r) => r.errors || [])
    .map((e) => e.message || '')
    .join('\n');
  if (
    run.status !== 1 ||
    report.stats.unexpected !== 1 ||
    !messages.includes('DELIBERATE_LOCAL_DIAGNOSTIC') ||
    !traces.length
  )
    throw new Error('Expected assertion diagnostic/trace not verified');
  console.log(
    JSON.stringify({
      diagnostic: 'verified',
      expectedFailedTests: 1,
      traceFiles: traces.map((t) => t.path),
      temporaryTestRemoved: true,
    }),
  );
} finally {
  rmSync(file, { force: true });
}
