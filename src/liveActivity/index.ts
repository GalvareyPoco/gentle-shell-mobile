import { AppState, Linking, Platform } from 'react-native';

import { loadLiveActivityModule, type GentleLiveActivityModule } from '../../modules/gentle-live-activity';
import { briefsNow, subscribeBriefs, type Brief } from '../conversation/ui/todoBriefs';
import type { FleetSnapshot } from '../machines/fleet';
import { getPhoneNotifications } from '../notifications';
import { asksNow, subscribeAsks } from '../notifications/live/asks';
import { notificationColor } from '../notifications/look';
import type { TapTarget } from '../notifications/notifier';
import { themeNow } from '../theme/store';
import { LiveActivities, type LiveTasks } from './driver';

export { FINAL_MS, LiveActivities, liveLink, MAX_LIVE, STALE_AFTER_SECONDS, type LiveTasks } from './driver';

let current: LiveActivities | null = null;
let stopBriefs: (() => void) | null = null;

function followBriefs(driver: LiveActivities): () => void {
  let told: ReadonlyMap<string, Brief> = new Map();
  const tell = () => {
    const now = briefsNow();
    for (const [key, brief] of now) if (told.get(key) !== brief) driver.reportTasks(key, { done: brief.done, total: brief.total });
    for (const key of told.keys()) if (!now.has(key)) driver.reportTasks(key, null);
    told = now;
  };
  tell();
  return subscribeBriefs(tell);
}

export interface StartLiveActivitiesOptions {
  fleet: { snapshot(): FleetSnapshot; subscribe(listener: () => void): () => void };
  platform?: string;
  native?: () => GentleLiveActivityModule | null;
  onTap?: (target: TapTarget) => void;
}

function supported(native: GentleLiveActivityModule | null): native is GentleLiveActivityModule {
  try {
    return !!native && native.isSupported();
  } catch {
    return false;
  }
}

export function startLiveActivities(options: StartLiveActivitiesOptions): LiveActivities | null {
  stopLiveActivities();
  if ((options.platform ?? Platform.OS) !== 'ios') return null;
  const native = (options.native ?? loadLiveActivityModule)();
  if (!supported(native)) return null;
  current = new LiveActivities({
    native,
    fleet: options.fleet,
    asks: { snapshot: asksNow, subscribe: subscribeAsks },
    foreground: (listener) => {
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') listener();
      });
      return () => sub.remove();
    },
    links: {
      initial: () => Linking.getInitialURL(),
      subscribe: (listener) => {
        const sub = Linking.addEventListener('url', (event: { url: string }) => listener(event.url));
        return () => sub?.remove();
      },
    },
    onTap: options.onTap ?? ((target) => getPhoneNotifications()?.tap(target)),
    tint: () => notificationColor(themeNow().theme),
  });
  void current.start();
  // After the start's clean-up is queued, so a plan's first card never precedes it.
  stopBriefs = followBriefs(current);
  return current;
}

export function stopLiveActivities(): void {
  stopBriefs?.();
  stopBriefs = null;
  current?.stop();
  current = null;
}

export function getLiveActivities(): LiveActivities | null {
  return current;
}

export function reportLiveTasks(key: string, tasks: LiveTasks | null): void {
  current?.reportTasks(key, tasks);
}

