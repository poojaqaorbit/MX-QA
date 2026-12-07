import { readFileSync } from 'node:fs';

export interface NativeQuarantine {
  defect: string;
  owner: string;
  severity: string;
  reviewedOn: string;
  reviewBy: string;
  reason: string;
  evidence: string;
}

function isDate(value: string) {
  const parsed = new Date(value);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export function loadNativeQuarantines() {
  const config: unknown = JSON.parse(
    readFileSync('config/native-quarantine.json', 'utf8'),
  );
  if (!config || typeof config !== 'object' || Array.isArray(config))
    throw new Error(
      'Native quarantine configuration must be keyed by TestRail case ID',
    );

  const cases = new Map<string, NativeQuarantine>();
  for (const [caseId, item] of Object.entries(config)) {
    if (
      !/^C[1-9]\d*$/.test(caseId) ||
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item)
    )
      throw new Error(`Invalid native quarantine entry for ${caseId}`);
    for (const field of [
      'defect',
      'owner',
      'severity',
      'reviewedOn',
      'reviewBy',
      'reason',
      'evidence',
    ] as const) {
      if (typeof item[field] !== 'string' || !item[field].trim())
        throw new Error(`Native quarantine ${caseId} requires ${field}`);
    }
    const quarantine = item as NativeQuarantine;
    if (
      !/^[A-Z][A-Z0-9]+-\d+$/.test(quarantine.defect) ||
      !/^https:\/\//.test(quarantine.evidence) ||
      !isDate(quarantine.reviewedOn) ||
      !isDate(quarantine.reviewBy) ||
      quarantine.reviewBy < quarantine.reviewedOn
    )
      throw new Error(
        `Invalid Jira defect, evidence URL, or review dates for ${caseId}`,
      );
    cases.set(caseId, quarantine);
  }
  return cases;
}

export function quarantineDescription(entry: NativeQuarantine) {
  return `${entry.defect}. ${entry.reason} QA owner: ${entry.owner}. Review by ${entry.reviewBy}. Evidence: ${entry.evidence}`;
}
