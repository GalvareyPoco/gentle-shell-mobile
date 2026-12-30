import { MemoryStorage } from '../../machines/store';
import { DEMO_MACHINES, demoTransport } from '../../relay/demo';
import { fromNative } from '../../relay/index';
import type { RelayTransport } from '../../relay/transport';
import { boot } from '../boot';
import { getPhoneNotifications, setPhoneNotifications } from '../../notifications';
import type { TapTarget } from '../../notifications/notifier';
import { flush } from '../../testing/relayHarness';
import { resetForTests } from '../handoff';
import { TABS_KEY } from '../tabs';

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
    expect(calls).toEqual([]);
    ready.fleet.stop();
    setPhoneNotifications(null);
  });
});

describe('the first screen', () => {
  const tab = (sessionId: string) => ({ machineId: 'm-1', sessionId, title: sessionId });
  const stored = async (active: string | null = 'm-1/s-2') => {
    const storage = new MemoryStorage();
    await storage.setItem('gentle-shell-mobile/machines/v1', JSON.stringify([{ id: 'm-1', name: 'Box', host: 'box', port: 47471 }]));
    await storage.setItem(TABS_KEY, JSON.stringify({ tabs: [tab('s-1'), tab('s-2')], active }));
    return storage;
  };
  const start = async (storage: MemoryStorage, options: Partial<Parameters<typeof boot>[0]> = {}) => {
    const ready = await boot({ transport: nativeTransport(), storage, ...options });
    ready.fleet.stop();
    setPhoneNotifications(null);
    return ready.tabs;
  };
  const newProcess = () => resetForTests();

  it('is the Command center when the process starts; the tabs stay open, and no tab stays stored as shown', async () => {
    const storage = await stored();
    const tabs = await start(storage);
    expect(tabs.snapshot()).toEqual({ tabs: [tab('s-1'), tab('s-2')], active: null });
    await tabs.flush();
    expect(JSON.parse((await storage.getItem(TABS_KEY))!)).toEqual({ tabs: [tab('s-1'), tab('s-2')], active: null });
  });

  it('stays the one that was shown when the app mounts again in the same process', async () => {
    const storage = await stored();
    const tabs = await start(storage);
    tabs.activate('m-1/s-1');
    await tabs.flush();
    expect((await start(storage)).snapshot().active).toBe('m-1/s-1');
    newProcess();
    expect((await start(storage)).snapshot().active).toBeNull();
  });

  it('is still the Command center when a machine with tabs is gone', async () => {
    const storage = await stored();
    await storage.setItem(TABS_KEY, JSON.stringify({ tabs: [{ ...tab('x'), machineId: 'gone' }, tab('s-1')], active: 'gone/x' }));
    expect((await start(storage)).snapshot()).toEqual({ tabs: [tab('s-1')], active: null });
  });

  it('is the chat a photo comes back to, opened again if its tab was closed', async () => {
    const photo = (sessionId: string, machine = 'box:47471') => async (known: (machine: string) => boolean) => (known(machine) ? { machine, sessionId } : null);
    const opened = async (photoChat: NonNullable<Parameters<typeof boot>[0]['photoChat']>) => {
      newProcess();
      return (await start(await stored(null), { photoChat })).snapshot();
    };
    expect((await opened(photo('s-1'))).active).toBe('m-1/s-1');
    expect(await opened(photo('s-9'))).toEqual({ tabs: [tab('s-1'), tab('s-2'), { ...tab('s-9'), title: '' }], active: 'm-1/s-9' });
    expect((await opened(photo('s-1', 'other:1'))).active).toBeNull();
    expect((await opened(async () => Promise.reject(new Error('disk')))).active).toBeNull();
  });

  it.each([true, false])('gives way to the notification that opened the app, delivered at once or later (%s)', async (atOnce) => {
    const storage = await stored();
    await storage.setItem('gentle-shell-mobile/notifications/v1', JSON.stringify({ enabled: true }));
    const target: TapTarget = { machineId: 'm-1', sessionId: 's-2', title: '' };
    let tap: (target: TapTarget) => void = () => undefined;
    const notifier = {
      permission: async () => 'granted' as const,
      request: async () => 'granted' as const,
      prepare: async () => undefined,
      present: async () => undefined,
      onTap: (listener: (target: TapTarget) => void) => {
        tap = listener;
        if (atOnce) listener(target);
        return () => undefined;
      },
    };
    const ready = await boot({ transport: nativeTransport(), storage, notifier });
    await flush();
    const went: string[] = [];
    ready.notifications.routeTaps(({ sessionId }) => went.push(sessionId));
    if (!atOnce) tap(target);
    expect(went).toEqual(['s-2']);
    expect(ready.tabs.snapshot().active).toBeNull();
    ready.fleet.stop();
    setPhoneNotifications(null);
  });
});
