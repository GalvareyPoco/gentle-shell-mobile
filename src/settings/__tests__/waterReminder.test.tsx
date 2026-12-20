import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { setAppHydration } from '../../hydration';
import { HydrationClock, HYDRATION_KEY, REMINDER_NOTIFICATION_ID } from '../../hydration/clock';
import { chooseLanguage } from '../../i18n';
import { MemoryStorage } from '../../machines/store';
import type { Permission, RepeatingNotification, ReminderNotifier } from '../../notifications/notifier';
import { SettingsPageScreen } from '../../screens/SettingsScreen';
import { WaterReminderPage } from '../WaterReminderPage';

let clocks: HydrationClock[] = [];

afterEach(async () => {
  for (const clock of clocks) clock.stop();
  clocks = [];
  await chooseLanguage(new MemoryStorage(), 'en');
});

function notifierWith(permission: Permission, answer: Permission = 'granted') {
  const scheduled = new Map<string, RepeatingNotification>();
  const asked: string[] = [];
  let granted = permission;
  const notifier: ReminderNotifier = {
    permission: async () => granted,
    request: async () => (asked.push('request'), (granted = answer)),
    prepareReminders: async () => void asked.push('prepareReminders'),
    scheduleRepeating: async (n) => void scheduled.set(n.id, n),
    cancelScheduled: async (id) => void scheduled.delete(id),
  };
  return { notifier, scheduled, asked };
}

async function setup(options: { stored?: object; permission?: Permission | 'none'; answer?: Permission } = {}) {
  const storage = new MemoryStorage();
  if (options.stored) await storage.setItem(HYDRATION_KEY, JSON.stringify(options.stored));
  const fake = options.permission === 'none' ? null : notifierWith(options.permission ?? 'granted', options.answer);
  const clock = new HydrationClock({ storage, notifier: fake?.notifier ?? null, foreground: () => true, onForeground: () => () => undefined });
  clocks.push(clock);
  await clock.start();
  await clock.settled();
  await render(<WaterReminderPage clock={clock} />);
  return { clock, storage, ...fake };
}

describe('Settings › Water reminder', () => {
  it('has the desktop’s section, switch, hint, intervals and preview', async () => {
    await setup();
    expect(screen.getByRole('header', { name: 'Water reminder' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Reminder' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByText('Drops fall over the window and fill a glass. The clock starts when the app opens; changing how often keeps counting from then.')).toBeTruthy();
    expect(screen.getByLabelText('Every').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['20 min', '30 min', '45 min', '1 hour', '90 min', '2 hours']);
    expect(screen.getByRole('radio', { name: '1 hour' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByRole('button', { name: 'Show it now' })).toBeTruthy();
  });

  it('changes how often, saved on the phone and rescheduling the notification', async () => {
    const { clock, storage, scheduled } = await setup();
    await act(async () => fireEvent.press(screen.getByRole('radio', { name: '30 min' })));
    await act(async () => clock.settled());
    expect(clock.reminder()).toEqual({ enabled: true, everyMinutes: 30 });
    expect(JSON.parse((await storage.getItem(HYDRATION_KEY))!)).toEqual({ enabled: true, everyMinutes: 30 });
    expect(screen.getByRole('radio', { name: '30 min' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(scheduled!.get(REMINDER_NOTIFICATION_ID)?.everySeconds).toBe(1800);
  });

  it('turns it off: the intervals dim and the notification is cancelled', async () => {
    const { clock, scheduled } = await setup();
    expect(scheduled!.size).toBe(1);
    await act(async () => fireEvent(screen.getByRole('switch', { name: 'Reminder' }), 'press'));
    await act(async () => clock.settled());
    expect(clock.reminder().enabled).toBe(false);
    expect(screen.getByRole('switch', { name: 'Reminder' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByRole('radio', { name: '2 hours' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(scheduled!.size).toBe(0);
  });

  it('“Show it now” plays the show, even while off', async () => {
    const { clock } = await setup({ stored: { enabled: false, everyMinutes: 45 } });
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Show it now' })));
    expect(clock.playing()).toEqual({ run: 1, everyMinutes: 45 });
  });

  it('says the notification for when the app is closed comes with the permission', async () => {
    await setup();
    expect(screen.getByText('When the app is closed')).toBeTruthy();
    expect(screen.getByText(/A notification from this phone at the same interval/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Allow notifications' })).toBeNull();
  });

  it('asks for the permission only when the person allows notifications, then schedules', async () => {
    const { clock, asked, scheduled } = await setup({ permission: 'undetermined' });
    expect(asked!).toEqual([]);
    expect(scheduled!.size).toBe(0);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Allow notifications' })));
    await act(async () => clock.settled());
    expect(asked!.slice(0, 2)).toEqual(['prepareReminders', 'request']);
    expect(scheduled!.get(REMINDER_NOTIFICATION_ID)?.everySeconds).toBe(3600);
    expect(screen.queryByRole('button', { name: 'Allow notifications' })).toBeNull();
  });

  it('says a denial plainly', async () => {
    const { clock } = await setup({ permission: 'undetermined', answer: 'denied' });
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Allow notifications' })));
    await act(async () => clock.settled());
    expect(screen.getByText(/Notifications are blocked for this app/)).toBeTruthy();
  });

  it('says when this build has no notifications', async () => {
    await setup({ permission: 'none' });
    expect(screen.getByText(/the reminder shows only while the app is open/)).toBeTruthy();
  });

  it('speaks Spanish with the desktop’s words', async () => {
    await chooseLanguage(new MemoryStorage(), 'es');
    await setup();
    expect(screen.getByRole('header', { name: 'Recordatorio de agua' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Recordatorio' })).toBeTruthy();
    expect(screen.getByLabelText('Cada').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel)).toEqual(['20 min', '30 min', '45 min', '1 hora', '90 min', '2 horas']);
    expect(screen.getByRole('button', { name: 'Mostrarlo ahora' })).toBeTruthy();
    expect(screen.getByText('Las gotas caen sobre la ventana y llenan un vaso. El reloj arranca cuando abres la app; cambiar la frecuencia sigue contando desde ahí.')).toBeTruthy();
  });

  it('is the page Settings opens for `water`, on the app’s clock', async () => {
    const clock = new HydrationClock({ storage: new MemoryStorage(), notifier: null, foreground: () => true, onForeground: () => () => undefined });
    clocks.push(clock);
    await clock.start();
    setAppHydration(clock);
    try {
      await render(<SettingsPageScreen page="water" demo={false} />);
      expect(screen.getByRole('header', { name: 'Water reminder' })).toBeTruthy();
      await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Show it now' })));
      expect(clock.playing()?.run).toBe(1);
    } finally {
      setAppHydration(null);
    }
  });
});
