import { branchesArgv, diffArgv, logArgv, numstatArgv, statusArgv, toplevelArgv, type ChangeGroup } from '../commands';
import { parseBranches, parseLog, parseNumstat, parseStatus, relativeTime } from '../parse';

// `added\tremoved\tpath\0`, a rename as `added\tremoved\t\0old\0new\0` (counted under its new
// path), `-` for a binary file, which has no line counts.
describe('parseNumstat (diff --numstat -z)', () => {
  it('reads each file’s added and removed lines, a rename under its new path, and no counts for a binary file', () => {
    expect(parseNumstat('3\t1\tsrc/a.rs\0-\t-\tlogo.png\0' + '2\t0\t\0old.rs\0new.rs\0' + '0\t21\tdir/with space.ts\0')).toEqual({
      'src/a.rs': { added: 3, removed: 1 },
      'new.rs': { added: 2, removed: 0 },
      'dir/with space.ts': { added: 0, removed: 21 },
    });
  });

  it('reads nothing from nothing', () => {
    expect(parseNumstat('')).toEqual({});
  });
});

describe('parseStatus (porcelain v1 -z)', () => {
  // Real `git status --porcelain=v1 -z --untracked-files=all` output.
  const raw = [
    'R  b file.txt',
    'a file.txt',
    ' M ñ.md',
    '?? new one.txt',
    'MM src/both.ts',
    'A  日本/ファイル.ts',
    ' D gone.txt',
    'D  removed.txt',
    'UU conflict.txt',
    'C  copy.txt',
    'orig.txt',
    '!! ignored.log',
    '',
  ].join('\0');

  it('splits entries into staged, unstaged and untracked, keeping a rename’s source', () => {
    const status = parseStatus(raw);
    expect(status.staged).toEqual([
      { path: 'b file.txt', from: 'a file.txt', code: 'R' },
      { path: 'src/both.ts', code: 'M' },
      { path: '日本/ファイル.ts', code: 'A' },
      { path: 'removed.txt', code: 'D' },
      { path: 'copy.txt', from: 'orig.txt', code: 'C' },
    ]);
    expect(status.unstaged).toEqual([
      { path: 'ñ.md', code: 'M' },
      { path: 'src/both.ts', code: 'M' },
      { path: 'gone.txt', code: 'D' },
      { path: 'conflict.txt', code: 'U' },
    ]);
    expect(status.untracked).toEqual([{ path: 'new one.txt', code: '?' }]);
  });

  it('a clean tree has nothing, and quotes or arrows in names stay as they are', () => {
    expect(parseStatus('')).toEqual({ staged: [], unstaged: [], untracked: [] });
    expect(parseStatus('?? "quoted" -> name.txt\0').untracked).toEqual([{ path: '"quoted" -> name.txt', code: '?' }]);
  });
});

describe('parseBranches', () => {
  it('finds the current branch and lists the rest with their upstreams', () => {
    const raw = ' \0feature/x\0a22fbdf\0\n*\0main\0a22fbdf\0origin/main\n \0fix/ñandú\x20bug\0b33c0de\0\n';
    expect(parseBranches(raw)).toEqual({
      current: 'main',
      detached: null,
      branches: [
        { name: 'feature/x', commit: 'a22fbdf', upstream: null, current: false },
        { name: 'main', commit: 'a22fbdf', upstream: 'origin/main', current: true },
        { name: 'fix/ñandú bug', commit: 'b33c0de', upstream: null, current: false },
      ],
    });
  });

  it('reports a detached HEAD instead of a branch', () => {
    const raw = '*\0(HEAD detached at a22fbdf)\0a22fbdf\0\n \0main\0a22fbdf\0\n';
    const parsed = parseBranches(raw);
    expect(parsed.current).toBeNull();
    expect(parsed.detached).toBe('a22fbdf');
    expect(parsed.branches.map((b) => b.name)).toEqual(['main']);
  });

  it('lists a real branch whose name starts with "(", current or not; only the detached pseudo entry is hidden', () => {
    const raw = ' \0(wip)\0c0ffee1\0\n \0main\0a22fbdf\0\n';
    expect(parseBranches(raw).branches.map((b) => b.name)).toEqual(['(wip)', 'main']);
    const current = parseBranches('*\0(wip)\0c0ffee1\0origin/(wip)\n');
    expect(current).toEqual({ current: '(wip)', detached: null, branches: [{ name: '(wip)', commit: 'c0ffee1', upstream: 'origin/(wip)', current: true }] });
    for (const pseudo of ['(no branch)', '(HEAD detached from a22fbdf)', '(no branch, rebasing main)']) {
      const parsed = parseBranches(`*\0${pseudo}\0a22fbdf\0\n \0main\0a22fbdf\0\n`);
      expect(parsed).toEqual({ current: null, detached: 'a22fbdf', branches: [{ name: 'main', commit: 'a22fbdf', upstream: null, current: false }] });
    }
  });
});

describe('parseLog', () => {
  it('reads hash, short hash, author, time and subject per record', () => {
    const raw =
      'a22fbdf680293fd31a1392768568bf4c724a38e1\0a22fbdf\0Zoë Q\x001797560722\0first: añadir 100% ✓\x1e\n' +
      'b33c0de680293fd31a1392768568bf4c724a38e2\0b33c0de\0Ann\x001797460722\0Fix: handle a\0b in names\x1e\n';
    expect(parseLog(raw)).toEqual([
      { hash: 'a22fbdf680293fd31a1392768568bf4c724a38e1', short: 'a22fbdf', author: 'Zoë Q', time: 1797560722000, subject: 'first: añadir 100% ✓' },
      { hash: 'b33c0de680293fd31a1392768568bf4c724a38e2', short: 'b33c0de', author: 'Ann', time: 1797460722000, subject: 'Fix: handle a\0b in names' },
    ]);
    expect(parseLog('')).toEqual([]);
  });

  it('a timestamp that is not a number of seconds gives no time, and the list says the date is unknown', () => {
    for (const seconds of ['soon', '', '12abc', '-']) {
      const [commit] = parseLog(`a22fbdf680293fd31a1392768568bf4c724a38e1\0a22fbdf\0Ann\0${seconds}\0Subject\x1e`);
      expect(commit.time).toBeNull();
      expect(relativeTime(commit.time)).toBe('date unknown');
    }
    expect(relativeTime(Number.NaN)).toBe('date unknown');
  });
});

describe('relativeTime', () => {
  const now = Date.UTC(2026, 11, 17, 12, 0, 0);
  it.each([
    [now - 20_000, 'just now'],
    [now - 60_000, '1 minute ago'],
    [now - 5 * 60_000, '5 minutes ago'],
    [now - 3600_000, '1 hour ago'],
    [now - 5 * 3600_000, '5 hours ago'],
    [now - 30 * 3600_000, 'yesterday'],
    [now - 3 * 86400_000, '3 days ago'],
    [now - 15 * 86400_000, '2 weeks ago'],
    [now - 70 * 86400_000, '2 months ago'],
    [now - 800 * 86400_000, '2 years ago'],
    [now + 60_000, 'just now'],
  ])('%p reads %p', (time, text) => expect(relativeTime(time, now)).toBe(text));
});

describe('git argv', () => {
  const read = ['git', '-c', 'core.fsmonitor=false', '--no-optional-locks'];
  const diff = ['git', '-c', 'core.fsmonitor=false', '-c', 'diff.autoRefreshIndex=false', '--no-optional-locks', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short'];
  const groups: ChangeGroup[] = ['staged', 'unstaged', 'untracked'];
  const files = [
    { path: 'b file.txt', from: 'a file.txt', code: 'R' as const },
    { path: 'README.md', code: 'M' as const },
    { path: '-x', code: 'M' as const },
    { path: '--output=x', from: '-rf', code: 'R' as const },
  ];
  const diffs = groups.flatMap((group) => files.map((file) => ({ group, file, argv: diffArgv(group, file) })));
  const all = [toplevelArgv(), statusArgv(), branchesArgv(), logArgv(), numstatArgv('staged'), numstatArgv('unstaged'), ...diffs.map((d) => d.argv)];

  it('every command is git with arguments, never a shell, without the fsmonitor daemon or optional locks', () => {
    for (const argv of all) {
      expect(argv[0]).toBe('git');
      expect(argv.slice(1, 3)).toEqual(['-c', 'core.fsmonitor=false']);
      const command = argv.findIndex((arg, i) => i > 0 && !arg.startsWith('-') && argv[i - 1] !== '-c');
      expect(argv.indexOf('--no-optional-locks')).toBeGreaterThan(0);
      expect(argv.indexOf('--no-optional-locks')).toBeLessThan(command);
      expect(argv).not.toContain('sh');
    }
  });

  it('the reads are exactly these', () => {
    expect(toplevelArgv()).toEqual([...read, 'rev-parse', '--show-toplevel']);
    expect(statusArgv()).toEqual([...read, 'status', '--porcelain=v1', '-z', '--untracked-files=all']);
    expect(branchesArgv()).toEqual([
      ...read,
      'branch',
      '--list',
      '--no-color',
      '--no-column',
      '--format=%(HEAD)%00%(refname:short)%00%(objectname:short)%00%(upstream:short)',
    ]);
    // No signature check: `log.showSignature` would run `gpg.program`.
    expect(logArgv()).toEqual([...read, 'log', '-n', '50', '--no-color', '--no-show-signature', '--format=%H%x00%h%x00%an%x00%at%x00%s%x1e']);
    expect(logArgv()).not.toContain('--show-signature');
    expect(logArgv().join(' ')).not.toContain('%G');
  });

  it('the line counts are a diff’s numstat per side, staged ones with renames as the status shows them', () => {
    expect(numstatArgv('staged')).toEqual([...diff, '--numstat', '-z', '--cached', '-M']);
    expect(numstatArgv('unstaged')).toEqual([...diff, '--numstat', '-z']);
  });

  it('every diff runs no external diff, no textconv, and never refreshes the index', () => {
    for (const argv of [...diffs.map((d) => d.argv), numstatArgv('staged'), numstatArgv('unstaged')]) {
      expect(argv.slice(0, diff.length)).toEqual(diff);
      expect(argv).toContain('--no-ext-diff');
      expect(argv).toContain('--no-textconv');
    }
  });

  it('every path comes after --, even one that looks like an option', () => {
    for (const { group, file, argv } of diffs) {
      const dash = argv.indexOf('--');
      expect(dash).toBeGreaterThan(0);
      const paths = group === 'untracked' ? ['/dev/null', file.path] : group === 'staged' && file.from !== undefined ? [file.from, file.path] : [file.path];
      expect(argv.slice(dash + 1)).toEqual(paths);
      for (const path of paths) expect(argv.slice(0, dash)).not.toContain(path);
    }
    expect(diffArgv('unstaged', { path: '-x', code: 'M' })).toEqual([...diff, '--', '-x']);
    expect(diffArgv('untracked', { path: '--output=x', code: '?' })).toEqual([...diff, '--no-index', '--', '/dev/null', '--output=x']);
    expect(diffArgv('staged', { path: 'b file.txt', from: 'a file.txt', code: 'R' })).toEqual([...diff, '--cached', '-M', '--', 'a file.txt', 'b file.txt']);
    expect(diffArgv('staged', { path: '--output=x', code: 'A' })).toEqual([...diff, '--cached', '--', '--output=x']);
  });
});
