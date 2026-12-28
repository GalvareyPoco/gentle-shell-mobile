import { Fleet, type FleetSnapshot, type MachineView } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { SessionEntry } from '../../relay/protocol';
import { FakeClock } from '../../testing/fakeClock';
import { EMPTY_TABS, type TabsState } from '../../state/tabs';
import type { LocalNotification, Notifier, Permission, TapTarget } from '../notifier';
import { NOTIFICATIONS_KEY, PhoneNotifications } from '../service';
import { flush } from '../../testing/relayHarness';

function view(id: string, name: string, sessions: SessionEntry[]): MachineView {
  return { machine: { id, name, host: `${id}.ts.net`, port: 47471 }, state: 'connected', sessions, listed: true, reason: null, capabilities: NO_CAPABILITIES, via: null, unreachable: [] };
}

class FakeNotifier implements Notifier {
  granted: Permission = 'undetermined';
  answer: Permission = 'granted';
  readonly presented: LocalNotification[] = [];
  readonly calls: string[] = [];
  private tap: ((target: TapTarget) => void) | null = null;
  async permission() {
    this.calls.push('permission');
    return this.granted;
  }
  async request() {
    this.calls.push('request');
    this.granted = this.answer;
    return this.answer;
  }
  async prepare() {
    this.calls.push('prepare');
  }
  async present(n: LocalNotification) {
    this.presented.push(n);
  }
  onTap(listener: (target: TapTarget) => void) {
    this.tap = listener;
    return () => {
      this.tap = null;
    };
  }
  tapped(target: TapTarget) {
    this.tap?.(target);
  }
}

function setup(options: { stored?: string; foreground?: boolean; tabs?: TabsState } = {}) {
  let snapshot: FleetSnapshot = { machines: [view('m1', 'mac', [{ id: 'a', title: 'Fix', state: 'working' }, { id: 'b', title: 'Docs', state: 'working' }])] };
  const listeners = new Set<() => void>();
  const fleet = {
    snapshot: () => snapshot,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  let tabs = options.tabs ?? EMPTY_TABS;
  let foreground = options.foreground ?? true;
  const storage = new MemoryStorage();
  if (options.stored) void storage.setItem(NOTIFICATIONS_KEY, options.stored);
  const notifier = new FakeNotifier();
  const service = new PhoneNotifications({ fleet, tabs: { snapshot: () => tabs }, storage, notifier, foreground: () => foreground });
  const set = (a: string, b = 'working') => {
    snapshot = { machines: [view('m1', 'mac', [{ id: 'a', title: 'Fix', state: a }, { id: 'b', title: 'Docs', state: b }])] };
    for (const l of [...listeners]) l();
  };
  return {
    service,
    notifier,
    storage,
    set,
    showTab: (next: TabsState) => (tabs = next),
    background: () => (foreground = false),
    machines: (...machines: MachineView[]) => {
      snapshot = { machines };
      for (const l of [...listeners]) l();
    },
    emitSame: () => {
      snapshot = { machines: snapshot.machines.map((m) => ({ ...m })) };
      for (const l of [...listeners]) l();
    },
  };
}

describe('turning notifications on and off', () => {
  it('is off by default: no permission asked, nothing shown', async () => {
    const t = setup();
    await t.service.start();
    t.set('waiting');
    await flush();
    expect(t.service.state()).toMatchObject({ enabled: false, denied: false });
    expect(t.notifier.calls).toEqual([]);
    expect(t.notifier.presented).toEqual([]);
    t.service.stop();
  });

  it('asks for the permission when turned on; granted, it is on, kept, and notifies', async () => {
    const t = setup();
    await t.service.start();
    await t.service.setEnabled(true);
    expect(t.notifier.calls).toEqual(['prepare', 'request']);
    expect(t.service.state()).toMatchObject({ enabled: true, denied: false });
    expect(JSON.parse((await t.storage.getItem(NOTIFICATIONS_KEY))!)).toEqual({ enabled: true });
    t.set('waiting');
    await flush();
    expect(t.notifier.presented).toEqual([{ id: 'm1/a', title: 'Fix', body: 'Needs you · mac', machineId: 'm1', sessionId: 'a' }]);
    t.service.stop();
  });

  it('denied, it stays off with the note, and shows nothing', async () => {
    const t = setup();
    t.notifier.answer = 'denied';
    await t.service.start();
    await t.service.setEnabled(true);
    expect(t.service.state()).toMatchObject({ enabled: false, denied: true });
    expect(JSON.parse((await t.storage.getItem(NOTIFICATIONS_KEY))!)).toEqual({ enabled: false });
    t.set('error');
    await flush();
    expect(t.notifier.presented).toEqual([]);
    t.service.stop();
  });

  it('kept on from before: on again at start when still allowed, without asking', async () => {
    const t = setup({ stored: JSON.stringify({ enabled: true }) });
    t.notifier.granted = 'granted';
    await t.service.start();
    expect(t.notifier.calls).toEqual(['permission', 'prepare']);
    expect(t.service.state()).toMatchObject({ enabled: true });
    t.service.stop();
  });

  it('kept on, but the permission was taken away since: off, with the note, never asked again on its own', async () => {
    const t = setup({ stored: JSON.stringify({ enabled: true }) });
    t.notifier.granted = 'denied';
    await t.service.start();
    expect(t.notifier.calls).toEqual(['permission']);
    expect(t.service.state()).toMatchObject({ enabled: false, denied: true });
    t.service.stop();
  });

  it('turned off: nothing more is shown, and no permission is touched', async () => {
    const t = setup();
    await t.service.start();
    await t.service.setEnabled(true);
    await t.service.setEnabled(false);
    expect(t.notifier.calls).toEqual(['prepare', 'request']);
    t.set('waiting');
    await flush();
    expect(t.notifier.presented).toEqual([]);
    expect(JSON.parse((await t.storage.getItem(NOTIFICATIONS_KEY))!)).toEqual({ enabled: false });
    t.service.stop();
  });
});

describe('what is shown', () => {
  async function on(options: Parameters<typeof setup>[0] = {}) {
    const t = setup(options);
    await t.service.start();
    await t.service.setEnabled(true);
    return t;
  }

  it('shows each change once, however often the machines are told again', async () => {
    const t = await on();
    t.set('idle');
    t.emitSame();
    t.emitSame();
    t.set('idle');
    await flush();
    expect(t.notifier.presented.map((n) => n.body)).toEqual(['Finished · mac']);
    t.service.stop();
  });

  it('in the foreground, says nothing of the session on screen, and does of the others', async () => {
    const t = await on({ tabs: { tabs: [{ machineId: 'm1', sessionId: 'a', title: 'Fix' }], active: 'm1/a' } });
    t.set('waiting', 'idle');
    await flush();
    expect(t.notifier.presented.map((n) => n.id)).toEqual(['m1/b']);
    t.service.stop();
  });

  it('in the background, says it of every session, the one last on screen too', async () => {
    const t = await on({ tabs: { tabs: [{ machineId: 'm1', sessionId: 'a', title: 'Fix' }], active: 'm1/a' } });
    t.background();
    t.set('waiting', 'error');
    await flush();
    expect(t.notifier.presented.map((n) => [n.id, n.body])).toEqual([
      ['m1/a', 'Needs you · mac'],
      ['m1/b', 'Stopped with an error · mac'],
    ]);
    t.service.stop();
  });

  it('a change while off is not shown later when turned on', async () => {
    const t = setup();
    await t.service.start();
    t.set('idle');
    await t.service.setEnabled(true);
    t.emitSame();
    await flush();
    expect(t.notifier.presented).toEqual([]);
    t.service.stop();
  });
});

describe('with push from the machine on', () => {
  const ledger = (shown: string[]) => {
    const set = new Set(shown);
    return { set, seen: (key: string) => set.has(key), mark: (key: string) => void set.add(key) };
  };

  it('shows a session’s change once: not when push showed it, and marks the ones it shows', async () => {
    const t = setup();
    const shown = ledger(['a|waiting']);
    t.service.setDedupe(shown);
    await t.service.start();
    await t.service.setEnabled(true);
    t.set('waiting', 'error');
    await flush();
    expect(t.notifier.presented.map((n) => n.id)).toEqual(['m1/b']);
    expect([...shown.set]).toEqual(['a|waiting', 'b|error']);
    t.service.stop();
  });

  it('without push (no record), shows as before', async () => {
    const t = setup();
    t.service.setDedupe(null);
    await t.service.start();
    await t.service.setEnabled(true);
    t.set('waiting', 'error');
    await flush();
    expect(t.notifier.presented.map((n) => n.id)).toEqual(['m1/a', 'm1/b']);
    t.service.stop();
  });

  it('opens a pushed notification’s session through the shell, local notifications on or off', async () => {
    const t = setup();
    await t.service.start();
    const opened: TapTarget[] = [];
    t.service.routeTaps((target) => opened.push(target));
    t.service.tap({ machineId: 'm1', sessionId: 'a', title: 'Fix' });
    t.service.tap({ machineId: 'gone', sessionId: 'a', title: 'Fix' });
    expect(opened).toEqual([{ machineId: 'm1', sessionId: 'a', title: 'Fix' }]);
    t.service.stop();
  });
});

describe('tapping a notification', () => {
  const keptOn = () => {
    const t = setup({ stored: JSON.stringify({ enabled: true }) });
    t.notifier.granted = 'granted';
    return t;
  };

  it('is not listened for while notifications were never turned on (the module stays unloaded)', async () => {
    const t = setup();
    await t.service.start();
    const opened: TapTarget[] = [];
    t.service.routeTaps((target) => opened.push(target));
    t.notifier.tapped({ machineId: 'm1', sessionId: 'b', title: 'Docs' });
    expect(opened).toEqual([]);
    await t.service.setEnabled(true);
    t.notifier.tapped({ machineId: 'm1', sessionId: 'b', title: 'Docs' });
    expect(opened).toEqual([{ machineId: 'm1', sessionId: 'b', title: 'Docs' }]);
    t.service.stop();
  });

  it('opens that session’s tab through the shell’s handler', async () => {
    const t = keptOn();
    await t.service.start();
    const opened: TapTarget[] = [];
    const stop = t.service.routeTaps((target) => opened.push(target));
    t.notifier.tapped({ machineId: 'm1', sessionId: 'b', title: 'Docs' });
    expect(opened).toEqual([{ machineId: 'm1', sessionId: 'b', title: 'Docs' }]);
    stop();
    t.service.stop();
  });

  it('keeps a tap that came before the shell (the app opened by it) until the shell takes it, once', async () => {
    const t = keptOn();
    await t.service.start();
    t.notifier.tapped({ machineId: 'm1', sessionId: 'a', title: 'Fix' });
    const opened: TapTarget[] = [];
    const stop = t.service.routeTaps((target) => opened.push(target));
    expect(opened).toEqual([{ machineId: 'm1', sessionId: 'a', title: 'Fix' }]);
    stop();
    const again: TapTarget[] = [];
    t.service.routeTaps((target) => again.push(target));
    expect(again).toEqual([]);
    t.service.stop();
  });

  it('ignores a tap for a machine no longer on this phone', async () => {
    const t = keptOn();
    await t.service.start();
    const opened: TapTarget[] = [];
    t.service.routeTaps((target) => opened.push(target));
    t.notifier.tapped({ machineId: 'gone', sessionId: 'a', title: 'Fix' });
    expect(opened).toEqual([]);
    t.service.stop();
  });
});

describe('a machine that was out of reach', () => {
  const list = (states: Record<string, string>) => Object.entries(states).map(([id, state]) => ({ id, title: id, state }));
  const box = (states: Record<string, string>, over: Partial<MachineView> = {}) => ({ ...view('m1', 'mac', list(states)), ...over });
  const AWAY: Partial<MachineView> = { state: 'unreachable', listed: false };
  const said = (t: ReturnType<typeof setup>) => t.notifier.presented.map((n) => [n.sessionId, n.body]);
  async function on() {
    const t = setup();
    await t.service.start();
    await t.service.setEnabled(true);
    return t;
  }

  it('back, says once what changed meanwhile: needs you, failed and finished', async () => {
    const t = await on();
    t.machines(box({ a: 'working', b: 'working', c: 'idle', d: 'working' }));
    t.machines(box({ a: 'working', b: 'working', c: 'idle', d: 'working' }, AWAY));
    t.machines(box({ a: 'working', b: 'working', c: 'idle', d: 'working' }, { state: 'connecting', listed: false }));
    t.machines(box({ a: 'working', b: 'working', c: 'idle', d: 'working' }, { listed: false }));
    expect(said(t)).toEqual([]);
    const now = { a: 'waiting', b: 'error', c: 'idle', d: 'idle' };
    t.machines(box(now));
    t.machines(box(now));
    t.machines(box(now, AWAY));
    t.machines(box(now));
    await flush();
    expect(said(t)).toEqual([['a', 'Needs you · mac'], ['b', 'Stopped with an error · mac'], ['d', 'Finished · mac']]);
    t.service.stop();
  });

  it('that no longer lists a session, or was removed, leaves nothing to say of it later', async () => {
    const t = await on();
    t.machines(box({ a: 'working' }, AWAY));
    t.machines(box({}));
    t.machines(box({ a: 'waiting' }));
    t.machines(box({ b: 'working' }));
    t.machines(box({ b: 'working' }, AWAY));
    t.machines();
    t.machines(box({ b: 'waiting' }));
    await flush();
    expect(said(t)).toEqual([]);
    t.service.stop();
  });

  it('first heard of after the app starts, says nothing of what it lists', async () => {
    const t = await on();
    t.machines(view('m1', 'mac', []), { ...view('m2', 'lap', []), ...AWAY });
    t.machines(view('m1', 'mac', []), view('m2', 'lap', list({ z: 'waiting' })));
    await flush();
    expect(said(t)).toEqual([]);
    t.service.stop();
  });

  it('what a push already showed meanwhile is not shown again', async () => {
    const t = await on();
    const shown = new Set<string>();
    t.service.setDedupe({ seen: (key) => shown.has(key), mark: (key) => void shown.add(key) });
    t.machines(box({ a: 'working', b: 'working' }, AWAY));
    shown.add('a|waiting');
    t.machines(box({ a: 'waiting', b: 'waiting' }));
    await flush();
    expect(said(t)).toEqual([['b', 'Needs you · mac']]);
    t.service.stop();
  });
});

describe('which notices', () => {
  const ON = { 'needs-you': true, failed: true, finished: true };
  const start = async (stored?: string) => {
    const t = setup({ stored });
    t.notifier.granted = 'granted';
    await t.service.start();
    return t;
  };

  it('all of them by default, also for who had notifications on in 0.1.5', async () => {
    const t = await start(JSON.stringify({ enabled: true }));
    expect(t.service.state()).toMatchObject({ enabled: true, kinds: ON });
    t.service.stop();
  });

  it.each([
    ['needs-you', 'waiting', 'idle'],
    ['failed', 'error', 'waiting'],
    ['finished', 'idle', 'error'],
  ] as const)('%s off: only that one is not shown, also after a restart, nor marked as shown for a push', async (kind, off, other) => {
    const t = await start(JSON.stringify({ enabled: true }));
    const marked: string[] = [];
    t.service.setDedupe({ seen: () => false, mark: (key) => void marked.push(key) });
    await t.service.setKind(kind, false);
    t.set(off, other);
    await flush();
    expect(t.notifier.presented.map((n) => n.id)).toEqual(['m1/b']);
    expect(marked).toEqual([`b|${other}`]);
    t.service.stop();
    const again = await start((await t.storage.getItem(NOTIFICATIONS_KEY))!);
    expect(again.service.state()).toMatchObject({ enabled: true, kinds: { ...ON, [kind]: false } });
    await again.service.setKind(kind, true);
    expect(JSON.parse((await again.storage.getItem(NOTIFICATIONS_KEY))!)).toEqual({ enabled: true });
    again.service.stop();
  });

  it('are remembered while notifications are off, and an unknown one stored is ignored', async () => {
    const t = await start(JSON.stringify({ enabled: true, off: ['finished', 'from the future'] }));
    await t.service.setEnabled(false);
    await t.service.setEnabled(true);
    expect(t.service.state().kinds).toEqual({ ...ON, finished: false });
    expect(JSON.parse((await t.storage.getItem(NOTIFICATIONS_KEY))!)).toEqual({ enabled: true, off: ['finished'] });
    t.service.stop();
  });
});

it('through the real connection: what changed while a machine was away is said once when it is back, and nothing at the first list', async () => {
  const clock = new FakeClock();
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('box', 47471, new FakeHost({ sessions: ['a', 'b', 'c'].map((id) => ({ id, title: id, state: id === 'c' ? 'waiting' : 'working' })) }));
  const store = await MachineStore.load(new MemoryStorage());
  await store.add({ name: 'mac', address: 'box' });
  const fleet = new Fleet({ store, transport, clock });
  const storage = new MemoryStorage();
  await storage.setItem(NOTIFICATIONS_KEY, JSON.stringify({ enabled: true }));
  const notifier = new FakeNotifier();
  notifier.granted = 'granted';
  const service = new PhoneNotifications({ fleet, tabs: { snapshot: () => EMPTY_TABS }, storage, notifier, foreground: () => true });
  await service.start();
  fleet.start();
  await flush();
  expect(notifier.presented).toEqual([]);
  host.reachable = false;
  host.dropAll();
  host.sessions = [{ id: 'a', title: 'a', state: 'waiting' }, { id: 'c', title: 'c', state: 'waiting' }];
  clock.advance(5000);
  await flush();
  host.reachable = true;
  clock.advance(60_000);
  await flush();
  await flush();
  expect(notifier.presented.map((n) => [n.sessionId, n.body])).toEqual([['a', 'Needs you · mac']]);
  service.stop();
  fleet.stop();
});
