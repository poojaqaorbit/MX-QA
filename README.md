# MX QA foundation — TypeScript

An executable automation repository extending the earlier MX starter. It supports Jira story/epic discovery, traceable draft design, TestRail case/result synchronization, a guarded browser action runner, defect previews and a repeatable Codex workflow.

**Status as of 28 November 2026.** Local validation passed 32 framework tests, five synthetic API tests and three synthetic browser tests. The pilot reads from Jira and TestRail were verified for PANV-63279 and C18022365. MX QA was down during the pilot, and live business execution, live result publishing, Jira defect creation and remote CI execution remain unverified. [Historical validation](VALIDATION.md)

## Quick start

Use Node 24 LTS. Extract this folder and open it in VS Code; all commands run here. Windows PowerShell works for npm commands.

```powershell
npm ci
npx playwright install chromium
npm run check
npx playwright test --project=local-api --project=local
node scripts/gate.mjs
```

Run both local projects together so the report gate reads both results. By default, JSON and JUnit are saved under `artifacts/` and HTML under `playwright-report/`. Use `PW_EXECUTABLE_PATH` to select an installed Chrome executable if bundled Chromium is unavailable.

## Structure

| Path                                                            | Responsibility                                                                   |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `src/jira.ts`, `src/testrail.ts`, `src/http.ts`                 | Authenticated adapters, pagination and guarded writes                            |
| `src/epic.ts`                                                   | All child stories, status selection, AC drafts and epic/story TestRail hierarchy |
| `src/generate.ts`                                               | Optional company-approved AI drafting; structured output, no code execution      |
| `src/runner.ts`                                                 | Reviewed JSON actions and assertions against the supplied QA origin              |
| `src/core.ts`, `src/types.ts`                                   | Validation, mappings, write journal, shared types                                |
| `src/workflow.ts`, `src/triage.ts`                              | Evidence checks, duplicate search, defect publication and classification helpers |
| `src/orchestrate.ts`, `src/impact.ts`                           | Check/run record and conservative affected-suite selection                       |
| `test/`                                                         | Agent logic and adapter tests; remote responses are mocked                       |
| `tests/api/`, `tests/local/`, `tests/fixtures/`, `tests/pages/` | Synthetic API and browser tests with local fixtures                              |
| `tests/live/`                                                   | Fail-closed authenticated MX readiness check; not business acceptance            |
| `requirements/`                                                 | Dated real Jira snapshot, strategy source metadata and coverage backlog          |
| `config/`                                                       | C18022365 pilot plan, TestRail mapping, and partial live binding                 |
| `.github/workflows/qa.yml`                                      | PR checks, local regression and scheduled/manual live gate                       |
| `docs/`                                                         | Architecture decisions, setup, contribution and workflow guidance                |

## Configure access

Copy `.env.example` to `.env` locally. Store keys in a company-approved secrets system; never paste them into chat or Git. `npm run agent` loads `.env`; Playwright config also loads it. Chat connectors do not automatically supply credentials to this standalone program.

1. Jira: read permission, email/API token, `JIRA_AC_FIELD=customfield_12500`. Bug writes require the correct issue-type ID, current requirements, duplicate checks and explicit configuration.
2. TestRail: enable API access and confirm the target suite, section, template and status IDs with `inspect-testrail`. The example configuration uses suite 64809. Pilot case C18022365 uses project 97 and suite 64881 from its mapping. This adapter supports the standard Preconditions/Steps/Expected template. Additional required custom fields or separated-steps templates require a reviewed extension.
3. MX: approved synthetic accounts, role/tenant matrix, current build and deployment/feature flags; observed locators and a supported setup/cleanup API. Keep authentication per role/tenant/worker. Do not share mutable accounts.

```powershell
npm run doctor
npm run agent -- inspect-testrail
```

Refresh and review the epic plan before publishing. After QA review and explicit authorization:

```powershell
npm run agent -- epic-publish --apply
```

This creates/reuses `configured parent → PANV-63274 → each story → cases`. It never changes the Jira story status. Sync is serialized and journaled. Keep `.state/` durable for any real writer; do not run writers on multiple laptops/CI workers with independent journals. If a write outcome is uncertain, inspect remote state and reconcile with an owner; never replay it blindly. Partial successful mappings are saved per story.

### One place for epic test cases

For epic review and publication, use **`work/epic/epic.json` as the authoritative local plan**. Its `plans` array contains the cases, acceptance criteria, source revision and clarifications for each included story. The individual `work/epic/PANV-*.plan.json` and coverage files are generated reference copies; editing those files does not update the epic plan used by `epic-publish`.

1. Pull the epic with `npm run agent -- epic-pull --epic PANV-63274 --statuses Merged`. This discovers story children in the selected status and creates coarse manual drafts without an AI call. Check the `excluded` list; other statuses and stories with unavailable or unparseable criteria are not included.
2. Review and refine each story's cases **inside `work/epic/epic.json`**. Split broad criteria into focused cases, retain accurate AC links, and record missing test data, requirements or expected results as clarifications. Set `"reviewed": true` on each case only after QA review; missing or `false` means not reviewed. Keep the plan schema and story source revision intact. The generated story files are not automatically refreshed after manual edits.
3. Preview the consolidated epic using `npm run agent -- epic-publish`. It lists reviewed and unreviewed case IDs and makes no TestRail writes. Only cases with `"reviewed": true` are eligible for publication; stories without reviewed cases are skipped. Validate reviewed cases against current requirements; coverage is mapping, not proof of completeness or execution.
4. Once QA has reviewed the cases and authorized publication, verify the target TestRail project, suite, parent section and required fields. Recheck that Jira sources are current, then use the `--apply` command above. Publishing creates cases under the configured parent, epic and story sections.

**Refresh carefully.** Both `epic-pull` and `npm run epic:preview` overwrite the epic plan and generated story files. Use the latter for a historical snapshot preview in a disposable checkout. Snapshot plans fail the live source-revision check. Preserve the reviewed plan elsewhere before refreshing, compare changes, and reconcile them into the refreshed plan. Do not overwrite or delete mapping files or the write journal: reconcile any uncertain remote writes first. `work/plan.json` is a separate single-story workflow and is not included in epic publication. Nothing here automatically runs business tests or publishes cases when review is complete.

## Authentication and live execution

Create `.auth` locally. `npm run auth` opens the QA app for you to sign in through company authentication and saves state on your machine. The recorder is a setup aid; do not commit its output or state. This does not automate IdP/MFA verification, and session expiry remains a blocker requiring renewal. The cloud browser's session is separate from your repository runner.

Set `MX_STORAGE_STATE=.auth/viewer.json`, `MX_BUILD` and an **observed** `MX_READY_TEST_ID` for the authenticated collaboration surface. No test ID is guessed in this package.

```powershell
npm run test:live
npm run agent -- coverage --plan config/c18022365.plan.json
```

For optional AI drafting, run `npm run agent -- pull --issue PANV-63279` and then `npm run agent -- generate --source work/source.json`. Generation requires `AI_ENABLED=true`, `AI_DATA_SHARING_APPROVED=true` and an approved `OPENAI_MODEL` and `OPENAI_API_KEY`. Both flags default to false. Generation writes a draft to `work/plan.json` and `work/coverage.json`. Review the draft against Jira and use the dedicated C18022365 plan for the pilot. The adapter produces test-design JSON. Locator discovery and executable Playwright tests require separate authoring.

Validated JSON bindings use observed role/name, label or test ID targets. The runner supports basic navigation/click/fill/check, UI assertions and same-origin HTTP actions. Complex selection, hover, reading-position persistence, provisioning and domain-specific cleanup need typed Playwright extensions once the actual app contract is known. Do not mark a binding verified until QA checks its oracle, setup and repeatability. The agent runner currently executes sequentially; only the synthetic native tests are validated for parallelism. Set a binding's `repeatable: true` only after independent reset/read-only behavior is verified. Diagnostic second attempts are appropriate only for read-only/idempotent cases with independently reset data.

## End-to-end adoption plan

The API and local browser workflow tests are synthetic framework-contract tests. They validate the orchestration and safety rules using local fixtures and mocked Jira/TestRail responses; they do not prove that an MX business journey works in QA. Use the following staged path to reach real end-to-end execution.

### 1. Establish the MX test contract

Before adding live cases, confirm the QA build, supported tenant and role matrix, test data, setup/cleanup APIs, expected business outcomes, and stable observed roles, labels or test IDs. Do not invent selectors or MX API routes.

### 2. Pilot one story

The first pilot covers C18022365, which maps to PANV-63279 AC1. Expand to negative, permission, empty/loading/error and navigation scenarios after the pilot is verified.

In the authoritative [work/epic/epic.json](work/epic/epic.json), mark a case `"reviewed": true` only after QA approves its scenario. Mark it `"readiness": "ready"` only when the requirement and expected oracle are executable. Keep intentionally unreviewed cases unchanged.

### 3. Create observed live bindings

Start from the existing [pilot binding](config/bindings.json). Verify each locator in MX QA and use the same `sourceRevision` in the plan, binding and TestRail mapping. Use [the example binding](config/bindings.example.json) as a schema reference for new cases.

Set `oracleVerified: true` only after the expected business result has been manually confirmed. Set `repeatable: true` only after independent reset or read-only behavior has been verified.

The current runner supports `goto`, click, fill, check/uncheck, UI assertions and same-origin HTTP actions. Complex MX interactions such as hover, passage selection, focus restoration, pagination and domain-specific provisioning require typed Playwright helpers in `src/runner.ts`.

### 4. Run the pilot locally

The [C18022365 pilot plan](config/c18022365.plan.json) scopes execution to PANV-63279 AC1. Its [TestRail mapping](config/c18022365.mapping.json) points to the existing case in suite 64881.

The reviewed case is still marked `manual`, and the partial binding has `oracleVerified: false`. The offline runner check returned one blocked result and made zero browser attempts.

```powershell
npm run check
npx playwright test --project=local-api --project=local
node scripts/gate.mjs
```

Once QA is reachable, implement and verify the full Playwright assertions for AC1 before enabling execution. The current binding covers only part of the case. Use the readiness check and pilot workflow when the runner can execute the complete case:

```powershell
npm run test:live
npm run workflow -- config/c18022365.plan.json config/bindings.json
```

Review `work/report.json`, `work/workflow-record.json`, `artifacts/` and the Playwright report. A case is successful only when it executed, passed its business oracle, matched the current build/source revision and cleaned up its test data.

### 5. Synchronize execution results

Preview the result for the existing TestRail case:

```powershell
npm run agent -- publish-results --plan config/c18022365.plan.json --mapping config/c18022365.mapping.json --report work/report.json
```

After QA reviews the report and authorizes publication, rerun the command with `--apply`.

### 6. Validate defect handling

For a confirmed product failure, preview defect actions before enabling writes:

```powershell
npm run agent -- file-bugs --plan config/c18022365.plan.json --report work/report.json
```

Only enable Jira bug creation after validating the build, current source, oracle, repeatability, evidence access and duplicate search. Do not file defects for blocked access, missing data or unverified automation.

### 7. Expand coverage story by story

After the pilot succeeds, add `PANV-63280`, `PANV-63281`, `PANV-63282` and `PANV-63283`. Add negative, edge, permission, loading, empty, error, focus, persistence and tenant-isolation scenarios as the real application contract is confirmed. Keep each story's plan, bindings, source revision and TestRail mapping aligned.

### 8. Enable CI

The [GitHub Actions workflow](.github/workflows/qa.yml) runs both synthetic Playwright projects on pull requests. To rerun the previously passed PANV-63279 cases, open **Actions → MX QA foundation → Run workflow** and select the branch containing the story spec. The manual live job checks authenticated MX QA readiness before running C18022367, C18022368, and C18022371 with one worker. Download `live-qa-evidence` for separate readiness and story reports. The strict gate requires every selected case to pass.

The manual run requires `MX_BUILD`, `MX_READY_TEST_ID`, and `MX_AUTH_STATE_JSON` in the `mx-qa` environment. The scheduled JSON pilot also uses the plan and Jira configuration below. TestRail result publishing and Jira defect creation use separate CLI commands.

Set `MX_AUTH_STATE_JSON` to the contents of the generated Playwright storage-state JSON file. Refresh the approved Viewer session with `npm run auth` if readiness redirects to sign-in.

For the same three-case run locally, check out the CI commit, configure the approved Viewer session and build, and run:

```powershell
npx playwright install chromium
npm run test:aligned -- --list
npm run test:aligned
```

The manual workflow runs the same command and reads the same [case list](config/panv-63279-live.json). Both use full bundled Chromium and write readiness and story reports under `artifacts/panv-63279-*/`. The preview lists and validates the tags without opening MX QA.

- `MX_BUILD`
- `MX_READY_TEST_ID`
- `MX_PLAN_PATH=config/c18022365.plan.json`
- `MX_BINDINGS_PATH=config/bindings.json`
- `MX_AUTH_STATE_JSON` secret for the approved QA session
- `JIRA_EMAIL` and `JIRA_API_TOKEN` secrets

Upload the repository only after confirming the owner and repository. Keep authentication state, `.env`, API keys and `.state/` out of source control and public artifacts. Use one durable serialized writer for TestRail/Jira operations.

### Definition of done

The framework is end-to-end when a real story follows this path successfully on CI:

```text
Current Jira ACs
  -> reviewed executable plan
  -> observed bindings
  -> authenticated MX QA execution
  -> verified business oracle
  -> cleanup/reset verification
  -> report
  -> TestRail result update
  -> evidence-backed Jira defect when applicable
  -> repeatable CI run
```

Publication commands preview by default. Applying remote changes requires the current source revision and explicit approval. Bug creation also requires `AUTO_CREATE_BUGS=true`, build, verified oracle, two matching assertion failures, evidence and no duplicate ambiguity. Evidence is linked, not uploaded, by the adapter: confirm the restricted artifact URL resolves before applying. Automated classification is conservative evidence processing, not proof of root cause.

Playwright's native local suite produces HTML/JSON/JUnit, screenshots and traces on failure. `npm run report` opens HTML; `npx playwright show-trace <trace.zip>` opens a trace. The legacy JSON action runner records bounded request status/path evidence, masks form controls in screenshots, and captures screenshots only with `MX_SYNTHETIC_DATA=true`. Query parameters/bodies/auth headers are not logged. Masking does not sanitize all page content: restrict captured data and artifact access. No live screenshots/traces are collected by the readiness test.

`node scripts/gate.mjs` rejects failed, skipped, flaky or empty native runs. The agent workflow also exits nonzero on failed, blocked or skipped cases. A skip never demonstrates a fix; the linked regression must execute and pass. There is no silently green quarantine mechanism.

## Add a test

Read [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for the walkthrough, locator/data conventions and failure triage. [docs/WORKFLOW.md](docs/WORKFLOW.md) defines inputs, outputs and stop conditions. [docs/DISCOVERY.md](docs/DISCOVERY.md) records decisions and gaps.
