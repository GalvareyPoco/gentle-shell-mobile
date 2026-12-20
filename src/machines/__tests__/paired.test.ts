import { RETRY_MS } from '../../relay/client';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { PairingStartError } from '../../relay/transport';
import { FakeClock } from '../../testing/fakeClock';
import { Fleet, type PairingEvents } from '../fleet';
import { MachineStore, MemoryStorage, STORAGE_KEY } from '../store';
import { flush } from '../../testing/relayHarness';

const FP = `SHA256:${'A'.repeat(43)}`;
const OTHER_FP = `SHA256:${'B'.repeat(42)}A`;
const CODE = 'SeCrEtCoDe123';
const LINK = `gentle-shell://pair?v=1&host=192.168.1.9&port=47470&code=${CODE}&fp=${FP}`;

describe('a paired machine in the store', () => {
  it('is saved as kind paired with its host, port and fingerprint, and read back', async () => {
    const storage = new MemoryStorage();
    const store = await MachineStore.load(storage, () => 'p1');
    const machine = await store.addPaired({ name: '', host: '192.168.1.9', port: 47470, fingerprint: FP });
    expect(machine).toEqual({ id: 'p1', name: '192.168.1.9', host: '192.168.1.9', port: 47470, kind: 'paired', fingerprint: FP });
    const again = await MachineStore.load(storage);
    expect(again.machines).toEqual([machine]);
  });

  it('keeps a list saved before pairing existed exactly as it was', async () => {
    const storage = new MemoryStorage();
    const old = [
      { id: 'a', name: 'Workstation', host: 'box', port: 47471 },
      { id: 'b', name: 'Laptop', host: 'laptop', port: 47471, via: 'a' },
    ];
    await storage.setItem(STORAGE_KEY, JSON.stringify(old));
    const store = await MachineStore.load(storage, () => 'p1');
    expect(store.machines).toEqual(old);
    await store.addPaired({ name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: FP });
    const saved = JSON.parse((await storage.getItem(STORAGE_KEY)) ?? '[]');
    expect(saved.slice(0, 2)).toEqual(old);
  });

  it('drops a paired entry without a fingerprint, which could never be reached safely', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(STORAGE_KEY, JSON.stringify([{ id: 'x', name: 'X', host: 'h', port: 1, kind: 'paired' }]));
    expect((await MachineStore.load(storage)).machines).toEqual([]);
  });

  it('pairing the same host again updates its address and keeps its name and id', async () => {
    const store = await MachineStore.load(new MemoryStorage(), () => 'p1');
    await store.addPaired({ name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: FP });
    await store.rename('p1', 'My studio');
    const again = await store.addPaired({ name: '', host: '192.168.1.20', port: 47470, fingerprint: FP });
    expect(again).toEqual({ id: 'p1', name: 'My studio', host: '192.168.1.20', port: 47470, kind: 'paired', fingerprint: FP });
    expect(store.machines).toHaveLength(1);
  });

  it('refuses an address another machine uses and saves nothing', async () => {
    const storage = new MemoryStorage();
    const store = await MachineStore.load(storage);
    await store.add({ name: 'Workstation', address: '192.168.1.9:47470' });
    const before = await storage.getItem(STORAGE_KEY);
    await expect(store.addPaired({ name: '', host: '192.168.1.9', port: 47470, fingerprint: FP })).rejects.toThrow('Workstation already uses 192.168.1.9:47470');
    expect(await storage.getItem(STORAGE_KEY)).toBe(before);
  });
});

async function fleetWith(paired: boolean) {
  const clock = new FakeClock();
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('192.168.1.9', 47470, new FakeHost({ sessions: [] }));
  const pairing = host.enablePairing(FP, CODE);
  if (paired) pairing.devices.set(transport.deviceKey, 'Pixel');
  const store = await MachineStore.load(new MemoryStorage());
  const fleet = new Fleet({ store, transport, clock });
  fleet.start();
  return { clock, transport, host, pairing, store, fleet };
}

let running: Fleet | null = null;
afterEach(() => {
  running?.stop();
  running = null;
});

describe('a paired machine in the fleet', () => {
  it('connects with the pinned fingerprint, never over the tailnet', async () => {
    const env = await fleetWith(true);
    running = env.fleet;
    const tailnet = jest.spyOn(env.transport, 'connectTailnet');
    await env.store.addPaired({ name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: FP });
    await flush();
    expect(env.fleet.snapshot().machines.map((m) => [m.machine.name, m.state])).toEqual([['Studio', 'connected']]);
    expect(tailnet).not.toHaveBeenCalled();
  });

  it('tries again with the same backoff while the machine is away', async () => {
    const env = await fleetWith(true);
    running = env.fleet;
    env.host.reachable = false;
    await env.store.addPaired({ name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: FP });
    await flush();
    const [view] = env.fleet.snapshot().machines;
    expect(view.state).toBe('unreachable');
    expect(view.reason).toBe("Studio can't be reached from this phone. Check that both are on the same network and that Remote access is on there.");
    const dials = env.transport.connections.length;
    env.host.reachable = true;
    env.clock.advance(RETRY_MS - 1);
    await flush();
    expect(env.transport.connections.length).toBe(dials);
    env.clock.advance(1);
    await flush();
    expect(env.transport.connections.length).toBe(dials + 1);
    expect(env.fleet.snapshot().machines[0].state).toBe('connected');
  });

  it('a revoked phone is shown refused, saying the machine no longer lists it', async () => {
    const env = await fleetWith(false);
    running = env.fleet;
    await env.store.addPaired({ name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: FP });
    await flush();
    const [view] = env.fleet.snapshot().machines;
    expect(view.state).toBe('refused');
    expect(view.reason).toMatch(/no longer lists this phone/);
  });

  it('a tailnet machine still dials over the tailnet', async () => {
    const env = await fleetWith(true);
    running = env.fleet;
    env.transport.addHost('box', 47471, new FakeHost());
    const paired = jest.spyOn(env.transport, 'connectPaired');
    await env.store.add({ name: 'Box', address: 'box' });
    await flush();
    expect(env.fleet.snapshot().machines.map((m) => m.state)).toEqual(['connected']);
    expect(paired).not.toHaveBeenCalled();
  });
});

function events() {
  const heard: string[] = [];
  const handlers: PairingEvents = {
    onCode: (code) => heard.push(`code ${code}`),
    onPaired: (machine) => heard.push(`paired ${machine.name} ${machine.fingerprint}`),
    onFailed: (kind) => heard.push(`failed ${kind}`),
  };
  return { heard, handlers };
}

describe('pairing from a link', () => {
  it('shows the code, then adds the machine once the owner confirms, and connects it paired', async () => {
    const env = await fleetWith(false);
    running = env.fleet;
    const { heard, handlers } = events();
    env.fleet.pair(LINK, 'Pixel', handlers);
    await flush();
    expect(heard).toEqual(['code 123 456']);
    expect(env.store.machines).toEqual([]);

    env.pairing.confirm();
    await flush();
    expect(heard).toEqual(['code 123 456', `paired 192.168.1.9 ${FP}`]);
    expect(env.store.machines.map((m) => [m.host, m.port, m.kind, m.fingerprint])).toEqual([['192.168.1.9', 47470, 'paired', FP]]);
    // The pairing's own connection is closed; the fleet's paired one is up.
    expect(env.transport.connections[0].isClosed).toBe(true);
    expect(env.fleet.snapshot().machines[0].state).toBe('connected');
  });

  it('fails on a wrong code or another key at that address, and adds nothing', async () => {
    for (const [link, kind] of [
      [LINK.replace(CODE, 'xEcReTcOdE123'), 'code'],
      [LINK.replace(FP, OTHER_FP), 'fingerprint'],
    ] as const) {
      const env = await fleetWith(false);
      const { heard, handlers } = events();
      env.fleet.pair(link, 'Pixel', handlers);
      await flush();
      expect(heard).toEqual([`failed ${kind}`]);
      expect(env.store.machines).toEqual([]);
      env.fleet.stop();
    }
  });

  it('fails when the owner declines or never answers, or the machine is away', async () => {
    for (const [act, kind] of [
      ['decline', 'declined'],
      ['leaveUnanswered', 'unanswered'],
      ['away', 'unreachable'],
    ] as const) {
      const env = await fleetWith(false);
      if (act === 'away') env.host.reachable = false;
      const { heard, handlers } = events();
      env.fleet.pair(LINK, 'Pixel', handlers);
      await flush();
      if (act !== 'away') env.pairing[act]();
      await flush();
      expect(heard.at(-1)).toBe(`failed ${kind}`);
      expect(env.store.machines).toEqual([]);
      env.fleet.stop();
    }
  });

  it('cancelling closes the pairing and adds nothing, even if the owner confirms later', async () => {
    const env = await fleetWith(false);
    running = env.fleet;
    const { heard, handlers } = events();
    const attempt = env.fleet.pair(LINK, 'Pixel', handlers);
    await flush();
    attempt.cancel();
    await flush();
    expect(env.transport.connections[0].isClosed).toBe(true);
    env.pairing.confirm();
    await flush();
    expect(heard).toEqual(['code 123 456']);
    expect(env.store.machines).toEqual([]);
  });

  it('an unreadable link fails at once, before anything is dialed', async () => {
    const env = await fleetWith(false);
    running = env.fleet;
    const { handlers } = events();
    expect(() => env.fleet.pair('gentle-shell://pair?v=9', 'Pixel', handlers)).toThrow(PairingStartError);
    expect(env.transport.connections).toHaveLength(0);
  });
});
