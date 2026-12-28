import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, flush, isSettled, silentRelay } from '../../testing/relayHarness';
import { RESTART_TIMEOUT_MS } from '../client';

const hello = { type: 'hello', version: 1, restartIfIdle: true };
const asked = { type: 'restart', session: 's-1', cwd: '/repo', resume: '/s/one.jsonl', ifIdle: true };

describe('restart (hub.rs: confirmed by the answer to the browse sent next)', () => {
  it('asks only while idle, and is done once the machine answers what was sent after it', async () => {
    const relay = await silentRelay({ hello });
    const done = relay.client.restart('s-1', '/repo', '/s/one.jsonl');
    const [restart, browse] = relay.wire().slice(-2);
    expect(restart).toEqual({ ...asked, id: expect.any(String) });
    expect(browse).toEqual({ type: 'browse', id: expect.any(String), path: '' });
    relay.conn().deliver({ type: 'detached', session: 's-1', reason: 'closed' });
    expect(await isSettled(done)).toBe(false);
    relay.conn().deliver({ type: 'folder', id: browse.id, path: '/home/me', entries: [] });
    await expect(done).resolves.toBeUndefined();
  });

  it('a refusal carries its id', async () => {
    const relay = await silentRelay({ hello });
    const done = relay.client.restart('s-1', '/repo', '/s/one.jsonl');
    const [restart, browse] = relay.wire().slice(-2);
    relay.conn().deliver({ type: 'error', id: restart.id, session: 's-1', message: 'that session is running a turn' });
    relay.conn().deliver({ type: 'folder', id: browse.id, path: '/home/me', entries: [] });
    await expect(done).rejects.toMatchObject({ kind: 'host', message: 'that session is running a turn' });
  });

  it('an agent that didn’t start again is a failure, with why', async () => {
    const relay = await silentRelay({ hello });
    const done = relay.client.restart('s-1', '/repo', '/s/one.jsonl');
    const browse = relay.last()!;
    relay.conn().deliver({ type: 'detached', session: 's-1', error: 'could not start the agent again: no such file' });
    relay.conn().deliver({ type: 'folder', id: browse.id, path: '/home/me', entries: [] });
    await expect(done).rejects.toMatchObject({ kind: 'host', message: 'could not start the agent again: no such file' });
  });

  it('a refused browse is an answer too', async () => {
    const relay = await silentRelay({ hello });
    const done = relay.client.restart('s-1', '/repo', '/s/one.jsonl');
    relay.conn().deliver({ type: 'error', id: relay.last()!.id, message: 'not a folder' });
    await expect(done).resolves.toBeUndefined();
  });

  it('no answer is not a confirmation', async () => {
    const clock = new FakeClock();
    const relay = await silentRelay({ hello }, { clock });
    const late = expect(relay.client.restart('s-1', '/repo', '/s/one.jsonl')).rejects.toMatchObject({ kind: 'timeout' });
    clock.advance(RESTART_TIMEOUT_MS);
    await late;
    const cut = expect(relay.client.restart('s-1', '/repo', '/s/one.jsonl')).rejects.toMatchObject({ kind: 'closed' });
    relay.conn().drop('gone');
    await cut;
    await flush();
  });

  it('a server that doesn’t say it is never sent one', async () => {
    const relay = await connectedRelay();
    await expect(relay.client.restart('s-1', '/repo', '/s/one.jsonl')).rejects.toMatchObject({ kind: 'unsupported' });
    expect(relay.sent('restart')).toEqual([]);
  });
});
