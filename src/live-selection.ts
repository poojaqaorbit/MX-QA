import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

interface Suite {
  specs: { tags: string[] }[];
  suites?: Suite[];
}

function collectSpecs(suite: Suite): Suite['specs'] {
  return [...suite.specs, ...(suite.suites ?? []).flatMap(collectSpecs)];
}

const preview = process.argv[2] === '--list' && process.argv.length === 3;
if (process.argv.length > 2 && !preview)
  throw new Error('Use --list to preview the cases.');

const { spec, cases } = JSON.parse(
  readFileSync('config/panv-63279-live.json', 'utf8'),
) as { spec: string; cases: string[] };
if (
  !cases.length ||
  new Set(cases).size !== cases.length ||
  cases.some((id) => !/^C\d+$/.test(id))
) {
  throw new Error('Expected a nonempty list of unique TestRail case IDs.');
}

const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
const playwright = ['test', '--project=live', '--workers=1', '--forbid-only'];
const scope = [spec, '--grep', `@(${cases.join('|')})(?=\\s|$)`];
const discovery = spawnSync(
  process.execPath,
  [cli, ...playwright, ...scope, '--list', '--reporter=json'],
  {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  },
);
if (discovery.error) throw discovery.error;
if (discovery.status !== 0)
  throw new Error('Playwright case discovery failed.');
const { suites } = JSON.parse(discovery.stdout) as { suites: Suite[] };
const specs = suites.flatMap(collectSpecs);
if (
  specs.length !== cases.length ||
  cases.some((id) => specs.filter(({ tags }) => tags.includes(id)).length !== 1)
) {
  throw new Error(
    `Expected exactly one live test for each case: ${cases.join(', ')}`,
  );
}
console.log(`Selected ${cases.join(', ')}`);

if (!preview) {
  const browser = chromium.executablePath();
  if (!existsSync(browser))
    throw new Error(
      'Install full Chromium with npx playwright install chromium.',
    );
  mkdirSync('artifacts', { recursive: true });
  const output = mkdtempSync(join('artifacts', 'panv-63279-'));
  console.log(`Reports: ${output}`);
  writeFileSync(join(output, 'selected-tests.json'), discovery.stdout);

  for (const [stage, targets] of [
    ['readiness', ['tests/live/readiness.spec.ts']],
    ['panv-63279', scope],
  ] as const) {
    const reportDir = join(output, stage);
    const result = spawnSync(
      process.execPath,
      [
        cli,
        ...playwright,
        ...targets,
        '--output',
        join(reportDir, 'test-results'),
      ],
      {
        env: {
          ...process.env,
          PW_EXECUTABLE_PATH: browser,
          MX_REPORT_DIR: reportDir,
        },
        stdio: 'inherit',
      },
    );
    if (result.error) throw result.error;
    const report = join(reportDir, 'playwright.json');
    const gate = existsSync(report)
      ? spawnSync(process.execPath, ['scripts/gate.mjs', report], {
          stdio: 'inherit',
        })
      : undefined;
    if (!gate) console.error(`Missing Playwright report: ${report}`);
    if (gate?.error) throw gate.error;
    if (result.status !== 0 || gate?.status !== 0) {
      process.exitCode = 2;
      break;
    }
  }
}
