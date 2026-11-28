import { planEpic, pullEpic, writeEpic, publishEpic } from './epic.js';
import type { EpicSnapshot, EpicPlan } from './epic.js';
import type { Source, Bindings, Report, Mapping } from './types.js';
import {
  readJSON,
  saveJSON,
  validatePlan,
  coverage,
  Journal,
  locked,
  reviewedPlan,
} from './core.js';
import { Jira } from './jira.js';
import { TestRail } from './testrail.js';
import { generate } from './generate.js';
import { runPlan } from './runner.js';
import { fileDefects } from './workflow.js';

const [cmd, ...args] = process.argv.slice(2);
const arg = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i < 0
    ? fallback
    : (args[i + 1] ??
        (() => {
          throw new Error(`Missing value for ${name}`);
        })());
};
const apply = args.includes('--apply');
const planPath = arg('--plan', 'examples/PANV-63279.plan.json');
const reportPath = arg('--report', 'work/report.json');
try {
  if (cmd === 'epic-pull') {
    const epic = await pullEpic(
      new Jira(),
      arg('--epic', 'PANV-63274'),
      arg('--statuses', 'Merged').split(','),
    );
    console.log(await writeEpic(epic));
  } else if (cmd === 'epic-plan') {
    console.log(
      await writeEpic(
        planEpic(
          await readJSON<EpicSnapshot>(
            arg('--snapshot', 'requirements/epic-snapshot.json'),
          ),
          arg('--statuses', 'Merged').split(','),
        ),
      ),
    );
  } else if (cmd === 'epic-publish') {
    const epic = await readJSON<EpicPlan>(
      arg('--epic-plan', 'work/epic/epic.json'),
    );
    if (!apply)
      console.log({
        mode: 'preview',
        epic: epic.epicKey,
        stories: epic.plans.map((p) => p.issueKey),
        cases: epic.plans.reduce((n, p) => n + p.cases.length, 0),
        reviewed: epic.plans.flatMap((p) =>
          p.cases
            .filter((c) => c.reviewed === true)
            .map((c) => `${p.issueKey}:${c.id}`),
        ),
        notReviewed: epic.plans.flatMap((p) =>
          p.cases
            .filter((c) => c.reviewed !== true)
            .map((c) => `${p.issueKey}:${c.id}`),
        ),
      });
    else
      await locked(async () => {
        console.log(
          await publishEpic(
            epic,
            new Jira(),
            new TestRail(),
            await new Journal().load(),
          ),
        );
      });
  } else if (cmd === 'doctor') {
    console.log(
      JSON.stringify(
        {
          node: process.version,
          suite: process.env.TESTRAIL_SUITE_ID || 64809,
          qaOrigin: process.env.MX_BASE_URL || 'https://qa-dev.panviva.io',
          credentialsConfigured: Object.fromEntries(
            [
              'JIRA_EMAIL',
              'JIRA_API_TOKEN',
              'TESTRAIL_EMAIL',
              'TESTRAIL_API_KEY',
              'OPENAI_API_KEY',
            ].map((k) => [k, Boolean(process.env[k])]),
          ),
          autoBugsEnabled: process.env.AUTO_CREATE_BUGS === 'true',
          note: 'Presence only; connections and permissions are not verified.',
        },
        null,
        2,
      ),
    );
  } else if (cmd === 'pull') {
    const source = await new Jira().source(arg('--issue', 'PANV-63279'));
    await saveJSON('work/source.json', source);
    console.log('Saved current Jira source to work/source.json');
  } else if (cmd === 'generate') {
    const result = await generate(
      await readJSON<Source>(arg('--source', 'work/source.json')),
    );
    await saveJSON('work/plan.json', result.plan);
    await saveJSON('work/coverage.json', result.coverage);
    console.log(
      'Draft generated. Check semantic coverage and clarification items; no remote changes.',
    );
  } else if (cmd === 'demo') {
    const plan = validatePlan(await readJSON('examples/PANV-63279.plan.json'));
    await saveJSON('work/demo-coverage.json', coverage(plan));
    const report = await runPlan(
      plan,
      { sourceRevision: plan.sourceRevision, cases: {} },
      {
        MX_BASE_URL: 'https://qa-dev.panviva.io',
        MX_BUILD: 'DEMO-NOT-DEPLOYED',
      },
    );
    await saveJSON('work/demo-report.json', report);
    console.log(
      JSON.stringify(
        {
          mode: 'offline-demo',
          ...report.counts,
          note: 'No live execution or writes. Missing bindings are BLOCKED, never PASSED.',
        },
        null,
        2,
      ),
    );
  } else if (cmd === 'coverage') {
    console.log(JSON.stringify(coverage(await readJSON(planPath)), null, 2));
  } else if (cmd === 'inspect-testrail') {
    await saveJSON(
      'work/testrail-metadata.json',
      await new TestRail().inspect(),
    );
    console.log(
      'Suite, sections, templates, fields, types and statuses saved locally. Configure IDs from that file.',
    );
  } else if (cmd === 'publish-cases') {
    const plan = validatePlan(await readJSON(planPath));
    if (!apply)
      console.log(
        JSON.stringify(
          {
            mode: 'preview',
            issue: plan.issueKey,
            cases: plan.cases.map((c) => ({
              id: c.id,
              title: c.title,
              acs: c.acIds,
              reviewed: c.reviewed === true,
            })),
            note: 'Use --apply after validating source and target configuration.',
          },
          null,
          2,
        ),
      );
    else
      await locked(async () => {
        const reviewed = reviewedPlan(plan);
        if (!reviewed.cases.length)
          throw new Error('No reviewed cases to publish');
        await new Jira().assertCurrent(reviewed);
        const j = await new Journal().load();
        const mapping = await new TestRail().publish(reviewed, j);
        await saveJSON('work/case-map.json', mapping);
        console.log('Cases synchronized; mapping saved.');
      });
  } else if (cmd === 'run') {
    const plan = validatePlan(await readJSON(planPath));
    await new Jira().assertCurrent(plan);
    const report = await runPlan(
      plan,
      await readJSON<Bindings>(arg('--bindings', 'config/bindings.json')),
    );
    await saveJSON(reportPath, report);
    console.log(JSON.stringify(report.counts));
    if (report.counts.failed || report.counts.blocked || report.counts.skipped)
      process.exitCode = 2;
  } else if (cmd === 'publish-results') {
    const report = await readJSON<Report>(reportPath),
      mapping = await readJSON<Mapping>(arg('--mapping', 'work/case-map.json'));
    if (!apply)
      console.log(
        JSON.stringify({
          mode: 'preview',
          counts: report.counts,
          issue: report.issueKey,
        }),
      );
    else
      await locked(async () => {
        const p = validatePlan(await readJSON(planPath));
        await new Jira().assertCurrent(p);
        if (p.sourceRevision !== report.sourceRevision)
          throw new Error('Stale report');
        console.log(
          await new TestRail().publishResults(
            report,
            mapping,
            await new Journal().load(),
          ),
        );
      });
  } else if (cmd === 'file-bugs') {
    const report = await readJSON<Report>(reportPath),
      plan = validatePlan(await readJSON(planPath));
    if (!apply)
      console.log(
        JSON.stringify({
          mode: 'preview',
          failures: report.results
            .filter((r) => r.status === 'failed')
            .map((r) => ({
              caseId: r.caseId,
              classification: r.classification,
            })),
        }),
      );
    else
      await locked(async () => {
        const actions = await fileDefects(
          report,
          plan,
          new Jira(),
          await new Journal().load(),
          { apply, enabled: process.env.AUTO_CREATE_BUGS === 'true' },
        );
        await saveJSON(reportPath, report);
        console.log(JSON.stringify(actions));
      });
  } else {
    console.log(
      'Commands: epic-pull | epic-plan | epic-publish | doctor | demo | pull --issue PANV-63279 | generate | coverage | inspect-testrail | publish-cases | run | file-bugs | publish-results\nOptions: --plan FILE --bindings FILE --report FILE --mapping FILE --apply. See README.md.',
    );
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
