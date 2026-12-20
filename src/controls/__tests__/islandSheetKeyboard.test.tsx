import { act, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet, Text } from 'react-native';

import { fakeAppState, fakeKeyboard } from '../../ui/testKeyboard';
import { IslandSheet } from '../IslandSheet';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

// Reanimated's frame on a device: 300 px up, and still 300 after the return (stale).
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, useAnimatedKeyboard: () => ({ height: { value: 300 }, state: { value: 2 } }) };
});

// The island rides on Reanimated's frames: Jest's timers run them.
fakeTimeHere();

const H = Dimensions.get('window').height;
/** The island's place now: its animated style's current values (Jest keeps them in `jestAnimatedStyle`, set once the frame ran). */
const place = async () => {
  await act(async () => {
    jest.advanceTimersByTime(50);
  });
  const node = screen.getByTestId('island-place');
  const animated = (node.props.jestAnimatedStyle as { value?: Record<string, unknown> } | undefined)?.value ?? {};
  return { ...(StyleSheet.flatten(node.props.style) as Record<string, unknown>), ...animated } as { bottom: number; maxHeight: unknown };
};

describe.each(['ios', 'android'] as const)('IslandSheet back from the background on %s', (os) => {
  const trip = async (shownOnReturn: number | null) => {
    const keyboard = fakeKeyboard(os);
    const app = fakeAppState();
    await render(
      <IslandSheet title="Model" onClose={() => undefined}>
        <Text>Body</Text>
      </IslandSheet>,
    );
    await keyboard.show(300);
    expect((await place()).bottom).toBe(12 + 300);
    await app.set('background');
    keyboard.behind(shownOnReturn);
    await app.set('active');
    return {
      keyboard,
      restore: () => {
        keyboard.restore();
        app.restore();
      },
    };
  };

  it('comes back down to the screen’s edge when the keyboard went down while away, and rises with the next keyboard', async () => {
    const { keyboard, restore } = await trip(null);
    try {
      expect((await place()).bottom).toBe(12);
      expect((await place()).maxHeight).toBe(Math.max(160, Math.min(H * 0.8, H - 56 - 12)));
      await keyboard.show(300);
      expect((await place()).bottom).toBe(12 + 300);
    } finally {
      restore();
    }
  });

  it('stays above a keyboard still up on return', async () => {
    const { restore } = await trip(300);
    try {
      expect((await place()).bottom).toBe(12 + 300);
    } finally {
      restore();
    }
  });
});
