import type { Source, Plan, Env } from './types.js';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  hash,
  validatePlan,
  coverage,
  saveJSON,
  requireValue,
  Journal,
  reviewedPlan,
} from './core.js';
import { Jira } from './jira.js';
import { TestRail } from './testrail.js';
export interface StorySnapshot {
  key: string;
  summary: string;
  status: string;
  updated: string;
  description: string;
  acceptanceText: string;
}
export interface EpicSnapshot {
  epicKey: string;
  retrievedAt: string;
  source: string;
  complete: boolean;
  stories: StorySnapshot[];
}
export interface EpicPlan {
  epicKey: string;
  snapshotRevision: string;
  plans: Plan[];
  excluded: { key: string; reason: string }[];
  mode: 'draft-not-executed';
}
export function criteria(text: string) {
  const cleaned = text
    .replace(/!\[.*?\]\([^\n]*\)/g, '')
    .replace(/Prototype screen:[^\n]*/g, '');
  const re = /^[#*\s]*AC\s*(\d+)\s*[-—:–]\s*(.+)$/gm;
  const matches = [...cleaned.matchAll(re)];
  if (!matches.length)
    throw new Error(
      'No numbered acceptance criteria: human extraction required',
    );
  return matches.map((m, i) => ({
    id: `AC${m[1]}`,
    text: cleaned
      .slice(m.index!, matches[i + 1]?.index ?? cleaned.length)
      .replace(/^[#*\s]+/, '')
      .trim(),
  }));
}
// Deterministic drafting preserves the source verbatim; it does not infer selectors, APIs or execution readiness.
export function draftSource(source: Source): Plan {
  const acs = criteria(source.acceptanceText);
  return validatePlan({
    schemaVersion: 1,
    issueKey: source.issueKey,
    sourceRevision: source.sourceRevision,
    title: source.title,
    acceptanceCriteria: acs,
    cases: acs.map((ac) => ({
      id: `${ac.id.toLowerCase()}-acceptance`,
      title: `${source.issueKey}: ${ac.text.split('\n')[0].replace(/\*\*/g, '')}`,
      acIds: [ac.id],
      preconditions:
        'Authorized synthetic tenant/account and agreed document/section/search data; confirm deployed build and story-specific prototype baseline.',
      steps: [
        ...ac.text
          .split('\n')
          .map((x) => x.trim())
          .filter((x) => /^(?:\*\*)?(Given|When|And)/i.test(x)),
        'Verify all outcomes below against the current story; record evidence and cleanup.',
      ],
      expected: ac.text,
      readiness: 'manual' as const,
      reviewed: false,
    })),
    clarifications: [
      'Draft per criterion; QA must split independent scenarios, confirm fixtures/oracles and review semantic completeness. Not runnable bindings or verified coverage.',
    ],
  });
}

export function mergeSupplementalCases(plan: Plan, draft: Plan): Plan {
  validatePlan(plan);
  validatePlan(draft);
  const normalize = (text: string) =>
    text
      .replace(/\*\*|\u200c/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const current = new Map(
    plan.acceptanceCriteria.map(({ id, text }) => [id, normalize(text)]),
  );
  if (
    draft.issueKey !== plan.issueKey ||
    draft.acceptanceCriteria.length !== current.size ||
    draft.acceptanceCriteria.some(
      ({ id, text }) => current.get(id) !== normalize(text),
    )
  ) {
    throw new Error(
      `${plan.issueKey}: reconcile the supplemental cases with the current acceptance criteria before merging.`,
    );
  }
  const existingIds = new Set(plan.cases.map(({ id }) => id));
  const additions = draft.cases.filter(
    ({ id }) => !id.endsWith('-acceptance') && !existingIds.has(id),
  );
  return validatePlan({
    ...plan,
    cases: [
      ...plan.cases,
      ...additions.map((item) => ({ ...item, reviewed: false })),
    ],
    dependencies: plan.dependencies ?? draft.dependencies,
    clarifications: [
      ...new Set([
        ...(plan.clarifications ?? []),
        ...(draft.clarifications ?? []),
      ]),
    ],
  });
}
export function planEpic(
  snapshot: EpicSnapshot,
  statuses: string[] = ['Merged'],
): EpicPlan {
  if (!snapshot.complete)
    throw new Error('Incomplete epic enumeration; refuse coverage claim');
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(snapshot.epicKey))
    throw new Error('Invalid epic key');
  const seen = new Set<string>();
  const plans: Plan[] = [];
  const excluded: EpicPlan['excluded'] = [];
  for (const s of snapshot.stories) {
    if (seen.has(s.key)) throw new Error('Duplicate child story');
    seen.add(s.key);
    if (!statuses.includes(s.status)) {
      excluded.push({
        key: s.key,
        reason: `Status ${s.status} is not selected`,
      });
      continue;
    }
    if (!s.acceptanceText) {
      excluded.push({
        key: s.key,
        reason: 'Acceptance criteria missing; clarification needed',
      });
      continue;
    }
    try {
      plans.push(
        draftSource({
          issueKey: s.key,
          title: s.summary,
          description: s.description,
          acceptanceText: s.acceptanceText,
          updated: s.updated,
          comments: [],
          sourceRevision: hash(s),
        }),
      );
    } catch (e) {
      excluded.push({
        key: s.key,
        reason: e instanceof Error ? e.message : 'Criteria extraction failed',
      });
    }
  }
  return {
    epicKey: snapshot.epicKey,
    snapshotRevision: hash(snapshot),
    plans,
    excluded,
    mode: 'draft-not-executed',
  };
}
export async function pullEpic(
  jira: Jira,
  key: string,
  statuses: string[] = ['Merged'],
): Promise<EpicPlan> {
  const children = await jira.children(key);
  const plans: Plan[] = [];
  const excluded: EpicPlan['excluded'] = [];
  for (const child of children) {
    if (child.fields.issuetype.name !== 'Story') {
      excluded.push({ key: child.key, reason: 'Not a Story' });
      continue;
    }
    if (!statuses.includes(child.fields.status.name)) {
      excluded.push({
        key: child.key,
        reason: `Status ${child.fields.status.name} is not selected`,
      });
      continue;
    }
    // Preserve comments and source revisions through the same adapter used by publication.
    try {
      plans.push(draftSource(await jira.source(child.key)));
    } catch (e) {
      excluded.push({
        key: child.key,
        reason: e instanceof Error ? e.message : 'Source unavailable',
      });
    }
  }
  return {
    epicKey: key,
    snapshotRevision: hash(children),
    plans,
    excluded,
    mode: 'draft-not-executed',
  };
}
export async function writeEpic(epic: EpicPlan, dir = 'work/epic') {
  await saveJSON(`${dir}/epic.json`, epic);
  for (const p of epic.plans) {
    await saveJSON(`${dir}/${p.issueKey}.plan.json`, p);
    await saveJSON(`${dir}/${p.issueKey}.coverage.json`, coverage(p));
  }
  return {
    stories: epic.plans.length,
    cases: epic.plans.reduce((n, p) => n + p.cases.length, 0),
    excluded: epic.excluded,
  };
}

export async function writeEpicPreview(epic: EpicPlan, directory?: string) {
  let output: string;
  if (directory) {
    await mkdir(dirname(directory), { recursive: true });
    try {
      await mkdir(directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST')
        throw new Error(
          `Epic draft directory already exists: ${directory}. Choose a new directory and reconcile changes before replacing any reviewed plan.`,
        );
      throw error;
    }
    output = directory;
  } else {
    await mkdir('work', { recursive: true });
    output = await mkdtemp(join('work', 'epic-preview-'));
  }
  return {
    ...(await writeEpic(epic, output)),
    plan: join(output, 'epic.json'),
  };
}
export async function publishEpic(
  epic: EpicPlan,
  jira: Jira,
  tr: TestRail,
  journal: Journal,
  env: Env = process.env,
) {
  // Validate the entire collection before the first remote mutation; recheck each story during sync too.
  const plans = epic.plans.map(reviewedPlan).filter((p) => p.cases.length);
  if (!plans.length) throw new Error('No reviewed cases to publish');
  for (const p of plans) {
    validatePlan(p);
    await jira.assertCurrent(p);
  }
  const meta = await tr.inspect();
  const parentId = Number(
    requireValue(env.TESTRAIL_SECTION_ID, 'TESTRAIL_SECTION_ID'),
  );
  if (!meta.sections.some((s) => s.id === parentId))
    throw new Error('Parent section outside target suite');
  const parent = await tr.ensureSection(epic.epicKey, parentId, journal);
  const mappings: Record<string, unknown> = {};
  for (const p of plans) {
    await jira.assertCurrent(p);
    const section = await tr.ensureSection(p.issueKey, parent.id, journal);
    const child = new TestRail(
      { ...env, TESTRAIL_SECTION_ID: String(section.id) },
      tr.http.fetcher,
    );
    mappings[p.issueKey] = await child.publish(p, journal);
    // Persist each successful mapping so a partial epic sync is recoverable.
    await saveJSON(
      `work/epic/${p.issueKey}.mapping.json`,
      mappings[p.issueKey],
    );
  }
  return mappings;
}
