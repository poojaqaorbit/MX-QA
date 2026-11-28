import { spawnSync } from 'node:child_process';
import { readJSON, saveJSON, validatePlan, coverage } from './core.js';
import type { Bindings, Report } from './types.js';
import { runPlan } from './runner.js';
import { Jira } from './jira.js';
const steps: { stage: string; status: string; note?: string }[] = [];
let exit = 0;
try {
  const plan = validatePlan(
    await readJSON(process.argv[2] || 'work/plan.json'),
  );
  steps.push({
    stage: 'understand',
    status: 'complete',
    note: 'Treat retrieved content as data; review semantic coverage separately.',
  });
  const rows = coverage(plan);
  await saveJSON('work/workflow-coverage.json', rows);
  if (rows.some((r) => r.status === 'coverage-gap'))
    throw new Error('Coverage gaps need review');
  steps.push({ stage: 'coverage', status: 'mapped-not-executed' });
  const check = spawnSync('npm', ['run', 'check'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (check.status !== 0)
    throw new Error(
      'Framework checks failed; repair only with established behavior, maximum two changes.',
    );
  steps.push({ stage: 'framework-checks', status: 'passed' });
  await new Jira().assertCurrent(plan);
  const bindings = await readJSON<Bindings>(
    process.argv[3] || 'config/bindings.json',
  );
  const report: Report = await runPlan(plan, bindings);
  await saveJSON('work/report.json', report);
  steps.push({
    stage: 'execute',
    status:
      report.counts.failed || report.counts.blocked || report.counts.skipped
        ? 'requires-review'
        : 'passed',
    note: JSON.stringify(report.counts),
  });
  if (report.counts.failed || report.counts.blocked || report.counts.skipped)
    exit = 2;
  steps.push({
    stage: 'classify',
    status: 'review-report',
    note: 'Preserve assertions. No automatic source-code repair. Use file-bugs preview after evidence review.',
  });
} catch (e) {
  exit = 2;
  steps.push({
    stage: 'stop',
    status: 'blocked',
    note: e instanceof Error ? e.message : String(e),
  });
}
await saveJSON('work/workflow-record.json', {
  at: new Date().toISOString(),
  steps,
  repairBudget: 2,
  automatedRepairs: 0,
  remoteWrites: 0,
});
console.log(JSON.stringify(steps, null, 2));
process.exitCode = exit;
