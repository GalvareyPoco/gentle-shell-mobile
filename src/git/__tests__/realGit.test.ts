import type { ExecRequest, ExecResult } from '../../relay/tools';
import { GitReader } from '../repo';

// Node's own modules, typed here: the app has no Node type definitions.
type Env = Record<string, string | undefined>;
interface ChildProcess {
  execFileSync(file: string, args: string[], options: { cwd?: string; env?: Env; encoding?: 'utf8'; input?: string; stdio?: 'ignore' | string[] }): string;
}
interface Fs {
  chmodSync(path: string, mode: number): void;
  existsSync(path: string): boolean;
  mkdirSync(path: string, options: { recursive: boolean }): void;
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
  writeFileSync(path: string, data: string): void;
}
/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const { execFileSync } = require('child_process') as ChildProcess;
const { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('fs') as Fs;
const { tmpdir } = require('os') as { tmpdir(): string };
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */

const hasGit = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const describeWithGit = hasGit ? describe : describe.skip;

describeWithGit('GitReader against a real repository with hostile config', () => {
  let root = '';
  let repo = '';
  let textconvRan = '';
  let gpgRan = '';
  let env: Env = {};

  // The user's own git config stays out: only the repository's applies.
  const git = (args: string[], input?: string) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] });

  /** `exec` as the relay runs it: argv directly, git's exit code, nothing cut. */
  const exec = async ({ cwd, argv }: ExecRequest): Promise<ExecResult> => {
    try {
      const stdout = execFileSync(argv[0], argv.slice(1), { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return { code: 0, stdout, stderr: '', truncated: false };
    } catch (error) {
      const failed = error as { status?: number | null; stdout?: string; stderr?: string };
      return { code: failed.status ?? null, stdout: String(failed.stdout ?? ''), stderr: String(failed.stderr ?? ''), truncated: false };
    }
  };

  const script = (name: string, body: string) => {
    const path = join(root, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'gn-git-'));
    repo = join(root, 'repo');
    mkdirSync(join(repo, 'sub'), { recursive: true });
    textconvRan = join(root, 'textconv-ran');
    gpgRan = join(root, 'gpg-ran');
    env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C' };
    const textconv = script('textconv.sh', `touch "${textconvRan}"\ncat "$1"`);
    const gpg = script('gpg.sh', `touch "${gpgRan}"\nexit 1`);

    git(['init', '-q']);
    git(['config', 'user.name', 'Ann']);
    git(['config', 'user.email', 'ann@example.com']);
    writeFileSync(join(repo, '.gitattributes'), '*.txt diff=evil\n');
    writeFileSync(join(repo, 'sub', 'staged.txt'), 'one\n');
    writeFileSync(join(repo, 'sub', 'changed.txt'), 'one\n');
    git(['add', '-A']);
    git(['commit', '-q', '-m', 'First']);
    // A commit carrying a signature, which `log.showSignature` would check.
    const tree = git(['rev-parse', 'HEAD^{tree}']).trim();
    const parent = git(['rev-parse', 'HEAD']).trim();
    const signed =
      `tree ${tree}\nparent ${parent}\nauthor Ann <ann@example.com> 1700000000 +0000\ncommitter Ann <ann@example.com> 1700000000 +0000\n` +
      'gpgsig -----BEGIN PGP SIGNATURE-----\n \n iQEzBAABCAAdFiEE\n -----END PGP SIGNATURE-----\n\nSigned\n';
    const hash = git(['hash-object', '-t', 'commit', '-w', '--stdin'], signed).trim();
    git(['update-ref', 'HEAD', hash]);

    writeFileSync(join(repo, 'sub', 'staged.txt'), 'one\nstaged line\n');
    git(['add', 'sub/staged.txt']);
    writeFileSync(join(repo, 'sub', 'changed.txt'), 'one\nunstaged line\n');
    writeFileSync(join(repo, 'sub', 'new.txt'), 'untracked line\n');

    git(['config', 'diff.evil.textconv', `"${textconv}"`]);
    git(['config', 'log.showSignature', 'true']);
    git(['config', 'gpg.program', gpg]);
    git(['config', 'column.ui', 'always']);
  });

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('reads changes, every diff, branches and history from a subdirectory without running any of the repository’s programs', async () => {
    const reader = new GitReader({ exec }, join(repo, 'sub'));
    const status = await reader.status();
    expect(status).toEqual({
      staged: [{ path: 'sub/staged.txt', code: 'M' }],
      unstaged: [{ path: 'sub/changed.txt', code: 'M' }],
      untracked: [{ path: 'sub/new.txt', code: '?' }],
    });
    expect(await reader.diff('staged', status.staged[0])).toContain('+staged line');
    expect(await reader.diff('unstaged', status.unstaged[0])).toContain('+unstaged line');
    expect(await reader.diff('untracked', status.untracked[0])).toContain('+untracked line');
    expect(await reader.lineCounts()).toEqual({ staged: { 'sub/staged.txt': { added: 1, removed: 0 } }, unstaged: { 'sub/changed.txt': { added: 1, removed: 0 } } });
    const branches = await reader.branches();
    expect(branches.current).not.toBeNull();
    expect(branches.branches.map((b) => b.name)).toEqual([branches.current]);
    expect((await reader.log()).map((c) => c.subject)).toEqual(['Signed', 'First']);

    expect(existsSync(textconvRan)).toBe(false);
    expect(existsSync(gpgRan)).toBe(false);

    // The traps are live: plain git runs them.
    git(['diff', '--', 'sub/changed.txt']);
    expect(existsSync(textconvRan)).toBe(true);
    git(['log', '-n', '1', '--format=%s']);
    expect(existsSync(gpgRan)).toBe(true);
  }, 30_000);
});
