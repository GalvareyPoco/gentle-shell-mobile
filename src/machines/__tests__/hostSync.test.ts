import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { TOOLS_HELLO } from '../../relay/fakeToolsSample';
import { FakeClock } from '../../testing/fakeClock';
import { flush } from '../../testing/relayHarness';
import { Fleet } from '../fleet';
import { MachineStore, MemoryStorage } from '../store';

const LAPTOP = { name: 'Laptop', host: 'laptop', port: 47471, fingerprint: 'tailscale://laptop:47471' };
const BUILD = { name: 'Build box', host: 'build.tail1.ts.net', port: 47999, fingerprint: 'tailscale://build.tail1.ts.net:47999' };
const VPS = { name: 'VPS', host: 'me@vps', port: 22, fingerprint: 'ssh://me@vps' };
const STUDIO = { name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: 'SHA256:abcdef' };

async function setup({ machines = [LAPTOP, BUILD, VPS, STUDIO] as unknown[], hello = TOOLS_HELLO as Record<string, unknown> } = {}) {
  const clock = new FakeClock();
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('box', 47471, new FakeHost({ hello, tools: { machines } }));
  transport.addHost('laptop', 47471, new FakeHost());
  transport.addHost('build.tail1.ts.net', 47999, new FakeHost());
  const storage = new MemoryStorage();
  const store = await MachineStore.load(storage);
  const fleet = new Fleet({ store, transport, clock });
  const rows = () => fleet.snapshot().machines.map((m) => [m.machine.name, `${m.machine.host}:${m.machine.port}`, m.via]);
  return { clock, transport, host, storage, store, fleet, rows };
}

let running: Fleet | null = null;
afterEach(() => {
  running?.stop();
  running = null;
});

describe('a host’s machines', () => {
  it('are added on connect when its hello says host, connected like any other and marked as from it', async () => {
    const env = await setup();
    running = env.fleet;
    env.fleet.start();
    await env.store.add({ name: 'Workstation', address: 'box' });
    await flush();
    expect(env.transport.sent('machines')).toHaveLength(1);
    expect(env.rows()).toEqual([
      ['Workstation', 'box:47471', null],
      ['Laptop', 'laptop:47471', 'Workstation'],
      ['Build box', 'build.tail1.ts.net:47999', 'Workstation'],
    ]);
    expect(env.fleet.snapshot().machines[1].state).toBe('connected');
    // Saved with where they came from.
    expect(JSON.parse((await env.storage.getItem('gentle-shell-mobile/machines/v1'))!)[1]).toMatchObject({ name: 'Laptop', via: env.store.machines[0].id });
  });

  it('are not read from a machine that is not the host', async () => {
    const env = await setup({ hello: { ...TOOLS_HELLO, host: false } });
    running = env.fleet;
    env.fleet.start();
    await env.store.add({ name: 'Workstation', address: 'box' });
    await flush();
    expect(env.transport.sent('machines')).toEqual([]);
    expect(env.rows()).toEqual([['Workstation', 'box:47471', null]]);
  });

  it('never duplicate or overwrite a machine added by hand at the same address', async () => {
    const env = await setup();
    running = env.fleet;
    await env.store.add({ name: 'My laptop', address: 'laptop:47471' });
    env.fleet.start();
    await env.store.add({ name: 'Workstation', address: 'box' });
    await flush();
    expect(env.rows()).toEqual([
      ['My laptop', 'laptop:47471', null],
      ['Workstation', 'box:47471', null],
      ['Build box', 'build.tail1.ts.net:47999', 'Workstation'],
    ]);
  });

  it('stay in sync: renamed and new ones on the next connect, removed ones when the host stops listing them', async () => {
    const env = await setup();
    running = env.fleet;
    env.fleet.start();
    await env.store.add({ name: 'Workstation', address: 'box' });
    await flush();

    // Changed while this phone was away; read again on reconnect.
    env.host.tools.machines = [{ ...LAPTOP, name: 'Laptop (office)' }, BUILD, { name: 'Pi', host: 'pi', port: 47471, fingerprint: 'tailscale://pi:47471' }];
    env.host.dropAll();
    await flush();
    env.clock.advance(5000); // machines.rs RETRY
    await flush();
    expect(env.rows()).toEqual([
      ['Workstation', 'box:47471', null],
      ['Laptop (office)', 'laptop:47471', 'Workstation'],
      ['Build box', 'build.tail1.ts.net:47999', 'Workstation'],
      ['Pi', 'pi:47471', 'Workstation'],
    ]);

    // The host tells its clients when its list changes.
    env.host.setMachines([BUILD]);
    await flush();
    expect(env.rows()).toEqual([
      ['Workstation', 'box:47471', null],
      ['Build box', 'build.tail1.ts.net:47999', 'Workstation'],
    ]);
  });

  it('a machine added by hand stays when the host stops listing its address', async () => {
    const env = await setup();
    running = env.fleet;
    await env.store.add({ name: 'My laptop', address: 'laptop' });
    env.fleet.start();
    await env.store.add({ name: 'Workstation', address: 'box' });
    await flush();
    env.host.setMachines([]);
    await flush();
    expect(env.rows()).toEqual([
      ['My laptop', 'laptop:47471', null],
      ['Workstation', 'box:47471', null],
    ]);
  });

  it('list the ones this phone cannot reach under the host, without adding them', async () => {
    const env = await setup();
    running = env.fleet;
    env.fleet.start();
    await env.store.add({ name: 'Workstation', address: 'box' });
    await flush();
    expect(env.rows().map((r) => r[0])).not.toContain('VPS');
    expect(env.rows().map((r) => r[0])).not.toContain('Studio');
    expect(env.fleet.snapshot().machines[0].unreachable).toEqual([
      { name: 'VPS', reason: 'Reached over SSH; this phone connects over the tailnet only.' },
      { name: 'Studio', reason: 'Paired at an address outside the tailnet; this phone connects over the tailnet only.' },
    ]);
  });

  it('go when the host is removed', async () => {
    const env = await setup();
    running = env.fleet;
    await env.store.add({ name: 'My laptop', address: 'laptop' });
    env.fleet.start();
    const box = await env.store.add({ name: 'Workstation', address: 'box' });
    await flush();
    expect(env.rows()).toHaveLength(3);
    await env.store.remove(box.id);
    await flush();
    expect(env.rows()).toEqual([['My laptop', 'laptop:47471', null]]);
    expect(JSON.parse((await env.storage.getItem('gentle-shell-mobile/machines/v1'))!)).toHaveLength(1);
  });
});
