import { hash } from './core.js';
export interface Evidence {
  authenticated: boolean;
  setup: boolean;
  oracleVerified: boolean;
  assertionFailed: boolean;
  reproduced: boolean;
  environmentHealthy: boolean;
  automationError: boolean;
}
export function classify(e: Evidence) {
  if (!e.environmentHealthy || !e.authenticated) return 'environment';
  if (!e.setup) return 'test-data';
  if (e.automationError) return 'automation';
  if (e.assertionFailed && e.oracleVerified && e.reproduced)
    return 'suspected-application';
  return 'insufficient-evidence';
}
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        /token|password|cookie|authorization|secret|email/i.test(k)
          ? '[REDACTED]'
          : redact(v),
      ]),
    );
  if (typeof value === 'string')
    return value
      .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
      .replace(/https?:\/\/[^\s"']+/g, (url) => {
        try {
          const u = new URL(url);
          return u.origin + u.pathname;
        } catch {
          return '[URL]';
        }
      });
  return value;
}
export const evidenceSignature = (value: unknown) => hash(redact(value));
