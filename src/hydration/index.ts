import { useSyncExternalStore } from 'react';

import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { expoNotifier } from '../notifications/notifier';
import { HydrationClock, type ReminderNotice, type WaterPlay } from './clock';
import type { Reminder } from './reminder';

let app: HydrationClock | null = null;

export function appHydration(): HydrationClock {
  if (app) return app;
  let storage: KeyValueStorage;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    storage = (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    storage = new MemoryStorage();
  }
  app = new HydrationClock({ storage, notifier: expoNotifier() });
  return app;
}

export function setAppHydration(clock: HydrationClock | null): void {
  app = clock;
}

export function useReminder(clock: HydrationClock): Reminder {
  return useSyncExternalStore(clock.subscribe, clock.reminder, clock.reminder);
}

export function useWaterPlay(clock: HydrationClock): WaterPlay | null {
  return useSyncExternalStore(clock.subscribe, clock.playing, clock.playing);
}

export function useReminderNotice(clock: HydrationClock): ReminderNotice {
  return useSyncExternalStore(clock.subscribe, clock.notice, clock.notice);
}

export { HydrationClock } from './clock';
export type { ReminderNotice, WaterPlay } from './clock';
export type { Reminder } from './reminder';
