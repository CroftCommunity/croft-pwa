// Croft PWA build: bundle the TS app with esbuild, content-hash each entry,
// inject a build-time CSP + Subresource Integrity, generate a version-stamped
// service worker, and emit a self-contained static dist/ (skylite/arecipe
// pattern — no framework, no router). One command, mirrored by CI.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
// The library's own check of the setting (lib/ is built by `prepare` and by the gate).
import { readTallyEndpoint } from 'croft-pwa/tally';

const root = dirname(fileURLToPath(import.meta.url));
// Where the build is written. `dist` unless BUILD_OUT names another directory: the gate
// also makes a receiver-addressed build beside the default one (tests/e2e/two-builds.spec.ts).
const OUT = process.env.BUILD_OUT ?? 'dist';
if (!/^[a-z][a-z0-9-]*$/.test(OUT)) throw new Error(`BUILD_OUT must be a plain directory name: ${OUT}`);
const dist = join(root, OUT);

/** Build stamp: package version + short git SHA (falls back gracefully). */
function computeVersion() {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  let sha = 'nogit';
  try {
    sha = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: root }).toString().trim();
  } catch {
    // No git (e.g. tarball build) — leave the sentinel.
  }
  return `v0 ${pkg.version}+${sha}`;
}

const version = computeVersion();

// Where this build sends usage reports. Unset (every CI and PR-preview build): nowhere,
// reports go to the console. A bad value throws here and fails the build.
const tally = readTallyEndpoint(process.env.TALLY_ENDPOINT);

// Pre-paint theme init: byte-identical across every page (injected via the
// %THEME_INIT% token, never hand-copied), so ONE CSP hash covers it. Keep this
// in sync with src/theme.ts resolveTheme(); the unit test pins the shared logic.
const THEME_INIT_JS =
  "(function(){try{var t=localStorage.getItem('croft-theme');" +
  "if(t!=='light'&&t!=='dark'){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}" +
  "document.documentElement.setAttribute('data-theme',t);}catch(e){}})();";

function sha256base64(text) {
  return createHash('sha256').update(text, 'utf8').digest('base64');
}
function sriFor(bytes) {
  return 'sha384-' + createHash('sha384').update(bytes).digest('base64');
}

// Each destination: root HTML template, TS entry, and the template tokens for
// its hashed script src + SRI (page-per-destination shape).
const PAGES = [
  {
    html: 'index.html',
    entry: 'src/pages/index.ts',
    jsToken: '%INDEX_JS%',
    sriToken: '%INDEX_JS_SRI%',
  },
  {
    html: 'settings.html',
    entry: 'src/pages/settings.ts',
    jsToken: '%SETTINGS_JS%',
    sriToken: '%SETTINGS_JS_SRI%',
  },
  {
    html: 'user-guide.html',
    entry: 'src/pages/user-guide.ts',
    jsToken: '%GUIDE_JS%',
    sriToken: '%GUIDE_JS_SRI%',
  },
  {
    html: 'reference.html',
    entry: 'src/pages/reference.ts',
    jsToken: '%REFERENCE_JS%',
    sriToken: '%REFERENCE_JS_SRI%',
  },
  { html: 'chassis.html', entry: 'src/pages/chassis.ts', jsToken: '%CHASSIS_JS%', sriToken: '%CHASSIS_JS_SRI%' },
  { html: 'brand.html', entry: 'src/pages/brand.ts', jsToken: '%BRAND_JS%', sriToken: '%BRAND_JS_SRI%' },
  { html: 'pwa.html', entry: 'src/pages/pwa.ts', jsToken: '%PWA_JS%', sriToken: '%PWA_JS_SRI%' },
  {
    html: 'agent-method.html',
    entry: 'src/pages/agent-method.ts',
    jsToken: '%AGENT_METHOD_JS%',
    sriToken: '%AGENT_METHOD_JS_SRI%',
  },
  { html: 'metrics.html', entry: 'src/pages/metrics.ts', jsToken: '%METRICS_JS%', sriToken: '%METRICS_JS_SRI%' },
  { html: 'atproto.html', entry: 'src/pages/atproto.ts', jsToken: '%ATPROTO_JS%', sriToken: '%ATPROTO_JS_SRI%' },
  // The pds-walker library's reference page (plan 2026-09-08, G6). THE ONE per-page CSP
  // exception (owner OQ7 a, 2026-09-08): it reads from arbitrary PDS hosts, signed out,
  // holding no session or secret, so its connect-src alone widens to any https: origin.
  // Every other page keeps the allowlist; docs/SECURITY.md § CSP records the exception.
  { html: 'rings.html', entry: 'src/pages/rings.ts', jsToken: '%RINGS_JS%', sriToken: '%RINGS_JS_SRI%', connectSrc: 'https:' },
  {
    html: 'content-fetch.html',
    entry: 'src/pages/content-fetch.ts',
    jsToken: '%CONTENT_FETCH_JS%',
    sriToken: '%CONTENT_FETCH_JS_SRI%',
  },
  { html: 'reader.html', entry: 'src/pages/reader.ts', jsToken: '%READER_JS%', sriToken: '%READER_JS_SRI%' },
];

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// 1. Bundle the app entries; hashed filenames let the SW cache-bust safely.
const result = await esbuild.build({
  entryPoints: PAGES.map((p) => join(root, p.entry)),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: true,
  entryNames: 'assets/[name]-[hash]',
  outdir: dist,
  metafile: true,
  define: { __CROFT_VERSION__: JSON.stringify(version), __TALLY_ENDPOINT__: JSON.stringify(tally.endpoint) },
});

function entryHref(srcEntry) {
  // esbuild records entryPoint repo-relative with forward slashes.
  const rel = srcEntry.split('\\').join('/');
  const outputs = result.metafile.outputs;
  const match = Object.keys(outputs).find(
    (o) => o.endsWith('.js') && outputs[o].entryPoint && outputs[o].entryPoint.endsWith(rel),
  );
  if (!match) throw new Error(`build: could not locate bundled entry for ${srcEntry}`);
  // Relative (no leading slash) so the site works at a domain root OR under a
  // project-page subpath like /croft-pwa/ (GitHub Pages) with no base config.
  return match.slice(`${OUT}/`.length);
}
const pageHrefs = Object.fromEntries(PAGES.map((p) => [p.entry, entryHref(p.entry)]));

// 2. Served stylesheet = tokens.css (brand tokens, only place raw hex lives) then
// styles.css (components), concatenated so tokens resolve first in one request.
// The tally panel's stylesheet (the library's own file, `croft-pwa/tally/panel.css`) rides
// last, so the same request carries it and the policy stays `style-src 'self'`.
const stylesCss = ['tokens.css', 'styles.css', 'src/tally/panel.css'].map((file) => readFileSync(join(root, file), 'utf8')).join('\n');
writeFileSync(join(dist, 'styles.css'), stylesCss);
const stylesSri = sriFor(Buffer.from(stylesCss, 'utf8'));
const stylesHref = `styles.css?v=${encodeURIComponent(version)}`;

// 3. Copy static assets verbatim (assets/ holds the guide screenshots).
// client-metadata.json is the OAuth client_id — it must be served byte-for-byte
// at that exact URL (docs/ATPROTO.md).
for (const asset of ['manifest.webmanifest', 'icons', 'assets', 'CNAME', 'LICENSE', 'client-metadata.json']) {
  const from = join(root, asset);
  if (existsSync(from)) cpSync(from, join(dist, asset), { recursive: true });
}
writeFileSync(join(dist, '.nojekyll'), '');

// 4. Precache manifest keyed to this exact build.
// Relative to the service worker's own location (its scope), so precache works
// whether the site is at a domain root or under a project subpath.
const precache = [
  './',
  ...PAGES.map((p) => p.html),
  'manifest.webmanifest',
  'icons/icon.svg',
  stylesHref,
  ...PAGES.map((p) => pageHrefs[p.entry]),
];

// 5. Generate the service worker (stable name, no hash — a SW URL must be
// stable). Bundle src/sw.ts with the precache list + cache name injected.
await esbuild.build({
  entryPoints: [join(root, 'src/sw.ts')],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
  outfile: join(dist, 'sw.js'),
  define: {
    __PRECACHE__: JSON.stringify(precache),
    __CACHE__: JSON.stringify(`croft-${version.replace(/[^\w.+-]/g, '_')}`),
  },
});

// 6. Per-page SRI for the hashed JS.
const jsSri = Object.fromEntries(
  PAGES.map((p) => {
    const file = join(dist, pageHrefs[p.entry].replace(/^\//, ''));
    return [p.entry, sriFor(readFileSync(file))];
  }),
);

// 7. Build-time CSP. default-src 'none' + explicit allowlists; the inline theme
// script is admitted by its sha256 (never 'unsafe-inline'). connect-src widens
// to the atproto origins when the PDA module lands (P3).
const PROVIDER_ORIGINS = JSON.parse(readFileSync(join(root, 'src/signin/providers.json'), 'utf8'))
  .providers.map((p) => p.entryway)
  .filter((o) => o !== 'https://bsky.social');
const cspFor = (page) => [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  // NB: frame-ancestors is intentionally omitted — it is ignored in a <meta>
  // CSP (must be an HTTP header). The static host sets it; documented in
  // docs/SECURITY.md so a reviewer doesn't read the omission as a gap.
  "img-src 'self' data:",
  "font-src 'self'",
  "style-src 'self'",
  "manifest-src 'self'",
  // atproto read path: the public AppView + the PLC directory + bsky PDS hosts.
  // Arbitrary non-bsky PDS hosts can't be statically allowlisted (documented in
  // docs/ATPROTO.md); the demo reads via the AppView, which covers them. The
  // sign-in sheet's REGISTERED providers can be, and are, read from the same
  // JSON the sheet renders from — each is its own authorization server (probed
  // 2026-08-29), so discovery, PAR and token all stay inside this allowlist.
  // The usage-count receiver's origin joins the list only when TALLY_ENDPOINT is set.
  // A page entry may widen connect-src (rings.html: `https:`); nothing else widens.
  `connect-src 'self' https://public.api.bsky.app https://plc.directory https://bsky.social https://*.host.bsky.network ${PROVIDER_ORIGINS.join(' ')}${tally.origin ? ` ${tally.origin}` : ''}${page.connectSrc ? ` ${page.connectSrc}` : ''}`,
  "worker-src 'self'",
  `script-src 'self' 'sha256-${sha256base64(THEME_INIT_JS)}'`,
].join('; ');

// 8. Render each HTML page from its template, injecting everything above.
const themeInitTag = `<script>${THEME_INIT_JS}</script>`;
for (const p of PAGES) {
  const template = readFileSync(join(root, p.html), 'utf8');
  const html = template
    .replaceAll('%CSP%', cspFor(p))
    .replaceAll('%THEME_INIT%', themeInitTag)
    .replaceAll('%STYLES%', stylesHref)
    .replaceAll('%STYLES_SRI%', stylesSri)
    .replaceAll(p.jsToken, pageHrefs[p.entry])
    .replaceAll(p.sriToken, jsSri[p.entry]);
  // Standard: paths are RELATIVE, so the site works at a domain root or under a
  // subpath (GitHub project pages, and the /pr-preview/pr-N/ preview workflow).
  // An absolute-root href/src would 404 under a subpath — fail the build, not the
  // deploy. (See docs/PRACTICES.md → "Relative paths".)
  const absolute = html.match(/(?:href|src)="\/[^"]*"/g);
  if (absolute) {
    throw new Error(
      `build: ${p.html} has absolute-root asset path(s) ${JSON.stringify(absolute)} — ` +
        `use a relative path so the site works under a subpath.`,
    );
  }
  writeFileSync(join(dist, p.html), html);
}

// 9. Bundle-size budget. Each page ships one self-contained bundle (no
// splitting), so its gzipped entry size IS its JS weight. A per-page ceiling
// fails the build on accidental bloat — a tripwire, not a limbo bar. Raise it
// deliberately (e.g. when the atproto module lands) rather than letting it drift.
// Raised from 20K to 24K on 2026-12-22: the tally library's place table and browser rules
// (contract version 3) add 4.3K gz to every page, and the largest (atproto) went from
// 16.2K to 20.5K. Every app that installs the library carries the table (plan
// 2026-12-21-plan-tally-places-and-agents.md, decision 8).
const PAGE_JS_GZ_BUDGET = 24 * 1024;
const CSS_GZ_BUDGET = 12 * 1024;
const gz = (file) => gzipSync(readFileSync(file)).length;

const sizes = PAGES.map((p) => ({
  page: p.html,
  gz: gz(join(dist, pageHrefs[p.entry])),
}));
const cssGz = gz(join(dist, 'styles.css'));
const kb = (n) => `${(n / 1024).toFixed(1)}K`;
console.log(
  'sizes(gz): ' +
    sizes.map((s) => `${s.page.replace('.html', '')} ${kb(s.gz)}`).join(' · ') +
    ` · styles.css ${kb(cssGz)}`,
);

const over = sizes.filter((s) => s.gz > PAGE_JS_GZ_BUDGET);
if (over.length > 0) {
  throw new Error(
    `build: bundle-size budget exceeded (${kb(PAGE_JS_GZ_BUDGET)} gz/page):\n` +
      over.map((s) => `  ${s.page}: ${kb(s.gz)} gz`).join('\n'),
  );
}
if (cssGz > CSS_GZ_BUDGET) {
  throw new Error(`build: styles.css ${kb(cssGz)} gz exceeds the ${kb(CSS_GZ_BUDGET)} budget.`);
}

console.log(
  `built ${version} -> ${OUT}/  (${PAGES.length} pages, sw + precache ${precache.length}, CSP+SRI on, budget ok)`,
);
