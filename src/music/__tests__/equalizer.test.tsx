import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type AppStateStatus } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { MemoryStorage } from '../../machines/store';
import { RelayRequestError } from '../../relay/client';
import { setStyle } from '../../theme/appearance';
import { forgetPower } from '../../theme/power';
import { FakeClock } from '../../testing/fakeClock';
import { pump } from '../../testing/relayHarness';
import { fakeTimeHere } from '../../testing/fakeTimeHere';
import { fakeAppState, type FakeAppState } from '../../ui/testKeyboard';
import { BUTTON_BARS, EQ_BARS, EQ_H, barLevel } from '../equalizer';
import { PLAYER, fakeMusicHost, type FakeMusicHost } from '../fakeMusicHost';
import { MusicButton } from '../MusicButton';

jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated'), useReducedMotion: jest.fn(() => false) }));
const reducedMotion = Reanimated.useReducedMotion as jest.Mock;

const mockBattery = { low: false };
jest.mock('expo-battery', () => ({
  BatteryState: { UNKNOWN: 0, UNPLUGGED: 1, CHARGING: 2, FULL: 3, NOT_CHARGING: 4 },
  getPowerStateAsync: async () => ({ batteryLevel: 0.5, batteryState: 3, lowPowerMode: mockBattery.low }),
  addBatteryStateListener: () => ({ remove: () => undefined }),
  addLowPowerModeListener: () => ({ remove: () => undefined }),
}));

/** The equalizer's well is hidden from accessibility. */
const HIDDEN = { includeHiddenElements: true };
const PAUSED = '{"ok": true, "running": true, "playing": false, "volume": 80, "name": "Cafe Rain", "genre": "jazz", "mood": "rainy cafe"}';

// The bars move on Reanimated's frames: Jest's timers run them.
fakeTimeHere();

let app: FakeAppState;
beforeEach(() => {
  app = fakeAppState();
  mockBattery.low = false;
  forgetPower();
  reducedMotion.mockReturnValue(false);
});
afterEach(async () => {
  app.restore();
  await setStyle(new MemoryStorage(), { sceneMotion: 'smooth' });
});


async function advance(ms: number) {
  await act(async () => void jest.advanceTimersByTime(ms));
}

/** A bar's height now: its animated style's when it has one, else its style's. */
function heightOf(el: { props: Record<string, unknown> }): number {
  const animated = (el.props.jestAnimatedStyle as { value?: { height?: number } } | undefined)?.value?.height;
  if (typeof animated === 'number') return animated;
  return StyleSheet.flatten(el.props.style as never)?.height as number;
}
const eqHeights = () => screen.queryAllByTestId('music-eq-bar', HIDDEN).map(heightOf);
const buttonHeights = () => screen.queryAllByTestId('music-button-bar', HIDDEN).map(heightOf);
const restingShape = () => Array.from({ length: EQ_BARS }, (_, i) => 3 + barLevel(i, 0) * (EQ_H - 3));

async function show(host: FakeMusicHost = fakeMusicHost(), open = true, machine?: string) {
  const view = await render(<MusicButton client={host} top={0} clock={new FakeClock()} machine={machine} />);
  await pump();
  if (open) {
    await fireEvent.press(screen.getByLabelText('Music'));
    await pump();
  }
  return view;
}

function paused(): FakeMusicHost {
  const host = fakeMusicHost();
  host.answer = (argv) => (argv[0] === PLAYER ? PAUSED : new RelayRequestError('program not found', 'host'));
  return host;
}

describe('the player’s equalizer (view.rs `render_equalizer`)', () => {
  it('has the desktop’s 34 bars and moves while the piece plays and the popover is open', async () => {
    await show();
    const first = eqHeights();
    expect(first).toHaveLength(EQ_BARS);
    await advance(400);
    const second = eqHeights();
    expect(second).toHaveLength(EQ_BARS);
    expect(second).not.toEqual(first);
    await advance(400);
    expect(eqHeights()).not.toEqual(second);
    for (const h of eqHeights()) {
      expect(h).toBeGreaterThanOrEqual(3);
      expect(h).toBeLessThanOrEqual(EQ_H);
    }
  });

  it('is not there, and so not moving, while the popover is closed', async () => {
    await show(fakeMusicHost(), false);
    expect(eqHeights()).toEqual([]);
    await fireEvent.press(screen.getByLabelText('Music'));
    await pump();
    expect(eqHeights()).toHaveLength(EQ_BARS);
    // The popover's island carries the same label; the ♪ button closes it.
    await fireEvent.press(screen.getByTestId('music-button'));
    await pump();
    expect(eqHeights()).toEqual([]);
  });

  it('rests low and still when paused, and the ♪ button shows its note', async () => {
    await show(paused());
    const first = eqHeights();
    expect(first).toEqual(Array.from({ length: EQ_BARS }, () => 3 + 0.08 * (EQ_H - 3)));
    await advance(1000);
    expect(eqHeights()).toEqual(first);
    expect(buttonHeights()).toEqual([]);
  });

  it('settles to the still shape when the piece pauses', async () => {
    const host = fakeMusicHost();
    await show(host);
    await advance(400);
    host.answer = (argv) => (argv[0] === PLAYER ? PAUSED : new RelayRequestError('program not found', 'host'));
    await fireEvent.press(screen.getByLabelText('Pause'));
    await pump();
    const now = eqHeights();
    expect(now).toEqual(Array.from({ length: EQ_BARS }, () => 3 + 0.08 * (EQ_H - 3)));
    await advance(1000);
    expect(eqHeights()).toEqual(now);
  });

  it('holds the playing shape at t = 0 with reduced motion', async () => {
    reducedMotion.mockReturnValue(true);
    await show();
    expect(eqHeights().map((h) => +h.toFixed(4))).toEqual(restingShape().map((h) => +h.toFixed(4)));
    await advance(1000);
    expect(eqHeights().map((h) => +h.toFixed(4))).toEqual(restingShape().map((h) => +h.toFixed(4)));
    expect(buttonHeights()).toEqual([...BUTTON_BARS]);
    await advance(1000);
    expect(buttonHeights()).toEqual([...BUTTON_BARS]);
  });

  it('holds still with the motion setting at Still', async () => {
    await setStyle(new MemoryStorage(), { sceneMotion: 'still' });
    await show();
    const first = eqHeights();
    await advance(1000);
    expect(eqHeights()).toEqual(first);
    expect(buttonHeights()).toEqual([...BUTTON_BARS]);
  });

  it('holds still while the phone saves power', async () => {
    mockBattery.low = true;
    await show();
    const first = eqHeights();
    await advance(1000);
    expect(eqHeights()).toEqual(first);
  });

  it('stops in the background and moves again back in the foreground', async () => {
    await show();
    await app.set('background' as AppStateStatus);
    const first = eqHeights();
    const button = buttonHeights();
    await advance(1000);
    expect(eqHeights()).toEqual(first);
    expect(buttonHeights()).toEqual(button);
    await app.set('active' as AppStateStatus);
    const back = eqHeights();
    await advance(400);
    expect(eqHeights()).not.toEqual(back);
  });

  it('leaves no timer once unmounted', async () => {
    // A first render leaves one timer of the test environment's own, moving or not (a paused,
    // closed player leaves it too); count from after it.
    const warm = await show(paused(), false);
    await act(async () => warm.unmount());
    await advance(200);
    const base = jest.getTimerCount();
    const view = await show();
    await advance(400);
    expect(jest.getTimerCount()).toBeGreaterThan(base);
    await act(async () => view.unmount());
    // Reanimated's own frame timers drain within a frame or two; the bars' clocks must not outlive them.
    await advance(200);
    expect(jest.getTimerCount()).toBeLessThanOrEqual(base);
    await advance(5000);
    expect(jest.getTimerCount()).toBeLessThanOrEqual(base);
  });
});

describe('where the music plays (it stays on the machine for now)', () => {
  it('says which machine plays it, in English and Spanish', async () => {
    const view = await show(fakeMusicHost(), true, 'atlas');
    expect(screen.getByText('Playing on atlas')).toBeTruthy();
    await act(async () => view.unmount());
    await act(async () => setLanguageForTest('es'));
    try {
      const host = fakeMusicHost();
      await render(<MusicButton client={host} top={0} clock={new FakeClock()} machine="atlas" />);
      await pump();
      await fireEvent.press(screen.getByTestId('music-button'));
      await pump();
      expect(screen.getByText('Suena en atlas')).toBeTruthy();
    } finally {
      await act(async () => resetLanguageForTest());
    }
  });

  it('says it also before the player starts, and says nothing without a machine name', async () => {
    const host = fakeMusicHost();
    host.answer = (argv) => (argv[0] === PLAYER ? '{"ok": true, "running": false}' : new RelayRequestError('program not found', 'host'));
    const view = await show(host, true, 'atlas');
    expect(screen.getByText('Playing on atlas')).toBeTruthy();
    await act(async () => view.unmount());
    await show(fakeMusicHost(), true);
    expect(screen.queryByText(/Playing on/)).toBeNull();
  });
});

describe('the ♪ button’s bars (view.rs `MusicTrigger`)', () => {
  it('stay still at 6, 11 and 8 while the music plays, like the desktop title bar', async () => {
    await show(fakeMusicHost(), false);
    const first = buttonHeights();
    expect(first).toEqual([...BUTTON_BARS]);
    await advance(300);
    expect(buttonHeights()).toEqual(first);
  });

});
