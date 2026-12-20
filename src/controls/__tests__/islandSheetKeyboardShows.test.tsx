import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text, type KeyboardEventName } from 'react-native';

import { fakeAppState, fakeKeyboard, type FakeAppState, type FakeKeyboard } from '../../ui/testKeyboard';
import { IslandSheet } from '../IslandSheet';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

// Reanimated's frame: 0 by default, as it stays on the iPad.
let mockKeyboardHeight = 0;
type ReactTestInstance = ReturnType<typeof screen.getByTestId>;

jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, useAnimatedKeyboard: () => ({ height: { value: mockKeyboardHeight }, state: { value: mockKeyboardHeight ? 2 : 0 } }) };
});

fakeTimeHere();
afterEach(() => {
  mockKeyboardHeight = 0;
});

/** The island's place now: its animated style's current values (kept in `jestAnimatedStyle`) over its plain style. */
const place = async () => {
  await act(async () => {
    jest.advanceTimersByTime(50);
  });
  const node: ReactTestInstance = screen.getByTestId('island-place');
  const animated = (node.props.jestAnimatedStyle as { value?: Record<string, unknown> } | undefined)?.value ?? {};
  return { ...(StyleSheet.flatten(node.props.style) as Record<string, unknown>), ...animated } as { bottom: number; maxHeight: number };
};

const KEYBOARD = 320;
const WINDOWS = { phone: { width: 390, height: 844 }, 'iPad wide window': { width: 1180, height: 820 } } as const;
const SHOWS: Record<'ios' | 'android', KeyboardEventName[]> = {
  ios: ['keyboardWillShow', 'keyboardWillChangeFrame', 'keyboardDidChangeFrame', 'keyboardDidShow'],
  android: ['keyboardDidShow'],
};

describe.each(['ios', 'android'] as const)('IslandSheet on %s', (os) => {
  describe.each(Object.entries(WINDOWS))('%s', (_name, window) => {
    let keyboard: FakeKeyboard;
    let app: FakeAppState;
    beforeEach(() => {
      keyboard = fakeKeyboard(os, { window });
      app = fakeAppState();
    });
    afterEach(() => {
      keyboard.restore();
      app.restore();
    });
    const open = () =>
      render(
        <IslandSheet title="Model" onClose={() => undefined}>
          <Text>Body</Text>
        </IslandSheet>,
      );

    it.each(SHOWS[os])('rides above the keyboard announced by %s even when Reanimated reports nothing', async (event) => {
      await open();
      expect((await place()).bottom).toBe(12);
      await keyboard.show(KEYBOARD, event);
      const shown = await place();
      expect(shown.bottom).toBe(12 + KEYBOARD);
      expect(shown.maxHeight).toBe(Math.max(160, Math.min(window.height * 0.8, window.height - KEYBOARD - 56 - 12)));
      await keyboard.hide();
      expect((await place()).bottom).toBe(12);
    });

    it.each(SHOWS[os])('after a background/foreground trip, %s brings it back up', async (event) => {
      await open();
      await keyboard.show(KEYBOARD);
      await app.set('background');
      keyboard.behind(null);
      await app.set('active');
      expect((await place()).bottom).toBe(12);
      await keyboard.show(KEYBOARD, event);
      expect((await place()).bottom).toBe(12 + KEYBOARD);
    });
  });
});
