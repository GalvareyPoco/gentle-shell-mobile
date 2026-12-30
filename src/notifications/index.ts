import { useSyncExternalStore } from 'react';

import { startLiveActivities, stopLiveActivities } from '../liveActivity';
import { setLiveUpdates, startLiveUpdates } from './live';
import { setPhonePush, startPhonePush } from './push';
import { ALL_KINDS, type NotificationsState, type PhoneNotifications } from './service';

let current: PhoneNotifications | null = null;
const listeners = new Set<() => void>();

export function setPhoneNotifications(service: PhoneNotifications | null): void {
  if (current !== service) {
    if (current) current.stop();
    current = service;
    setPhonePush(service ? startPhonePush(service) : null);
    setLiveUpdates(service ? startLiveUpdates(service) : null);
    if (service) startLiveActivities({ fleet: service.options.fleet });
    else stopLiveActivities();
  }
  for (const listener of [...listeners]) listener();
}

export function getPhoneNotifications(): PhoneNotifications | null {
  return current;
}

const subscribeCurrent = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const OFF: NotificationsState = { enabled: false, denied: false, busy: false, error: null, kinds: ALL_KINDS };
const noState = () => OFF;
const noSubscribe = () => () => undefined;

export function usePhoneNotifications(): { service: PhoneNotifications | null; state: NotificationsState } {
  const service = useSyncExternalStore(subscribeCurrent, getPhoneNotifications, getPhoneNotifications);
  const state = useSyncExternalStore(service?.subscribe ?? noSubscribe, service?.state ?? noState, service?.state ?? noState);
  return { service, state };
}

export type { NotificationsState } from './service';
export type { TapTarget } from './notifier';
