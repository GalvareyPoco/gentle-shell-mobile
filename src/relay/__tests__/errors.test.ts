import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, isSettled, silentRelay } from '../../testing/relayHarness';
import { RelayRequestError } from '../client';

// The host's words.
const NOT_ATTACHED = 'this client is not attached to that session';
const ALREADY_ATTACHED = 'this client is already attached to that session';

async function silent() {
  return silentRelay({}, { clock: new FakeClock(), requestTimeoutMs: 5000 });
}

describe('an error with an id', () => {
  it('rejects that open with the host’s words, leaving a browse waiting', async () => {
    const relay = await silent();
    const open = relay.client.open('/nope');
    const openId = relay.last()!.id;
    const browse = relay.client.browse('/srv');
    relay.conn().deliver({ type: 'error', id: openId, message: 'no such folder: /nope' });
    await expect(open).rejects.toEqual(new RelayRequestError('no such folder: /nope', 'host'));
    expect(await isSettled(browse)).toBe(false);
  });

  it('rejects that request with the host’s words, leaving the other requests waiting', async () => {
    const relay = await silent();
    const answer = relay.client.request('s-1', { type: 'prompt', message: 'hi' });
    const id = relay.last()!.id;
    const other = relay.client.request('s-1', { type: 'abort' });
    relay.conn().deliver({ type: 'error', id, message: 'not attached to s-1' });
    await expect(answer).rejects.toEqual(new RelayRequestError('not attached to s-1', 'host'));
    await expect(answer).rejects.toMatchObject({ kind: 'host' });
    expect(await isSettled(other)).toBe(false);
  });
});

describe('an error that names only a session refuses one message', () => {
  it('a host without that session refuses the attach, leaving a browse waiting', async () => {
    const relay = await connectedRelay({ sessions: [] }, { clock: new FakeClock() });
    const attach = relay.client.attach('s-4');
    await expect(attach).rejects.toMatchObject({ kind: 'host', message: 'no such session' });
    relay.silence();
    const browse = relay.client.browse('/srv');
    relay.conn().deliver({ type: 'error', session: 's-4', message: 'no such session' });
    expect(await isSettled(browse)).toBe(false);
  });

  it("keeps the host's whole refusal on the error, for a stopped agent's exitCode and stderr", async () => {
    const relay = await silent();
    const attach = relay.client.attach('s-5');
    const refusal = { type: 'error', session: 's-5', message: "the session's agent stopped", exitCode: 1, stderr: ['boom'] };
    relay.conn().deliver(refusal);
    await expect(attach).rejects.toMatchObject({ kind: 'host', message: "the session's agent stopped", reply: refusal });
  });

  it('“not attached” refuses the detach, not an attach of the same session waiting for its snapshot', async () => {
    const relay = await connectedRelay({ sessions: [{ id: 's-1', title: 'Fix' }] });
    const detach = relay.client.detach('s-1');
    const attach = relay.client.attach('s-1', { historyPaging: true });
    await expect(detach).rejects.toMatchObject({ kind: 'host', message: NOT_ATTACHED });
    await expect(attach).resolves.toMatchObject({ type: 'snapshot', session: 's-1' });
  });

  it('any other refusal goes to the oldest attach of that session, once', async () => {
    const relay = await silent();
    const first = relay.client.attach('s-1');
    const second = relay.client.attach('s-1');
    relay.conn().deliver({ type: 'error', session: 's-1', message: ALREADY_ATTACHED });
    await expect(first).rejects.toMatchObject({ kind: 'host', message: ALREADY_ATTACHED });
    expect(await isSettled(second)).toBe(false);
    relay.conn().deliver({ type: 'snapshot', session: 's-1', messages: [], state: {} });
    await expect(second).resolves.toMatchObject({ type: 'snapshot' });
  });
});
