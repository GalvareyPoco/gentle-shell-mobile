import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { fakeTimeHere } from '../../testing/fakeTimeHere';
import { fakeAppState, fakeKeyboard, type FakeAppState, type FakeKeyboard } from '../../testing/ui/testKeyboard';
import { screenBegins, useKeyboardLift } from '../keyboard';

const FRAME = 333;
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, useAnimatedKeyboard: () => ({ height: { value: 333 }, state: { value: 2 } }) };
});

function Probe({ id }: { id: string }) {
  const { style, ref, onLayout } = useKeyboardLift({ animate: { padding: 0 } });
  return (
    <View ref={ref} onLayout={onLayout}>
      <Animated.View testID={id} style={style} />
    </View>
  );
}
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
});
