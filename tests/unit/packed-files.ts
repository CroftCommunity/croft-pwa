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

// Every packed file outside `lib/`. The two tools are the publish script and the test server:
// a site on this pattern runs them from the package instead of keeping its own copy
// (docs/PREVIEWS.md § "Using this from another site").
export const PACKED_OUTSIDE_LIB = ['LICENSE', 'README.md', 'package.json', 'scripts/pages-deploy.sh', 'tools/serve.mjs'];
