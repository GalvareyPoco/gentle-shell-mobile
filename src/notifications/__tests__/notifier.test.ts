import { Platform } from 'react-native';

import { blend, contrast, parseTheme } from '../../theme/palette';
import { themeChanged } from '../../theme/store';
import { DEFAULT_THEME, THEMES } from '../../theme/themes';
import { liveColors, notificationColor, pillColor } from '../look';
import { CHANNEL_ID, expoNotifier, REMINDER_CHANNEL_ID } from '../notifier';

jest.mock('expo-notifications', () => {
  const listeners: ((response: unknown) => void)[] = [];
  return {
    AndroidImportance: { HIGH: 6, DEFAULT: 3 },
    SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
    cancelScheduledNotificationAsync: jest.fn(async () => undefined),
    DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(async () => null),
    scheduleNotificationAsync: jest.fn(async () => 'id'),
    getPermissionsAsync: jest.fn(),
    requestPermissionsAsync: jest.fn(),
    getLastNotificationResponse: jest.fn(() => null),
    clearLastNotificationResponse: jest.fn(),
    addNotificationResponseReceivedListener: jest.fn((listener: (response: unknown) => void) => {
      listeners.push(listener);
      return { remove: () => listeners.splice(listeners.indexOf(listener), 1) };
    }),
    getDevicePushTokenAsync: jest.fn(),
    getExpoPushTokenAsync: jest.fn(),
    setAutoServerRegistrationEnabledAsync: jest.fn(),
    __respond: (response: unknown) => listeners.forEach((l) => l(response)),
  };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const N = require('expo-notifications') as Record<string, jest.Mock> & { __respond(response: unknown): void };


const response = (data: unknown, actionIdentifier = 'expo.modules.notifications.actions.DEFAULT') => ({
  actionIdentifier,
  notification: { request: { identifier: 'm1/a', content: { title: 'Fix', body: 'Needs you · mac', data } } },
});

afterEach(() => {
  jest.clearAllMocks();
  expect(N.getDevicePushTokenAsync).not.toHaveBeenCalled();
  expect(N.getExpoPushTokenAsync).not.toHaveBeenCalled();
  expect(N.setAutoServerRegistrationEnabledAsync).not.toHaveBeenCalled();
});

describe('expoNotifier', () => {
  it('prepares the Android channel and shows notifications while the app is open', async () => {
    const os = Platform.OS;
    Platform.OS = 'android';
    try {
      await expoNotifier().prepare();
    } finally {
      Platform.OS = os;
    }
    expect(N.setNotificationChannelAsync).toHaveBeenCalledWith(CHANNEL_ID, expect.objectContaining({ name: 'Sessions', importance: 6 }));
    const handler = N.setNotificationHandler.mock.calls[0][0] as { handleNotification(): Promise<Record<string, boolean>> };
    await expect(handler.handleNotification()).resolves.toMatchObject({ shouldShowBanner: true, shouldShowList: true, shouldSetBadge: false });
  });

  it('shows a notification at once, replacing the session’s last one, carrying only its title, state line and route', async () => {
    const os = Platform.OS;
    Platform.OS = 'android';
    try {
      await expoNotifier().present({ id: 'm1/a', title: 'Fix', body: 'Needs you · mac', machineId: 'm1', sessionId: 'a' });
    } finally {
      Platform.OS = os;
    }
    expect(N.scheduleNotificationAsync).toHaveBeenCalledWith({
      identifier: 'm1/a',
      content: { title: 'Fix', body: 'Needs you · mac', data: { machineId: 'm1', sessionId: 'a' }, color: '#f095c8' },
      trigger: { channelId: CHANNEL_ID },
    });
  });

  it.each(THEMES.map((t) => [t.name, t] as const))('on Android, tints the notification with the active theme’s accent: %s', async (name, file) => {
    const os = Platform.OS;
    Platform.OS = 'android';
    themeChanged({ theme: name, light: false, glass: false });
    try {
      await expoNotifier().present({ id: 'm1/a', title: 'Fix', body: 'Needs you · mac', machineId: 'm1', sessionId: 'a' });
    } finally {
      Platform.OS = os;
      themeChanged({ theme: '', light: false, glass: false });
    }
    expect(notificationColor(name)).toBe(parseTheme(file).accent.toLowerCase());
    expect(N.scheduleNotificationAsync.mock.calls[0][0].content.color).toBe(notificationColor(name));
  });

  it('gives the live pill the scene’s colour where one is vivid enough behind white text, else the accent', () => {
    expect(pillColor('Koi Pond')).toBe('#2f8070');
    expect(pillColor('Honu Lagoon')).toBe('#1d7ad8');
    expect(pillColor('Sakura Dusk')).toBe('#8c4a5e');
    for (const name of ['Aurora', 'Cloud Drift', 'Moonlit', 'Gentle', 'Studio Light', 'No Such Theme']) expect(pillColor(name)).toBe(notificationColor(name));
  });

  it('gives each state of the live bar the theme’s own colour, as #rrggbb', () => {
    for (const theme of THEMES) {
      const roles = parseTheme(theme);
      const { colorNeeds, colorFailed, colorWorking, colorDone } = liveColors(theme.name);
      expect([colorNeeds, colorFailed, colorWorking, colorDone]).toEqual([roles.warning, roles.danger, roles.accent, roles.success].map((c) => c.toLowerCase()));
      for (const color of Object.values(liveColors(theme.name))) expect(color).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(liveColors('No Such Theme')).toEqual(liveColors(DEFAULT_THEME));
  });

  it.each(THEMES.map((t) => t.name))('gives the pill that needs you the theme’s warning, darkened only as much as white text needs: %s', (name) => {
    const { colorNeeds, colorNeedsPill } = liveColors(name);
    const steps = Array.from({ length: 101 }, (_, i) => blend(colorNeeds, '#000000', i / 100).toLowerCase());
    expect(contrast(colorNeedsPill, '#FFFFFF')).toBeGreaterThanOrEqual(4);
    expect(colorNeedsPill).toBe(steps.find((color) => contrast(color, '#FFFFFF') >= 4));
  });

  it('falls back to the default theme’s accent for a theme it does not know', () => {
    expect(notificationColor('No Such Theme')).toBe('#f095c8');
  });

  it('on iOS, at once with no channel', async () => {
    const os = Platform.OS;
    Platform.OS = 'ios';
    try {
      await expoNotifier().present({ id: 'm1/a', title: 'Fix', body: 'Finished · mac', machineId: 'm1', sessionId: 'a' });
    } finally {
      Platform.OS = os;
    }
    expect(N.scheduleNotificationAsync.mock.calls[0][0].trigger).toBeNull();
    expect(N.scheduleNotificationAsync.mock.calls[0][0].content.color).toBeUndefined();
  });

  it.each([
    [{ granted: true, status: 'granted', canAskAgain: true }, 'granted'],
    [{ granted: false, status: 'denied', canAskAgain: false }, 'denied'],
    [{ granted: false, status: 'undetermined', canAskAgain: true }, 'undetermined'],
    [{ granted: false, status: 'undetermined', canAskAgain: false }, 'denied'],
  ])('reads %j as %s', async (status, permission) => {
    N.getPermissionsAsync.mockResolvedValueOnce(status);
    await expect(expoNotifier().permission()).resolves.toBe(permission);
  });

  it('asks for alerts and sounds only; a refusal is denied', async () => {
    N.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, status: 'denied', canAskAgain: false });
    await expect(expoNotifier().request()).resolves.toBe('denied');
    expect(N.requestPermissionsAsync).toHaveBeenCalledWith({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
    N.requestPermissionsAsync.mockResolvedValueOnce({ granted: true, status: 'granted', canAskAgain: true });
    await expect(expoNotifier().request()).resolves.toBe('granted');
  });

  it('prepares the water reminder’s own Android channel, with the desktop’s page name', async () => {
    const os = Platform.OS;
    Platform.OS = 'android';
    try {
      await expoNotifier().prepareReminders();
    } finally {
      Platform.OS = os;
    }
    expect(N.setNotificationChannelAsync).toHaveBeenCalledWith(REMINDER_CHANNEL_ID, { name: 'Water reminder', description: 'A reminder to drink water', importance: 3 });
    expect(N.setNotificationHandler).toHaveBeenCalledTimes(1);
  });

  it('never shows a water reminder while the app is open, and still shows a session’s', async () => {
    await expoNotifier().prepareReminders();
    await expoNotifier().prepare();
    for (const call of N.setNotificationHandler.mock.calls) {
      const handler = call[0] as { handleNotification(n: unknown): Promise<Record<string, boolean>> };
      const of = (data: unknown) => ({ request: { identifier: 'x', content: { title: 't', body: 'b', data } } });
      await expect(handler.handleNotification(of({ reminder: 'water' }))).resolves.toEqual({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false });
      await expect(handler.handleNotification(of({ machineId: 'm1', sessionId: 'a' }))).resolves.toEqual({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false });
    }
  });

  it('schedules the water reminder repeating at its interval on its channel, carrying nothing but its kind', async () => {
    const os = Platform.OS;
    Platform.OS = 'android';
    try {
      await expoNotifier().scheduleRepeating({ id: 'water-reminder', title: 'Time for some water', body: 'A glass now, and another in 1 hour.', everySeconds: 3600 });
    } finally {
      Platform.OS = os;
    }
    expect(N.scheduleNotificationAsync).toHaveBeenCalledWith({
      identifier: 'water-reminder',
      content: { title: 'Time for some water', body: 'A glass now, and another in 1 hour.', data: { reminder: 'water' }, color: '#f095c8' },
      trigger: { type: 'timeInterval', seconds: 3600, repeats: true, channelId: REMINDER_CHANNEL_ID },
    });
  });

  it('on iOS, schedules it with no channel or colour, and cancels it by its id', async () => {
    const os = Platform.OS;
    Platform.OS = 'ios';
    try {
      await expoNotifier().scheduleRepeating({ id: 'water-reminder', title: 'T', body: 'B', everySeconds: 1200 });
    } finally {
      Platform.OS = os;
    }
    expect(N.scheduleNotificationAsync.mock.calls[0][0]).toEqual({ identifier: 'water-reminder', content: { title: 'T', body: 'B', data: { reminder: 'water' } }, trigger: { type: 'timeInterval', seconds: 1200, repeats: true } });
    await expoNotifier().cancelScheduled('water-reminder');
    expect(N.cancelScheduledNotificationAsync).toHaveBeenCalledWith('water-reminder');
  });

  it('hears taps as session routes, the one that opened the app first, and ignores what isn’t one', () => {
    N.getLastNotificationResponse.mockReturnValueOnce(response({ machineId: 'm1', sessionId: 'z' }));
    const taps: unknown[] = [];
    const stop = expoNotifier().onTap((target) => taps.push(target));
    expect(N.clearLastNotificationResponse).toHaveBeenCalled();
    N.__respond(response({ machineId: 'm1', sessionId: 'a' }));
    N.__respond(response({ machineId: 'm1' }));
    N.__respond(response({ machineId: 1, sessionId: 'a' }));
    N.__respond(response(null));
    N.__respond(response({ machineId: 'm1', sessionId: 'a' }, 'other-action'));
    stop();
    N.__respond(response({ machineId: 'm1', sessionId: 'b' }));
    expect(taps).toEqual([
      { machineId: 'm1', sessionId: 'z', title: 'Fix' },
      { machineId: 'm1', sessionId: 'a', title: 'Fix' },
    ]);
  });
});
