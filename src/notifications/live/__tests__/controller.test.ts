import type { MachineView } from '../../../machines/fleet';
import { MemoryStorage } from '../../../machines/store';
import type { SessionEntry } from '../../../relay/protocol';
import { EMPTY_TABS } from '../../../state/tabs';
import { FakeClock } from '../../../testing/fakeClock';
import { takePendingAnswer } from '../../answers';
import type { LocalNotification, Notifier, TapTarget } from '../../notifier';
import { fakeFleet, fakeLinking, machineView } from '../../../testing/notifications/push/fakes';
import { PhoneNotifications } from '../../service';
import { LiveUpdates } from '../controller';
import type { OpenAsk } from '../asks';
import type { LiveStored } from '../../../../modules/gentle-unifiedpush';
import { BACK_MS, KEEP_MS, REPOST_MS } from '../model';
import { FakeLive } from '../../../testing/notifications/live/fakes';
import { flush } from '../../../testing/relayHarness';
import { themeChanged, themeNow } from '../../../theme/store';
import { liveColors } from '../../look';

function m1(sessions: SessionEntry[], extra: Partial<MachineView> = {}) {
  return machineView('m1', 'box.tail1.ts.net', { sessions, ...extra });
}

function plans() {
  let current: ReadonlyMap<string, { done: number; total: number; blocked: number }> = new Map();
  const listeners = new Set<() => void>();
  return {
    snapshot: () => current,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    set(next: Map<string, { done: number; total: number; blocked: number }>) {
      current = next;
      for (const l of [...listeners]) l();
    },
  };
}

function openAsks() {
  let current: ReadonlyMap<string, OpenAsk> = new Map();
  const listeners = new Set<() => void>();
  return {
    snapshot: () => current,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    set(next: Map<string, OpenAsk>) {
      current = next;
      for (const l of [...listeners]) l();
    },
  };
}

async function setup(options: { native?: FakeLive | null; sessions?: SessionEntry[]; permission?: boolean; linking?: ReturnType<typeof fakeLinking>; pushVia?: string | null } = {}) {
  const native = options.native === undefined ? new FakeLive() : options.native;
  const fleet = fakeFleet([m1(options.sessions ?? [{ id: 's1', title: 'Fix login', state: 'working' }])]);
  const progress = plans();
  const asks = openAsks();
  const clock = new FakeClock();
  clock.advance(1_000);
  const taps: TapTarget[] = [];
  const live = new LiveUpdates({
    native,
    fleet,
    progress,
    asks,
    clock,
    permission: async () => options.permission ?? true,
    pushVia: () => options.pushVia ?? null,
    linking: options.linking,
    onTap: (target) => taps.push(target),
  });
  await live.start();
  await flush();
  const set = (state: string, more: SessionEntry[] = []) => fleet.set([m1([{ id: 's1', title: 'Fix login', state }, ...more])]);
  return { native: native as FakeLive, fleet, progress, asks, clock, live, set, taps };
}

it('posts one ongoing notice for a working session at start, with the labels in the app`s language', async () => {
  const { native, live } = await setup();
  expect(native.short()).toEqual(['m1/s1:working']);
  expect(native.posted[0]).toMatchObject({ title: 'Fix login', text: 'Working · m1', chip: 'Working', ongoing: true, actions: ['open'], aliases: ['tailscale://box.tail1.ts.net:47471'] });
  expect(native.labels).toMatchObject({ working: 'Working', needs: 'Needs you', done: 'Done', failed: 'Failed', open: 'Open', approve: 'Approve', deny: 'Deny', channel: 'Agent activity' });
  expect(live.state()).toEqual({ supported: true, enabled: true, canPromote: true, promoted: true, busy: false, denied: false });
});

it('gives the native side the theme`s colours with the labels, again as soon as the theme changes, until stopped', async () => {
  const { version: _version, ...before } = themeNow();
  themeChanged({ ...before, theme: 'Gentle' });
  const { native, live } = await setup();
  const posted = native.posted.length;
  expect(native.labels).toMatchObject({ working: 'Working', ...liveColors('Gentle') });
  themeChanged({ ...before, theme: 'Koi Pond' });
  expect(liveColors('Koi Pond')).not.toEqual(liveColors('Gentle'));
  expect(native.labels).toMatchObject({ working: 'Working', ...liveColors('Koi Pond') });
  expect(native.posted).toHaveLength(posted);
  live.stop();
  themeChanged({ ...before, theme: 'Clay' });
  expect(native.labels).toMatchObject(liveColors('Koi Pond'));
  themeChanged(before);
});

it('updates the same notice in place as the session changes, never stacking another', async () => {
  const { native, set } = await setup();
  set('waiting');
  set('working');
  set('idle');
  expect(native.short()).toEqual(['m1/s1:working', 'm1/s1:needs', 'm1/s1:working', 'm1/s1:done']);
  expect(new Set(native.posted.map((n) => n.key)).size).toBe(1);
  expect(native.ended).toEqual([]);
  expect(native.posted[1]).toMatchObject({ chip: 'Needs you', ongoing: true });
  expect(native.posted[3]).toMatchObject({ chip: 'Done', ongoing: false, keepMs: KEEP_MS });
});

it('posts nothing again when nothing it shows changed', async () => {
  const { native, set } = await setup();
  set('working');
  set('working');
  expect(native.posted).toHaveLength(1);
});

it('ends a finished one 15 minutes after it finished', async () => {
  const { native, set, clock } = await setup();
  set('idle');
  clock.advance(KEEP_MS - 1);
  expect(native.ended).toEqual([]);
  clock.advance(1);
  expect(native.ended).toEqual(['m1/s1']);
});

it('shows the plan`s progress as it moves', async () => {
  const { native, progress } = await setup();
  progress.set(new Map([['m1/s1', { done: 3, total: 9, blocked: 0 }]]));
  expect(native.posted.at(-1)).toMatchObject({ text: 'Working · m1 · 3/9', done: 3, total: 9 });
});

it('ends the notice of a session that closed while working', async () => {
  const { native, fleet } = await setup();
  fleet.set([m1([])]);
  expect(native.ended).toEqual(['m1/s1']);
});

it('names the machine as the host`s push does, so a pushed update lands on the same notice', async () => {
  const { native } = await setup({ pushVia: 'm1' });
  expect(native.posted[0].aliases).toEqual(['this', 'tailscale://box.tail1.ts.net:47471']);
});

it('switched off and on: the native side is told; turning on asks for the permission', async () => {
  const { native, live } = await setup();
  await live.setEnabled(false);
  expect(native.calls).toEqual(['enabled false']);
  expect(live.state().enabled).toBe(false);
  await live.setEnabled(true);
  expect(native.calls).toEqual(['enabled false', 'enabled true']);
  expect(live.state().enabled).toBe(true);
});

it('a refused permission keeps them off with a note', async () => {
  const { native, live } = await setup({ permission: false });
  await live.setEnabled(false);
  await live.setEnabled(true);
  expect(native.calls).toEqual(['enabled false']);
  expect(live.state()).toMatchObject({ enabled: false, denied: true });
});

it('opens the system`s Live Update settings', async () => {
  const { native, live } = await setup();
  await live.openSettings();
  expect(native.calls).toEqual(['settings']);
});

it('hands a live update`s tap to the app, Approve or Deny with it', async () => {
  const linking = fakeLinking();
  const { taps } = await setup({ linking });
  linking.open('gentlemobile://live?machine=m1&session=s1&title=Fix&answer=approve&question=q1');
  linking.open('gentlemobile://push?via=m1&machine=this&session=s1');
  expect(taps).toEqual([{ machineId: 'm1', sessionId: 's1', title: 'Fix', answer: { questionId: 'q1', confirmed: true } }]);
});

describe('when an agent needs you', () => {
  it('the open conversation`s question makes it need you and names it: a choice offers Answer', async () => {
    const { native, asks } = await setup();
    asks.set(new Map([['m1/s1', { questionId: 'q1', kind: 'choice' }]]));
    expect(native.posted.at(-1)).toMatchObject({ key: 'm1/s1', state: 'needs', chip: 'Needs you', question: 'q1', ask: 'choice', actions: ['open', 'answer'] });
    expect(native.labels).toMatchObject({ answer: 'Answer', replyHint: 'Your answer', summaryAgents: '{count} agents', summaryNeedsOne: '1 needs you', summaryNeedsMany: '{count} need you' });
  });

  it('a confirm offers Approve and Deny; free text a reply', async () => {
    const { native, asks } = await setup({ sessions: [{ id: 's1', title: 'Fix login', state: 'waiting' }] });
    expect(native.posted.at(-1)?.actions).toEqual(['open', 'answer']);
    asks.set(new Map([['m1/s1', { questionId: 'q7', kind: 'confirm' }]]));
    expect(native.posted.at(-1)).toMatchObject({ question: 'q7', actions: ['open', 'approve', 'deny'] });
    asks.set(new Map([['m1/s1', { questionId: 'q8', kind: 'text' }]]));
    expect(native.posted.at(-1)).toMatchObject({ question: 'q8', actions: ['open', 'reply'] });
  });

  it('a reply typed in the notification comes with its tap as an answer to offer, never sent', async () => {
    const linking = fakeLinking();
    const native = new FakeLive();
    native.replies.set('q8', 'use the staging db');
    const { taps } = await setup({ native, linking });
    linking.open('gentlemobile://live?machine=m1&session=s1&title=Fix&answer=reply&question=q8');
    await flush();
    expect(taps).toEqual([{ machineId: 'm1', sessionId: 's1', title: 'Fix', answer: { questionId: 'q8', text: 'use the staging db' } }]);
    linking.open('gentlemobile://live?machine=m1&session=s1&title=Fix&answer=reply&question=q8');
    await flush();
    expect(taps[1]).toEqual({ machineId: 'm1', sessionId: 's1', title: 'Fix' });
  });
});

describe('entries the native side kept that the app does not list', () => {
  const kept = (part: Partial<LiveStored> = {}): LiveStored => ({ key: 'm1/old', machineId: 'm1', via: null, hub: null, aliases: [], sessionId: 'old', state: 'needs', ...part });
  const pushed = (part: Partial<LiveStored> = {}): LiveStored => kept({ key: 'push:this/s1', machineId: '', via: 'm1', hub: 'this', aliases: ['this'], sessionId: 's1', ...part });
  const waiting = { state: 'connecting', listed: false } as const;

  async function started(stored: LiveStored[], machines: MachineView[]) {
    const native = new FakeLive();
    native.stored = stored;
    const fleet = fakeFleet(machines);
    const refreshes: number[] = [];
    const clock = new FakeClock();
    clock.advance(1_000);
    const live = new LiveUpdates({ native, fleet: { ...fleet, refresh: async () => void refreshes.push(clock.now()) }, clock, permission: async () => true });
    await live.start();
    await flush();
    return { native, fleet, clock, live, refreshes };
  }

  it('ends one once its machine sent its list, not when it only connected', async () => {
    const { native, fleet } = await started([kept()], [m1([], waiting)]);
    fleet.set([m1([], { listed: false })]);
    expect(native.ended).toEqual([]);
    fleet.set([m1([{ id: 'old', title: 'Old', state: 'idle' }])]);
    expect(native.ended).toEqual(['m1/old']);
    fleet.set([m1([])]);
    expect(native.ended).toEqual(['m1/old']);
  });

  it('keeps one that is still active, as the app`s own', async () => {
    const { native } = await started([kept()], [m1([{ id: 'old', title: 'Old', state: 'waiting' }])]);
    expect(native.ended).toEqual([]);
    expect(native.short()).toEqual(['m1/old:needs']);
  });

  it('settles each machine on its own', async () => {
    const m2 = (extra: Partial<MachineView>) => machineView('m2', 'two.tail1.ts.net', extra);
    const { native, fleet } = await started([kept(), kept({ key: 'm2/x', machineId: 'm2', sessionId: 'x' })], [m1([]), m2(waiting)]);
    expect(native.ended).toEqual(['m1/old']);
    fleet.set([m1([]), m2({})]);
    expect(native.ended).toEqual(['m1/old', 'm2/x']);
  });

  it('finds a pushed one`s machine by the name its host gives it', async () => {
    const byAddress = pushed({ key: 'push:t/s2', via: 'other', hub: 'tailscale://Box.tail1.ts.net:47471', sessionId: 's2' });
    const { native, fleet } = await started([pushed(), byAddress], [m1([], waiting)]);
    expect(native.ended).toEqual([]);
    fleet.set([m1([{ id: 's1', title: 'A', state: 'idle' }])]);
    expect(native.ended).toEqual(['push:this/s1', 'push:t/s2']);
  });

  it('ends one whose machine is no longer known', async () => {
    const { native } = await started([kept({ key: 'gone/a', machineId: 'gone' }), pushed({ via: 'gone' })], [m1([], waiting)]);
    expect(native.ended).toEqual(['gone/a', 'push:this/s1']);
  });

  it('leaves the finished ones to their 15 minutes', async () => {
    const { native } = await started([kept({ state: 'done' }), kept({ key: 'm1/f', sessionId: 'f', state: 'failed' })], [m1([])]);
    expect(native.ended).toEqual([]);
  });

  it('ends one whose machine stays out of reach for 15 minutes', async () => {
    const { native, clock } = await started([kept()], [m1([], waiting)]);
    clock.advance(KEEP_MS - 1);
    expect(native.ended).toEqual([]);
    clock.advance(1);
    expect(native.ended).toEqual(['m1/old']);
  });

  it('works with a build that cannot list them, or fails to', async () => {
    const old = new FakeLive();
    old.stored = [kept()];
    Object.assign(old, { liveEntries: undefined, addListener: undefined });
    const { native, live } = await setup({ native: old });
    expect(native.short()).toEqual(['m1/s1:working']);
    expect(native.ended).toEqual([]);
    live.stop();
    const broken = new FakeLive();
    broken.liveEntries = async () => {
      throw new Error('no');
    };
    expect((await setup({ native: broken })).native.short()).toEqual(['m1/s1:working']);
  });

  it('a push for an idle session is ended once the machine lists again', async () => {
    const idle = [{ id: 's1', title: 'A', state: 'idle' }];
    const { native, fleet, refreshes } = await started([], [m1(idle)]);
    native.push(pushed());
    await flush();
    expect(refreshes).toHaveLength(1);
    expect(native.ended).toEqual([]);
    fleet.set([m1([...idle])]);
    expect(native.ended).toEqual(['push:this/s1']);
  });

  it('a late push over a finished one puts the finished one back', async () => {
    const at = (state: string) => m1([{ id: 's1', title: 'A', state }]);
    const { native, fleet } = await started([], [at('working')]);
    fleet.set([at('idle')]);
    native.push(kept({ key: 'm1/s1', sessionId: 's1' }));
    await flush();
    expect(native.short()).toEqual(['m1/s1:working', 'm1/s1:done']);
    fleet.set([at('idle')]);
    expect(native.short()).toEqual(['m1/s1:working', 'm1/s1:done', 'm1/s1:done']);
    expect(native.ended).toEqual([]);
  });

  it('a true push is kept: the next list says the same', async () => {
    const at = (state: string) => m1([{ id: 's1', title: 'A', state }]);
    const { native, fleet } = await started([], [at('working')]);
    native.push(kept({ key: 'm1/s1', sessionId: 's1' }));
    await flush();
    fleet.set([at('waiting')]);
    expect(native.short()).toEqual(['m1/s1:working', 'm1/s1:needs']);
    expect(native.ended).toEqual([]);
  });

  it('a push for a machine out of reach starts its 15 minutes over', async () => {
    const working = [{ id: 's1', title: 'A', state: 'working' }];
    const { native, fleet, clock } = await started([], [m1(working)]);
    fleet.set([m1(working, waiting)]);
    clock.advance(KEEP_MS - 1);
    native.push(kept({ key: 'm1/s1', sessionId: 's1' }));
    await flush();
    clock.advance(KEEP_MS - 1);
    expect(native.ended).toEqual([]);
    clock.advance(1);
    expect(native.ended).toEqual(['m1/s1']);
  });

  it('stops listening to pushes when stopped', async () => {
    const { native, live, refreshes } = await started([], [m1([])]);
    live.stop();
    native.push(pushed());
    await flush();
    expect(refreshes).toEqual([]);
  });
});

it('a reconnection`s empty list before the real one ends nothing', async () => {
  const { native, fleet } = await setup();
  fleet.set([m1([], { state: 'connecting', listed: false })]);
  fleet.set([m1([], { listed: false })]);
  expect(native.ended).toEqual([]);
  fleet.set([m1([])]);
  expect(native.ended).toEqual(['m1/s1']);
});

it('ends an ongoing one 15 minutes after its machine went out of reach, and posts it again when it is back', async () => {
  const { native, fleet, clock, set } = await setup();
  fleet.set([m1([], { state: 'unreachable', listed: false })]);
  clock.advance(KEEP_MS - 1);
  expect(native.ended).toEqual([]);
  clock.advance(1);
  expect(native.ended).toEqual(['m1/s1']);
  set('waiting');
  expect(native.short()).toEqual(['m1/s1:working', 'm1/s1:needs']);
});

it('after the phone slept past those 15 minutes, gives its machine a minute to answer before it ends', async () => {
  const { native, fleet, clock, set } = await setup();
  fleet.set([m1([], { state: 'unreachable', listed: false })]);
  const awake = clock.now.bind(clock);
  clock.now = () => awake() + 8 * 60 * 60 * 1000;
  fleet.set([m1([], { state: 'connecting', listed: false })]);
  expect(native.ended).toEqual([]);
  clock.advance(BACK_MS - 1);
  expect(native.ended).toEqual([]);
  set('working');
  clock.advance(KEEP_MS);
  expect(native.ended).toEqual([]);
  fleet.set([m1([], { state: 'unreachable', listed: false })]);
  clock.advance(KEEP_MS);
  expect(native.ended).toEqual(['m1/s1']);
});

it('posts a long-running one again before the phone would drop it', async () => {
  const { native, clock } = await setup();
  clock.advance(REPOST_MS - 1);
  expect(native.posted).toHaveLength(1);
  clock.advance(1);
  expect(native.short()).toEqual(['m1/s1:working', 'm1/s1:working']);
  expect(native.posted[1].at).toBe(1_000 + REPOST_MS);
  expect(REPOST_MS).toBeLessThan(3 * 60 * 60 * 1000);
});

it('without the native module, is unsupported and posts nothing', async () => {
  const { live } = await setup({ native: null });
  expect(live.state()).toMatchObject({ supported: false, enabled: false });
});

describe('with the one-shot alerts', () => {
  class Alerts implements Notifier {
    readonly presented: LocalNotification[] = [];
    async permission() {
      return 'granted' as const;
    }
    async request() {
      return 'granted' as const;
    }
    async prepare() {}
    async present(n: LocalNotification) {
      this.presented.push(n);
    }
    onTap() {
      return () => undefined;
    }
  }

  it('a change is one alert and one in-place live update; the live update never goes through the alerts', async () => {
    const native = new FakeLive();
    const fleet = fakeFleet([m1([{ id: 's1', title: 'Fix login', state: 'working' }])]);
    const alerts = new Alerts();
    const service = new PhoneNotifications({ fleet, tabs: { snapshot: () => EMPTY_TABS }, storage: new MemoryStorage(), notifier: alerts, foreground: () => false });
    await service.start();
    await service.setEnabled(true);
    const live = new LiveUpdates({ native, fleet, clock: new FakeClock(), permission: async () => true });
    await live.start();
    fleet.set([m1([{ id: 's1', title: 'Fix login', state: 'waiting' }])]);
    expect(alerts.presented.map((n) => n.id)).toEqual(['m1/s1']);
    expect(native.short()).toEqual(['m1/s1:working', 'm1/s1:needs']);
    await service.setEnabled(false);
    fleet.set([m1([{ id: 's1', title: 'Fix login', state: 'working' }])]);
    expect(alerts.presented).toHaveLength(1);
    expect(native.short().at(-1)).toBe('m1/s1:working');
    service.stop();
    live.stop();
  });

  it('a tap carrying an answer is kept for the session it opens, taken once', async () => {
    const fleet = fakeFleet([m1([])]);
    const service = new PhoneNotifications({ fleet, tabs: { snapshot: () => EMPTY_TABS }, storage: new MemoryStorage(), notifier: new Alerts() });
    const opened: TapTarget[] = [];
    service.routeTaps((t) => opened.push(t));
    service.tap({ machineId: 'm1', sessionId: 's1', title: '', answer: { questionId: 'q1', confirmed: true } });
    expect(opened).toHaveLength(1);
    expect(takePendingAnswer('m1', 's1')).toEqual({ questionId: 'q1', confirmed: true });
    expect(takePendingAnswer('m1', 's1')).toBeNull();
  });
});
