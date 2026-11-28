# Discovery and stack decision — 20 November 2026

Sources inspected: local JavaScript and TypeScript MX starters; live Confluence page 9350512645 **version 18** (last updated 9 November); live Jira direct children of **PANV-63274**; QA collaboration URL. No application source repository or application CI files were provided. A new local Git repository is prepared; nothing is published externally.

The strategy is a draft. It proposes API-heavy verification and a small set of UI customer journeys, with Product contributing to epic acceptance. Its targets and AUT labels are proposals, not implemented coverage or mandated gates. It names Feedback creation, conversation, lifecycle/persistence, submitter safety and tenant isolation as high risks. We selected Feedback entry/context as the pilot because current child-story requirements are available. A complete create/update/persist journey crosses other epics and still needs those requirements and supported APIs.

| Observed component / integration | Evidence / limitation                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| Web portal / collaboration       | QA URL returns HTML and redirects the browser to Panviva sign-in                             |
| Identity                         | Visible Okta sign-in with Username and Next; authenticated state not supplied                |
| Jira                             | Five Merged stories PANV-63279 through PANV-63283; 26 numbered criteria; `customfield_12500` |
| TestRail                         | Supplied suite 64809; target metadata/API credentials not available                          |
| Application services / database  | No source/spec provided; do not infer APIs or implementation language                        |
| Existing automation              | Starter's 19 mocked internal tests, JSON runner, Jira/TestRail adapters; reused and extended |
| Existing CI                      | Unknown; GitHub Actions delivered as a portable provisional choice                           |

Tool decision: Node **24**, Playwright Test **1.65.1**, TypeScript **6.0.2**, ESLint **10.15.0**, typescript-eslint **8.73.0**, Prettier **3.10.1**. npm registry versions/peers were inspected; all dependencies are exact and lockfile-managed. TypeScript 7.0.2 was available, but the current TypeScript ESLint peer range is `<6.1`; retained 6.0.2 for compatibility. ESLint 9 was rejected after npm flagged it unsupported. Playwright supports Node 24 and supplies isolation, HTTP testing and reports. Separate typechecking is mandatory.

Alternatives: Cypress adds another runner without evidence of existing project fit; Selenium needs more supporting infrastructure for the same pilot. Vitest/Jest are not introduced for application components without source; Node's test runner covers this repository's pure logic. App unit/component tests should extend Engineering's existing harness after discovery. Axe and visual baselines are justified later for changed Canopy states, but not enabled against unknown screens/baselines. Tenant/permission security checks require real roles/contracts. Performance loads need workload/SLO agreement; no load or intrusive security scan is run.

References checked against official documentation:

- https://playwright.dev/docs/intro
- https://playwright.dev/docs/auth
- https://playwright.dev/docs/test-typescript
- https://playwright.dev/docs/test-retries
- https://playwright.dev/docs/ci
- https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/
- https://support.testrail.com/hc/en-us/articles/7077292642580-Cases
- https://support.testrail.com/hc/en-us/articles/7077918603412-Sections
- https://support.testrail.com/hc/en-us/articles/7077819312404-Results

Priorities for live adoption: (1) approved synthetic user/session, build and supported setup/cleanup contract; (2) confirm repository owner and existing CI/test suites; (3) validate one integrated journey and a negative case with current requirements; (4) inspect TestRail template/fields and review drafts; (5) trial results/defect writes after operator review; (6) expand tenant/role and browser coverage based on risk. Confirm each story-specific prototype version: the live stories do not all use the same baseline. PANV-63279 now includes hover preview, Escape dismissal, pagination and error/retry, so the historical example is stale.
