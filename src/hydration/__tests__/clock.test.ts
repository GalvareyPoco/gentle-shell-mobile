import { MemoryStorage } from '../../machines/store';
import type { Permission, RepeatingNotification, ReminderNotifier } from '../../notifications/notifier';
import { HydrationClock, HYDRATION_KEY, REMINDER_NOTIFICATION_ID } from '../clock';
import { DURATION } from '../drops';
import { FakeClock } from '../../testing/fakeClock';
import { flush } from '../../testing/relayHarness';

const MIN = 60_000;

class FakeNotifier implements ReminderNotifier {
  granted: Permission = 'granted';
  answer: Permission = 'granted';
  readonly calls: string[] = [];
  readonly scheduled = new Map<string, RepeatingNotification>();
  async permission() {
    this.calls.push('permission');
    return this.granted;
  }
  async request() {
    this.calls.push('request');
    this.granted = this.answer;
    return this.answer;
  }
  async prepareReminders() {
    this.calls.push('prepareReminders');
  }
  async scheduleRepeating(n: RepeatingNotification) {
    this.calls.push(`schedule ${n.id} ${n.everySeconds}`);
    this.scheduled.set(n.id, n);
  }
  async cancelScheduled(id: string) {
    this.calls.push(`cancel ${id}`);
    this.scheduled.delete(id);
  }
}

let clocks: HydrationClock[] = [];
/** The timers' clock, and the wall clock: it starts on 2026-12-19 10:00 and may jump ahead with no timer running (held in the background). */
let time: FakeClock;
let jumped = 0;
const START = Date.parse('2026-12-19T10:00:00Z');
const wall = () => START + time.now() + jumped;

async function setup(options: { stored?: string; foreground?: () => boolean; notifier?: FakeNotifier | null } = {}) {
  const storage = new MemoryStorage();
  if (options.stored !== undefined) await storage.setItem(HYDRATION_KEY, options.stored);
  const notifier = options.notifier === undefined ? new FakeNotifier() : options.notifier;
  const foreground: { listener: ((active: boolean) => void) | null } = { listener: null };
  const clock = new HydrationClock({
    storage,
    notifier,
    clock: time,
    now: wall,
    foreground: options.foreground ?? (() => true),
    onForeground: (listener) => {
      foreground.listener = listener;
      return () => (foreground.listener = null);
    },
  });
  clocks.push(clock);
  await clock.start();
  await clock.settled();
  return { clock, storage, notifier, foreground };
}

beforeEach(() => {
  time = new FakeClock();
  jumped = 0;
});
afterEach(() => {
  for (const clock of clocks) clock.stop();
  clocks = [];
});

async function pass(ms: number) {
  time.advance(ms);
  await flush();
}

describe('the settings, kept on the phone', () => {
  it('start on, every hour, with nothing stored', async () => {
    const { clock } = await setup();
    expect(clock.reminder()).toEqual({ enabled: true, everyMinutes: 60 });
  });

  it('read what was stored, field by field', async () => {
    expect((await setup({ stored: JSON.stringify({ enabled: false, everyMinutes: 30 }) })).clock.reminder()).toEqual({ enabled: false, everyMinutes: 30 });
    expect((await setup({ stored: JSON.stringify({ enabled: false, everyMinutes: 31 }) })).clock.reminder()).toEqual({ enabled: false, everyMinutes: 60 });
    expect((await setup({ stored: '{broken' })).clock.reminder()).toEqual({ enabled: true, everyMinutes: 60 });
  });

  it('save a change and tell who listens', async () => {
    const { clock, storage } = await setup();
    const heard = jest.fn();
    clock.subscribe(heard);
    await clock.set({ enabled: true, everyMinutes: 20 });
    expect(heard).toHaveBeenCalled();
    expect(clock.reminder()).toEqual({ enabled: true, everyMinutes: 20 });
    expect(JSON.parse((await storage.getItem(HYDRATION_KEY))!)).toEqual({ enabled: true, everyMinutes: 20 });
  });

  it('keep a change in memory when the storage fails', async () => {
    const clock = new HydrationClock({
      storage: { getItem: () => Promise.reject(new Error('no module')), setItem: () => Promise.reject(new Error('no module')) },
      notifier: null,
      clock: time,
      now: wall,
      foreground: () => true,
      onForeground: () => () => undefined,
    });
    clocks.push(clock);
    await clock.start();
    expect(clock.reminder()).toEqual({ enabled: true, everyMinutes: 60 });
    await clock.set({ enabled: false, everyMinutes: 45 });
    expect(clock.reminder()).toEqual({ enabled: false, everyMinutes: 45 });
  });
});

describe('the show while the app is in front', () => {
  it('plays at each multiple of the interval from when the app opened, and ends after 6 s', async () => {
    const { clock } = await setup();
    await pass(60 * MIN - 1);
    expect(clock.playing()).toBeNull();
    await pass(1);
    expect(clock.playing()).toEqual({ run: 1, everyMinutes: 60 });
    await pass(DURATION - 1);
    expect(clock.playing()).not.toBeNull();
    await pass(1);
    expect(clock.playing()).toBeNull();
    await pass(60 * MIN - DURATION);
    expect(clock.playing()?.run).toBe(2);
  });

  it('keeps counting from the app’s start when the interval changes', async () => {
    const { clock } = await setup();
    await pass(50 * MIN);
    await clock.set({ enabled: true, everyMinutes: 45 });
    await pass(40 * MIN - 1);
    expect(clock.playing()).toBeNull();
    await pass(1);
    expect(clock.playing()).toEqual({ run: 1, everyMinutes: 45 });
  });

  it('never plays while off, and comes back on the same clock', async () => {
    const { clock } = await setup({ stored: JSON.stringify({ enabled: false, everyMinutes: 20 }) });
    await pass(3 * 20 * MIN);
    expect(clock.playing()).toBeNull();
    await clock.set({ enabled: true, everyMinutes: 20 });
    await pass(20 * MIN);
    expect(clock.playing()?.run).toBe(1);
  });

  it('skips a reminder due while the app is in the background (the notification tells it there)', async () => {
    let front = false;
    const { clock } = await setup({ foreground: () => front });
    await pass(60 * MIN);
    expect(clock.playing()).toBeNull();
    front = true;
    await pass(60 * MIN);
    expect(clock.playing()?.run).toBe(1);
  });

  it('times the next one again when the app comes back to the front', async () => {
    const { clock, foreground } = await setup();
    // A timer held while in the background: coming back re-reads the clock.
    jumped += 59 * MIN;
    foreground.listener?.(true);
    await pass(MIN);
    expect(clock.playing()?.run).toBe(1);
  });

  it('shows it now on demand (“Show it now”), a new run each time', async () => {
    const { clock } = await setup({ stored: JSON.stringify({ enabled: false, everyMinutes: 90 }) });
    clock.show();
    expect(clock.playing()).toEqual({ run: 1, everyMinutes: 90 });
    await pass(DURATION / 2);
    clock.show();
    expect(clock.playing()?.run).toBe(2);
    // The first run's end doesn't cut the second short.
    await pass(DURATION / 2);
    expect(clock.playing()?.run).toBe(2);
    await pass(DURATION / 2);
    expect(clock.playing()).toBeNull();
  });

  it('leaves no timer once stopped', async () => {
    const { clock } = await setup();
    clock.show();
    clock.stop();
    expect(clock.playing()).toBeNull();
    expect(time.pending).toBe(0);
  });

  it('without a clock, times the show on the system’s timers and Date.now', async () => {
    const set = jest.spyOn(globalThis, 'setTimeout');
    const clear = jest.spyOn(globalThis, 'clearTimeout');
    // One fixed instant: a millisecond passing between the clock's reads would shorten the delay.
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now());
    try {
      const clock = new HydrationClock({ storage: new MemoryStorage(), notifier: null, foreground: () => true, onForeground: () => () => undefined });
      clocks.push(clock);
      await clock.start();
      expect(now).toHaveBeenCalled();
      expect(set).toHaveBeenCalledWith(expect.any(Function), 60 * MIN);
      clock.show();
      expect(set).toHaveBeenLastCalledWith(expect.any(Function), DURATION);
      const end = set.mock.results.at(-1)!.value;
      clock.stop();
      expect(clear).toHaveBeenCalledWith(end);
    } finally {
      set.mockRestore();
      clear.mockRestore();
      now.mockRestore();
    }
  });
});

describe('the notification for when the app is in the background or closed', () => {
  it('repeats at the interval from the app’s start, with the card’s words', async () => {
    const { notifier } = await setup();
    expect(notifier!.calls).toEqual(['permission', 'prepareReminders', `cancel ${REMINDER_NOTIFICATION_ID}`, `schedule ${REMINDER_NOTIFICATION_ID} 3600`]);
    expect(notifier!.scheduled.get(REMINDER_NOTIFICATION_ID)).toEqual({ id: REMINDER_NOTIFICATION_ID, title: 'Time for some water', body: 'A glass now, and another in 1 hour.', everySeconds: 3600 });
  });

  it('is scheduled again when the interval changes and cancelled when turned off', async () => {
    const { clock, notifier } = await setup();
    await clock.set({ enabled: true, everyMinutes: 30 });
    await clock.settled();
    expect(notifier!.scheduled.get(REMINDER_NOTIFICATION_ID)).toMatchObject({ body: 'A glass now, and another in 30 min.', everySeconds: 1800 });
    await clock.set({ enabled: false, everyMinutes: 30 });
    await clock.settled();
    expect(notifier!.scheduled.size).toBe(0);
    expect(notifier!.calls.at(-1)).toBe(`cancel ${REMINDER_NOTIFICATION_ID}`);
  });

  it('is cancelled at start when the reminder is off', async () => {
    const notifier = new FakeNotifier();
    notifier.scheduled.set(REMINDER_NOTIFICATION_ID, { id: REMINDER_NOTIFICATION_ID, title: '', body: '', everySeconds: 60 });
    await setup({ stored: JSON.stringify({ enabled: false, everyMinutes: 60 }), notifier });
    expect(notifier.scheduled.size).toBe(0);
    expect(notifier.calls).not.toContain('permission');
  });

  it('never asks for the permission by itself; without it nothing is scheduled', async () => {
    const notifier = new FakeNotifier();
    notifier.granted = 'undetermined';
    const { clock } = await setup({ notifier });
    expect(notifier.calls).not.toContain('request');
    expect(notifier.scheduled.size).toBe(0);
    expect(clock.notice()).toEqual({ permission: 'undetermined', busy: false });
  });

  it('asks for it when the person allows them (channel first, as Settings › Notifications does), then schedules', async () => {
    const notifier = new FakeNotifier();
    notifier.granted = 'undetermined';
    const { clock } = await setup({ notifier });
    notifier.calls.length = 0;
    await clock.allowNotifications();
    await clock.settled();
    expect(notifier.calls.slice(0, 2)).toEqual(['prepareReminders', 'request']);
    expect(notifier.scheduled.get(REMINDER_NOTIFICATION_ID)?.everySeconds).toBe(3600);
    expect(clock.notice()).toEqual({ permission: 'granted', busy: false });
  });

  it('keeps a denial as said, scheduling nothing', async () => {
    const notifier = new FakeNotifier();
    notifier.granted = 'undetermined';
    notifier.answer = 'denied';
    const { clock } = await setup({ notifier });
    await clock.allowNotifications();
    await clock.settled();
    expect(notifier.scheduled.size).toBe(0);
    expect(clock.notice()).toEqual({ permission: 'denied', busy: false });
  });

  it('keeps the in-app show going when the notification module fails', async () => {
    const notifier = new FakeNotifier();
    notifier.permission = () => Promise.reject(new Error('no module'));
    const { clock } = await setup({ notifier });
    expect(clock.notice().permission).toBeNull();
    await pass(60 * MIN);
    expect(clock.playing()?.run).toBe(1);
  });
});
