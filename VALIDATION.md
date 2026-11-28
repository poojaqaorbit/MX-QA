# Validation and handover — 20 November 2026

This is a working **framework foundation with independently verified logic and local HTTP execution**. It is not a completed MX end-to-end suite. No live MX business test passed. No TestRail cases/results or Jira bugs were written to company systems. The Git repository is local; no repository was published and no CI job was run remotely.

## Implemented and why

- Reused the earlier TypeScript agent's adapters, action runner and 19 regression tests. Added epic pagination/filtering, AC extraction and draft generation; included the current five-story Jira snapshot.
- Added standard-template TestRail epic/story sections, case sync and result publication. Stable markers, serialized journaling and source checks prevent blind duplicate writes; uncertain outcomes stop for reconciliation.
- Added an evidence-based defect path, current-plan/build checks, duplicate search, redaction and repeatability guards. A missing case/AC or blocked run cannot become a product bug. Defect writes remain a separate explicit operation.
- Added native Playwright configuration, page helper, API/session fixtures, independently namespaced local data and ownership-checked cleanup. Local fixtures are explicitly synthetic and are not MX endpoints, selectors or requirements.
- Added strict compilation, linting, formatting and locked compatible dependencies; Codex repository instructions, bounded repair/stop rules and an executable check/run coordinator.
- Added conservative affected-suite selection, baseline retention, HTML/JSON/JUnit, diagnostic traces, fail-closed gates and provisional GitHub Actions PR/nightly/manual configuration.
- Added onboarding, test-authoring, data/locator conventions and triage instructions. The optional AI adapter is implemented but was not called with a real model key.

## Commands actually run

Commands below ran from this repository on Linux. Report-directory environment variables keep observations separate. No credentials were set.

| Command                                                                                                                                    | Observed outcome                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                                                                                                   | Successful clean dependency installation                                                                                                                    |
| `npm run check`                                                                                                                            | Typecheck, ESLint, formatting and **30 framework tests passed**; no skips                                                                                   |
| `npm run test:api`                                                                                                                         | **5 local HTTP/workflow tests passed**, using two workers                                                                                                   |
| `MX_REPORT_DIR=artifacts/api-pass npm run test:api`                                                                                        | Same five tests passed; persisted separate JSON/JUnit/HTML reports                                                                                          |
| `node scripts/gate.mjs artifacts/api-pass/playwright.json`                                                                                 | Exit 0; 5 passed, 0 failed/skipped/flaky                                                                                                                    |
| `npm run test:discovery`                                                                                                                   | 9 native tests discovered: 5 local API, 3 local browser, 1 live readiness                                                                                   |
| `npm run epic:preview`                                                                                                                     | 5 Merged child stories, 26 coarse AC drafts, 0 exclusions; no execution                                                                                     |
| `npm run agent -- epic-publish`                                                                                                            | Correct preview of PANV-63274 and all five stories; no writes                                                                                               |
| `npx playwright install chromium`                                                                                                          | Failed: download endpoint returned HTTP 403                                                                                                                 |
| `MX_REPORT_DIR=artifacts/browser-blocked PW_EXECUTABLE_PATH=/usr/bin/chromium npm run test:local -- --output=test-results/browser-blocked` | 3 browser tests failed during launch: required socket operation denied; browser actions did not execute                                                     |
| `node scripts/gate.mjs artifacts/browser-blocked/playwright.json`                                                                          | Exit 2; correctly rejects all 3 failures                                                                                                                    |
| `MX_REPORT_DIR=artifacts/live-blocked npm run test:live -- --output=test-results/live-blocked`                                             | Exit 1 with explicit BLOCKED missing `MX_STORAGE_STATE`; 0 live acceptance tests executed                                                                   |
| `npm run verify:evidence`                                                                                                                  | Diagnostic verifier exits 0 after confirming one intentionally failing local API assertion, expected/actual details and a trace ZIP; temporary test removed |

The 30 framework tests cover requirement mapping, missing/duplicate ACs, all-page retrieval, stale bindings/sources, journal uncertainty, duplicate TestRail cases/sections, credential origin checks, failure classification, blocked/skip handling, initial-failure preservation, repeatability guards, tampered expectations and duplicate-safe defect handling. External API responses in those tests are mocked.

The 5 local HTTP tests execute a real local service: successful creation/persistence, invalid-input denial without mutation, unauthenticated denial, ownership-checked cleanup, and the integrated requirement → mock TestRail case → actual HTTP execution → mock result → duplicate-safe mock defect workflow. Teardown verifies the namespaced record list is empty. A passing local test does not establish any MX behavior.

An early diagnostic-verifier run exposed a report-tree parsing issue, which was fixed. Another rerun overlapped dependency installation and failed with missing modules; installation completed and the final sequential diagnostic passed. These were validation/harness problems, not application defects. The final diagnostic intentionally expected HTTP 200 while the synthetic create endpoint returned 201. Its retained failure is deliberate, separate from the regular suite, and never counted as an MX failure or an ordinary pass.

## Evidence inspection

JSON stats and JUnit XML were parsed and checked against the counts above. The diagnostic trace ZIP passed an integrity check and contains test trace/network/source entries. Browser-launch reports contain the launch error and trace attachment. Native HTML files were generated, but interactive HTML/trace viewing and screenshot capture could not be validated because local browsers cannot launch. No browser screenshot is presented as proof.

Included `validation-evidence/` contains selected textual reports and the synthetic diagnostic trace. It is excluded from Git tracking. Report attachment paths may refer to the original workspace; open the bundled trace directly with `npx playwright show-trace validation-evidence/diagnostic/trace.zip` after extraction. The removed temporary diagnostic's source remains inside its trace by design.

## Epic scope

| Story                                           | Current status at retrieval | Numbered criteria drafted |
| ----------------------------------------------- | --------------------------- | ------------------------: |
| PANV-63279 — document feedback and active items | Merged                      |                         8 |
| PANV-63280 — document context                   | Merged                      |                         4 |
| PANV-63281 — section context                    | Merged                      |                         4 |
| PANV-63282 — selected passage                   | Merged                      |                         5 |
| PANV-63283 — Search / missing content           | Merged                      |                         5 |

The 26 drafts are **manual/review-required**, one broad draft per criterion. This is traceability scaffolding and a starting point for focused scenario design, not 26 implemented automated tests. Hover/Escape, loading/empty/error, pagination, focus return, passage boundaries and persistence require focused scenario splits. Existing starter examples are historical test fixtures and are not current live plans.

## Remaining limits and priority order

1. **MX access and data:** supply an authorized synthetic QA account/session, a deployed build, observed readiness landmark, supported setup/cleanup API and role/tenant matrix. The collaboration URL is reachable and the cloud browser visibly redirected to Okta. Sign-in/session renewal itself is not automated.
2. **Application fit:** provide the application repository/API specification and identify existing unit/component/service tests, CI and owners. Application architecture, API routes and production dependency mapping remain unknown. No guessed MX selectors or APIs are included.
3. **Representative live coverage:** validate one agreed create/update/persist journey plus negative and tenant/permission scenarios. Extend the JSON runner with typed fixture/selection/hover helpers as needed; it currently cannot cover the full Viewer interaction contract. Validate independent backend identities/data before parallel MX execution.
4. **TestRail:** configure API credentials, target section, standard template/required fields/statuses; re-pull current epic sources including comments, review and split drafts, then authorize a real synchronization. Custom templates/required fields may need adapter work. No live integration round-trip has been verified.
5. **Defects/evidence:** validate restricted artifact links and review classification on a real failure before enabling write automation. The adapter links artifacts; it does not upload them. Screenshot masks/redaction do not guarantee arbitrary customer page content is sanitized. Keep evidence synthetic and restricted.
6. **Repository/CI:** select the company GitHub owner/repository and confirm CI choice before publishing. The included GitHub Actions workflow is not remotely validated or active. Keep one durable serialized writer; separate journals on multiple machines do not provide global idempotency.
7. **Broader risk coverage:** add agreed browser matrix, visual baselines, accessibility, tenant security, lifecycle rules, performance workload/SLOs and historical flake tracking after contracts/data are confirmed. None is claimed as completed here. App acceptance and release decisions remain with QA, Engineering and Product.

No production changes, record repair, purchases or external publication were performed.
