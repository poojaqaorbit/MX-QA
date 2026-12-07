# MX Continuous Quality Engineering Framework

The framework uses TypeScript and Playwright for reviewed MX QA acceptance batches. Jira supplies requirements, the local epic plan records case approvals, and Playwright produces the execution evidence. The framework also supports AI-assisted test drafting, TestRail synchronization, and Jira defect previews.

**Pilot scope.** PANV-63279 is the first live story in epic PANV-63274. Windows and GitHub Actions passed readiness and the same three native cases on reported MX QA build `master-2146024`. [Verified GitHub Actions run](https://github.com/poojaqaorbit/MX-QA/actions/runs/46878504759)

## Demo the QA pilot

Show one story end to end, from the Jira acceptance criteria through the review decision and executable evidence. Use the [PANV-63279 story](https://uplandsoftware.atlassian.net/browse/PANV-63279) and the [MX-QA TestRail suite](https://upland.testrail.com/index.php?/suites/view/64881).

| Stage             | What to show                                                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Analyse the story | `source.json` records the requirements. `analysis.json` shows the AC-to-case mapping and whether an existing review needs reconciliation.                                |
| Draft and review  | `draft.plan.json` contains the draft scenarios. Review exact outcomes, approved fixtures, semantic locators and cleanup. Record approved cases in `work/epic/epic.json`. |
| Map and automate  | Reuse existing TestRail IDs in `config/native-cases.json`. Use one shared Viewer fixture and one tagged Playwright test per case in the story spec.                      |
| Execute           | Run readiness and the three cases with the same command locally and in GitHub Actions.                                                                                   |
| Report and triage | Open `summary.json` and the Playwright HTML report. Show the build, case ID, attempted results and any access, automation, data or product issue.                        |

### 1. Prepare the story review

Run the snapshot command for an offline rehearsal. Use the Jira command to read current requirements with the configured Jira credentials. Add `--reviewed-plan work/epic/epic.json` when you have a prior review to compare.

```powershell
npm run agent -- pilot --source snapshot
npm run agent -- pilot --source jira --story PANV-63279 --reviewed-plan work/epic/epic.json
```

Each command prints a new `work/pilot-*/` directory. Open `analysis.json` and `draft.plan.json` together. A changed source revision calls for a fresh review. The analysis includes before-and-after criterion text so QA can distinguish formatting and reference changes from changed behavior. The draft imports checked-in negative and edge cases only when their criteria match. Reconcile any missing fixture, ambiguous outcome or unmapped criterion before approving. The saved epic review remains available for comparison.

To prepare a single implementation handoff, substitute the draft path printed by the command:

```powershell
npm run agent -- playwright-draft --plan work/pilot-XXXXX/draft.plan.json --case ac3-acceptance
```

Review AI suggestions against current Jira and QA evidence. The deterministic drafting path works without a model call. For TestRail publication, preview the reviewed epic before any explicitly approved write with `npm run agent -- epic-publish`.

### 2. Execute the approved pilot cases

Complete [the quick start](#quick-start) and configure an [approved QA Viewer session](#authentication-and-live-execution) before showing live execution. Use `qa/panv-63279-ci` in GitHub Actions for the validated pilot branch. To demonstrate changes from a new commit, use a branch that contains that commit.

```powershell
npm run test:aligned -- --list
npm run test:aligned
```

| TestRail  | Acceptance criterion | What the live test proves                                                                         |
| --------- | -------------------- | ------------------------------------------------------------------------------------------------- |
| C18022367 | AC3                  | Both entry points open a feedback form scoped to the current document.                            |
| C18022368 | AC4                  | The Viewer handles loading, retry after a controlled read failure, and a controlled empty result. |
| C18022371 | AC7                  | The title bar renders the approved Submit feedback icon.                                          |

The three journeys use the approved synthetic document. The scenarios stop before feedback submission. C18022368 controls the read response for deterministic UI state coverage. The two linked regressions remain visible in [the quarantine record](docs/QA-QUARANTINE.md). Other cases follow the [reviewed bulk workflow](#run-reviewed-cases-in-bulk) as they gain fixtures, verified expectations and implementations.

### 3. Present the evidence

Open the printed `artifacts/panv-63279-*/summary.json` first. It records readiness, case outcomes, attempts and the live gate. Use `native-results.json` in the same folder to preview Jira or TestRail actions. Open `readiness/html/index.html` and, when the cases execute, `panv-63279/html/index.html`. GitHub Actions uploads these files in `live-qa-evidence` when the run uses this runner revision. For a fallback, the verified run above includes the detailed readiness and story HTML reports.

The eight synthetic Playwright tests validate local API and browser contracts and exercise mocked Jira and TestRail interactions. The live pilot independently validates the three MX Viewer behaviors above. Native evidence is attached to the run. Review external publication and defect filing separately.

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

## Debug Playwright tests

Use the recommended [Playwright Test for VS Code extension](https://marketplace.visualstudio.com/items?itemName=ms-playwright.playwright) for TypeScript breakpoints. In the **Testing** sidebar, select the `local` or `local-api` profile, set a breakpoint, and choose **Debug Test** for one test.

From the terminal, use [Playwright Inspector](https://playwright.dev/docs/debug#playwright-inspector) to step through browser actions and inspect locators. This command uses the synthetic `local` project and writes test artifacts under `work/debug-local/` without overwriting the standard reports:

```powershell
npm run debug:local -- tests/local/feedback.spec.ts:3
```

To investigate an already recorded failure, use [Trace Viewer](https://playwright.dev/docs/trace-viewer). Open the trace from the HTML report or pass the saved file path:

```powershell
npm run debug:trace -- "path/to/trace.zip"
```

The local projects retain traces on failure; live trace and screenshot settings are unchanged. Debugging a local test does not verify live MX QA behavior.

## Inspect JSON plans and reports

The workspace recommends [JSON Inspector](https://marketplace.visualstudio.com/items?itemName=jstoolsspace.json-inspector) for exploring nested JSON in VS Code. Once enabled, open the generated case index, an epic plan, or a run summary and choose **JSON Inspector: Open Current File** from the Command Palette. Use the tree to expand individual cases, or search for `dependencyBlock` in the case index to jump to Jira blockers. The viewer does not change the file.

For syntax errors or schema diagnostics, open the file in the regular text editor and check **Problems**. [VS Code's built-in JSON support](https://code.visualstudio.com/docs/languages/json) handles those diagnostics; JSON Inspector is for exploring the data. Edit reviewed inputs in the text editor and regenerate indexes or reports rather than editing those outputs.

## Run reviewed cases in bulk

If the local epic plan is missing, [generate it from Jira](#one-place-for-epic-test-cases) before reviewing cases.

1. **Review and approve.** Open [`work/epic/epic.json`](work/epic/epic.json), find your story under `plans`, and compare each case's `preconditions`, `steps`, and `expected` result with the current Jira requirements and the matching Playwright spec. Set `"reviewed": true` for each approved case. The `readiness` field controls the separate JSON runner.
2. **Check registration.** Keep a story's tests in one file, such as [`tests/live/panv-63279.spec.ts`](tests/live/panv-63279.spec.ts). Give each test its own title beginning with the TestRail ID and a matching tag such as `@C18022367`. [`config/native-cases.json`](config/native-cases.json) maps `STORY:plan-case-id` to that ID. Bulk execution uses the tag to select each approved registered case in the shared file. Existing case-named specs remain supported for stories without a story-named file.
3. **Preview and execute.** Configure your [MX QA session and build](#authentication-and-live-execution), then run the preview from the repository root. Run the second command after confirming the selected cases. Omit `--story PANV-63279` to use all stories in the epic plan.

   ```powershell
   npm run test:bulk -- --story PANV-63279
   npm run test:bulk -- --story PANV-63279 --run
   ```

   To run through Codex, say “I reviewed the PANV-63279 cases marked `reviewed: true`. Preview the batch, run the approved specs if MX readiness passes, and show me the case results and report paths.”

4. **Review the report.** Each `--run` creates a new `work/bulk-*` directory and prints the summary path. When cases are selected, the batch checks MX readiness before executing their specs with one worker. Missing specs, unmet Jira dependencies, and failed readiness can block the affected cases. Unreviewed cases remain visible and do not execute. The command exits nonzero when no case passes, any case fails, is skipped or is blocked, or the live report gate fails.

   | File inside `work/bulk-*`   | What to review                                                       |
   | --------------------------- | -------------------------------------------------------------------- |
   | `summary.json`              | Build, selected scope, readiness, live gate, and each case's outcome |
   | `readiness/html/index.html` | MX readiness evidence when readiness ran                             |
   | `live/html/index.html`      | Acceptance assertions and first-failure details when live tests ran  |

   Batch reports stay local. See [the workflow guide](docs/WORKFLOW.md) for triage and reporting.

### Find case IDs and blocked cases

Generate a local case index from the repository root. Use the target `MX_BUILD` so the index evaluates evidence for the build you plan to test. These commands do not run tests or contact MX QA.

```powershell
# All stories in the current epic → work/case-index.json
npm run test:bulk -- --case-index
# One story → work/case-index-PANV-63283.json
npm run test:bulk -- --story PANV-63283 --case-index
```

Open the generated index in VS Code and search for:

| Field                    | What it tells you                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `"dependencyBlock"`      | The case is blocked by an unverified Jira prerequisite. The value names that issue.                                         |
| `"status": "blocked"`    | The case is blocked before execution. Read `reason` to distinguish an unmet dependency from a missing Playwright spec.      |
| `"status": "unreviewed"` | The case is not approved and has no active dependency blocker. A dependency-blocked case can also have `"reviewed": false`. |
| `"status": "selected"`   | The case is selected for the batch, not passed. Check `quarantine` for known-defect skips.                                  |

Each row also includes `jiraId`, the plan case `id`, `acIds`, and `testRailCase` when a local mapping is available. Preview, authoring drafts, and batch summaries use the same IDs. The index is generated for inspection, not edited. Regenerate it after changing the target build, plan, evidence, or spec registration.

The default lookup uses `work/testrail-story-alignment/verified-mappings.json` when available. Use `--mappings path/to/mappings.json` to supply another verified mapping array. The lookup provides case IDs for reporting. Review approval and a registered Playwright spec still control execution.

## Track test cases blocked by Jira dependencies

**Record dependencies during story review.** For bulk execution, edit the story's `dependencies` in [the reviewed epic plan](work/epic/epic.json). For the JSON `run` or `workflow` command, use the same story plan as input. Each rule needs `issueKey`, `reason`, `unblockWhen`, and exactly one scope: `acIds` if every case for those criteria depends on it, or `caseIds` if only specific cases do. [The Search feedback draft](requirements/drafts/PANV-63283.plan.json) shows an AC-level rule. Treat Jira dependency links as input for review; the runners do not infer blockers from links or clear them from Jira status.

There is no manual `blocked: true` flag in the epic plan and no separate list of blocked cases to maintain. The plan declares the dependency; the [generated index](#find-case-ids-and-blocked-cases) shows which cases are blocked for the target build. For example, the PANV-63283 rule makes all five AC4 cases depend on PANV-63375. Until QA records matching evidence, those rows have `"status": "blocked"` and `"dependencyBlock": "QA build verification pending for PANV-63375"`.

**Record clearance in one place for all epics.** [config/dependency-evidence.json](config/dependency-evidence.json) is shared by bulk, aligned CI, and JSON execution. After QA verifies the condition in MX QA, add a row with `issueKey`, `build` (the exact `MX_BUILD`), and `evidence` (a reference to the reviewed check). Choose one scope:

- **Across epics:** set `"scope": "global"`, copy the exact `unblockWhen` value from the reviewed dependency rule, and omit `story`. Any current or future story that declares the same prerequisite and condition can reuse the entry on that build. A different condition or build stays blocked.
- **One story:** set `story` to the affected Jira story key and omit `scope`. Use this when evidence covers only that story. If both entries match, the report uses the story-specific evidence.

Global evidence does not add dependencies to other stories or approve their tests. Approval, verified bindings or Playwright registration, and readiness still govern execution.

To use a reviewed story plan in an aligned CI run, set `storyPlan` in its [selection manifest](config/panv-63279-live.json) to the repository path of that single-story plan. The plan must match the manifest's story, source revision, and reviewed case-to-AC mappings. For older plans without `dependencies` and manifests without `storyPlan`, [config/native-dependencies.json](config/native-dependencies.json) is a compatibility fallback. Once a plan declares `dependencies`, it owns the story's complete dependency list. Reconcile those rules when promoting a refreshed Jira plan.

The runners report the blocker without attempting the affected case. Native runs retain it in `native-results.json`; JSON runs report it in `work/report.json`. A batch with a dependency blocker in scope does not pass.

## Use AI to prepare blocked cases

When an approved case is **blocked because it has no registered spec**, generate an authoring handoff from the same epic plan and registry. Cases with unmet Jira dependencies are excluded. The first command prepares eligible PANV-63279 cases; the second focuses on AC5 and requests a model proposal.

```powershell
npm run test:bulk -- --story PANV-63279 --draft-blocked
npm run test:bulk -- --story PANV-63279 --draft-blocked --case ac5-acceptance --ai
```

- Open the printed `work/playwright-unblock-*/drafts.json` path. It contains the selected cases, their exact AC text, source revision, and related native specs. Omit `--case` to draft the whole story's reviewed backlog.
- The default command prepares local input for Codex. `--ai` adds structured scenario notes, locator checks, and evidence gaps through the existing approved model configuration. It requires `AI_ENABLED=true`, `AI_DATA_SHARING_APPROVED=true`, `OPENAI_MODEL`, and `OPENAI_API_KEY`. The model receives the selected case fields and linked criteria. If a model request fails, the local drafts remain available.
- Give Codex the draft path and ask it to verify the requirements, fixture and assertions, then add the test to its story spec for review. Reuse the story's existing fixture and keep the case's assertions in its own Playwright test. Leave the case blocked if the fixture or expected behavior is uncertain.
- After the spec is reviewed and verified, register its existing TestRail case ID in `config/native-cases.json` and preview the batch again. The drafting command writes only draft JSON. The epic approvals, registry, executable specs and QA execution are handled by the reviewed batch workflow.

## Temporary QA quarantine

Use [`config/native-quarantine.json`](config/native-quarantine.json) to temporarily skip a confirmed Viewer regression by its TestRail case ID. Add the Jira defect, QA owner, severity, approval date, review deadline, reason, and evidence link after QA review.

Native Viewer specs use the shared [quarantine fixture](tests/fixtures/native-quarantine.ts). Give each test its case tag, for example `@C18022365`. A matching entry skips the test before the Viewer opens and records the reason in the Playwright report. Unlisted cases run normally. The strict gate still reports skips as coverage gaps.

When a fix is deployed, remove the entry in a reviewed change and rerun the case on the fixed MX QA build. If the review deadline arrives first, review the quarantine and record a new deadline if needed. See the [Viewer quarantine record](docs/QA-QUARANTINE.md).

The bulk preview labels configured cases as quarantined. After Playwright confirms the skip, the batch summary reports it separately from blocked and unreviewed cases.

## Structure

| Path                                                            | Responsibility                                                                   |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `src/jira.ts`, `src/testrail.ts`, `src/http.ts`                 | Authenticated adapters, pagination and guarded writes                            |
| `src/epic.ts`                                                   | All child stories, status selection, AC drafts and epic/story TestRail hierarchy |
| `src/generate.ts`                                               | Optional company-approved AI drafting; structured output, no code execution      |
| `src/bulk.ts`, `config/native-cases.json`                       | Reviewed batch selection, story/case mapping and Playwright result aggregation   |
| `src/runner.ts`                                                 | JSON actions and assertions for the separate verified-binding workflow           |
| `src/core.ts`, `src/types.ts`                                   | Validation, mappings, write journal, shared types                                |
| `src/workflow.ts`, `src/triage.ts`                              | Evidence checks, duplicate search, defect publication and classification helpers |
| `src/orchestrate.ts`, `src/impact.ts`                           | Check/run record and conservative affected-suite selection                       |
| `test/`                                                         | Agent logic and adapter tests; remote responses are mocked                       |
| `tests/api/`, `tests/local/`, `tests/fixtures/`, `tests/pages/` | Synthetic API and browser tests with local fixtures                              |
| `tests/live/`                                                   | Authenticated MX readiness and TypeScript acceptance specs                       |
| `requirements/`                                                 | Dated real Jira snapshot, strategy source metadata and coverage backlog          |
| `config/`                                                       | C18022365 pilot plan, TestRail mapping, and partial live binding                 |
| `.github/workflows/qa.yml`                                      | PR checks, local regression and scheduled/manual live gate                       |
| `docs/`                                                         | Architecture decisions, setup, contribution and workflow guidance                |

## Configure access

Copy `.env.example` to `.env` locally. Store keys in a company-approved secrets system; never paste them into chat or Git. `npm run agent` loads `.env`; Playwright config also loads it. Chat connectors do not automatically supply credentials to this standalone program.

1. Jira: read permission, email/API token, `JIRA_AC_FIELD=customfield_12500`. Bug writes require the correct issue-type ID, current requirements, duplicate checks and explicit configuration.
2. TestRail: the example targets the MX QA pilot suite `64881` in project `97`. Confirm the target, section, template, and status IDs with `inspect-testrail` before publishing. This adapter supports the standard Preconditions/Steps/Expected template. Additional required custom fields or separated-steps templates require a reviewed extension.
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

Use **`work/epic/epic.json` as the authoritative local plan** for review, native batch execution and TestRail case publication. Its `plans` array contains the cases, acceptance criteria, source revisions and clarifications. The individual `work/epic/PANV-*.plan.json` and coverage files are generated reference copies.

1. Pull the epic with `npm run agent -- epic-pull --epic PANV-63274 --statuses Merged`. It creates draft files in a new `work/epic-preview-*/` directory and prints the plan path. Check the `excluded` list for stories outside the selected status or with unavailable criteria. To initialize a fresh workspace, use `--out work/epic`. An existing output directory is rejected.
2. Review and refine each story's cases **inside `work/epic/epic.json`**. Split broad criteria into focused cases, retain accurate AC links, and record missing test data, requirements or expected results as clarifications. Set `"reviewed": true` on each case only after QA review; missing or `false` means not reviewed. Keep the plan schema and story source revision intact. The generated story files are not automatically refreshed after manual edits.
3. Preview the consolidated epic using `npm run agent -- epic-publish`. It lists reviewed and unreviewed case IDs and makes no TestRail writes. Only cases with `"reviewed": true` are eligible for publication; stories without reviewed cases are skipped. Validate reviewed cases against current requirements; coverage is mapping, not proof of completeness or execution.
4. Once QA has reviewed the cases and authorized publication, verify the target TestRail project, suite, parent section and required fields. Recheck that Jira sources are current, then use the `--apply` command above. Publishing creates cases under the configured parent, epic and story sections.

For PANV-63274, run `node scripts/augment-epic-negative-edge.mjs work/epic-preview-XXXXX` against the new draft directory before review. It merges the supplemental cases from `requirements/drafts/` when the acceptance criteria match, preserves existing case IDs and reviews, and refreshes the per-story plan and coverage files. Imported cases require review. If the criteria differ, reconcile the story draft before retrying.

**Reconcile the preview before promotion.** Both `epic-pull` and `npm run epic:preview` write into fresh directories. `epic:preview` uses the historical snapshot, which fails the current-source check for publication. Compare the fresh Jira draft against the reviewed plan, then update the authoritative plan after QA review. Keep mapping files and the write journal for reconciliation. `work/plan.json` is used by the single-story JSON workflow.

## Authentication and live execution

Create `.auth` locally. `npm run auth` opens the QA app for you to sign in through company authentication and saves state on your machine. The recorder is a setup aid; do not commit its output or state. This does not automate IdP/MFA verification, and session expiry remains a blocker requiring renewal. The cloud browser's session is separate from your repository runner.

Set `MX_STORAGE_STATE=.auth/viewer.json`, `MX_BUILD` and an **observed** `MX_READY_TEST_ID` for the authenticated collaboration surface. No test ID is guessed in this package.

Use [the reviewed batch workflow](#run-reviewed-cases-in-bulk) for live acceptance execution.

For optional AI test design, run `npm run agent -- pull --issue PANV-63279` and then `npm run agent -- generate --source work/source.json`. Generation requires `AI_ENABLED=true`, `AI_DATA_SHARING_APPROVED=true` and an approved `OPENAI_MODEL` and `OPENAI_API_KEY`. Both flags default to false. Generation writes a draft to `work/plan.json` and `work/coverage.json` for review against Jira.

### AI-assisted Playwright authoring

1. Select an existing story case and refresh its requirements before reviewing the draft. The following command shows the checked-in AC3 example. Use `--plan work/plan.json` with a current single-story plan.

   ```powershell
   npm run agent -- playwright-draft --plan requirements/drafts/PANV-63279.plan.json --case ac3-acceptance
   ```

2. The command saves the case, source revision, exact AC text, and authoring checklist under `work/playwright-drafts/`. Use the draft with your coding agent or append `--ai` to request a structured authoring proposal through the approved model settings above. The model receives the selected case and linked criteria only. Proposals are drafts for review. Compare them with the existing TestRail case, verify the expected behavior and any semantic locators in QA, and add the reviewed TypeScript spec under `tests/live/`. The shared Viewer fixture in `tests/fixtures/viewer-document.ts` supports the documented synthetic feedback case.
3. When the spec and fixture are ready, register the case and approve it through [the reviewed batch workflow](#run-reviewed-cases-in-bulk). C18022365 covers AC1 and C18022367 covers both AC3 entry points. See [Playwright Test Agents](https://playwright.dev/docs/test-agents) for planner and generator concepts.

Validated JSON bindings use observed role/name, label or test ID targets. The runner supports basic navigation/click/fill/check, UI assertions and same-origin HTTP actions. Complex selection, hover, reading-position persistence, provisioning and domain-specific cleanup need typed Playwright extensions once the actual app contract is known. Do not mark a binding verified until QA checks its oracle, setup and repeatability. The agent runner currently executes sequentially; only the synthetic native tests are validated for parallelism. Set a binding's `repeatable: true` only after independent reset/read-only behavior is verified. Diagnostic second attempts are appropriate only for read-only/idempotent cases with independently reset data.

## End-to-end adoption plan

The API and local browser workflow tests are synthetic framework-contract tests. They validate the orchestration and safety rules using local fixtures and mocked Jira/TestRail responses; they do not prove that an MX business journey works in QA. Use the following staged path to reach real end-to-end execution.

### 1. Establish the MX test contract

Before adding live cases, confirm the QA build, supported tenant and role matrix, test data, setup/cleanup APIs, expected business outcomes, and stable observed roles, labels or test IDs. Do not invent selectors or MX API routes.

### 2. Expand the native suite

The live pilot uses C18022367, C18022368, and C18022371 for PANV-63279. For each new case, add a focused test to its story spec, verify its approved data and expected result, and register it for batch execution. Preserve the story-to-AC and TestRail mapping as coverage expands.

### 3. Use the JSON runner for verified bindings

The separate JSON workflow supports simple sequences with complete bindings. Use [the example binding](config/bindings.example.json) as a schema reference. Verify each locator in MX QA and use the same `sourceRevision` in the plan, binding and TestRail mapping.

Set `"readiness": "ready"` and `"oracleVerified": true` after validating the complete binding and manually confirming the expected business result. Set `repeatable: true` only after independent reset or read-only behavior has been verified.

The current runner supports `goto`, click, fill, check/uncheck, UI assertions and same-origin HTTP actions. Complex MX interactions such as hover, passage selection, focus restoration, pagination and domain-specific provisioning require typed Playwright helpers in `src/runner.ts`.

### 4. Run a verified JSON plan locally

The [C18022365 pilot plan](config/c18022365.plan.json) scopes execution to PANV-63279 AC1. Its [TestRail mapping](config/c18022365.mapping.json) points to the existing case in suite 64881.

The JSON pilot is currently blocked because the binding covers part of AC1. For a complete verified JSON plan, run the readiness spec first and then invoke the coordinator with the corresponding plan and bindings.

```powershell
npm run test:live -- tests/live/readiness.spec.ts --workers=1
# After readiness passes, substitute your verified plan and bindings paths.
npm run workflow -- path/to/plan.json path/to/bindings.json
```

Review `work/report.json`, `work/workflow-record.json`, `artifacts/` and the Playwright report. A case is successful only when it executed, passed its business oracle, matched the current build/source revision and cleaned up its test data.

### 5. Synchronize execution results

Both native runners write `native-results.json` beside `summary.json`. It records the Jira story and ACs, TestRail ID, reviewed source revision, configured build, ordered Playwright attempts, quarantine metadata, and paths to the available evidence in the same run folder. Use the aligned manifest to pin the approved CI scope and revision. Changing Jira requirements or comments calls for a fresh source check and review of that pin.

#### Preview native results

Keep the downloaded artifact folder intact and replace `$report` with the `native-results.json` path from your run. Both commands work offline for review. Add `--check-current` to check each story's revision in Jira with configured credentials.

```powershell
$report = 'artifacts/panv-63279-XXXXX/native-results.json'
npm run agent -- file-bugs --report $report --epic-plan work/panv-63279-reviewed-pilot/epic.json
npm run agent -- publish-results --report $report --epic-plan work/panv-63279-reviewed-pilot/epic.json --mapping work/panv-63279-reviewed-pilot/case-map.json --check-current
```

Use the reviewed plan and mapping for the run’s scope. The paths above are the local three-case pilot records. TestRail proposes `review-result` only when the bundled readiness report shows a pass for the recorded build and the live report, attempts, current Jira revision and verified mapping agree. The reviewed plan is cross-checked when supplied. Blocked, skipped, flaky and unreviewed cases remain visible for QA review. A Jira `triage` proposal requires a reviewer to classify and corroborate the failure. Both native commands reject `--apply`.

#### Publish an eligible JSON-runner result

The existing `publish-results` adapter consumes the JSON runner's `work/report.json`. Preview an eligible result for the existing TestRail case:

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

The [GitHub Actions workflow](.github/workflows/qa.yml) runs both synthetic Playwright projects on pull requests. To rerun the previously passed PANV-63279 cases, open **Actions → MX Continuous Quality Engineering Framework → Run workflow** and select a branch containing the updated workflow and story spec. The manual live job checks authenticated MX QA readiness first, then runs C18022367, C18022368, and C18022371 with one worker. Download `live-qa-evidence` from the run for separate readiness and story reports. Each selected test must execute and pass the strict gate.

Manual and scheduled live runs use the same three-case command and the `mx-qa` environment variables `MX_BUILD` and `MX_READY_TEST_ID`, plus the `MX_AUTH_STATE_JSON` secret. GitHub uses the workflow on the default branch for schedules. Run the JSON pilot explicitly with `npm run workflow -- <plan> <bindings>` when its Jira credentials and verified bindings are configured. The broader `test:bulk` flow uses the local epic plan.

Set `MX_AUTH_STATE_JSON` to the contents of the generated Playwright storage-state JSON file. Refresh the approved Viewer session with `npm run auth` if readiness redirects to sign-in.

For the same three-case run locally, check out the CI commit, configure the approved Viewer session and build, and run:

```powershell
npx playwright install chromium
npm run test:aligned -- --list
npm run test:aligned
```

The live workflow runs the same command and reads the same [case list](config/panv-63279-live.json). Both use full bundled Chromium and write readiness and story reports under `artifacts/panv-63279-*/`. The preview lists and validates the tags without opening MX QA.

- `MX_BUILD`
- `MX_READY_TEST_ID`
- `MX_AUTH_STATE_JSON` secret for the approved QA session

Upload the repository only after confirming the owner and repository. Keep authentication state, `.env`, API keys and `.state/` out of source control and public artifacts. Use one durable serialized writer for TestRail/Jira operations.

### Definition of done

A reviewed acceptance batch is complete when each approved case has a recorded outcome and the report explains every failure or blocker.

```text
Current Jira ACs
  -> reviewed executable plan
  -> TypeScript spec with verified locators and expected results
  -> authenticated MX QA execution
  -> verified business oracle
  -> cleanup/reset verification
  -> batch summary and Playwright evidence
```

Publication commands preview by default. Applying remote changes requires the current source revision and explicit approval. Bug creation also requires `AUTO_CREATE_BUGS=true`, build, verified oracle, two matching assertion failures, evidence and no duplicate ambiguity. Evidence is linked, not uploaded, by the adapter: confirm the restricted artifact URL resolves before applying. Automated classification is conservative evidence processing, not proof of root cause.

Playwright's native local suite produces HTML/JSON/JUnit, screenshots and traces on failure. `npm run report` opens HTML; `npx playwright show-trace <trace.zip>` opens a trace. The legacy JSON action runner records bounded request status/path evidence, masks form controls in screenshots, and captures screenshots only with `MX_SYNTHETIC_DATA=true`. Query parameters/bodies/auth headers are not logged. Masking does not sanitize all page content: restrict captured data and artifact access. No live screenshots/traces are collected by the readiness test.

`node scripts/gate.mjs` rejects failed, skipped, flaky or empty native runs. The agent workflow also exits nonzero on failed, blocked or skipped cases. A skip never demonstrates a fix; the linked regression must execute and pass. There is no silently green quarantine mechanism.

## Add a test

Read [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for the walkthrough, locator/data conventions and failure triage. [docs/WORKFLOW.md](docs/WORKFLOW.md) defines inputs, outputs and stop conditions. [docs/DISCOVERY.md](docs/DISCOVERY.md) records decisions and gaps.
