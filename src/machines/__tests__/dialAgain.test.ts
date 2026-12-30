import { FakeClock } from '../../testing/fakeClock';
import { flush } from '../../testing/relayHarness';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { Fleet } from '../fleet';
import { MachineStore, MemoryStorage } from '../store';

async function away() {
  const clock = new FakeClock();
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const hosts = ['box', 'lap'].map((name) => transport.addHost(name, 47471, new FakeHost({ sessions: [] })));
  const store = await MachineStore.load(new MemoryStorage());
  for (const address of ['box', 'lap']) await store.add({ name: address, address });
  for (const host of hosts) host.reachable = false;
  const fleet = new Fleet({ store, transport, clock });
  fleet.start();
  await flush();
  for (const seconds of [5, 10, 20]) {
    clock.advance(seconds * 1000);
    await flush();
  }
  const states = () => fleet.snapshot().machines.map((m) => m.state);
  expect(states()).toEqual(['unreachable', 'unreachable']);
  return { clock, hosts, fleet, states };
}

describe('machines that wait longer to be tried again', () => {
  it('coming back to the front tries them all at once', async () => {
    const { hosts, fleet, states } = await away();
    for (const host of hosts) host.reachable = true;
    void fleet.refresh();
    await flush();
    expect(states()).toEqual(['connected', 'connected']);
    fleet.stop();
  });

  it('one that connects, as when the network is back, has the others tried at once', async () => {
    const { hosts, fleet, states } = await away();
    for (const host of hosts) host.reachable = true;
    fleet.client(fleet.snapshot().machines[0]!.machine.id)!.reconnectNow();
    await flush();
    expect(states()).toEqual(['connected', 'connected']);
    fleet.stop();
  });

  it('one that connects leaves alone another whose slow dial is still under way', async () => {
    const clock = new FakeClock();
    const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn), unknownHosts: 'pending' });
    transport.addHost('box', 47471, new FakeHost({ sessions: [] })).reachable = false;
    const store = await MachineStore.load(new MemoryStorage());
    for (const address of ['box', 'lap']) await store.add({ name: address, address });
    const fleet = new Fleet({ store, transport, clock });
    fleet.start();
    await flush();
    const slow = () => transport.connections.filter((c) => c.host === 'lap');
    transport.host('box', 47471)!.reachable = true;
    clock.advance(5000);
    await flush();
    expect(fleet.snapshot().machines.map((m) => m.state)).toEqual(['connected', 'connecting']);
    expect(slow()).toHaveLength(1);
    expect(slow()[0]!.isClosed).toBe(false);
    fleet.stop();
  });
});
