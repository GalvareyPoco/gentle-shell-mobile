import type { MachineView } from '../../../machines/fleet';
import { MemoryStorage } from '../../../machines/store';
import type { SessionEntry } from '../../../relay/protocol';
import { EMPTY_TABS } from '../../../state/tabs';
import { FakeClock } from '../../../testing/fakeClock';
import { takePendingAnswer } from '../../answers';
import type { LocalNotification, Notifier, TapTarget } from '../../notifier';
import { fakeFleet, fakeLinking, machineView } from '../../push/testing/fakes';
import { PhoneNotifications } from '../../service';
import { LiveUpdates } from '../controller';
import type { OpenAsk } from '../asks';
import { KEEP_MS } from '../model';
import { FakeLive } from '../testing/fakes';
import { flush } from '../../../testing/relayHarness';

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
  expect(native.labels).toMatchObject({ working: 'Working', needs: 'Review', done: 'Done', failed: 'Failed', open: 'Open', approve: 'Approve', deny: 'Deny', channel: 'Agent activity' });
  expect(live.state()).toEqual({ supported: true, enabled: true, canPromote: true, promoted: true, busy: false, denied: false });
});

it('updates the same notice in place as the session changes, never stacking another', async () => {
  const { native, set } = await setup();
  set('waiting');
  set('working');
  set('idle');
  expect(native.short()).toEqual(['m1/s1:working', 'm1/s1:needs', 'm1/s1:working', 'm1/s1:done']);
  expect(new Set(native.posted.map((n) => n.key)).size).toBe(1);
  expect(native.ended).toEqual([]);
  expect(native.posted[1]).toMatchObject({ chip: 'Review', ongoing: true });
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
    expect(native.posted.at(-1)).toMatchObject({ key: 'm1/s1', state: 'needs', chip: 'Review', question: 'q1', ask: 'choice', actions: ['open', 'answer'] });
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
    // Taken once: the same link again only opens the session.
    linking.open('gentlemobile://live?machine=m1&session=s1&title=Fix&answer=reply&question=q8');
    await flush();
    expect(taps[1]).toEqual({ machineId: 'm1', sessionId: 's1', title: 'Fix' });
  });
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
    // Alerts off: the live update still follows.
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
