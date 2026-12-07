import { redact } from './triage.js';
import type {
  Env,
  Fetcher,
  RemoteItem,
  Suite,
  Metadata,
  Plan,
  Mapping,
  Report,
} from './types.js';
import type { Journal } from './core.js';
import { HttpClient, basic } from './http.js';
import { requireValue, positiveId, fingerprint, hash, plain } from './core.js';
export class TestRail {
  env: Env;
  http: HttpClient;
  constructor(env: Env = process.env, fetcher: Fetcher = fetch) {
    this.env = env;
    this.http = new HttpClient(
      requireValue(env.TESTRAIL_BASE_URL, 'TESTRAIL_BASE_URL'),
      basic(
        requireValue(env.TESTRAIL_EMAIL, 'TESTRAIL_EMAIL'),
        requireValue(env.TESTRAIL_API_KEY, 'TESTRAIL_API_KEY'),
      ),
      fetcher,
    );
  }
  call(route: string, body?: unknown): Promise<unknown> {
    return this.http.request(
      `/index.php?/api/v2/${route}`,
      body === undefined ? {} : { method: 'POST', body },
    );
  }
  async list(route: string, key: string): Promise<RemoteItem[]> {
    const all: RemoteItem[] = [];
    let offset = 0;
    while (true) {
      const p = (await this.call(
        `${route}&limit=250&offset=${offset}`,
      )) as Record<string, unknown> & { _links?: { next?: string } };
      if (Array.isArray(p)) {
        all.push(...p);
        if (p.length === 250)
          throw new Error(
            'Legacy 250-item response cannot prove pagination complete',
          );
        break;
      }
      const items = p[key];
      if (!Array.isArray(items))
        throw new Error(`Unexpected TestRail ${key} response`);
      all.push(...(items as RemoteItem[]));
      if (!p._links?.next) break;
      if (!items.length) throw new Error('Incomplete TestRail pagination');
      offset += items.length;
    }
    return all;
  }
  async inspect(): Promise<Metadata> {
    const suite = (await this.call(
      `get_suite/${positiveId(this.env.TESTRAIL_SUITE_ID, 'suite ID')}`,
    )) as Suite;
    return {
      suite,
      sections: await this.list(
        `get_sections/${suite.project_id}&suite_id=${suite.id}`,
        'sections',
      ),
      templates: (await this.call(
        `get_templates/${suite.project_id}`,
      )) as RemoteItem[],
      fields: (await this.call('get_case_fields')) as { system_name: string }[],
      caseTypes: (await this.call('get_case_types')) as RemoteItem[],
      statuses: (await this.call('get_statuses')) as RemoteItem[],
    };
  }
  async ensureSection(
    name: string,
    parentId: number,
    journal: Journal,
  ): Promise<RemoteItem> {
    const meta = await this.inspect();
    if (!meta.sections.some((s) => s.id === parentId))
      throw new Error('Invalid parent section');
    const marker = `mx-agent-section:${name}`;
    const siblings = meta.sections.filter((s) => s.parent_id === parentId);
    const found = siblings.filter((s) => plain(s.description) === marker);
    if (found.length > 1)
      throw new Error('Duplicate managed sections; reconcile');
    if (found[0]) return found[0];
    if (siblings.some((s) => s.name === name))
      throw new Error(
        `TestRail section ${name} exists under parent ${parentId} without a matching ownership marker; reconcile before publishing`,
      );
    return journal.mutation(
      `section:${meta.suite.id}:${parentId}:${name}`,
      () =>
        this.call(`add_section/${meta.suite.project_id}`, {
          suite_id: meta.suite.id,
          parent_id: parentId,
          name,
          description: marker,
        }),
    ) as Promise<RemoteItem>;
  }
  async publish(plan: Plan, journal: Journal): Promise<Mapping> {
    if (!plan.cases.length || plan.cases.some((c) => c.reviewed !== true))
      throw new Error('Only reviewed cases can be published to TestRail');
    const meta = await this.inspect(),
      env = this.env;
    const section = positiveId(env.TESTRAIL_SECTION_ID, 'TESTRAIL_SECTION_ID');
    if (!meta.sections.some((s) => s.id === section))
      throw new Error('Section does not belong to configured suite');
    const template = positiveId(
      env.TESTRAIL_TEMPLATE_ID,
      'TESTRAIL_TEMPLATE_ID',
    );
    if (!meta.templates.some((t) => t.id === template))
      throw new Error('Invalid template');
    // This implementation intentionally supports the standard Steps template only.
    const fieldNames = new Set(meta.fields.map((f) => f.system_name));
    if (
      !['custom_preconds', 'custom_steps', 'custom_expected'].every((k) =>
        fieldNames.has(k),
      )
    )
      throw new Error(
        'Configure a standard Steps template with Preconditions/Steps/Expected Results',
      );
    const cases = await this.list(
      `get_cases/${meta.suite.project_id}&suite_id=${meta.suite.id}`,
      'cases',
    );
    const mapping: Mapping = {
      issueKey: plan.issueKey,
      sourceRevision: plan.sourceRevision,
      projectId: meta.suite.project_id,
      suiteId: meta.suite.id,
      cases: {},
    };
    for (const c of plan.cases) {
      const marker = fingerprint(plan.issueKey, c.id);
      const matches = cases.filter((x) =>
        String(x.custom_preconds || '').includes(`[${marker}]`),
      );
      if (matches.length > 1)
        throw new Error(
          'Multiple managed cases have the same marker; reconcile before continuing',
        );
      const payload: Record<string, unknown> = {
        title: c.title,
        template_id: template,
        refs: [this.env.TESTRAIL_EPIC_REF, plan.issueKey]
          .filter(Boolean)
          .join(', '),
        custom_preconds: `[${marker}]\nSource revision: ${plan.sourceRevision}\nACs: ${c.acIds.join(', ')}\nReadiness: ${c.readiness}\n${c.preconditions}`,
        custom_steps: c.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'),
        custom_expected: c.expected,
      };
      if (env.TESTRAIL_CASE_TYPE_ID)
        payload.type_id = positiveId(env.TESTRAIL_CASE_TYPE_ID, 'case type');
      const existing = matches[0];
      if (existing && existing.section_id !== section)
        throw new Error(
          'Managed case moved to another section; review before updating',
        );
      const prefix = `case:${marker}:`;
      if (
        Object.entries(journal.data).some(
          ([key, value]) => key.startsWith(prefix) && value.state === 'pending',
        )
      )
        throw new Error(
          'Uncertain prior case write; reconcile remote state before retry',
        );
      if (
        existing &&
        Object.entries(payload).every(
          ([key, value]) =>
            JSON.stringify(
              (existing as unknown as Record<string, unknown>)[key],
            ) === JSON.stringify(value),
        )
      ) {
        mapping.cases[c.id] = existing.id;
        continue;
      }
      // Generation prevents a previously completed payload from suppressing a later legitimate revert.
      const generation = Object.keys(journal.data).filter((key) =>
        key.startsWith(prefix),
      ).length;
      const op = `${prefix}${generation}:${hash(payload)}`;
      const saved = await journal.mutation(op, () =>
        this.call(
          existing ? `update_case/${existing.id}` : `add_case/${section}`,
          payload,
        ),
      );
      mapping.cases[c.id] = (saved as RemoteItem).id;
    }
    return mapping;
  }
  async publishResults(report: Report, mapping: Mapping, journal: Journal) {
    if (mapping.sourceRevision !== report.sourceRevision)
      throw new Error(
        'Report and case mapping have different requirement revisions',
      );
    const statuses = (await this.call('get_statuses')) as RemoteItem[];
    const vars = {
      passed: 'TESTRAIL_PASSED_STATUS',
      failed: 'TESTRAIL_FAILED_STATUS',
      blocked: 'TESTRAIL_BLOCKED_STATUS',
      skipped: 'TESTRAIL_SKIPPED_STATUS',
    };
    if (mapping.issueKey && mapping.issueKey !== report.issueKey)
      throw new Error('Mapping belongs to another story');
    const ids = new Set<string>();
    for (const result of report.results) {
      if (
        ids.has(result.caseId) ||
        !mapping.cases[result.caseId] ||
        result.issueKey !== report.issueKey ||
        result.build !== report.build
      )
        throw new Error('Unmapped, duplicate or inconsistent result');
      ids.add(result.caseId);
      const value = this.env[vars[result.status]];
      if (result.status !== 'skipped' && !value)
        throw new Error('Configure TestRail status IDs from inspect-testrail');
      if (value && !statuses.some((s) => s.id === positiveId(value, 'status')))
        throw new Error('Unknown TestRail status');
    }
    const run = await journal.mutation(`run:${report.runId}`, () =>
      this.call(`add_run/${mapping.projectId}`, {
        suite_id: mapping.suiteId,
        name: `MX ${report.issueKey} ${report.runId}`,
        include_all: false,
        case_ids: Object.values(mapping.cases),
        refs: report.issueKey,
        description: `Build ${report.build}; environment ${report.environment}`,
      }),
    );
    for (const result of report.results) {
      const caseId = mapping.cases[result.caseId];
      if (!caseId) throw new Error('Result has no TestRail case mapping');
      const statusValue =
        this.env[vars[result.status] || 'TESTRAIL_BLOCKED_STATUS'];
      const payload: Record<string, unknown> = {
        comment: JSON.stringify(redact(result), null, 2),
        version: report.build,
      };
      if (statusValue) {
        const status = positiveId(statusValue, 'status');
        if (!statuses.some((s) => s.id === status))
          throw new Error('Unknown TestRail status');
        payload.status_id = status;
      } else if (result.status !== 'skipped')
        throw new Error('Configure TestRail status IDs from inspect-testrail');
      if (result.defectKey) payload.defects = result.defectKey;
      await journal.mutation(`result:${report.runId}:${caseId}`, () =>
        this.call(
          `add_result_for_case/${(run as RemoteItem).id}/${caseId}`,
          payload,
        ),
      );
    }
    return { runId: (run as RemoteItem).id };
  }
}
