import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';

import { fakeTimeHere } from '../../../../testing/fakeTimeHere';
import { VoiceLevels } from '../../../../voice/levels';
import { barCount, loudness, MAX_BARS, VoiceWaveform, type WaveformPhase } from '../VoiceWaveform';

jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated'), useReducedMotion: jest.fn(() => false) }));
const reducedMotion = Reanimated.useReducedMotion as jest.Mock;

fakeTimeHere();
beforeEach(() => reducedMotion.mockReturnValue(false));

const HIDDEN = { includeHiddenElements: true };
const WIDE = 2000;

const advance = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

interface BarStyle {
  opacity: number;
  transform: { scaleY: number }[];
}
const bars = () =>
  screen.queryAllByTestId('voice-bar', HIDDEN).map((el) => {
    const animated = (el.props.jestAnimatedStyle as { value: BarStyle }).value;
    return { ...animated, scale: animated.transform[0]!.scaleY };
  });
const scales = () => bars().map((bar) => bar.scale);
const tallest = () => Math.max(...scales());

async function show(phase: WaveformPhase = 'listening', width = WIDE) {
  const levels = new VoiceLevels();
  const view = await render(<VoiceWaveform levels={levels} phase={phase} />);
  await fireEvent(screen.getByTestId('voice-waveform', HIDDEN), 'layout', { nativeEvent: { layout: { width, height: 28, x: 0, y: 0 } } });
  await advance(50);
  const say = async (...values: number[]) => {
    for (const value of values) {
      await act(async () => levels.push(value));
      await advance(80);
    }
  };
  const turn = (next: WaveformPhase) => view.rerender(<VoiceWaveform levels={levels} phase={next} />);
  return { levels, view, say, turn };
}

it('draws as many bars as fit, up to a cap', async () => {
  expect(barCount(0)).toBe(0);
  expect(barCount(200)).toBeGreaterThan(25);
  expect(barCount(200)).toBeLessThan(barCount(300));
  expect(barCount(880)).toBe(MAX_BARS);
  await show('listening', 200);
  expect(scales()).toHaveLength(barCount(200));
});

it('answers normal speech clearly and leaves room noise low', () => {
  expect(loudness(0)).toBe(0);
  expect(loudness(0.1)).toBe(0);
  expect(loudness(0.2)).toBeLessThan(0.2);
  expect(loudness(0.5)).toBeGreaterThan(0.25);
  expect(loudness(0.8)).toBeLessThan(0.85);
  expect(loudness(0.8) - loudness(0.65)).toBeGreaterThan(0.2);
  expect(loudness(1)).toBe(1);
});

it('is hidden from accessibility', async () => {
  await show();
  expect(screen.queryByTestId('voice-waveform')).toBeNull();
});

it('shows the newest level at the right and moves the history left', async () => {
  const { say } = await show();
  const quiet = scales();
  expect(new Set(quiet).size).toBe(1);
  await say(0.6);
  await advance(60);
  const last = MAX_BARS - 1;
  const first = scales();
  expect(first[last]).toBeGreaterThan(quiet[last]! * 3);
  expect(first[last - 1]).toBeCloseTo(quiet[0]!);
  await say(0);
  await advance(60);
  expect(scales()[last - 1]).toBeCloseTo(first[last]!);
  expect(scales()[last]).toBeCloseTo(quiet[0]!);
});

it('eases to each sample instead of jumping', async () => {
  const { levels } = await show();
  const quiet = tallest();
  await act(async () => levels.push(1));
  await advance(48);
  const half = tallest();
  expect(half).toBeGreaterThan(quiet);
  expect(half).toBeLessThan(1);
  await advance(100);
  expect(tallest()).toBeCloseTo(1);
});

it('moves only opacity and scale, and fades the oldest bars out', async () => {
  const { levels } = await show();
  await act(async () => {
    for (let i = 0; i < MAX_BARS; i++) levels.push(1);
  });
  await advance(200);
  const all = bars();
  expect(all[0]!.opacity).toBeLessThan(0.15);
  expect(all[MAX_BARS - 1]!.opacity).toBeCloseTo(1);
  const [bar] = screen.getAllByTestId('voice-bar', HIDDEN);
  expect(Object.keys((bar!.props.jestAnimatedStyle as { value: BarStyle }).value).sort()).toEqual(['opacity', 'transform']);
});

it('shows a still row of quiet dots while the microphone hears nothing', async () => {
  const { say } = await show();
  const quiet = scales();
  await advance(2000);
  await say(0, 0.05, 0.1);
  await advance(2000);
  expect(scales()).toEqual(quiet);
  expect(Math.max(...bars().map((bar) => bar.opacity))).toBe(0);
});

it('settles into a travelling wave once the voice ends, deaf to late levels', async () => {
  const { say, turn, levels } = await show();
  await say(0.9, 0.9);
  await turn('settling');
  await advance(1000);
  const wave = scales();
  expect(new Set(wave.map((x) => x.toFixed(2))).size).toBeGreaterThan(5);
  expect(tallest()).toBeLessThan(0.8);
  await act(async () => levels.push(1));
  await advance(200);
  expect(scales()).not.toEqual(wave);
  expect(tallest()).toBeLessThan(0.8);
});

it('clears for a new start', async () => {
  const { say, levels } = await show();
  const quiet = tallest();
  await say(1, 1);
  await act(async () => levels.reset());
  await advance(200);
  expect(tallest()).toBeCloseTo(quiet);
});

it('stands still with reduced motion', async () => {
  reducedMotion.mockReturnValue(true);
  const { say, turn } = await show();
  const still = scales();
  await say(1, 1);
  await advance(2000);
  expect(scales()).toEqual(still);
  await turn('settling');
  await advance(1000);
  expect(scales()).toEqual(still);
});

it('leaves no timer once unmounted', async () => {
  const warm = await show();
  await act(async () => warm.view.unmount());
  await advance(200);
  const base = jest.getTimerCount();
  const { view, say } = await show();
  await say(0.5);
  await act(async () => view.unmount());
  await advance(200);
  expect(jest.getTimerCount()).toBeLessThanOrEqual(base);
});
