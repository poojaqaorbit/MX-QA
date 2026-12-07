# Viewer feedback regression quarantine

QA approved temporary skips for the two PANV-63279 regressions below on 2 December 2026. Review the quarantine by **16 December 2026**, or sooner when the fixes are deployed to MX QA. The QA review owner is Pooja Thakur, who reported both defects.

| TestRail case   | Defect                                                               | Severity | Evidence during quarantine                                                                                                                                                  |
| --------------- | -------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C18022365 · AC1 | [PANV-63840](https://uplandsoftware.atlassian.net/browse/PANV-63840) | Medium   | The approved Viewer fixture reproduced the loading alert and the missing badge and tooltip counts on `master-2146024`. The Jira attachment captures the failure.            |
| C18022369 · AC5 | [PANV-63861](https://uplandsoftware.atlassian.net/browse/PANV-63861) | Medium   | The approved Viewer returned to 316 px instead of 345 px after Close feedback on `master-2146024`. The Jira report includes the failing assertion and an application video. |

Keep the independent MX readiness check in the live suite. The default report gate continues to reject skips, so the report records these coverage gaps. Local synthetic coverage and the Jira evidence remain available during quarantine.

After a fix is deployed, remove the corresponding entry from `config/native-quarantine.json` on a review branch. Run MX readiness and the matching TestRail tag with the approved synthetic Viewer. For the intermittent scroll regression, exercise both Close feedback and Cancel in separate fresh executions, preserving any failed result. Record the fix build and results in Jira before retiring the quarantine. Review and record a new expiry if the defect is still open on the review date.
