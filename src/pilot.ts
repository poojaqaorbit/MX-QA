import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { coverage, readJSON, saveJSON, validatePlan } from './core.js';
import { draftSource, mergeSupplementalCases, planEpic } from './epic.js';
import type { EpicPlan, EpicSnapshot } from './epic.js';
import { Jira } from './jira.js';

export async function preparePilot(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      source: { type: 'string', default: 'snapshot' },
      story: { type: 'string', default: 'PANV-63279' },
      'reviewed-plan': { type: 'string' },
    },
  });
  const { source, story } = values;
  if (source !== 'snapshot' && source !== 'jira')
    throw new Error('Use --source snapshot or --source jira.');
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(story))
    throw new Error('Invalid story key.');

  const jiraSource =
    source === 'jira' ? await new Jira().source(story) : undefined;
  const snapshot = jiraSource
    ? undefined
    : await readJSON<EpicSnapshot>('requirements/epic-snapshot.json');
  const snapshotStory = snapshot?.stories.find(({ key }) => key === story);
  const original = jiraSource
    ? draftSource(jiraSource)
    : planEpic(snapshot!).plans.find(({ issueKey }) => issueKey === story);
  const sourceRecord = jiraSource ?? snapshotStory;
  if (!original || !sourceRecord)
    throw new Error(
      `${story} has no draftable criteria in the selected source.`,
    );

  let plan = original;
  let supplementalNote: string | undefined;
  try {
    const draft = validatePlan(
      await readJSON(`requirements/drafts/${story}.plan.json`),
    );
    plan = mergeSupplementalCases(original, draft);
  } catch (error) {
    supplementalNote =
      (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'No supplemental negative or edge cases are checked in for this story.'
        : error instanceof Error
          ? error.message
          : 'Supplemental cases could not be validated.';
  }

  const reviewedFile = values['reviewed-plan'];
  const savedEpic = reviewedFile
    ? await readJSON<EpicPlan>(reviewedFile)
    : undefined;
  const savedStory = savedEpic?.plans.find(
    ({ issueKey }) => issueKey === story,
  );
  if (reviewedFile && !savedStory)
    throw new Error(`${story} is absent from ${reviewedFile}.`);
  const previous = savedStory ? validatePlan(savedStory) : undefined;
  const previousCriteria = new Map(
    previous?.acceptanceCriteria.map(({ id, text }) => [id, text]),
  );
  const currentCriteria = new Map(
    plan.acceptanceCriteria.map(({ id, text }) => [id, text]),
  );
  const changedCriteria = previous
    ? [
        ...new Set([...previousCriteria.keys(), ...currentCriteria.keys()]),
      ].flatMap((id) => {
        const before = previousCriteria.get(id);
        const current = currentCriteria.get(id);
        return before === current ? [] : [{ id, before, current }];
      })
    : [];
  const priorReview = !previous
    ? 'not-supplied'
    : !jiraSource
      ? 'historical-source'
      : previous.sourceRevision === plan.sourceRevision
        ? 'current'
        : 'revision-changed';

  await mkdir('work', { recursive: true });
  const output = await mkdtemp(join('work', 'pilot-'));
  const sourceFile = join(output, 'source.json');
  const planFile = join(output, 'draft.plan.json');
  const analysisFile = join(output, 'analysis.json');
  await saveJSON(sourceFile, sourceRecord);
  await saveJSON(planFile, plan);
  await saveJSON(analysisFile, {
    story,
    source: source === 'jira' ? 'current-jira-read' : 'historical-snapshot',
    sourceRevision: plan.sourceRevision,
    status: 'draft-not-executed',
    criteria: coverage(plan),
    supplementalCases: plan.cases.length - original.cases.length,
    supplementalNote,
    previousReview: {
      status: priorReview,
      sourceRevision: previous?.sourceRevision,
      changedCriteria,
      reviewedCaseIds:
        previous?.cases
          .filter(({ reviewed }) => reviewed === true)
          .map(({ id }) => id) ?? [],
    },
    next: 'Review exact outcomes, test data and evidence gaps before reconciling cases into the reviewed epic plan.',
  });
  return {
    story,
    source,
    criteria: plan.acceptanceCriteria.length,
    drafts: plan.cases.length,
    priorReview,
    criteriaWithTextDifferences: changedCriteria.map(({ id }) => id),
    supplementalNote,
    sourceFile,
    planFile,
    analysisFile,
  };
}
