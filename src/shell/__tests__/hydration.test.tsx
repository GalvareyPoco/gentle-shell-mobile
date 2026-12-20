import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import { HydrationClock } from '../../hydration/clock';
import { DURATION, GLASS_ROWS } from '../../hydration/drops';
import { setAppHydration } from '../../hydration';
import { WaterReminderLayer } from '../../hydration/WaterReminder';
import { MemoryStorage } from '../../machines/store';
import { chooseLanguage } from '../../i18n';
import { forgetPower } from '../../theme/power';
import { marksFleet, mountShell } from '../testShell';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated'), useReducedMotion: jest.fn(() => false) }));
const mockBattery = { low: false };
jest.mock('expo-battery', () => ({
  getPowerStateAsync: async () => ({ batteryLevel: 0.5, batteryState: 2, lowPowerMode: mockBattery.low }),
  addBatteryStateListener: () => ({ remove: () => undefined }),
  addLowPowerModeListener: () => ({ remove: () => undefined }),
}));
const reducedMotion = Reanimated.useReducedMotion as jest.Mock;
/** The layer is hidden from accessibility, so the queries look for hidden elements. */
const HIDDEN = { includeHiddenElements: true };

let clocks: HydrationClock[] = [];

async function clockOn() {
  const clock = new HydrationClock({ storage: new MemoryStorage(), notifier: null, foreground: () => true, onForeground: () => () => undefined });
  clocks.push(clock);
  await clock.start();
  return clock;
}

afterEach(async () => {
  for (const clock of clocks) clock.stop();
  clocks = [];
  setAppHydration(null);
  reducedMotion.mockReturnValue(false);
  mockBattery.low = false;
  forgetPower();
  await chooseLanguage(new MemoryStorage(), 'en');
  jest.useRealTimers();
});

describe('the water reminder’s show', () => {
  it('draws nothing until it plays, then rains into the glass on the card, without touches or focus, and ends after 6 s', async () => {
    jest.useFakeTimers();
    const clock = await clockOn();
    await render(<WaterReminderLayer clock={clock} />);
    expect(screen.queryByTestId('water-reminder', HIDDEN)).toBeNull();
    await act(async () => clock.show());
    const layer = screen.getByTestId('water-reminder', HIDDEN);
    expect(layer.props.pointerEvents).toBe('none');
    expect(layer.props.accessibilityElementsHidden).toBe(true);
    expect(layer.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(layer.props.focusable).toBe(false);
    expect(StyleSheet.flatten(layer.props.style)).toMatchObject({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 });
    expect(screen.getByTestId('water-rain', HIDDEN)).toBeTruthy();
    expect(screen.getAllByTestId('water-drop', HIDDEN)).toHaveLength(28);
    expect(screen.getByTestId('water-card', HIDDEN)).toBeTruthy();
    expect(screen.getAllByTestId('water-glass-row', HIDDEN)).toHaveLength(GLASS_ROWS - 2);
    expect(screen.getByText('Time for some water', HIDDEN)).toBeTruthy();
    expect(screen.getByText('A glass now, and another in 1 hour.', HIDDEN)).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(DURATION - 1));
    expect(screen.queryByTestId('water-reminder', HIDDEN)).not.toBeNull();
    await act(async () => jest.advanceTimersByTime(1));
    expect(screen.queryByTestId('water-reminder', HIDDEN)).toBeNull();
  });

  it('says the interval it was set to, in the language chosen', async () => {
    const clock = await clockOn();
    await clock.set({ enabled: true, everyMinutes: 120 });
    await chooseLanguage(new MemoryStorage(), 'es');
    await render(<WaterReminderLayer clock={clock} />);
    await act(async () => clock.show());
    expect(screen.getByText('Es hora de tomar agua', HIDDEN)).toBeTruthy();
    expect(screen.getByText('Un vaso ahora, y otro en 2 horas.', HIDDEN)).toBeTruthy();
  });

  it.each([
    ['the system’s reduced motion', () => reducedMotion.mockReturnValue(true)],
    ['power saving', () => (mockBattery.low = true)],
  ])('under %s shows only the card, its glass already full, and still ends', async (_, still) => {
    jest.useFakeTimers();
    still();
    const clock = await clockOn();
    await render(<WaterReminderLayer clock={clock} />);
    await act(async () => undefined);
    await act(async () => clock.show());
    expect(screen.getByTestId('water-card', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('water-rain', HIDDEN)).toBeNull();
    expect(screen.queryAllByTestId('water-drop', HIDDEN)).toHaveLength(0);
    const rows = screen.getAllByTestId('water-glass-row', HIDDEN);
    expect(rows).toHaveLength(GLASS_ROWS - 2);
    // Full from the start: every row of water shows, the top one in the glint.
    expect(rows.map((r) => r.props.opacity)).toEqual(rows.map(() => 1));
    await act(async () => jest.advanceTimersByTime(DURATION));
    expect(screen.queryByTestId('water-reminder', HIDDEN)).toBeNull();
  });
});

describe('the shell', () => {
  jest.setTimeout(20_000);

  it('mounts the water reminder over the whole app, above its content', async () => {
    const clock = await clockOn();
    setAppHydration(clock);
    const fleet = await marksFleet();
    try {
      await mountShell(fleet.fleet);
      expect(screen.queryByTestId('water-reminder', HIDDEN)).toBeNull();
      await act(async () => clock.show());
      const layer = screen.getByTestId('water-reminder', HIDDEN);
      expect(layer.props.pointerEvents).toBe('none');
      // Drawn after everything else in the shell's frame: above the content.
      const siblings = layer.parent?.children ?? [];
      expect(siblings[siblings.length - 1]).toBe(layer);
    } finally {
      await act(async () => fleet.stop());
    }
  });
});
