import type {
  Env,
  Fetcher,
  Source,
  Plan,
  Defect,
  DefectMatch,
  TestResult,
} from './types.js';
import { HttpClient, basic } from './http.js';
import { requireValue, plain, hash, adf } from './core.js';
export class Jira {
  env: Env;
  http: HttpClient;
  constructor(env: Env = process.env, fetcher: Fetcher = fetch) {
    this.env = env;
    this.http = new HttpClient(
      requireValue(env.JIRA_BASE_URL, 'JIRA_BASE_URL'),
      basic(
        requireValue(env.JIRA_EMAIL, 'JIRA_EMAIL'),
        requireValue(env.JIRA_API_TOKEN, 'JIRA_API_TOKEN'),
      ),
      fetcher,
    );
  }
  async source(key: string): Promise<Source> {
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) throw new Error('Invalid Jira key');
    const field = requireValue(this.env.JIRA_AC_FIELD, 'JIRA_AC_FIELD');
    const issue = await this.http.request<{
      fields: Record<string, unknown> & { summary: string; updated: string };
    }>(
      `/rest/api/3/issue/${key}?fields=summary,description,updated,${encodeURIComponent(field)}`,
    );
    const comments: Source['comments'] = [];
    let start = 0;
    while (true) {
      const p = await this.http.request<{
        comments: { id: string; body: unknown; updated?: string }[];
        total: number;
      }>(`/rest/api/3/issue/${key}/comment?startAt=${start}&maxResults=100`);
      comments.push(
        ...p.comments.map((c) => ({
          id: c.id,
          text: plain(c.body),
          updated: c.updated,
        })),
      );
      start += p.comments.length;
      if (start >= p.total) break;
      if (!p.comments.length)
        throw new Error('Incomplete Jira comment pagination');
    }
    const source = {
      issueKey: key,
      title: issue.fields.summary,
      description: plain(issue.fields.description),
      acceptanceText: plain(issue.fields[field]),
      updated: issue.fields.updated,
      comments,
    };
    if (!source.acceptanceText)
      throw new Error(
        'Acceptance criteria field is empty; clarification needed',
      );
    return { ...source, sourceRevision: hash(source) };
  }
  async children(key: string): Promise<
    {
      key: string;
      fields: { status: { name: string }; issuetype: { name: string } };
    }[]
  > {
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) throw new Error('Invalid epic key');
    const rows: {
      key: string;
      fields: { status: { name: string }; issuetype: { name: string } };
    }[] = [];
    let token: string | undefined;
    const seen = new Set<string>();
    do {
      const page = await this.http.request<{
        issues: typeof rows;
        isLast?: boolean;
        nextPageToken?: string;
      }>('/rest/api/3/search/jql', {
        method: 'POST',
        body: {
          jql: `parent = ${key} ORDER BY key`,
          fields: ['status', 'issuetype'],
          maxResults: 100,
          ...(token ? { nextPageToken: token } : {}),
        },
      });
      if (!Array.isArray(page.issues))
        throw new Error('Invalid Jira child response');
      rows.push(...page.issues);
      if (page.isLast === true) break;
      token = page.nextPageToken;
      if (!token || seen.has(token))
        throw new Error('Incomplete/repeated Jira child pagination');
      seen.add(token);
    } while (token);
    return rows;
  }
  async assertCurrent(plan: Plan) {
    const current = await this.source(plan.issueKey);
    if (current.sourceRevision !== plan.sourceRevision)
      throw new Error(
        'Requirements/comments changed. Regenerate and review the coverage before publication or bug filing.',
      );
  }
  async findDefect(label: string, issueKey?: string): Promise<DefectMatch> {
    if (!/^mx-agent-[a-f0-9]{24}$/.test(label))
      throw new Error('Invalid defect marker');
    const p = await this.http.request<{ issues?: Defect[]; isLast?: boolean }>(
      '/rest/api/3/search/jql',
      {
        method: 'POST',
        body: {
          jql: `project = PANV AND labels = "${label}"`,
          fields: ['summary', 'status'],
          maxResults: 100,
        },
      },
    );
    if (p.issues?.length) return p.issues[0];
    if (p.isLast === false) throw new Error('Incomplete duplicate search');
    if (issueKey) {
      if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey))
        throw new Error('Invalid source issue key');
      const nearby = await this.http.request<{
        issues?: Defect[];
        isLast?: boolean;
      }>('/rest/api/3/search/jql', {
        method: 'POST',
        body: {
          jql: `project = PANV AND issuetype = Bug AND text ~ "${issueKey}"`,
          fields: ['summary', 'status'],
          maxResults: 100,
        },
      });
      if (nearby.isLast === false)
        throw new Error('Incomplete related-defect search');
      if (nearby.issues?.length)
        return {
          needsReview: true,
          candidates: nearby.issues.map((i) => ({
            key: i.key,
            summary: i.fields?.summary,
          })),
        };
    }
    return null;
  }
  async createDefect(result: TestResult, label: string): Promise<Defect> {
    const evidenceBase = new URL(
      requireValue(
        this.env.EVIDENCE_BASE_URL,
        'EVIDENCE_BASE_URL (restricted CI artifact location)',
      ),
    );
    if (evidenceBase.protocol !== 'https:')
      throw new Error('HTTPS evidence link required');
    const evidenceLinks = result.evidence.map(
      (file) =>
        new URL(
          file.split('/').map(encodeURIComponent).join('/'),
          evidenceBase.href.endsWith('/')
            ? evidenceBase.href
            : evidenceBase.href + '/',
        ).href,
    );
    const text = [
      `Requirement: ${result.issueKey}; acceptance criteria: ${result.acIds.join(', ')}`,
      `Case: ${result.caseId}; build: ${result.build}; environment: ${this.env.MX_BASE_URL}`,
      `Expected: ${result.expected}`,
      `Observed: ${result.observed}`,
      `Steps: ${result.steps.join(' -> ')}`,
      `Evidence: ${evidenceLinks.join(', ')}`,
      'Verify artifact availability and access in the linked CI run before handoff.',
      'Reproduced twice with the same verified assertion; generated by MX QA agent.',
    ].join('\n\n');
    return this.http.request<Defect>('/rest/api/3/issue', {
      method: 'POST',
      body: {
        fields: {
          project: { key: 'PANV' },
          issuetype: {
            id: requireValue(
              this.env.JIRA_BUG_ISSUE_TYPE_ID,
              'JIRA_BUG_ISSUE_TYPE_ID',
            ),
          },
          summary: `[MX][QA] ${result.title}`.slice(0, 250),
          description: adf(text),
          labels: ['mx-ai-qa', label],
        },
      },
    });
  }
}
