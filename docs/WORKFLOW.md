# Repeatable Codex workflow

| Stage              | Input                                                                   | Output / completion                                              | Stop condition                                                   |
| ------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| Understand         | Current Jira AC field, comments, epic children, draft strategy and diff | Versioned Source, explicit scope and dependencies                | Missing AC, incomplete pagination, conflicting requirement       |
| Risk / coverage    | Source + existing test inventory                                        | Story/AC → focused cases and layer; record exclusion/gap         | Unclear oracle, invented API/design baseline, unmapped AC        |
| Implement          | Reviewed design, observed UI/API contracts and fixture ownership        | Typed isolated test, explicit business assertions, setup/cleanup | No approved account/data or cleanup path                         |
| Fast checks        | Diff and locked dependencies                                            | `npm run check`; `npm run impact -- <base-ref>` selection        | Failed compilation/lint/unit checks                              |
| Execute            | Known deployed build, authenticated state, validated bindings           | `npm run workflow -- <plan> <bindings>`; structured report       | Readiness, source drift, environment, data or unsupported action |
| Inspect / classify | First-attempt results, safe network metadata and evidence               | Application/automation/environment/data or insufficient evidence | Insufficient oracle/evidence; do not guess root cause            |
| Repair             | Established expectation + diagnosed automation defect                   | At most two reviewed code changes and rerun affected checks      | Product mismatch, unclear oracle or exhausted budget             |
| Report             | Full result including skips/blockers and decisions                      | `work/workflow-record.json`, report, defect preview              | Uncertain remote writes or inaccessible evidence                 |

The coordinator executes validation and a reviewed plan; Codex performs the reasoning and bounded repair stages under AGENTS.md. It does not autonomously write/rerun arbitrary generated source or claim an LLM root-cause diagnosis. `src/triage.ts` classifies explicit evidence flags; callers must establish those flags. The legacy runner retains a conservative needs-triage bucket when evidence cannot separate causes.

The impact selector retains live readiness and expands shared/unknown code changes to all local/live suites. Without application source it cannot map production component changes to tests. Review its JSON and run selected paths with `npx playwright test <paths>`. Keep a regression baseline; never select solely by a story label.

Native retries are zero. The JSON runner's one extra assertion attempt is diagnostic and cannot turn the initial failure green. Never repeat a mutating journey without deterministic cleanup/reset. Capture synthetic data, inspect first failure, preserve assertions for product defects and use `file-bugs` preview. API bugs require payload/state evidence, not only a status mismatch.

For optional known-defect skips/quarantine, record defect, owner, reason, severity, review/expiry and compensating check. The default gate remains nonzero. Exception/release decisions belong to the team/Product, not the agent. Per-run reports expose flaky/skip status; historical flake trending is not implemented.

Remote publishing is separate from execution. Source revisions and complete AC IDs do not prove semantic completeness. Review broad criterion drafts and split negative/loading/pagination/focus states before publication as ready automation. Never auto-file defects for gaps or blocked access.
