import { describe, it, expect } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packedFiles } from './packed-files';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function stamps(dir: string): Record<string, number> {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => {
        const path = join(e.parentPath, e.name);
        return [path, statSync(path).mtimeMs] as const;
      }),
  );
}

describe('listing the packed files', () => {
  // Other suites import lib/ while this runs. A pack that rebuilds lib/ (npm runs `prepare`,
  // even under --ignore-scripts, as of npm 10.9.9) lets them read a half-written file —
  // seen in CI as "unexpected EOF" on lib/tally/contract.js (croft-pwa #47, 2026-12-22).
  it('leaves lib/ untouched', () => {
    const before = stamps(join(root, 'lib'));
    packedFiles(root);
    expect(stamps(join(root, 'lib'))).toEqual(before);
  });

  it('still lists the built library', () => {
    expect(packedFiles(root)).toContain('lib/tally/index.js');
  });
});
