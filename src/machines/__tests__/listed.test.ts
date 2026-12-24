import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { RETRY_MS } from '../../relay/client';
import { FakeClock } from '../../testing/fakeClock';
import { flush } from '../../testing/relayHarness';
import { Fleet } from '../fleet';
import { MachineStore, MemoryStorage } from '../store';

let running: Fleet | null = null;
afterEach(() => {
  running?.stop();
  running = null;
});

async function setup() {
  const clock = new FakeClock();
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('box', 47471, new FakeHost({ sessions: [{ id: 's1', title: 'One', cwd: '/home/me/shop' }] }));
  const store = await MachineStore.load(new MemoryStorage());
  await store.add({ name: 'Workstation', address: 'box' });
  const fleet = new Fleet({ store, transport, clock });
  running = fleet;
  const seen: string[] = [];
  fleet.subscribe(() => {
    const { state, listed, sessions } = fleet.snapshot().machines[0];
    const now = `${state} ${listed ? 'listed' : 'unlisted'} ${sessions.length}`;
    if (seen[seen.length - 1] !== now) seen.push(now);
  });
  return { clock, host, fleet, seen, view: () => fleet.snapshot().machines[0] };
}

describe('MachineView.listed', () => {
  it('is true only once the current connection brought a session list, an empty one too', async () => {
    const { host, fleet, seen, view } = await setup();
    host.sessions = [];
    expect(view().listed).toBe(false);
    fleet.start();
    await flush();
    expect(seen).toEqual(['connecting unlisted 0', 'connected unlisted 0', 'connected listed 0']);
  });

  it('is false from a drop until the next connection’s own list, though the old sessions are still held', async () => {
    const { clock, host, fleet, seen, view } = await setup();
    fleet.start();
    await flush();
    expect(view()).toMatchObject({ state: 'connected', listed: true });
    seen.length = 0;
    host.dropAll();
    await flush();
    expect(view()).toMatchObject({ state: 'connecting', listed: false });
    expect(view().sessions).toHaveLength(1);
    host.sessions = [];
    clock.advance(RETRY_MS);
    await flush();
    expect(seen).toEqual(['connecting unlisted 1', 'connected unlisted 1', 'connected listed 0']);
  });

  it('is false once the fleet stops', async () => {
    const { fleet, view } = await setup();
    fleet.start();
    await flush();
    fleet.stop();
    expect(view().listed).toBe(false);
  });
});
