import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text, View, type KeyboardEventName } from 'react-native';
import Animated from 'react-native-reanimated';

import { useKeyboardLift } from '../keyboard';
import { boxesInWindow, fakeAppState, fakeKeyboard, type FakeAppState, type FakeKeyboard } from '../../testing/ui/testKeyboard';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

let mockFrame = 320;
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, useAnimatedKeyboard: () => ({ height: { value: mockFrame }, state: { value: mockFrame ? 2 : 0 } }) };
});
afterEach(() => {
  mockFrame = 320;
});

function Probe() {
  const { lift, ref, onLayout } = useKeyboardLift();
  const { style, ref: movingRef, onLayout: movingLayout } = useKeyboardLift({ animate: { padding: 0 } });
  return (
    <View>
      <View ref={ref} onLayout={onLayout}>
        <Text testID="overlap">{lift}</Text>
      </View>
      <View ref={movingRef} onLayout={movingLayout}>
        <Animated.View testID="animated" style={style} />
      </View>
    </View>
  );
}
const read = (id: string) => screen.getByTestId(id).props.children as unknown;
const animated = async () => {
  await act(async () => {
    jest.advanceTimersByTime(50);
  });
  const node = screen.getByTestId('animated');
  const moving = (node.props.jestAnimatedStyle as { value?: Record<string, unknown> } | undefined)?.value ?? {};
  return ({ ...(StyleSheet.flatten(node.props.style) as Record<string, unknown>), ...moving } as { paddingBottom: number }).paddingBottom;
};
fakeTimeHere();

const WINDOWS = {
  phone: { width: 390, height: 844 },
  'iPad wide window': { width: 1180, height: 820 },
} as const;

const SHOWS: Record<'ios' | 'android', KeyboardEventName[]> = {
  ios: ['keyboardWillShow', 'keyboardWillChangeFrame', 'keyboardDidChangeFrame', 'keyboardDidShow'],
  android: ['keyboardDidShow'],
};

describe.each(['ios', 'android'] as const)('%s', (os) => {
  describe.each(Object.entries(WINDOWS))('%s', (_name, window) => {
    let keyboard: FakeKeyboard;
    let app: FakeAppState;
    let unbox: () => void;
    const box = window.width > 600 ? { y: 44, height: window.height - 44 - 6 } : { y: 0, height: window.height };
    beforeEach(() => {
      keyboard = fakeKeyboard(os, { window });
      app = fakeAppState();
      unbox = boxesInWindow(box.y, box.height);
    });
    afterEach(() => {
      unbox();
      keyboard.restore();
      app.restore();
    });

    it.each(SHOWS[os])('after a trip to the background, %s alone brings the lift back', async (event) => {
      await render(<Probe />);
      await keyboard.show(320);
      await app.set('background');
      keyboard.behind(null);
      await app.set('active');
      expect(await animated()).toBe(0);
      expect(read('overlap')).toBe(0);
      await keyboard.show(320, event);
      expect(await animated()).toBe(box.y + box.height - (window.height - 320));
      expect(read('overlap')).toBe(box.y + box.height - (window.height - 320));
    });

    it.each(SHOWS[os])('%s alone lifts by the measured box’s overlap; Reanimated’s frame counts less the room below the box', async (event) => {
      mockFrame = 400;
      await render(<Probe />);
      await keyboard.show(320, event);
      expect(read('overlap')).toBe(box.y + box.height - (window.height - 320));
      expect(await animated()).toBe(400 - (window.height - (box.y + box.height)));
    });

    it.each(SHOWS[os])('where Reanimated reports nothing (an iPad), %s alone gives the animated lift the measured overlap', async (event) => {
      mockFrame = 0;
      await render(<Probe />);
      await keyboard.show(320, event);
      expect(await animated()).toBe(box.y + box.height - (window.height - 320));
    });
  });
});
