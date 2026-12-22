import { execFileSync } from 'node:child_process';

// The files `npm pack` would ship, for the export suites' shipping-boundary checks.
//
// `npm pack` runs `prepare` (a full rebuild of lib/) even under --ignore-scripts (npm 10.9.9),
// while other suites are importing lib/; CI saw an "unexpected EOF" on a half-written file.
// Running scripts through `true` makes `prepare` do nothing, so lib/ stays as the gate built it.
// `packed-files.test.ts` proves lib/ is left untouched.
export function packedFiles(root: string): string[] {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--script-shell=true'], { cwd: root, encoding: 'utf8' });
  const parsed = JSON.parse(out) as Array<{ files: Array<{ path: string }> }>;
  return (parsed[0]?.files ?? []).map((f) => f.path).sort();
}
