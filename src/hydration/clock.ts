import { AppState } from 'react-native';

import { t } from '../i18n';
import type { KeyValueStorage } from '../machines/store';
import type { Permission, ReminderNotifier } from '../notifications/notifier';
import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import { DURATION } from './drops';
import { DEFAULT_REMINDER, labelKey, parseReminder, reminderJson, untilNext, type Reminder } from './reminder';

export const HYDRATION_KEY = 'gentle-shell-mobile/hydration/v1';
export const REMINDER_NOTIFICATION_ID = 'water-reminder';
/**
 * After a reminder shows, the next wait is measured from this much later, so a timer that wakes a
 * hair early can't count the same one twice.
 */
const SETTLE = 1000;

export interface WaterPlay {
  run: number;
  everyMinutes: number;
}

export interface ReminderNotice {
  permission: Permission | 'unknown' | null;
  busy: boolean;
}

export interface HydrationClockOptions {
  storage: KeyValueStorage;
  notifier: ReminderNotifier | null;
  now?: () => number;
  clock?: Clock;
  foreground?: () => boolean;
  onForeground?: (listener: (active: boolean) => void) => () => void;
}

const appActive = () => AppState.currentState === 'active';

function appStateChanges(listener: (active: boolean) => void): () => void {
  const sub = AppState.addEventListener('change', (state) => listener(state === 'active'));
  return () => sub.remove();
}

export class HydrationClock {
  private current: Reminder = { ...DEFAULT_REMINDER };
  private startedAt = 0;
  private runs = 0;
  private play: WaterPlay | null = null;
  private notice_: ReminderNotice;
  private timer: TimerHandle | null = null;
  private endTimer: TimerHandle | null = null;
  private unlisten: (() => void) | null = null;
  private syncing: Promise<void> = Promise.resolve();
  private stopped = false;
  private running = false;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly clock: Clock;
  private readonly foreground: () => boolean;

  constructor(private readonly options: HydrationClockOptions) {
    this.now = options.now ?? Date.now;
    this.clock = options.clock ?? systemClock;
    this.foreground = options.foreground ?? appActive;
    this.notice_ = { permission: options.notifier ? 'unknown' : null, busy: false };
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.startedAt = this.now();
    this.stopped = false;
    this.unlisten = (this.options.onForeground ?? appStateChanges)((active) => {
      if (active) this.schedule();
    });
    try {
      this.current = parseReminder(await this.options.storage.getItem(HYDRATION_KEY));
    } catch {
    }
    if (this.stopped) return;
    this.schedule();
    this.notify();
    this.sync();
  }

  stop(): void {
    this.running = false;
    this.stopped = true;
    this.unlisten?.();
    this.unlisten = null;
    if (this.timer) this.clock.clearTimeout(this.timer);
    if (this.endTimer) this.clock.clearTimeout(this.endTimer);
    this.timer = null;
    this.endTimer = null;
    if (this.play) {
      this.play = null;
      this.notify();
    }
  }

  reminder = (): Reminder => this.current;

  playing = (): WaterPlay | null => this.play;

  notice = (): ReminderNotice => this.notice_;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  async set(reminder: Reminder): Promise<void> {
    this.current = { enabled: reminder.enabled, everyMinutes: reminder.everyMinutes };
    this.schedule();
    this.notify();
    this.sync();
    await this.options.storage.setItem(HYDRATION_KEY, JSON.stringify(reminderJson(this.current))).catch(() => undefined);
  }

  show(): void {
    this.runs += 1;
    const run = this.runs;
    this.play = { run, everyMinutes: this.current.everyMinutes };
    if (this.endTimer) this.clock.clearTimeout(this.endTimer);
    this.endTimer = this.clock.setTimeout(() => {
      this.endTimer = null;
      if (this.play?.run === run) {
        this.play = null;
        this.notify();
      }
    }, DURATION);
    this.notify();
  }

  async allowNotifications(): Promise<void> {
    const notifier = this.options.notifier;
    if (!notifier) return;
    this.setNotice({ busy: true });
    try {
      // The channel first: Android 13 shows the permission dialog only once the app has one.
      await notifier.prepareReminders();
      const permission = await notifier.request();
      this.setNotice({ permission, busy: false });
    } catch {
      this.setNotice({ permission: null, busy: false });
    }
    this.sync();
  }

  settled(): Promise<void> {
    return this.syncing;
  }

  private schedule(): void {
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (this.stopped) return;
    const wait = untilNext(this.current, this.now() - this.startedAt);
    if (wait === null) return;
    this.timer = this.clock.setTimeout(() => {
      if (this.foreground()) this.show();
      this.timer = this.clock.setTimeout(() => this.schedule(), SETTLE);
    }, wait);
  }

  private sync(): void {
    const notifier = this.options.notifier;
    if (!notifier) return;
    const reminder = this.current;
    this.syncing = this.syncing.then(async () => {
      if (this.stopped) return;
      try {
        if (!reminder.enabled) {
          await notifier.cancelScheduled(REMINDER_NOTIFICATION_ID);
          return;
        }
        const permission = await notifier.permission();
        this.setNotice({ permission });
        if (permission !== 'granted') return;
        await notifier.prepareReminders();
        // Cancelled first: the repeat starts again from now on every platform.
        await notifier.cancelScheduled(REMINDER_NOTIFICATION_ID);
        await notifier.scheduleRepeating({
          id: REMINDER_NOTIFICATION_ID,
          title: t('hydration.card.title'),
          body: `${t('hydration.card.body.prefix')} ${t(labelKey(reminder.everyMinutes))}.`,
          everySeconds: reminder.everyMinutes * 60,
        });
      } catch {
        this.setNotice({ permission: null });
      }
    });
  }

  private setNotice(part: Partial<ReminderNotice>): void {
    this.notice_ = { ...this.notice_, ...part };
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
