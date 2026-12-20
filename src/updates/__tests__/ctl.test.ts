import { RelayRequestError } from '../../relay/client';
import { confirmUpdate, isUpdateArgv, runUpdate, UPDATE_TIMEOUT_MS, updateArgv } from '../ctl';
import { fakeUpdateHost } from '../fakeUpdateHost';

describe('the allow-list (isUpdateArgv)', () => {
  it('accepts exactly gentle-shell upgrade and gentle-shell update', () => {
    expect(isUpdateArgv(['gentle-shell', 'upgrade'])).toBe(true);
    expect(isUpdateArgv(['gentle-shell', 'update'])).toBe(true);
  });

  it.each([
    ['extra args', ['gentle-shell', 'upgrade', '--rollback']],
    ['the main channel', ['gentle-shell', 'upgrade', '--channel', 'main']],
    ['package updates', ['gentle-shell', 'update', '--extensions']],
    ['no command', ['gentle-shell']],
    ['nothing', []],
    ['another program', ['npm', 'install', '-g', 'gentle-pi']],
    ['Homebrew', ['brew', 'upgrade', 'gentleman-programming/tap/engram']],
    ['Engram', ['engram', 'update']],
    ['a shell', ['sh', '-c', 'gentle-shell upgrade']],
    ['an absolute path', ['/usr/local/bin/gentle-shell', 'upgrade']],
    ['a relative path', ['./gentle-shell', 'upgrade']],
    ['a Windows launcher', ['gentle-shell.cmd', 'upgrade']],
    ['another case', ['Gentle-Shell', 'upgrade']],
    ['a metacharacter in the program', ['gentle-shell;rm', 'upgrade']],
    ['a metacharacter in the command', ['gentle-shell', 'upgrade;rm -rf ~']],
    ['a pipe', ['gentle-shell', 'upgrade|sh']],
    ['a subshell', ['gentle-shell', '$(upgrade)']],
    ['a space', ['gentle-shell', 'upgrade ']],
    ['a newline', ['gentle-shell', 'upgrade\n']],
    ['one string', ['gentle-shell upgrade']],
    ['swapped', ['upgrade', 'gentle-shell']],
  ])('rejects %s', (_why, argv) => {
    expect(isUpdateArgv(argv)).toBe(false);
  });

  it('rejects what is not an array of text', () => {
    expect(isUpdateArgv('gentle-shell upgrade')).toBe(false);
    expect(isUpdateArgv(null)).toBe(false);
    expect(isUpdateArgv({ 0: 'gentle-shell', 1: 'upgrade', length: 2 })).toBe(false);
    expect(isUpdateArgv(['gentle-shell', 1])).toBe(false);
  });

  it('builds an argv only from the two names, never from other text', () => {
    expect(updateArgv('upgrade')).toEqual(['gentle-shell', 'upgrade']);
    expect(updateArgv('update')).toEqual(['gentle-shell', 'update']);
    for (const other of ['upgrade --rollback', 'update --extensions', 'rollback', 'install', '', ' upgrade', 'UPGRADE', null, { command: 'upgrade' }, ['upgrade']]) {
      expect(updateArgv(other)).toBeNull();
    }
    // A fresh copy each time: a caller can't change the list.
    const argv = updateArgv('upgrade')!;
    argv.push('--rollback');
    expect(updateArgv('upgrade')).toEqual(['gentle-shell', 'upgrade']);
  });
});

describe('runUpdate', () => {
  it('runs nothing without a confirmation', async () => {
    const host = fakeUpdateHost();
    const outcome = await runUpdate(host, undefined as never);
    expect(outcome).toEqual({ ok: false, refused: true, text: 'Not run: only gentle-shell upgrade and gentle-shell update, after you confirm.' });
    await expect(runUpdate(host, { command: 'upgrade' } as never)).resolves.toMatchObject({ ok: false, refused: true });
    expect(host.calls).toEqual([]);
    expect(host.browsed).toEqual([]);
  });

  it('runs the confirmed command once, in the machine’s home, with the long timeout', async () => {
    const host = fakeUpdateHost();
    host.answer = () => 'Upgraded to Gentle Shell 5.4.0 with Pi 1.6.0 (from 5.3.0-1.6.0).\n';
    const confirmation = confirmUpdate('upgrade');
    const outcome = await runUpdate(host, confirmation);
    expect(outcome).toEqual({ ok: true, text: 'Upgraded to Gentle Shell 5.4.0 with Pi 1.6.0 (from 5.3.0-1.6.0).\n' });
    expect(host.calls).toEqual([{ cwd: '/home/me', argv: ['gentle-shell', 'upgrade'], timeoutMs: UPDATE_TIMEOUT_MS }]);
    expect(UPDATE_TIMEOUT_MS).toBe(600000);
    // A confirmation is good for one run.
    await expect(runUpdate(host, confirmation)).resolves.toMatchObject({ ok: false, refused: true });
    expect(host.calls).toHaveLength(1);
  });

  it('runs gentle-shell update for Pi', async () => {
    const host = fakeUpdateHost();
    await runUpdate(host, confirmUpdate('update'));
    expect(host.calls.map((c) => c.argv)).toEqual([['gentle-shell', 'update']]);
  });

  it('refuses to confirm anything but the two names', () => {
    expect(() => confirmUpdate('upgrade --rollback' as never)).toThrow();
    expect(() => confirmUpdate('install' as never)).toThrow();
  });

  it('refuses on a machine that doesn’t offer exec, sending nothing', async () => {
    const host = fakeUpdateHost({ exec: false });
    await expect(runUpdate(host, confirmUpdate('upgrade'))).resolves.toMatchObject({ ok: false, refused: true });
    expect(host.calls).toEqual([]);
  });

  it('reports a failure with the command’s output (stdout then stderr)', async () => {
    const host = fakeUpdateHost();
    host.answer = () => ({ code: 1, stdout: 'Checking…\n', stderr: 'npm ERR! network\n', truncated: false });
    await expect(runUpdate(host, confirmUpdate('upgrade'))).resolves.toEqual({ ok: false, text: 'Checking…\nnpm ERR! network\n' });
  });

  it('reports a program that isn’t there, or a relay that stopped waiting', async () => {
    const host = fakeUpdateHost();
    host.answer = () => new RelayRequestError('program not found: gentle-shell', 'host');
    await expect(runUpdate(host, confirmUpdate('upgrade'))).resolves.toEqual({ ok: false, text: 'program not found: gentle-shell' });
    host.answer = () => new RelayRequestError('exec timed out', 'timeout');
    await expect(runUpdate(host, confirmUpdate('update'))).resolves.toEqual({ ok: false, text: 'exec timed out', timeout: true });
  });
});
