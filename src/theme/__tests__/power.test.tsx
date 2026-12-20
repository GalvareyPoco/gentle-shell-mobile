import { act, render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { lastWebView, pageMessage } from '../../testing/webviewMock';
import { applyAppearance, DEFAULT_APPEARANCE, type Appearance } from '../appearance';
import { eased, forgetPower, powerOf, usePower, type Power } from '../power';
import { SceneBackdrop } from '../SceneBackdrop';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));

const mockBattery = {
  state: 3,
  low: false,
  onState: [] as ((e: { batteryState: number }) => void)[],
  onLow: [] as ((e: { lowPowerMode: boolean }) => void)[],
  removed: 0,
};
jest.mock('expo-battery', () => ({
  BatteryState: { UNKNOWN: 0, UNPLUGGED: 1, CHARGING: 2, FULL: 3, NOT_CHARGING: 4 },
  getPowerStateAsync: async () => ({ batteryLevel: 0.5, batteryState: mockBattery.state, lowPowerMode: mockBattery.low }),
  addBatteryStateListener: (fn: (e: { batteryState: number }) => void) => {
    mockBattery.onState.push(fn);
    return { remove: () => void mockBattery.removed++ };
  },
  addLowPowerModeListener: (fn: (e: { lowPowerMode: boolean }) => void) => {
    mockBattery.onLow.push(fn);
    return { remove: () => void mockBattery.removed++ };
  },
}));

const UNPLUGGED = 1;
const CHARGING = 2;
const FULL = 3;

beforeEach(() => {
  Object.assign(mockBattery, { state: FULL, low: false, onState: [], onLow: [], removed: 0 });
  forgetPower();
});
afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

function lastSet() {
  const calls = lastWebView().injected.filter((c) => c.startsWith('window.__gn'));
  const last = calls[calls.length - 1];
  return last ? JSON.parse(/window\.__gn\((.*)\);true;$/.exec(last)![1]) : null;
}
const pageSettings = () => JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(lastWebView().props.source.html as string)![1]);

async function scene(appearance: Partial<Appearance> = {}) {
  applyAppearance({ ...DEFAULT_APPEARANCE, ...appearance });
  const view = await render(<SceneBackdrop scene="aurora" />);
  await act(async () => undefined);
  return view;
}
const ready = () => act(async () => pageMessage({ type: 'ready', scene: 'aurora' }));
const plug = (batteryState: number) => act(async () => mockBattery.onState.forEach((fn) => fn({ batteryState })));
const saver = (lowPowerMode: boolean) => act(async () => mockBattery.onLow.forEach((fn) => fn({ lowPowerMode })));

describe('the power rules (mod.rs eased)', () => {
  it('on battery (unplugged) every chosen pace runs as chosen: no drop to Calm on the phone', () => {
    for (const m of ['fluid', 'smooth', 'calm', 'still'] as const) expect(eased(m, 'battery')).toBe(m);
  });

  it('saving power holds every scene still', () => {
    for (const m of ['fluid', 'smooth', 'calm', 'still'] as const) expect(eased(m, 'saving')).toBe('still');
  });

  it('plugged in, the chosen pace runs', () => {
    for (const m of ['fluid', 'smooth', 'calm', 'still'] as const) expect(eased(m, 'plugged')).toBe(m);
  });

  it('reads expo-battery’s state as power.rs does: saving first, then unplugged is battery, anything else plugged', () => {
    expect(powerOf({ batteryState: UNPLUGGED, lowPowerMode: true })).toBe('saving');
    expect(powerOf({ batteryState: CHARGING, lowPowerMode: true })).toBe('saving');
    expect(powerOf({ batteryState: UNPLUGGED, lowPowerMode: false })).toBe('battery');
    for (const s of [0, CHARGING, FULL, 4]) expect(powerOf({ batteryState: s, lowPowerMode: false })).toBe('plugged');
    expect(powerOf(undefined)).toBe('plugged');
    expect(powerOf({})).toBe('plugged');
  });
});

describe('usePower', () => {
  function Shows() {
    return <Text testID="power">{usePower()}</Text>;
  }
  it('reads the state at mount, follows its changes and stops listening when unmounted', async () => {
    mockBattery.state = UNPLUGGED;
    const view = await render(<Shows />);
    await act(async () => undefined);
    const shown = () => view.getByTestId('power').props.children as Power;
    expect(shown()).toBe('battery');
    await plug(CHARGING);
    expect(shown()).toBe('plugged');
    await saver(true);
    expect(shown()).toBe('saving');
    await saver(false);
    await plug(UNPLUGGED);
    expect(shown()).toBe('battery');
    await view.unmount();
    expect(mockBattery.removed).toBe(2);
  });
});

describe('the scene’s pace follows the power state', () => {
  it('unplugged, a Smooth scene keeps Smooth; charging and unplugging again keep it', async () => {
    mockBattery.state = UNPLUGGED;
    await scene({ sceneMotion: 'smooth' });
    expect(pageSettings()).toMatchObject({ motion: 'smooth' });
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    await plug(CHARGING);
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
    await plug(UNPLUGGED);
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
  });

  it('unplugged, a Fluid scene keeps Fluid, and a page made again then (a new theme) is made at Fluid', async () => {
    mockBattery.state = UNPLUGGED;
    const first = await scene({ sceneMotion: 'fluid' });
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'fluid', moving: true });
    await first.unmount();
    await scene({ sceneMotion: 'fluid' });
    expect(pageSettings()).toMatchObject({ motion: 'fluid' });
    await ready();
    await plug(FULL);
    expect(lastSet()).toEqual({ type: 'set', motion: 'fluid', moving: true });
  });

  it('unplugged with battery saver on, the scene is still; saver off restores the chosen pace', async () => {
    mockBattery.state = UNPLUGGED;
    mockBattery.low = true;
    await scene({ sceneMotion: 'smooth' });
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'still', moving: false });
    await saver(false);
    expect(lastSet()).toEqual({ type: 'set', motion: 'smooth', moving: true });
  });

  it('saving power holds the scene still, whatever is chosen; turning it off restores the pace', async () => {
    await scene({ sceneMotion: 'fluid' });
    await ready();
    expect(lastSet()).toEqual({ type: 'set', motion: 'fluid', moving: true });
    await saver(true);
    expect(lastSet()).toEqual({ type: 'set', motion: 'still', moving: false });
    await saver(false);
    expect(lastSet()).toEqual({ type: 'set', motion: 'fluid', moving: true });
  });

  it('the chosen pace is kept in the settings: only what runs is eased', async () => {
    mockBattery.low = true;
    await scene({ sceneMotion: 'fluid' });
    await ready();
    expect(lastSet()).toMatchObject({ motion: 'still' });
    const { current } = jest.requireActual('../appearance') as typeof import('../appearance');
    expect(current.appearance.sceneMotion).toBe('fluid');
  });
});
