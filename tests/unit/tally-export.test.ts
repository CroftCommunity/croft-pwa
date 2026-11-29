import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The package boundary of croft-pwa/tally (SHARED-CODE.md rule 2: the repo root is the
// package). The other tally suites import through this path too; this file alone proves the
// shipping boundary: what resolves, what loads without a bundler, and what is packed.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('croft-pwa/tally — the export path', () => {
  it('resolves through the package exports map and carries its own version', async () => {
    const m = (await import('croft-pwa/tally')) as { TALLY_VERSION: string };
    expect(m.TALLY_VERSION).toBe('0.1.0');
  });

  it('loads in plain Node, unbundled — every emitted relative import carries .js', () => {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e',
      "const m = await import('croft-pwa/tally'); if (typeof m.judgeReport !== 'function' || typeof m.checkShape !== 'function') process.exit(2); console.log('ok');"],
      { cwd: root, encoding: 'utf8' });
    expect(out.trim()).toBe('ok');
  });

  it('packs the built library and nothing of the site', () => {
    const out = execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8' });
    const parsed = JSON.parse(out) as { files: { path: string }[] }[];
    const paths = (parsed[0]?.files ?? []).map((f) => f.path).sort();
    const allowedTop = new Set(['package.json', 'README.md', 'LICENSE']);
    expect(paths.filter((p) => !allowedTop.has(p) && !p.startsWith('lib/'))).toEqual([]);
    expect(paths).toContain('lib/tally/index.js');
    expect(paths).toContain('lib/tally/index.d.ts');
    // The trial's version-1 client runs at import and names croft-pwa's own pages; it must
    // never ship. (Deleted in this increment's Phase 5.)
    expect(paths.filter((p) => /lib\/tally\/(measure|store|registry|consent|expiry)\./.test(p))).toEqual([]);
  });
});
