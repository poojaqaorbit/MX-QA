import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
export function affected(files: string[]) {
  const baseline = ['tests/live/readiness.spec.ts'];
  const framework = files.some((f) =>
    /^(src|config|tests\/fixtures)\/|package(?:-lock)?\.json|playwright\.config|tsconfig/.test(
      f,
    ),
  );
  const selected =
    framework || files.some((f) => !f.startsWith('docs/') && !f.endsWith('.md'))
      ? ['tests/local', 'tests/live']
      : baseline;
  return {
    baseline,
    selected,
    reason: framework
      ? 'Shared framework changed: full regression required'
      : 'Conservative selection; application dependency graph unavailable',
    liveRequiresAccess: true,
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const base = process.argv[2];
  const files = base
    ? execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], {
        encoding: 'utf8',
      })
        .trim()
        .split('\n')
    : ['src/unknown.ts'];
  console.log(JSON.stringify(affected(files), null, 2));
}
