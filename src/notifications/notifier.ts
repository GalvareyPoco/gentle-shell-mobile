import { Platform } from 'react-native';

import type * as ExpoNotifications from 'expo-notifications';

import { t } from '../i18n';
import { themeNow } from '../theme/store';
import { notificationColor } from './look';

export type Permission = 'granted' | 'denied' | 'undetermined';

/** One notification: its title and state line, and the session it opens. Nothing of the conversation. */
export interface LocalNotification {
  id: string;
  title: string;
  body: string;
  machineId: string;
  sessionId: string;
}

export type TapAnswer = { questionId: string; confirmed: boolean } | { questionId: string; text: string };

export interface TapTarget {
  machineId: string;
  sessionId: string;
  title: string;
  answer?: TapAnswer;
}

export interface Notifier {
  permission(): Promise<Permission>;
  request(): Promise<Permission>;
  prepare(): Promise<void>;
  present(notification: LocalNotification): Promise<void>;
  onTap(listener: (target: TapTarget) => void): () => void;
}

export const CHANNEL_ID = 'sessions';

export const REMINDER_CHANNEL_ID = 'water';

export interface RepeatingNotification {
  id: string;
  title: string;
  body: string;
  everySeconds: number;
}

export interface ReminderNotifier {
  permission(): Promise<Permission>;
  request(): Promise<Permission>;
  prepareReminders(): Promise<void>;
  scheduleRepeating(notification: RepeatingNotification): Promise<void>;
  cancelScheduled(id: string): Promise<void>;
}

const REMINDER_DATA = { reminder: 'water' } as const;

function isReminder(notification: unknown): boolean {
  const data = (notification as { request?: { content?: { data?: unknown } } } | null | undefined)?.request?.content?.data as Record<string, unknown> | null | undefined;
  return data?.reminder === REMINDER_DATA.reminder;
}

/**
 * While the app is open: a session's notification shows; the water reminder doesn't, as the app
 * plays its own show then (one reminder, not two).
 */
function installHandler(N: typeof ExpoNotifications): void {
  N.setNotificationHandler({
    handleNotification: async (notification) =>
      isReminder(notification)
        ? { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }
        : { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false },
  });
}

const ID_LIMIT = 512;

function load(): typeof ExpoNotifications {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-notifications') as typeof ExpoNotifications;
}

function permissionOf(status: { granted: boolean; status: string; canAskAgain: boolean }): Permission {
  if (status.granted) return 'granted';
  if (status.status === 'denied' || !status.canAskAgain) return 'denied';
  return 'undetermined';
}

function targetOf(response: ExpoNotifications.NotificationResponse | null, N: typeof ExpoNotifications): TapTarget | null {
  if (!response || response.actionIdentifier !== N.DEFAULT_ACTION_IDENTIFIER) return null;
  const content = response.notification?.request?.content;
  const data = content?.data as Record<string, unknown> | null | undefined;
  const machineId = data?.machineId;
  const sessionId = data?.sessionId;
  if (typeof machineId !== 'string' || typeof sessionId !== 'string' || !machineId || !sessionId || machineId.length > ID_LIMIT || sessionId.length > ID_LIMIT) return null;
  return { machineId, sessionId, title: typeof content?.title === 'string' ? content.title : '' };
}

export function expoNotifier(): Notifier & ReminderNotifier {
  return {
    async permission() {
      return permissionOf(await load().getPermissionsAsync());
    },
    async request() {
      return permissionOf(await load().requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } }));
    },
    async prepare() {
      const N = load();
      installHandler(N);
      if (Platform.OS === 'android') {
        await N.setNotificationChannelAsync(CHANNEL_ID, { name: t('native.notify.channel'), description: t('native.notify.channel_description'), importance: N.AndroidImportance.HIGH });
      }
    },
    async prepareReminders() {
      const N = load();
      installHandler(N);
      if (Platform.OS === 'android') {
        await N.setNotificationChannelAsync(REMINDER_CHANNEL_ID, { name: t('settings.nav.notifications.water'), description: t('settings.nav.notifications.water.description'), importance: N.AndroidImportance.DEFAULT });
      }
    },
    async scheduleRepeating(n) {
      const N = load();
      const android = Platform.OS === 'android';
      await N.scheduleNotificationAsync({
        identifier: n.id,
        content: { title: n.title, body: n.body, data: { ...REMINDER_DATA }, ...(android ? { color: notificationColor(themeNow().theme) } : {}) },
        trigger: { type: N.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: n.everySeconds, repeats: true, ...(android ? { channelId: REMINDER_CHANNEL_ID } : {}) },
      });
    },
    async cancelScheduled(id) {
      await load().cancelScheduledNotificationAsync(id);
    },
    async present(n) {
      const android = Platform.OS === 'android';
      await load().scheduleNotificationAsync({
        identifier: n.id,
        content: { title: n.title, body: n.body, data: { machineId: n.machineId, sessionId: n.sessionId }, ...(android ? { color: notificationColor(themeNow().theme) } : {}) },
        trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
      });
    },
    onTap(listener) {
      const N = load();
      const first = targetOf(N.getLastNotificationResponse(), N);
      // Taken once: a later start (the app reloaded) doesn't open it again.
      N.clearLastNotificationResponse();
      if (first) listener(first);
      const sub = N.addNotificationResponseReceivedListener((response) => {
        const target = targetOf(response, N);
        if (target) listener(target);
      });
      return () => sub.remove();
    },
  };
}
