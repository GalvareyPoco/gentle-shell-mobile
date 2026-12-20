import type { ExecRequest, ExecResult } from '../../relay/tools';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { TOOLS_HELLO, sampleTools } from '../../testing/toolsHost';
import { GitReader } from '../repo';

const isTop = (argv: string[]) => argv.includes('rev-parse') && argv.includes('--show-toplevel');
const ok = (stdout: string, code = 0): ExecResult => ({ code, stdout, stderr: '', truncated: false });

/** The sample fake host, whose scripted repositories are each at their top level. */
async function setup(cwd = '/home/me/shop') {
  const relay = fakeRelay({ hello: TOOLS_HELLO, tools: sampleTools() });
  await pump();
  const runs: ExecRequest[] = [];
  const exec = async (request: ExecRequest): Promise<ExecResult> => {
    runs.push(request);
    if (isTop(request.argv) && ['/home/me/shop', '/home/me/fresh'].includes(request.cwd)) return ok(`${request.cwd}\n`);
    return relay.client.exec(request);
  };
  return { ...relay, runs, git: new GitReader({ exec }, cwd), exec };
}

describe('GitReader', () => {
  it('finds the top level once, then reads changes, branches and history there through exec with git argv', async () => {
    const { git, sent, runs } = await setup();
    const status = await git.status();
    expect(status.staged.map((f) => f.path)).toEqual(['src/b file.ts']);
    expect(status.unstaged.map((f) => f.path)).toEqual(['README.md']);
    expect(status.untracked.map((f) => f.path)).toEqual(['notes/ñandú.txt']);
    const branches = await git.branches();
    expect(branches.current).toBe('main');
    const log = await git.log();
    expect(log.length).toBeGreaterThan(1);
    expect(runs.filter((r) => isTop(r.argv))).toHaveLength(1);
    expect(runs[0].argv).toEqual(['git', '-c', 'core.fsmonitor=false', '--no-optional-locks', 'rev-parse', '--show-toplevel']);
    const execs = sent('exec');
    expect(execs).toHaveLength(3);
    for (const message of execs) {
      expect(message.cwd).toBe('/home/me/shop');
      expect((message.argv as string[])[0]).toBe('git');
      expect(message.argv).not.toContain('sh');
      expect(Object.keys(message).sort()).toEqual(['argv', 'cwd', 'id', 'timeoutMs', 'type']);
      expect(message.timeoutMs).toBe(20000);
    }
    for (const run of runs) expect(run.timeoutMs).toBe(20000);
  });

  it('reads a file’s diff for its group; an untracked file’s diff is accepted on exit 1', async () => {
    const { git } = await setup();
    const status = await git.status();
    expect(await git.diff('unstaged', status.unstaged[0])).toContain('+A new line');
    expect(await git.diff('untracked', status.untracked[0])).toContain('+remember the milk');
  });

  // Each side's numstat at the top level; an untracked file has none.
  it('reads each side’s line counts at the top level through exec', async () => {
    const { git, runs } = await setup();
    expect(await git.lineCounts()).toEqual({
      staged: { 'src/b file.ts': { added: 1, removed: 1 } },
      unstaged: { 'README.md': { added: 1, removed: 0 } },
    });
    const numstats = runs.filter((r) => r.argv.includes('--numstat'));
    expect(numstats.map((r) => r.argv.includes('--cached'))).toEqual([true, false]);
    for (const run of numstats) expect(run).toMatchObject({ cwd: '/home/me/shop', timeoutMs: 20000 });
  });

  it('has no line counts, and no error, where git can’t count them or its output came cut', async () => {
    const { exec } = await setup();
    await expect(new GitReader({ exec }, '/home/me/blog').lineCounts()).resolves.toEqual({ staged: {}, unstaged: {} });
    const cut = async ({ argv }: ExecRequest): Promise<ExecResult> => (isTop(argv) ? ok('/r\n') : { code: 0, stdout: '3\t1\ta.ts\0', stderr: '', truncated: true });
    await expect(new GitReader({ exec: cut }, '/r').lineCounts()).resolves.toEqual({ staged: {}, unstaged: {} });
    const failed = async ({ argv }: ExecRequest): Promise<ExecResult> => (isTop(argv) ? ok('/r\n') : { code: 128, stdout: '', stderr: 'fatal: bad\n', truncated: false });
    await expect(new GitReader({ exec: failed }, '/r').lineCounts()).resolves.toEqual({ staged: {}, unstaged: {} });
  });

  it('says a folder is not a repository, and a repository with no commits has no history', async () => {
    const { exec } = await setup();
    await expect(new GitReader({ exec }, '/home/me/blog').status()).rejects.toThrow('Not a git repository');
    await expect(new GitReader({ exec }, '/home/me/fresh').log()).resolves.toEqual([]);
  });

  it('finds the top level again after it failed, so Try again reads anew', async () => {
    let fail = true;
    const runs: string[][] = [];
    const exec = async ({ argv }: ExecRequest): Promise<ExecResult> => {
      runs.push(argv);
      if (isTop(argv)) return fail ? { code: 128, stdout: '', stderr: 'fatal: not a git repository (or any of the parent directories): .git\n', truncated: false } : ok('/r\n');
      return ok('');
    };
    const git = new GitReader({ exec }, '/r');
    await expect(git.status()).rejects.toThrow('Not a git repository');
    fail = false;
    await expect(git.status()).resolves.toEqual({ staged: [], unstaged: [], untracked: [] });
    expect(runs.filter(isTop)).toHaveLength(2);
  });
});

describe('GitReader in a subdirectory of a repository', () => {
  // A repository at /home/me/mono opened at /home/me/mono/apps/mobile.
  const TOP = '/home/me/mono';
  const SUB = `${TOP}/apps/mobile`;
  const DIFFS: Record<string, string> = {
    'apps/mobile/app.ts': 'diff --git a/apps/mobile/app.ts b/apps/mobile/app.ts\n+changed\n',
    'apps/mobile/new.ts': 'diff --git a/apps/mobile/new.ts b/apps/mobile/new.ts\n+new\n',
    'apps/mobile/staged.ts': 'diff --git a/apps/mobile/staged.ts b/apps/mobile/staged.ts\n+staged\n',
  };
  function repoExec() {
    const runs: ExecRequest[] = [];
    const exec = async (request: ExecRequest): Promise<ExecResult> => {
      runs.push(request);
      const { cwd, argv } = request;
      if (!cwd.startsWith(TOP)) return { code: 128, stdout: '', stderr: 'fatal: not a git repository\n', truncated: false };
      if (isTop(argv)) return ok(`${TOP}\n`);
      if (argv.includes('status')) return ok('A  apps/mobile/staged.ts\0 M apps/mobile/app.ts\0?? apps/mobile/new.ts\0');
      if (argv.includes('diff')) {
        const path = argv[argv.length - 1];
        const text = cwd === TOP ? (DIFFS[path] ?? '') : '';
        if (argv.includes('--no-index')) return cwd === TOP ? ok(text, 1) : { code: 128, stdout: '', stderr: `error: Could not access '${path}'\n`, truncated: false };
        return ok(text);
      }
      return ok('');
    };
    return { exec, runs };
  }

  it('reads the changes and each diff from the top level, so every path addresses its file', async () => {
    const { exec, runs } = repoExec();
    const git = new GitReader({ exec }, SUB);
    const status = await git.status();
    expect(await git.diff('staged', status.staged[0])).toContain('+staged');
    expect(await git.diff('unstaged', status.unstaged[0])).toContain('+changed');
    expect(await git.diff('untracked', status.untracked[0])).toContain('+new');
    expect(runs[0]).toMatchObject({ cwd: SUB, argv: expect.arrayContaining(['rev-parse', '--show-toplevel']) });
    for (const run of runs.slice(1)) expect(run.cwd).toBe(TOP);
    expect(runs.filter((r) => r.argv.includes('diff')).map((r) => r.argv.slice(r.argv.indexOf('--') + 1))).toEqual([
      ['apps/mobile/staged.ts'],
      ['apps/mobile/app.ts'],
      ['/dev/null', 'apps/mobile/new.ts'],
    ]);
    expect(runs.filter((r) => isTop(r.argv))).toHaveLength(1);
  });
});

describe('GitReader with output cut on the way', () => {
  const CUT = /^The output was cut/;
  function cutExec() {
    const exec = async ({ argv }: ExecRequest): Promise<ExecResult> => {
      if (isTop(argv)) return ok('/r\n');
      const full = argv.includes('status')
        ? 'M  a.ts\0'
        : argv.includes('branch')
          ? '*\0main\0a22fbdf\0\n'
          : argv.includes('log')
            ? 'a22fbdf680293fd31a1392768568bf4c724a38e1\0a22fbdf\0Ann\x001797560722\0First\x1e'
            : '+line\n';
      return { code: argv.includes('--no-index') ? 1 : 0, stdout: full, stderr: '', truncated: true };
    };
    return new GitReader({ exec }, '/r');
  }

  it('refuses a cut status, history, branch list or diff instead of showing part of it as all of it', async () => {
    const git = cutExec();
    await expect(git.status()).rejects.toThrow(CUT);
    await expect(git.log()).rejects.toThrow(CUT);
    await expect(git.branches()).rejects.toThrow(CUT);
    for (const group of ['staged', 'unstaged', 'untracked'] as const) await expect(git.diff(group, { path: 'a.ts', code: 'M' })).rejects.toThrow(CUT);
  });

  it('refuses a cut top level', async () => {
    const exec = async (): Promise<ExecResult> => ({ code: 0, stdout: '/r', stderr: '', truncated: true });
    await expect(new GitReader({ exec }, '/r/sub').status()).rejects.toThrow(CUT);
  });
});
