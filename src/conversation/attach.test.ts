import { StatsReader } from '../controls/statsReader';
import { ALREADY_ATTACHED, RelayClient } from '../relay/client';
import { FakeHost, FakeTransport } from '../relay/fakeTransport';
import type { RelayMessage } from '../relay/protocol';
import { FakeClock } from '../testing/fakeClock';
import { fakeRelay, flush } from '../testing/relayHarness';
import { followConversation } from './follow';
import { LinkDownError } from './liveWait';
import { ConversationSession, SHELL_ATTACHMENTS } from './session';
import { event, PNG, SESSION, snapshot } from '../testing/conversation/testFixtures';

const SESSIONS = [{ id: 's-1', title: 'Tidy', cwd: '/home/me/shop', state: 'working', since: 1 }];

async function host() {
  const env = fakeRelay({ sessions: SESSIONS, desktop: {} });
  await flush();
  return env;
}

describe('one attachment per session per connection (pi-rpc remote/session.rs: one follower per tab)', () => {
  it('Usage & stats reads through the session the open tab follows: one attach, nothing refused, the tab stays usable', async () => {
    const env = await host();
    const tab = followConversation(env.client, 's-1');
    await flush();
    expect(tab.session.view.status).toBe('live');

    const stats = new StatsReader(env.client, 's-1');
    await stats.load();
    await flush();
    expect(stats.entry.error).toBe('');
    expect(stats.entry.usage).not.toBeNull();
    expect(env.sent('attach')).toHaveLength(1);
    expect(tab.session.view.status).toBe('live');

    stats.stop();
    await flush();
    expect(env.sent('detach')).toEqual([]);
    expect(env.host.isAttached('s-1', env.conn())).toBe(true);
    await tab.session.send('still here');
    expect(env.actions()).toContainEqual({ type: 'prompt', message: 'still here' });

    tab.release();
    await flush();
    expect(env.sent('detach')).toEqual([{ type: 'detach', session: 's-1' }]);
    expect(env.host.isAttached('s-1', env.conn())).toBe(false);
  });

  it('a tab opened while Usage & stats follows the session is live, not ended', async () => {
    const env = await host();
    const stats = new StatsReader(env.client, 's-1');
    await stats.load();
    const tab = followConversation(env.client, 's-1');
    await flush();
    expect(tab.session.view.status).toBe('live');
    expect(tab.session.view.endedReason).toBeNull();
    expect(env.sent('attach')).toHaveLength(1);
    stats.stop();
    tab.release();
    await flush();
    expect(env.sent('detach')).toHaveLength(1);
  });

  it('two tabs of one session share it; the last one to leave detaches', async () => {
    const env = await host();
    const a = followConversation(env.client, 's-1');
    const b = followConversation(env.client, 's-1');
    expect(b.session).toBe(a.session);
    await flush();
    a.release();
    await flush();
    expect(env.sent('detach')).toEqual([]);
    expect(b.session.view.status).toBe('live');
    b.release();
    await flush();
    expect(env.sent('detach')).toHaveLength(1);
    const c = followConversation(env.client, 's-1');
    await flush();
    expect(c.session.view.status).toBe('live');
    expect(env.sent('attach')).toHaveLength(2);
    c.release();
  });

  it('an attach the host refuses as already attached (an attachment left on this connection) detaches and attaches again instead of ending', async () => {
    const env = await host();
    await env.client.attach('s-1', { historyPaging: true });
    const conv = new ConversationSession({ relay: env.client, session: 's-1' });
    conv.start();
    await flush();
    expect(conv.view.status).toBe('live');
    expect(conv.view.endedReason).toBeNull();
    expect(env.sent('attach').length).toBe(3);
    expect(env.sent('detach')).toEqual([{ type: 'detach', session: 's-1' }]);
    await conv.send('hello');
    expect(env.actions()).toContainEqual({ type: 'prompt', message: 'hello' });
    conv.stop();
  });

  it('the app going to the background detaches; coming back attaches again with a fresh snapshot', async () => {
    const env = await host();
    const tab = followConversation(env.client, 's-1');
    await flush();
    tab.session.suspend();
    await flush();
    expect(env.sent('detach')).toHaveLength(1);
    expect(env.host.isAttached('s-1', env.conn())).toBe(false);
    tab.session.resume();
    await flush();
    expect(env.sent('attach')).toHaveLength(2);
    expect(tab.session.view.status).toBe('live');
    await tab.session.send('back');
    expect(env.actions()).toContainEqual({ type: 'prompt', message: 'back' });
    tab.release();
  });
});

describe('! commands', () => {
  it('a ! line with images runs nothing: the desktop refuses it with its warning (submit.rs 136-141, en.json `session.submit.shell_attachments`)', async () => {
    const env = await host();
    const tab = followConversation(env.client, 's-1');
    await flush();
    await expect(tab.session.send('!ls', [{ ...PNG, uri: 'file:///a.png' } as never])).rejects.toThrow(SHELL_ATTACHMENTS);
    expect(SHELL_ATTACHMENTS).toBe('Shell commands cannot carry attachments. Remove them or drop the leading !.');
    expect(env.actions()).toEqual([]);
    expect(tab.session.view.transcript.items.filter((i) => i.kind === 'shell')).toEqual([]);
    tab.release();
  });

  it('a ! command has no request timer: past 15 s its output still streams in and its exit code ends it (remote/session.rs 341-358)', async () => {
    const clock = new FakeClock();
    const transport = new FakeTransport({ unknownHosts: 'pending' });
    const client = new RelayClient({ transport, host: 'box', port: 47471, clock });
    client.start();
    const conn = transport.connections[0];
    conn.accept({ type: 'hello', version: 1 });
    const conv = new ConversationSession({ relay: client, session: SESSION, clock });
    conv.start();
    conn.deliver(snapshot({ messages: [] }) as RelayMessage);
    await flush();
    const sent = conv.send('!sleep 30; echo done');
    const request = conn.sent.find((m) => m.type === 'request')!;
    clock.advance(20_000);
    await flush();
    conn.deliver(event({ type: 'bash_execution_update', delta: 'done\n' }) as RelayMessage);
    const shell = () => conv.view.transcript.items.find((i) => i.kind === 'shell');
    expect(shell()).toMatchObject({ status: 'running', output: 'done\n' });
    conn.deliver({ type: 'response', session: SESSION, id: request.id, record: { type: 'response', command: 'bash', success: true, data: { output: 'done\n', exitCode: 0 } } });
    await sent;
    expect(shell()).toMatchObject({ status: 'done', exitCode: 0 });
    conv.stop();
  });

  describe('whether the machine has it, before it ends', () => {
    async function ready(live = true) {
      const clock = new FakeClock();
      const transport = new FakeTransport({ unknownHosts: 'pending' });
      const client = new RelayClient({ transport, host: 'box', port: 47471, clock });
      client.start();
      const conn = transport.connections[0]!;
      conn.accept({ type: 'hello', version: 1 });
      const conv = new ConversationSession({ relay: client, session: SESSION, clock });
      conv.start();
      if (live) conn.deliver(snapshot({ messages: [] }) as RelayMessage);
      await flush();
      const { taken, ended } = conv.shell('!sleep 9000');
      const said: string[] = [];
      taken.then(() => said.push('taken'), (error: Error) => said.push(error.message));
      void ended.then(() => said.push('ended'));
      await flush();
      const requests = () => conn.sent.filter((m) => m.type === 'request');
      const pass = async (ms: number) => {
        clock.advance(ms);
        await flush();
      };
      const respond = async (at: number, record: Record<string, unknown>) => {
        conn.deliver({ type: 'response', session: SESSION, id: requests()[at]!.id, record: { type: 'response', success: true, ...record } });
        await flush();
        await pass(0);
      };
      return { client, conn, conv, said, requests, respond, pass };
    }

    it('has it once it answers what was asked right behind it', async () => {
      const { conv, said, requests, respond } = await ready();
      expect(requests().map((m) => (m.command as RelayMessage).type)).toEqual(['bash', 'get_state']);
      expect(said).toEqual([]);
      await respond(1, { command: 'get_state', data: {} });
      expect(said).toEqual(['taken']);
      await respond(0, { command: 'bash', data: { output: '', exitCode: 0 } });
      expect(said).toEqual(['taken', 'ended']);
      conv.stop();
    });

    it('a refusal says it did not run', async () => {
      const { conv, said, respond } = await ready();
      await respond(0, { command: 'bash', success: false, error: 'Bash is disabled' });
      await respond(1, { command: 'get_state', data: {} });
      expect(said).toEqual(['Bash is disabled', 'ended']);
      conv.stop();
    });

    it('a refusal that comes in one go with the answer behind it is still a refusal', async () => {
      const { conn, conv, said, requests, pass } = await ready();
      const [bash, state] = requests();
      conn.deliver({ type: 'response', session: SESSION, id: bash!.id, record: { type: 'response', command: 'bash', success: false, error: 'Bash is disabled' } });
      conn.deliver({ type: 'response', session: SESSION, id: state!.id, record: { type: 'response', command: 'get_state', success: true, data: {} } });
      await flush();
      await pass(0);
      expect(said).toEqual(['Bash is disabled', 'ended']);
      conv.stop();
    });

    it('a command that fails as it goes out, with what goes behind it, was not taken', async () => {
      const { client, conv, pass } = await ready();
      jest.spyOn(client, 'request').mockImplementation(() => Promise.reject(new LinkDownError('the link is down')));
      const { taken } = conv.shell('!ls');
      const said = taken.then(() => 'taken', (error: Error) => error.message);
      await flush();
      await pass(0);
      await expect(said).resolves.toBe('the link is down');
      conv.stop();
    });

    it('a session that is not live in time says nothing was sent', async () => {
      const { conv, said, requests, pass } = await ready(false);
      await pass(5000);
      expect(requests()).toEqual([]);
      expect(said).toEqual([expect.stringContaining('5'), 'ended']);
      conv.stop();
    });

    it.each([
      ['a machine that answers nothing', async ({ pass }: Awaited<ReturnType<typeof ready>>) => (await pass(15_000), pass(0)), ['taken']],
      ['a connection lost after it went out', async ({ conn }: Awaited<ReturnType<typeof ready>>) => (conn.drop('lost'), flush()), ['taken', 'ended']],
    ])('%s: it went out, so it counts as taken', async (_what, happens, expected) => {
      const env = await ready();
      await happens(env);
      expect(env.said).toEqual(expected);
      env.conv.stop();
    });
  });

  it('compact waits past 15 s too (rpc.rs `compact`: no timer on the desktop)', async () => {
    const clock = new FakeClock();
    const transport = new FakeTransport({ unknownHosts: 'pending' });
    const client = new RelayClient({ transport, host: 'box', port: 47471, clock });
    client.start();
    const conn = transport.connections[0];
    conn.accept({ type: 'hello', version: 1 });
    const conv = new ConversationSession({ relay: client, session: SESSION, clock });
    conv.start();
    conn.deliver(snapshot({ messages: [] }) as RelayMessage);
    const done = conv.command({ type: 'compact' }, { timeout: false });
    const request = conn.sent.filter((m) => m.type === 'request').at(-1)!;
    clock.advance(60_000);
    conn.deliver({ type: 'response', session: SESSION, id: request.id, record: { type: 'response', command: 'compact', success: true, data: { tokensBefore: 9 } } });
    await expect(done).resolves.toMatchObject({ command: 'compact' });
    conv.stop();
  });
});

it('the fake host refuses a second attach of one session on one connection, as the server does', async () => {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  transport.addHost('box', 47471, new FakeHost({ sessions: SESSIONS }));
  const client = new RelayClient({ transport, host: 'box', port: 47471 });
  client.start();
  await flush();
  await client.attach('s-1');
  await expect(client.attach('s-1')).rejects.toThrow(ALREADY_ATTACHED);
  client.close();
});
