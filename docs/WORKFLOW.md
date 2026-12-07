# Repeatable Codex workflow

| Stage              | Input                                                                   | Output / completion                                                 | Stop condition                                             |
| ------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| Understand         | Current Jira AC field, comments, epic children, draft strategy and diff | Versioned Source, explicit scope and dependencies                   | Missing AC, incomplete pagination, conflicting requirement |
| Risk / coverage    | Source + existing test inventory                                        | Story/AC → focused cases and layer; record exclusion/gap            | Unclear oracle, invented API/design baseline, unmapped AC  |
| Implement          | Reviewed design, observed UI/API contracts and fixture ownership        | Typed test with explicit assertions, setup/cleanup and case mapping | No approved account/data or cleanup path                   |
| Fast checks        | Diff and locked dependencies                                            | `npm run check`; `npm run impact -- <base-ref>` selection           | Failed compilation/lint/unit checks                        |
| Approve            | Case in `work/epic/epic.json` and corresponding native spec             | `reviewed: true` in the epic plan and a registry entry              | Unclear expected result or missing verification            |
| Execute            | Approved cases, known deployed build and authenticated state            | `npm run test:bulk -- --story PANV-63279 --run`                     | Failed MX readiness or missing native spec                 |
| Inspect / classify | First-attempt results, safe network metadata and evidence               | Application/automation/environment/data or insufficient evidence    | Insufficient oracle/evidence; do not guess root cause      |
| Repair             | Established expectation + diagnosed automation defect                   | At most two reviewed code changes and rerun affected checks         | Product mismatch, unclear oracle or exhausted budget       |
| Report             | Full result including skips/blockers and decisions                      | `work/bulk-*/summary.json`, Playwright HTML and JSON                | Inaccessible or insufficient evidence                      |

Preview the selected cases with `npm run test:bulk -- --story PANV-63279`. The batch reads approvals from `work/epic/epic.json` and maps them to TypeScript specs through `config/native-cases.json`. Codex can prepare the spec and execute an approved batch on request. Review the batch summary and the report for each failed or blocked case before sharing results.

Native Playwright runs also write `native-results.json`. Use [the native preview commands](../README.md#preview-native-results) to review TestRail outcomes and Jira triage proposals with the exact report evidence. The preview can recheck current Jira revisions before QA reviews publication. Native results are preview-only.

The separate JSON coordinator runs with `npm run workflow -- <plan> <bindings>`. It uses the plan's `readiness` and the binding's `oracleVerified` flags. All runners apply [reviewed story dependencies](../README.md#track-test-cases-blocked-by-jira-dependencies) and read one [QA evidence registry](../config/dependency-evidence.json) for the deployed `MX_BUILD`. Globally scoped evidence is reused across epics only when the prerequisite and verification condition both match. Look for `dependencies` and `observed` on blocked cases in the JSON report (`work/report.json` by default). `src/triage.ts` classifies explicit evidence flags that callers establish through inspection.

The impact selector includes committed, staged, unstaged and non-ignored untracked changes. It retains live readiness and expands shared or unknown changes to the synthetic API, synthetic browser and live suites. Review its output when deciding which approvals to include in regression. The batch retains the readiness baseline automatically.

Native retries are zero. The JSON runner's one extra assertion attempt is diagnostic and cannot turn the initial failure green. Never repeat a mutating journey without deterministic cleanup/reset. Capture synthetic data, inspect first failure, preserve assertions for product defects and use `file-bugs` preview. API bugs require payload/state evidence, not only a status mismatch.

For optional known-defect skips/quarantine, record defect, owner, reason, severity, review/expiry and compensating check. The default gate remains nonzero. Exception/release decisions belong to the team/Product, not the agent. Per-run reports expose flaky/skip status; historical flake trending is not implemented.

Remote publishing is separate from execution. Source revisions and complete AC IDs do not prove semantic completeness. Review broad criterion drafts and split negative/loading/pagination/focus states before publication as ready automation. Never auto-file defects for gaps or blocked access.
