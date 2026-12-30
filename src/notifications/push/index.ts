import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { loadUnifiedPushModule } from '../../../modules/gentle-unifiedpush';
import { launchLinks } from '../launchLinks';
import type { PhoneNotifications } from '../service';
import { fetchHttp } from './api';
import { PhonePush, type PushState } from './controller';

let current: PhonePush | null = null;
const listeners = new Set<() => void>();

export function setPhonePush(push: PhonePush | null): void {
  if (current && current !== push) current.stop();
  current = push;
  for (const listener of [...listeners]) listener();
}

export function getPhonePush(): PhonePush | null {
  return current;
}

export function startPhonePush(service: PhoneNotifications): PhonePush | null {
  if (Platform.OS !== 'android') return null;
  const native = loadUnifiedPushModule();
  if (!native) return null;
  const { fleet, storage, notifier } = service.options;
  const push = new PhonePush({
    native,
    storage,
    http: fetchHttp,
    fleet,
    permission: async () => {
      await notifier.prepare();
      return (await notifier.request()) === 'granted';
    },
    linking: launchLinks,
    onTap: (target) => service.tap(target),
  });
  service.setDedupe(push);
  void push.start();
  return push;
}

const subscribeCurrent = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const noSubscribe = () => () => undefined;

export function usePhonePush(): { push: PhonePush | null; state: PushState | null } {
  const push = useSyncExternalStore(subscribeCurrent, getPhonePush, getPhonePush);
  const read = push?.state ?? noState;
  const state = useSyncExternalStore(push?.subscribe ?? noSubscribe, read, read);
  return { push, state };
}

const noState = (): PushState | null => null;

export type { PushError, PushState } from './controller';
