import { act, render, screen } from '@testing-library/react-native';
import { useLayoutEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, * as reanimated from 'react-native-reanimated';

import { fakeTimeHere } from '../../testing/fakeTimeHere';
import { fakeAppState, fakeKeyboard, type FakeAppState, type FakeKeyboard } from '../../testing/ui/testKeyboard';
import { screenBegins, useKeyboardLift } from '../keyboard';

const FRAME = 333;
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  const frame = { height: actual.makeMutable(333), state: actual.makeMutable(2) };
  return { __esModule: true, ...actual, mockFrame: frame, useAnimatedKeyboard: () => frame };
});

function Probe({ id }: { id: string }) {
  const { style, ref, onLayout } = useKeyboardLift({ animate: { padding: 0 } });
  return (
    <View ref={ref} onLayout={onLayout}>
      <Animated.View testID={id} style={style} />
    </View>
  );
}
const frame = (reanimated as unknown as { mockFrame: { height: { value: number } } }).mockFrame;
const lift = async (id = 'first') => {
  await act(async () => {
    jest.advanceTimersByTime(50);
  });
  const node = screen.getByTestId(id);
  const moving = (node.props.jestAnimatedStyle as { value?: Record<string, unknown> } | undefined)?.value ?? {};
  return ({ ...(StyleSheet.flatten(node.props.style) as Record<string, unknown>), ...moving } as { paddingBottom: number }).paddingBottom;
};
fakeTimeHere();

let keyboard: FakeKeyboard;
let app: FakeAppState;
beforeEach(() => {
  keyboard = fakeKeyboard('android');
  app = fakeAppState();
});
afterEach(() => {
  keyboard.restore();
  app.restore();
});

function Up() {
  const { lift: covers, up, ref, onLayout } = useKeyboardLift();
  return (
    <View ref={ref} onLayout={onLayout}>
      <Text testID="up">{`${up} ${covers}`}</Text>
    </View>
  );
}

function AsItComes({ run }: { run(): unknown }) {
  useLayoutEffect(() => void run(), [run]);
  return null;
}

describe('the whole screen begins', () => {
  it('a keyboard known only from before is not taken, not even on coming back to the front, until one shows here; then what opens over it is', async () => {
    keyboard.behind(300);
    screenBegins();
    const shown = await render(<Probe id="first" />);
    expect(await lift()).toBe(0);
    await app.set('background');
    await app.set('active');
    expect(await lift()).toBe(0);
    await keyboard.show(300);
    expect(await lift()).toBe(FRAME);
    await shown.rerender(
      <>
        <Probe id="first" />
        <Probe id="later" />
      </>,
    );
    expect(await lift('later')).toBe(FRAME);
  });

  it('made again, the animated frame is from the screen before and is not taken while it has not moved: the field rests, and rises by what the system says', async () => {
    screenBegins();
    await keyboard.show(300);
    await keyboard.hide();
    screenBegins();
    await render(<Probe id="first" />);
    expect(await lift()).toBe(0);
    await keyboard.show(300);
    expect(await lift()).toBe(300);
    await keyboard.hide();
    expect(await lift()).toBe(0);
  });

  it('and is taken again once it moves', async () => {
    screenBegins();
    screenBegins();
    const shown = await render(<Probe id="first" />);
    await keyboard.show(300);
    expect(await lift()).toBe(300);
    await act(async () => {
      frame.height.value = 320;
      frame.height.value = FRAME;
    });
    await shown.rerender(<Probe id="first" />);
    expect(await lift()).toBe(FRAME);
  });
});

describe('between a view’s first drawing and its listening', () => {
  const comes = async (run: () => unknown) => {
    await render(
      <>
        <Probe id="first" />
        <Up />
        <AsItComes run={run} />
      </>,
    );
  };
  const says = () => screen.getByTestId('up').props.children as unknown;

  it('a keyboard that shows is taken, as one shown here', async () => {
    screenBegins();
    screenBegins();
    await comes(() => keyboard.show(300));
    expect(says()).toBe('true 300');
    expect(await lift()).toBe(300);
    await keyboard.hide();
    expect(says()).toBe('false 0');
    expect(await lift()).toBe(0);
  });

  it('one that moves is taken where it is now, and one that hides is let go', async () => {
    screenBegins();
    await keyboard.show(300);
    await comes(() => keyboard.show(280));
    expect(says()).toBe('true 280');
    await screen.unmount();
    await comes(() => keyboard.hide());
    expect(says()).toBe('false 0');
  });

  it('nothing is taken from one known only from before', async () => {
    keyboard.behind(300);
    screenBegins();
    await comes(() => undefined);
    expect(says()).toBe('false 0');
  });
});
