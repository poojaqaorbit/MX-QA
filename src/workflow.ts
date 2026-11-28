import type { Report, Plan, JiraPort } from './types.js';
import type { Journal } from './core.js';
import { fingerprint, defectEligible } from './core.js';
export async function fileDefects(
  report: Pick<Report, 'issueKey' | 'sourceRevision' | 'build' | 'results'>,
  plan: Plan,
  jira: JiraPort,
  journal: Journal,
  { apply = false, enabled = false } = {},
) {
  if (
    report.sourceRevision !== plan.sourceRevision ||
    report.issueKey !== plan.issueKey
  )
    throw new Error('Report does not match the source plan');
  if (!report.build) throw new Error('Build missing');
  // Never infer product failure from an unmapped AC or missing automation.
  if (apply && enabled) await jira.assertCurrent(plan);
  const actions = [];
  for (const r of report.results) {
    if (
      r.issueKey !== plan.issueKey ||
      !plan.cases.some((c) => c.id === r.caseId)
    )
      throw new Error('Unmapped result');
    const design = plan.cases.find((c) => c.id === r.caseId)!;
    if (
      r.build !== report.build ||
      r.expected !== design.expected ||
      JSON.stringify([...r.acIds].sort()) !==
        JSON.stringify([...design.acIds].sort())
    )
      throw new Error(
        'Result expectation, ACs or build do not match reviewed plan',
      );
    const candidate = { ...r, sourceCurrent: apply && enabled };
    if (!apply || !enabled) {
      actions.push({
        caseId: r.caseId,
        action: 'preview-only',
        classification: r.classification || r.status,
      });
      continue;
    }
    if (!defectEligible(candidate)) {
      actions.push({
        caseId: r.caseId,
        action: 'no-auto-bug',
        reason: r.status,
      });
      continue;
    }
    const marker = fingerprint(plan.issueKey, r.caseId);
    const existing = await jira.findDefect(marker, plan.issueKey, r.title);
    if (existing?.needsReview) {
      actions.push({
        caseId: r.caseId,
        action: 'duplicate-review-needed',
        candidates: existing.candidates,
      });
      continue;
    }
    if (existing) {
      r.defectKey = existing.key;
      actions.push({
        caseId: r.caseId,
        action: 'linked-existing',
        key: existing.key,
      });
      continue;
    }
    const defect = await journal.mutation(`defect:${marker}`, () =>
      jira.createDefect(candidate, marker),
    );
    r.defectKey = defect.key;
    actions.push({ caseId: r.caseId, action: 'created', key: defect.key });
  }
  return actions;
}
