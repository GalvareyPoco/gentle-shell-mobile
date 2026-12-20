import type { ExecResult } from '../../../relay/tools';
import { GitReader } from '../../repo';
import { refsArgv } from '../../commands';
import { parseRefs, parseTrack, readRefs } from '../refs';

describe('parseTrack (%(upstream:track))', () => {
  it('reads ahead, behind and gone', () => {
    expect(parseTrack('[ahead 2, behind 1]')).toEqual({ ahead: 2, behind: 1, gone: false });
    expect(parseTrack('[behind 3]')).toEqual({ ahead: 0, behind: 3, gone: false });
    expect(parseTrack('[gone]')).toEqual({ ahead: 0, behind: 0, gone: true });
    expect(parseTrack('')).toEqual({ ahead: 0, behind: 0, gone: false });
  });
});

describe('parseRefs', () => {
  const raw = [
    '*\x00refs/heads/main\x00origin/main\x00[ahead 2, behind 1]\x00a22fbdf\x00Validate the card number',
    ' \x00refs/heads/feature/checkout\x00origin/feature/checkout\x00[gone]\x00c0ffee1\x00Add the checkout form',
    ' \x00refs/remotes/origin/HEAD\x00\x00\x00a22fbdf\x00Validate the card number',
    ' \x00refs/remotes/origin/main\x00\x00\x009c1e0b2\x00Retry payments with backoff',
    ' \x00refs/tags/v1.0\x00\x00\x007b3e2d1\x00Add the checkout form',
    '',
  ].join('\n');

  it('splits branches, remotes (no symbolic HEAD) and tags, with upstreams and tracking', () => {
    const refs = parseRefs(raw);
    expect(refs.branches).toEqual([
      { name: 'main', current: true, upstream: 'origin/main', ahead: 2, behind: 1, gone: false, sha: 'a22fbdf', subject: 'Validate the card number' },
      { name: 'feature/checkout', current: false, upstream: 'origin/feature/checkout', ahead: 0, behind: 0, gone: true, sha: 'c0ffee1', subject: 'Add the checkout form' },
    ]);
    expect(refs.remotes.map((r) => r.name)).toEqual(['origin/main']);
    expect(refs.tags.map((r) => r.name)).toEqual(['v1.0']);
  });
});

describe('readRefs', () => {
  it('runs one read-only for-each-ref at the top level, as the other reads (no daemon, no locks)', async () => {
    const runs: { cwd: string; argv: string[] }[] = [];
    const relay = {
      exec: async ({ cwd, argv }: { cwd: string; argv: string[] }): Promise<ExecResult> => {
        runs.push({ cwd, argv });
        if (argv.includes('rev-parse')) return { code: 0, stdout: '/repo\n', stderr: '', truncated: false } as ExecResult;
        return { code: 0, stdout: '*\x00refs/heads/main\x00\x00\x00a1\x00First\n', stderr: '', truncated: false } as ExecResult;
      },
    };
    const refs = await readRefs(relay, new GitReader(relay, '/repo/sub'));
    expect(refs.branches.map((b) => b.name)).toEqual(['main']);
    expect(runs[1]).toEqual({ cwd: '/repo', argv: refsArgv() });
    expect(refsArgv().slice(0, 6)).toEqual(['git', '-c', 'core.fsmonitor=false', '--no-optional-locks', 'for-each-ref', '--sort=-committerdate']);
  });

  it('refuses output the machine cut, and says git’s failure', async () => {
    const cut = { exec: async ({ argv }: { argv: string[] }) => ({ code: 0, stdout: argv.includes('rev-parse') ? '/r\n' : 'x', stderr: '', truncated: !argv.includes('rev-parse') }) as ExecResult };
    await expect(readRefs(cut, new GitReader(cut, '/r'))).rejects.toThrow(/cut short/);
    const bad = { exec: async ({ argv }: { argv: string[] }) => ({ code: argv.includes('rev-parse') ? 0 : 129, stdout: argv.includes('rev-parse') ? '/r\n' : '', stderr: "git: 'for-each-ref' is not scripted", truncated: false }) as ExecResult };
    await expect(readRefs(bad, new GitReader(bad, '/r'))).rejects.toThrow(/not scripted/);
  });
});
