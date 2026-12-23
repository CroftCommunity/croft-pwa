import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The publish script, run for real against a throwaway remote. Other sites run it from this
// package, so what it keeps and what it clears is a promise to them, not only to this repo.
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'pages-deploy.sh');
const made: string[] = [];
afterAll(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function site() {
  const dir = mkdtempSync(join(tmpdir(), 'pages-deploy-'));
  made.push(dir);
  const [remote, repo, temp] = ['remote.git', 'repo', 'runner'].map((name) => join(dir, name)) as [string, string, string];
  mkdirSync(temp);
  // A git hook that runs this suite exports GIT_DIR and friends; they would aim these commands at this repo.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, env, encoding: 'utf8' });
  git(dir, 'init', '-q', '--bare', remote);
  git(dir, 'init', '-q', '-b', 'main', repo);
  git(repo, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(repo, 'source.txt'), 'source');
  git(repo, 'add', 'source.txt');
  git(repo, 'commit', '-q', '-m', 'source');
  git(repo, 'remote', 'add', 'origin', remote);

  const deploy = (...args: string[]) =>
    execFileSync('bash', [SCRIPT, ...args], { cwd: repo, env: { ...env, RUNNER_TEMP: temp }, encoding: 'utf8', stdio: 'pipe' });
  return {
    publish: (target: string, files: Record<string, string>) => {
      const src = mkdtempSync(join(dir, 'dist-'));
      Object.entries(files).forEach(([name, body]) => writeFileSync(join(src, name), body));
      return deploy(target, src, `publish ${target}`);
    },
    remove: (target: string) => deploy(target, '--remove', `remove ${target}`),
    deploy,
    published: () => git(remote, 'ls-tree', '-r', '--name-only', 'gh-pages').trim().split('\n'),
  };
}

// Each test is a dozen or more git processes; a busy runner needs more than the default 5 s.
describe('scripts/pages-deploy.sh', { timeout: 30_000 }, () => {
  it('starts the branch with the built site only, none of the source', () => {
    const s = site();
    s.publish('root', { 'index.html': 'one', '.nojekyll': '' });
    expect(s.published()).toEqual(['.nojekyll', 'index.html']);
  });

  it('a production publish replaces the site and keeps every open preview', () => {
    const s = site();
    s.publish('root', { 'index.html': 'one', 'old.html': 'gone next time' });
    s.publish('pr-preview/pr-7', { 'index.html': 'preview' });
    s.publish('root', { 'index.html': 'two' });
    expect(s.published()).toEqual(['index.html', 'pr-preview/pr-7/index.html']);
  });

  it('a preview, published or removed, touches only its own directory', () => {
    const s = site();
    s.publish('root', { 'index.html': 'one' });
    s.publish('pr-preview/pr-7', { 'index.html': 'seven', 'old.html': 'x' });
    s.publish('pr-preview/pr-8', { 'index.html': 'eight' });
    s.publish('pr-preview/pr-7', { 'index.html': 'seven again' });
    expect(s.published()).toEqual(['index.html', 'pr-preview/pr-7/index.html', 'pr-preview/pr-8/index.html']);
    s.remove('pr-preview/pr-7');
    expect(s.published()).toEqual(['index.html', 'pr-preview/pr-8/index.html']);
  });

  it('refuses a target it does not know and leaves the branch as it was', () => {
    const s = site();
    s.publish('root', { 'index.html': 'one' });
    expect(() => s.publish('docs', { 'index.html': 'x' })).toThrow(/unknown target 'docs'/);
    expect(s.published()).toEqual(['index.html']);
  });
});
