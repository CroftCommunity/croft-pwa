// `tsc` emits only what it compiles. The tally panel's stylesheet ships beside its module
// (`croft-pwa/tally/panel.css`), so the library build copies it into lib/.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ASSETS = ['tally/panel.css'];

for (const asset of ASSETS) {
  const to = join(root, 'lib', asset);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(join(root, 'src', asset), to);
}
