import { refsArgv } from '../../git/commands';
import { parseRefs } from '../../git/ui/refs';
import { connectedRelay } from '../../testing/relayHarness';
import { TOOLS_HELLO } from '../fakeToolsSample';
import type { FakeRepo } from '../fakeGit';

function repo(script: FakeRepo) {
  return connectedRelay({ hello: TOOLS_HELLO, tools: { repos: { '/repo': script } } });
}

describe('the branches read (for-each-ref)', () => {
  it('lists the branches with their upstream, current first by HEAD mark', async () => {
    const relay = await repo({ status: '', branches: ' \0feature\0c0ffee1\0\n*\0main\0a22fbdf\0origin/main\n', log: '' });
    const result = await relay.client.exec({ cwd: '/repo', argv: refsArgv() });
    expect(relay.sent('exec')).toEqual([{ type: 'exec', id: expect.any(String), cwd: '/repo', argv: refsArgv() }]);
    expect(result.code).toBe(0);
    expect(parseRefs(result.stdout).branches).toEqual([
      { name: 'feature', current: false, upstream: null, ahead: 0, behind: 0, gone: false, sha: 'c0ffee1', subject: '' },
      { name: 'main', current: true, upstream: 'origin/main', ahead: 0, behind: 0, gone: false, sha: 'a22fbdf', subject: '' },
    ]);
  });

  it('answers a scripted refs listing as is', async () => {
    const refs = '*\0refs/heads/main\0\0\0a1\0First\n \0refs/tags/v1\0\0\0a1\0First\n';
    const relay = await repo({ status: '', branches: '', log: '', refs });
    await expect(relay.client.exec({ cwd: '/repo', argv: refsArgv() })).resolves.toMatchObject({ code: 0, stdout: refs });
  });
});
