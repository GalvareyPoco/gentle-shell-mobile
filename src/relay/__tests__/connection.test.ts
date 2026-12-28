import { ConversationSession } from '../../conversation/session';
import { RelayClient } from '../client';
import { FakeTransport } from '../fakeTransport';
import type { RelayMessage } from '../protocol';
import { FakeClock } from '../../testing/fakeClock';
import { connectedRelay, fakeRelay, flush } from '../../testing/relayHarness';

describe('the connection', () => {
  it('tries again for as long as it runs, waiting longer each time it fails: 5 s, 10, 20, then 30; and after 5 s again once it connected', async () => {
    const clock = new FakeClock();
    const relay = fakeRelay({}, { clock });
    relay.host.reachable = false;
    const dials = () => relay.transport.connections.length;
    await flush();
    expect(relay.states).toEqual(['connecting', 'unreachable']);

    for (const seconds of [5, 10, 20, 30, 30, 30]) {
      const before = dials();
      clock.advance(seconds * 1000 - 1);
      await flush();
      expect(dials()).toBe(before);
      clock.advance(1);
      await flush();
      expect(dials()).toBe(before + 1);
      expect(relay.client.state).toBe('unreachable');
    }
    expect(relay.states).toEqual(['connecting', 'unreachable']);

    relay.host.reachable = true;
    clock.advance(60_000);
    await flush();
    expect(relay.client.state).toBe('connected');

    relay.host.reachable = false;
    relay.host.dropAll('host went away');
    expect(relay.client.state).toBe('connecting');
    const before = dials();
    clock.advance(4999);
    await flush();
    expect(dials()).toBe(before);
    clock.advance(1);
    await flush();
    expect(dials()).toBe(before + 1);
    expect(relay.client.state).toBe('unreachable');
    clock.advance(4999);
    await flush();
    expect(dials()).toBe(before + 1);
    clock.advance(1);
    await flush();
    expect(dials()).toBe(before + 2);
  });

  it('dials at once when asked, however long it was going to wait, and then waits from 5 s again', async () => {
    const clock = new FakeClock();
    const relay = fakeRelay({}, { clock });
    relay.host.reachable = false;
    const dials = () => relay.transport.connections.length;
    await flush();
    for (const seconds of [5, 10, 20]) {
      clock.advance(seconds * 1000);
      await flush();
    }
    clock.advance(4000);
    const before = dials();
    relay.client.reconnectNow();
    await flush();
    expect(dials()).toBe(before + 1);
    clock.advance(4999);
    await flush();
    expect(dials()).toBe(before + 1);
    clock.advance(1);
    await flush();
    expect(dials()).toBe(before + 2);
  });

  it('reports refused with the host’s reason when it refuses the connection, and dials no more once closed', async () => {
    const clock = new FakeClock();
    const relay = fakeRelay({}, { clock });
    relay.host.refuseWith = 'device list unreadable';
    await flush();
    expect(relay.client.state).toBe('refused');
    expect(relay.client.closeReason).toBe('device list unreadable');

    relay.client.close();
    expect(relay.client.state).toBe('closed');
    clock.advance(60000);
    await flush();
    expect(relay.transport.connections).toHaveLength(1);
  });

  it('coming back gives up a dial that hangs for a new one, and leaves alone one that just began or a connection', async () => {
    const clock = new FakeClock();
    const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn), unknownHosts: 'pending' });
    const client = new RelayClient({ transport, host: 'box', port: 47471, clock });
    client.start();
    await flush();
    client.reconnectNow();
    expect(transport.connections).toHaveLength(1);

    clock.advance(60000);
    client.reconnectNow();
    await flush();
    expect(transport.connections).toHaveLength(2);
    expect(transport.connections[0].isClosed).toBe(true);
    expect(client.state).toBe('connecting');

    transport.connections[1].accept();
    expect(client.state).toBe('connected');
    clock.advance(60000);
    client.reconnectNow();
    expect(transport.connections).toHaveLength(2);
    expect(client.state).toBe('connected');
    client.close();
  });

  it('rejects a request at once while not connected, sending nothing', async () => {
    const relay = fakeRelay();
    await expect(relay.client.list()).rejects.toMatchObject({ kind: 'not-connected' });
    expect(relay.wire()).toEqual([]);
  });
});

describe('what the host sends', () => {
  it('reaches the subscribers: the sessions answer, later lists, events and detaches, until they stop listening', async () => {
    const relay = await connectedRelay();
    const seen: Record<string, unknown>[] = [];
    const stop = relay.client.subscribe((message) => seen.push(message));
    const sessions = [{ id: 's-1', title: 'Fix login', state: 'waiting', since: 5 }];
    relay.host.sessions = sessions;
    const listed = relay.client.list();
    expect(relay.last()).toEqual({ type: 'list' });
    await expect(listed).resolves.toEqual(sessions);

    relay.conn().deliver({ type: 'event', session: 's-1', record: { type: 'agent_start' } });
    relay.conn().deliver({ type: 'detached', session: 's-1', reason: 'closed' });
    stop();
    relay.host.setSessions([]);

    expect(seen).toEqual([
      { type: 'sessions', sessions },
      { type: 'event', session: 's-1', record: { type: 'agent_start' } },
      { type: 'detached', session: 's-1', reason: 'closed' },
    ]);
    expect(relay.client.sessions).toEqual([]);
  });

  it('of a type or with fields this app doesn’t know changes nothing: the connection, its lists and what waits go on', async () => {
    const relay = await connectedRelay({ sessions: [{ id: 's-1', title: 'Fix login', state: 'idle' }] });
    const conversation = new ConversationSession({ relay: relay.client, session: 's-1' });
    conversation.start();
    await relay.client.list();
    const { view } = conversation;
    expect(view.status).toBe('live');
    const browsing = relay.client.browse('~');
    for (const message of [{ type: 'agent_replaced', session: 's-1' }, { type: 'letters', from: { machine: 'x' } }, { type: 7 }, {}, { type: 'event', session: 's-1', record: { type: 'from_the_future', deep: [1] } }]) relay.conn().deliver(message as RelayMessage);
    relay.conn().deliver({ type: 'sessions', revision: 9, sessions: [{ id: 's-1', title: 'Fix login', state: 'idle', letters: [{}], held: true }] });
    await expect(browsing).resolves.toMatchObject({ path: '/home/me' });
    expect(relay.client.sessions).toEqual([{ id: 's-1', title: 'Fix login', state: 'idle' }]);
    expect(conversation.view.transcript.items).toEqual(view.transcript.items);
    expect(conversation.view.status).toBe('live');
    expect(relay.states).toEqual(['connecting', 'connected']);
    expect(relay.transport.connections).toHaveLength(1);
    conversation.stop();
  });

  it('keeps a session’s hibernated flag, and leaves it out when the host does', async () => {
    const relay = await connectedRelay();
    relay.conn().deliver({
      type: 'sessions',
      sessions: [
        { id: 'asleep', title: 'Asleep', state: 'idle', hibernated: true },
        { id: 'awake', title: 'Awake', state: 'idle' },
        { id: 'odd', title: 'Odd', hibernated: 'yes' },
      ],
    });
    expect(relay.client.sessions).toEqual([
      { id: 'asleep', title: 'Asleep', state: 'idle', hibernated: true },
      { id: 'awake', title: 'Awake', state: 'idle' },
      { id: 'odd', title: 'Odd' },
    ]);
  });
});
