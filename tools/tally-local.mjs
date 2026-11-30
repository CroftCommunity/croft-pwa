// Try usage counting end to end on this machine: a real receiver, and this site built to
// send to it. Nothing here touches a shared host.
//
//   node tools/tally-local.mjs /path/to/tally        (the receiver binary, croft-stack's
//                                                     relay/source/target/debug/tally)
//
// It starts the receiver on 127.0.0.1:8787 with a throwaway database, builds the site with
// TALLY_ENDPOINT pointing there, and serves it on http://localhost:4173. The receiver is
// given this app's registry with that local origin added, since it refuses a report from an
// origin the app did not declare. Ctrl-C stops both. `dist/` is left as the pointed build:
// run `npm run build` afterwards to put the default one back.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const SITE_PORT = 4173;
const RECEIVER = '127.0.0.1:8787';
const SITE_ORIGIN = `http://localhost:${SITE_PORT}`;

const binary = process.argv[2];
if (binary === undefined || !existsSync(binary)) {
  console.error('usage: node tools/tally-local.mjs /path/to/tally   (the receiver binary; it was not found)');
  process.exit(2);
}

// The registry is TypeScript (`as const`); bundle it to read the value the app really uses.
const bundled = await esbuild.build({
  entryPoints: [join(root, 'src/tally-registry.ts')],
  bundle: true,
  format: 'esm',
  write: false,
});
const source = bundled.outputFiles[0].text;
const { REGISTRY } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

const dir = mkdtempSync(join(tmpdir(), 'tally-local-'));
mkdirSync(join(dir, 'registries'));
writeFileSync(
  join(dir, 'registries', `${REGISTRY.app}.json`),
  JSON.stringify({ ...REGISTRY, origins: [...REGISTRY.origins, SITE_ORIGIN] }, null, 2),
);
const config = join(dir, 'tally.toml');
writeFileSync(
  config,
  `bind = "${RECEIVER}"\ndatabase = "${join(dir, 'tally.db')}"\nregistries_dir = "${join(dir, 'registries')}"\n`,
);

execFileSync(process.execPath, [join(root, 'build.mjs')], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, TALLY_ENDPOINT: `http://${RECEIVER}/v1/report` },
});

const children = [
  spawn(resolve(binary), ['serve', '--config', config], { stdio: 'inherit' }),
  spawn(process.execPath, [join(root, 'tools/serve.mjs'), 'dist', String(SITE_PORT)], { cwd: root, stdio: 'inherit' }),
];
const stop = () => {
  for (const child of children) child.kill();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) {
  child.on('exit', (code) => {
    stop();
    process.exitCode = code ?? 0;
  });
}

console.log(`
site:      ${SITE_ORIGIN}/metrics.html   (turn Sharing on, then "Send now")
receiver:  http://${RECEIVER}   (health: /healthz)
totals:    ${resolve(binary)} show --config ${config}
`);
