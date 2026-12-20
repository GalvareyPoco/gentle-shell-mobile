import { Fleet } from '../machines/fleet';
import { MachineStore, MemoryStorage } from '../machines/store';
import type { Capabilities } from '../relay/capabilities';
import { FakeHost, FakeTransport } from '../relay/fakeTransport';
import { SAMPLE_BOT, TOOLS_HELLO, sampleTools } from '../relay/fakeToolsSample';
import { pump } from './relayHarness';

export { SAMPLE_BOT, TOOLS_HELLO, sampleTools };

/**
 * A fleet with one machine, Workstation (`box`), connected to a fake host with every remote tool
 * and the sample data, less the `off` flags.
 */
export async function toolsFleet(off: Partial<Record<keyof Capabilities, false>> = {}) {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost(
    'box',
    47471,
    new FakeHost({
      hello: { ...TOOLS_HELLO, ...off },
      sessions: [
        { id: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop', state: 'idle', since: 1 },
        // The session the sample bot's first assignment was delivered to.
        { id: '00000000000000aa', title: 'Write the 1.4 changelog', cwd: '/home/me/shop', state: 'working', since: 2 },
      ],
      folders: {
        '/home/me': [
          { name: 'shop', dir: true, repo: true },
          { name: 'blog', dir: true, repo: false },
        ],
        '/home/me/shop': [{ name: 'src', dir: true, repo: false }],
      },
      tools: sampleTools(),
    }),
  );
  const store = await MachineStore.load(new MemoryStorage());
  const machine = await store.add({ name: 'Workstation', address: 'box' });
  const fleet = new Fleet({ store, transport });
  fleet.start();
  await pump();
  const sent = (type: string) => transport.sent(type);
  return { transport, host, fleet, machineId: machine.id, sent, stop: () => fleet.stop() };
}
