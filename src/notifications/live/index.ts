import { useSyncExternalStore } from 'react';
import { Linking, Platform } from 'react-native';

import { loadLiveModule } from '../../../modules/gentle-unifiedpush';
import { loadWidgetModule } from '../../../modules/gentle-widget';
import { briefsNow, subscribeBriefs } from '../../conversation/ui/todoBriefs';
import { getPhonePush } from '../push';
import type { PhoneNotifications } from '../service';
import { asksNow, subscribeAsks } from './asks';
import { LiveUpdates, type LiveState } from './controller';

let current: LiveUpdates | null = null;
const listeners = new Set<() => void>();

export function setLiveUpdates(live: LiveUpdates | null): void {
  if (current && current !== live) current.stop();
  current = live;
  for (const listener of [...listeners]) listener();
}

export function getLiveUpdates(): LiveUpdates | null {
  return current;
}

export function startLiveUpdates(service: PhoneNotifications): LiveUpdates | null {
  if (Platform.OS !== 'android') return null;
  const native = loadLiveModule();
  if (!native) return null;
  const { fleet, notifier } = service.options;
  const live = new LiveUpdates({
    native,
    fleet,
    progress: { snapshot: briefsNow, subscribe: subscribeBriefs },
    asks: { snapshot: asksNow, subscribe: subscribeAsks },
    pushVia: () => {
      const push = getPhonePush()?.state();
      return push?.enabled ? push.machineId : null;
    },
    // The alerts' channel first: Android 13 asks only once the app has one.
    permission: async () => {
      await notifier.prepare();
      return (await notifier.request()) === 'granted';
    },
    linking: Linking,
    onTap: (target) => service.tap(target),
  });
  void live.start();
  try {
    loadWidgetModule()?.refresh();
  } catch {
  }
  return live;
}

const subscribeCurrent = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const noSubscribe = () => () => undefined;
const noState = (): LiveState | null => null;

export function useLiveUpdates(): { live: LiveUpdates | null; state: LiveState | null } {
  const live = useSyncExternalStore(subscribeCurrent, getLiveUpdates, getLiveUpdates);
  const read = live?.state ?? noState;
  const state = useSyncExternalStore(live?.subscribe ?? noSubscribe, read, read);
  return { live, state };
}

export type { LiveState } from './controller';
