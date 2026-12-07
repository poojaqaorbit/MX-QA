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
      ? ['tests/api', 'tests/local', 'tests/live']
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
  const list = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean);
  const files = base
    ? [
        ...new Set([
          ...list('diff', '--name-only', '-z', `${base}...HEAD`),
          ...list('diff', '--name-only', '-z', 'HEAD'),
          ...list('ls-files', '--others', '--exclude-standard', '-z'),
        ]),
      ]
    : ['src/unknown.ts'];
  console.log(JSON.stringify(affected(files), null, 2));
}
