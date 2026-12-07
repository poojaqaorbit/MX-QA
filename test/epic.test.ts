import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readJSON, Journal, plain } from '../src/core.js';
import {
  planEpic,
  criteria,
  mergeSupplementalCases,
  writeEpicPreview,
  publishEpic,
  type EpicSnapshot,
} from '../src/epic.js';
import { Jira } from '../src/jira.js';
import { TestRail } from '../src/testrail.js';
import { classify, redact } from '../src/triage.js';
import { affected } from '../src/impact.js';
import type { Plan, RemoteItem } from '../src/types.js';
const jiraEnv = {
  JIRA_BASE_URL: 'https://jira.example',
  JIRA_EMAIL: 'synthetic',
  JIRA_API_TOKEN: 'synthetic',
  JIRA_AC_FIELD: 'customfield_12500',
};
void test('live-source snapshot: five merged stories produce 26 criterion drafts, no executed coverage', async () => {
  const epic = planEpic(
    await readJSON<EpicSnapshot>('requirements/epic-snapshot.json'),
  );
  assert.equal(epic.plans.length, 5);
  assert.equal(
    epic.plans.reduce((n, p) => n + p.cases.length, 0),
    26,
  );
  assert.equal(epic.excluded.length, 0);
  assert(
    epic.plans.every((p) => p.cases.every((c) => c.readiness === 'manual')),
  );
  assert.match(epic.plans[0].acceptanceCriteria[0].text, /hover/);
});
void test('criteria parser retains source text and recognises Markdown heading forms', () => {
  assert.deepEqual(
    criteria(
      '**AC 1 — One**\nGiven a user\nThen safe\n### AC2 - Two\nThen other',
    ).map((x) => x.id),
    ['AC1', 'AC2'],
  );
  assert.match(plain('<p>AC 1 - One</p><p>Given user</p>'), /\n/);
});
void test('supplemental drafts preserve approvals and require matching criteria', async () => {
  const original = planEpic(
    await readJSON<EpicSnapshot>('requirements/epic-snapshot.json'),
  ).plans[0];
  const draft = await readJSON<Plan>(
    'requirements/drafts/PANV-63279.plan.json',
  );
  original.cases[0].reviewed = true;
  const merged = mergeSupplementalCases(original, draft);
  assert.equal(original.cases.length, original.acceptanceCriteria.length);
  assert.ok(merged.cases.length > original.cases.length);
  assert.deepEqual(
    merged.cases.filter(({ reviewed }) => reviewed),
    [original.cases[0]],
  );
  assert.deepEqual(mergeSupplementalCases(merged, draft), merged);
  draft.acceptanceCriteria[0].text += ' A changed expected outcome.';
  assert.throws(() => mergeSupplementalCases(original, draft), /reconcile/);
});
void test('incomplete and duplicated epic snapshots fail closed', async () => {
  const source = await readJSON<EpicSnapshot>(
    'requirements/epic-snapshot.json',
  );
  assert.throws(() => planEpic({ ...source, complete: false }), /Incomplete/);
  assert.throws(
    () =>
      planEpic({ ...source, stories: [source.stories[0], source.stories[0]] }),
    /Duplicate/,
  );
});
void test('status filtering exposes excluded stories; missing AC stays explicit', async () => {
  const source = await readJSON<EpicSnapshot>(
    'requirements/epic-snapshot.json',
  );
  source.stories[0].status = 'In Progress';
  source.stories[1].acceptanceText = '';
  const plan = planEpic(source);
  assert.equal(plan.plans.length, 3);
  assert.equal(plan.excluded.length, 2);
});
void test('epic publishing rejects unreviewed drafts before remote calls', async () => {
  const snapshot = await readJSON<EpicSnapshot>(
    'requirements/epic-snapshot.json',
  );
  const epic = planEpic(snapshot);
  const jira = new Jira(jiraEnv);
  jira.assertCurrent = async () => {
    throw new Error('unexpected remote call');
  };
  const tr = new TestRail({
    TESTRAIL_BASE_URL: 'https://tr.example',
    TESTRAIL_EMAIL: 'u',
    TESTRAIL_API_KEY: 'k',
  });
  await assert.rejects(
    publishEpic(epic, jira, tr, new Journal()),
    /No reviewed cases/,
  );
});
void test('Jira enumerates all child pages; repeated token stops rather than truncating coverage', async () => {
  let calls = 0;
  const jira = new Jira(jiraEnv, async (_url, options) => {
    calls++;
    const body = JSON.parse(String(options?.body));
    assert.match(body.jql, /parent = PANV-63274/);
    return Response.json(
      calls === 1
        ? { issues: [{ key: 'PANV-1' }], isLast: false, nextPageToken: 'page2' }
        : { issues: [{ key: 'PANV-2' }], isLast: true },
    );
  });
  assert.equal((await jira.children('PANV-63274')).length, 2);
  assert.equal(calls, 2);
  const bad = new Jira(jiraEnv, async () =>
    Response.json({ issues: [], nextPageToken: 'same', isLast: false }),
  );
  await assert.rejects(bad.children('PANV-63274'), /repeated/);
});
void test('epic TestRail sync creates stable epic/story hierarchy and reuses cases [mock API]', async () => {
  const snapshot = await readJSON<EpicSnapshot>(
    'requirements/epic-snapshot.json',
  );
  const epic = planEpic({ ...snapshot, stories: [snapshot.stories[1]] });
  epic.plans[0].cases.forEach((c) => (c.reviewed = true));
  const journal = await new Journal(
    path.join(await mkdtemp(path.join(tmpdir(), 'mx-epic-')), 'journal.json'),
  ).load();
  const sections: RemoteItem[] = [{ id: 10 }];
  const cases: RemoteItem[] = [];
  let writes = 0;
  const env = {
    TESTRAIL_BASE_URL: 'https://tr.example',
    TESTRAIL_EMAIL: 'synthetic',
    TESTRAIL_API_KEY: 'synthetic',
    TESTRAIL_SUITE_ID: '64809',
    TESTRAIL_SECTION_ID: '10',
    TESTRAIL_TEMPLATE_ID: '1',
  };
  const fetcher = async (url: URL, options?: RequestInit) => {
    const route = url.search.split('/api/v2/')[1].split('&')[0];
    const body = JSON.parse(String(options?.body || '{}'));
    if (route === 'get_suite/64809')
      return Response.json({ id: 64809, project_id: 8 });
    if (route === 'get_sections/8')
      return Response.json({
        sections: sections.map((section) => ({
          ...section,
          description: section.description
            ? `<p>${section.description}</p>\n`
            : undefined,
        })),
        _links: { next: null },
      });
    if (route === 'get_templates/8') return Response.json([{ id: 1 }]);
    if (route === 'get_case_fields')
      return Response.json(
        ['custom_preconds', 'custom_steps', 'custom_expected'].map(
          (system_name) => ({ system_name }),
        ),
      );
    if (route === 'get_case_types' || route === 'get_statuses')
      return Response.json([]);
    if (route === 'get_cases/8')
      return Response.json({ cases, _links: { next: null } });
    if (route === 'add_section/8') {
      writes++;
      const section = { ...body, id: sections.length + 10 };
      sections.push(section);
      return Response.json(section);
    }
    if (route.startsWith('add_case/')) {
      writes++;
      const c = {
        ...body,
        id: cases.length + 100,
        section_id: Number(route.split('/')[1]),
      };
      cases.push(c);
      return Response.json(c);
    }
    throw new Error(`Unexpected mock route ${route}`);
  };
  const tr = new TestRail(env, fetcher);
  const jira = new Jira(jiraEnv);
  jira.assertCurrent = async () => {};
  const a = await publishEpic(epic, jira, tr, journal, env);
  const freshJournal = new Journal(
    path.join(path.dirname(journal.file), 'fresh.json'),
  );
  const savedEpic = await tr.ensureSection(epic.epicKey, 10, freshJournal);
  assert.equal(savedEpic.id, sections[1].id);
  assert.equal(
    (await tr.ensureSection(epic.plans[0].issueKey, savedEpic.id, freshJournal))
      .id,
    sections[2].id,
  );
  const b = await publishEpic(epic, jira, tr, journal, env);
  assert.deepEqual(a, b);
  assert.equal(writes, 6);
  assert.equal(sections[1].parent_id, 10);
  assert.equal(sections[2].parent_id, sections[1].id);
  assert.equal(cases.length, 4);
  sections.push({
    id: 90,
    parent_id: 10,
    name: 'PANV-99999',
    description: 'Manual section',
  });
  await assert.rejects(
    tr.ensureSection('PANV-99999', 10, freshJournal),
    /without a matching ownership marker/,
  );
  sections.push({ ...sections[1], id: 91 });
  await assert.rejects(
    tr.ensureSection(epic.epicKey, 10, freshJournal),
    /Duplicate managed sections/,
  );
  assert.equal(writes, 6);
});
void test('classification separates environment, data, automation and suspected product failures', () => {
  const e = {
    authenticated: true,
    setup: true,
    oracleVerified: true,
    assertionFailed: true,
    reproduced: true,
    environmentHealthy: true,
    automationError: false,
  };
  assert.equal(classify(e), 'suspected-application');
  assert.equal(classify({ ...e, setup: false }), 'test-data');
  assert.equal(classify({ ...e, authenticated: false }), 'environment');
  assert.equal(classify({ ...e, automationError: true }), 'automation');
  assert.equal(
    classify({ ...e, oracleVerified: false }),
    'insufficient-evidence',
  );
});
void test('structured logs redact secret fields, bearer values and URL query strings', () => {
  assert.deepEqual(
    redact({
      password: 'secret',
      nested: { authorization: 'key' },
      url: 'https://example.test/path?token=hidden',
      message: 'Bearer hidden',
    }),
    {
      password: '[REDACTED]',
      nested: { authorization: '[REDACTED]' },
      url: 'https://example.test/path',
      message: 'Bearer [REDACTED]',
    },
  );
});
void test('impact selection always retains baseline and expands shared changes', () => {
  assert.deepEqual(affected(['src/runner.ts']).selected, [
    'tests/api',
    'tests/local',
    'tests/live',
  ]);
  assert(
    affected(['docs/guide.md']).baseline.includes(
      'tests/live/readiness.spec.ts',
    ),
  );
});
void test('epic refresh refuses to replace an existing reviewed directory', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mx-epic-preview-'));
  const directory = path.join(root, 'draft');
  const draft = planEpic(
    await readJSON<EpicSnapshot>('requirements/epic-snapshot.json'),
  );
  const first = await writeEpicPreview(draft, directory);
  draft.plans[0].cases[0].reviewed = true;
  await assert.rejects(writeEpicPreview(draft, directory), /already exists/);
  const existing = await readJSON<typeof draft>(first.plan);
  assert.equal(existing.plans[0].cases[0].reviewed, false);
});
