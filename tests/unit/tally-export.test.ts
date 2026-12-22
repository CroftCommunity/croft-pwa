import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The package boundary of croft-pwa/tally (SHARED-CODE.md rule 2: the repo root is the
// package). The other tally suites import through this path too; this file alone proves the
// shipping boundary: what resolves, what loads without a bundler, and what is packed.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('croft-pwa/tally — the export path', () => {
  it('resolves the panel stylesheet through the exports map', () => {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e',
      "import { readFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; const css = readFileSync(fileURLToPath(import.meta.resolve('croft-pwa/tally/panel.css')), 'utf8'); console.log(css.includes('.tally-button') ? 'ok' : 'missing');"],
      { cwd: root, encoding: 'utf8' });
    expect(out.trim()).toBe('ok');
  });

  it('resolves through the package exports map and carries its own version', async () => {
    const m = (await import('croft-pwa/tally')) as { TALLY_VERSION: string };
    expect(m.TALLY_VERSION).toBe('0.1.0');
  });

  it('loads in plain Node, unbundled — every emitted relative import carries .js', () => {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e',
      "const m = await import('croft-pwa/tally'); if (typeof m.judgeReport !== 'function' || typeof m.checkShape !== 'function' || typeof m.readTallyEndpoint !== 'function') process.exit(2); console.log('ok');"],
      { cwd: root, encoding: 'utf8' });
    expect(out.trim()).toBe('ok');
  });

  it('packs the built library and nothing of the site', () => {
    const out = // --ignore-scripts: `npm pack` would otherwise run `prepare` (a full rebuild of lib/) while
    // other suites, and the other export suite's pack, are reading lib/ — seen in CI as an
    // unexpected EOF on a half-written file. The gate builds lib/ before the unit tests run.
    execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: root, encoding: 'utf8' });
    const parsed = JSON.parse(out) as { files: { path: string }[] }[];
    const paths = (parsed[0]?.files ?? []).map((f) => f.path).sort();
    const allowedTop = new Set(['package.json', 'README.md', 'LICENSE']);
    expect(paths.filter((p) => !allowedTop.has(p) && !p.startsWith('lib/'))).toEqual([]);
    expect(paths).toContain('lib/tally/index.js');
    expect(paths).toContain('lib/tally/index.d.ts');
    // Exactly the library's modules: nothing of croft-pwa's own registry, switch or pages.
    const modules = paths.filter((p) => /^lib\/tally\/.*\.js$/.test(p)).map((p) => p.slice('lib/tally/'.length));
    expect(modules).toEqual([
      'agent.js', 'browser.js', 'contract.js', 'destination.js', 'endpoint.js', 'index.js', 'judge.js', 'keys.js', 'kinds.js', 'ledger.js', 'panel.js', 'place-table.js', 'place.js', 'sharing.js', 'tally.js', 'transport.js',
    ]);
    // The panel's stylesheet ships beside it: a host's policy is style-src 'self', so it is a file.
    expect(paths).toContain('lib/tally/panel.css');
  });
});
