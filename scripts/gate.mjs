import { readFileSync } from 'node:fs';
const path = process.argv[2] || 'artifacts/playwright.json';
let report;
try {
  report = JSON.parse(readFileSync(path, 'utf8'));
} catch (error) {
  console.error(
    error.code === 'ENOENT'
      ? `BLOCKED: Playwright report was not generated (${path}). Review the earlier job steps.`
      : `BLOCKED: Playwright report could not be read (${path}).`,
  );
  process.exit(2);
}
if (
  !Array.isArray(report?.suites) ||
  !['expected', 'unexpected', 'skipped', 'flaky'].every(
    (key) => Number.isInteger(report.stats?.[key]) && report.stats[key] >= 0,
  )
) {
  console.error(`BLOCKED: Invalid Playwright report (${path}).`);
  process.exit(2);
}
const gaps = [];
function walk(s) {
  for (const spec of s.specs || [])
    for (const t of spec.tests || [])
      if (
        t.status !== 'expected' ||
        !t.results?.length ||
        t.results.some((r) => r.status !== 'passed')
      )
        gaps.push({
          title: spec.title,
          status: t.status,
          attempts: t.results?.map((r) => r.status),
        });
  for (const child of s.suites || []) walk(child);
}
for (const suite of report.suites || []) walk(suite);
const counts = {
  passed: report.stats.expected,
  failed: report.stats.unexpected,
  skipped: report.stats.skipped,
  flaky: report.stats.flaky,
};
console.log(JSON.stringify({ counts, gaps }, null, 2));
if (
  gaps.length ||
  !counts.passed ||
  counts.failed ||
  counts.skipped ||
  counts.flaky ||
  report.errors?.length
)
  process.exitCode = 2;
