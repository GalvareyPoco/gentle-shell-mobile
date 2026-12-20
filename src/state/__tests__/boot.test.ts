import { MemoryStorage } from '../../machines/store';
import { DEMO_MACHINES, demoTransport } from '../../relay/demo';
import { fromNative } from '../../relay/index';
import type { RelayTransport } from '../../relay/transport';
import { boot } from '../boot';
import { getPhoneNotifications, setPhoneNotifications } from '../../notifications';
import { flush } from '../../testing/relayHarness';

/** A native transport whose dials never answer: boot must not need them. */
const nativeTransport = (): RelayTransport =>
  fromNative({ connectTailnet: () => ({ send: () => undefined, close: () => undefined }) });

const names = (ready: Awaited<ReturnType<typeof boot>>) => ready.fleet.snapshot().machines.map((m) => m.machine.name);

describe('boot', () => {
  it('lists the demo machines on the demo relay’s first launch', async () => {
    const ready = await boot({ transport: demoTransport(), storage: new MemoryStorage() });
    ready.fleet.stop();
    expect(ready.demo).toBe(true);
    expect(names(ready)).toEqual(DEMO_MACHINES.map((m) => m.name));
  });

  it('starts with no machines on the native relay', async () => {
    const ready = await boot({ transport: nativeTransport(), storage: new MemoryStorage() });
    ready.fleet.stop();
    expect(ready.demo).toBe(false);
    expect(names(ready)).toEqual([]);
  });

  it('never shows the demo machines on the native relay, even after a demo run on the same device', async () => {
    const storage = new MemoryStorage();
    const demo = await boot({ transport: demoTransport(), storage });
    demo.fleet.stop();
    const native = await boot({ transport: nativeTransport(), storage });
    native.fleet.stop();
    expect(names(native)).toEqual([]);
  });

  it('keeps the demo relay’s own list across launches', async () => {
    const storage = new MemoryStorage();
    const first = await boot({ transport: demoTransport(), storage });
    first.fleet.stop();
    const second = await boot({ transport: demoTransport(), storage });
    second.fleet.stop();
    expect(names(second)).toEqual(DEMO_MACHINES.map((m) => m.name));
  });

  it('starts the phone’s notifications, off and asking nothing, as the app’s one', async () => {
    const calls: string[] = [];
    const notifier = {
      permission: async () => (calls.push('permission'), 'granted' as const),
      request: async () => (calls.push('request'), 'granted' as const),
      prepare: async () => void calls.push('prepare'),
      present: async () => void calls.push('present'),
      onTap: () => (calls.push('onTap'), () => undefined),
    };
    const ready = await boot({ transport: nativeTransport(), storage: new MemoryStorage(), notifier });
    await flush();
    expect(getPhoneNotifications()).toBe(ready.notifications);
    expect(ready.notifications.state()).toMatchObject({ enabled: false });
    // Off: the notification module isn't even loaded (no tap listener, no permission).
    expect(calls).toEqual([]);
    ready.fleet.stop();
    setPhoneNotifications(null);
  });
});
