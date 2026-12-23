import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Everything that writes gh-pages shares one concurrency group. By default GitHub keeps one
// waiting run per group and CANCELS it when another arrives, so a preview could cancel a
// production publish that was still waiting. `queue: max` makes them all wait their turn.
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'workflows');
const writers = readdirSync(dir)
  .map((name) => ({ name, block: /concurrency:\n\s+group: gh-pages\n(?:\s+[\w-]+: \S+\n)+/.exec(readFileSync(join(dir, name), 'utf8'))?.[0] }))
  .filter((w): w is { name: string; block: string } => w.block !== undefined);

describe('writers of gh-pages', () => {
  it('are the production publish and the previews', () => {
    expect(writers.map((w) => w.name).sort()).toEqual(['ci.yml', 'preview.yml']);
  });

  it.each(writers)('$name waits its turn and is never cancelled', ({ block }) => {
    expect(block).toMatch(/cancel-in-progress: false\n/);
    expect(block).toMatch(/queue: max\n/);
  });
});
