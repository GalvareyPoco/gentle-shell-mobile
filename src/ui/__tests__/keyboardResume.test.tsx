import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { BottomSheet } from '../BottomSheet';
import { FormScrollView } from '../FormScrollView';
import { screenBegins, useKeyboardLift } from '../keyboard';
import { OverlayScreen } from '../OverlayScreen';
import { fakeAppState, fakeKeyboard, type FakeAppState, type FakeKeyboard } from '../../testing/ui/testKeyboard';
import { fakeTimeHere } from '../../testing/fakeTimeHere';

const H = Dimensions.get('window').height;
const OSES = ['ios', 'android'] as const;

const FRAME = 333;
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, useAnimatedKeyboard: () => ({ height: { value: 333 }, state: { value: 2 } }) };
});

function Probe() {
  const { lift, up, ref, onLayout } = useKeyboardLift();
  return (
    <View ref={ref} onLayout={onLayout}>
      <Text testID="overlap">{lift}</Text>
      <Text testID="up">{String(up)}</Text>
    </View>
  );
}
const read = (id: string) => screen.getByTestId(id).props.children as unknown;

function AnimatedProbe() {
  const { style, ref, onLayout } = useKeyboardLift({ animate: { padding: 0 } });
  return (
    <View ref={ref} onLayout={onLayout}>
      <Animated.View testID="animated" style={style} />
    </View>
  );
}
const animated = async (id = 'animated') => {
  await act(async () => {
    jest.advanceTimersByTime(50);
  });
  const node = screen.getByTestId(id);
  const moving = (node.props.jestAnimatedStyle as { value?: Record<string, unknown> } | undefined)?.value ?? {};
  return ({ ...(StyleSheet.flatten(node.props.style) as Record<string, unknown>), ...moving } as { paddingBottom: number }).paddingBottom;
};
fakeTimeHere();

const place = () => StyleSheet.flatten(screen.getByTestId('sheet-place').props.style) as Record<string, unknown>;
const SHEET_DOWN = { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '85%' };
const body = () => StyleSheet.flatten(screen.getByTestId('overlay-body').props.style) as Record<string, unknown>;

describe.each(OSES)('back from the background on %s', (os) => {
  let keyboard: FakeKeyboard;
  let app: FakeAppState;
  let scrollTo: jest.SpyInstance;
  beforeEach(() => {
    keyboard = fakeKeyboard(os);
    app = fakeAppState();
    scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo(o: unknown): void }, 'scrollTo').mockImplementation(() => undefined);
  });
  afterEach(() => {
    keyboard.restore();
    app.restore();
    scrollTo.mockRestore();
  });

  const awayAndBack = async (shownOnReturn: number | null) => {
    await keyboard.show(300);
    await app.set(os === 'ios' ? 'inactive' : 'background');
    if (os === 'ios') await app.set('background');
    keyboard.behind(shownOnReturn);
    await app.set('active');
  };

  it('the lift (PaletteSheet, ScanMachineScreen) forgets the keyboard while away and stays down when it is gone', async () => {
    await render(<Probe />);
    await keyboard.show(300);
    expect(read('overlap')).toBe(300);
    await app.set('background');
    expect(read('overlap')).toBe(0);
    expect(read('up')).toBe('false');
    keyboard.behind(null);
    await app.set('active');
    expect(read('overlap')).toBe(0);
    expect(read('up')).toBe('false');
  });

  it('the lift comes back when the keyboard is still up on return', async () => {
    await render(<Probe />);
    await awayAndBack(280);
    expect(read('overlap')).toBe(280);
    expect(read('up')).toBe('true');
  });

  it('a hide that the system sends late after the return still brings it down', async () => {
    await render(<Probe />);
    await awayAndBack(300);
    expect(read('overlap')).toBe(300);
    await keyboard.hide();
    expect(read('overlap')).toBe(0);
  });

  it('BottomSheet comes back down', async () => {
    await render(
      <BottomSheet title="Rename Workstation" onClose={() => undefined}>
        <TextInput accessibilityLabel="Name" />
      </BottomSheet>,
    );
    await awayAndBack(null);
    expect(place()).toEqual(SHEET_DOWN);
  });

  it('BottomSheet stays above a keyboard still up on return', async () => {
    await render(
      <BottomSheet title="Rename Workstation" onClose={() => undefined}>
        <TextInput accessibilityLabel="Name" />
      </BottomSheet>,
    );
    await awayAndBack(300);
    expect(place()).toMatchObject({ position: 'absolute', bottom: 300 });
  });

  const overlay = () =>
    render(
      <OverlayScreen icon="settings" title="Settings" top={24} bottom={20} onClose={() => undefined} footer={<Text>Footer</Text>}>
        <TextInput accessibilityLabel="Address" />
      </OverlayScreen>,
    );

  it('OverlayScreen gives the room back', async () => {
    await overlay();
    await awayAndBack(null);
    expect(body()).toEqual({ flex: 1, paddingBottom: 20 });
  });

  it('OverlayScreen keeps the room for a keyboard still up on return', async () => {
    await overlay();
    await awayAndBack(300);
    expect(body()).toEqual({ flex: 1, paddingBottom: 300 });
  });

  const form = async () => {
    await render(
      <FormScrollView testID="form">
        <TextInput accessibilityLabel="Token" />
      </FormScrollView>,
    );
    await fireEvent(screen.getByTestId('form'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: H } } });
  };

  it('FormScrollView drops its keyboard room', async () => {
    await form();
    await awayAndBack(null);
    expect(screen.queryByTestId('keyboard-room')).toBeNull();
  });

  it('FormScrollView keeps its room for a keyboard still up on return', async () => {
    await form();
    await awayAndBack(300);
    expect(StyleSheet.flatten(screen.getByTestId('keyboard-room').props.style)).toEqual({ height: 300 });
  });

  it('the animated lift does not follow Reanimated’s frame while away nor after a return without a keyboard, until the keyboard shows again', async () => {
    keyboard.behind(300);
    await render(<AnimatedProbe />);
    expect(await animated()).toBe(FRAME);
    await keyboard.show(300);
    await app.set('background');
    expect(await animated()).toBe(0);
    keyboard.behind(null);
    await app.set('active');
    expect(await animated()).toBe(0);
    await keyboard.show(300);
    expect(await animated()).toBe(FRAME);
  });

  it('the animated lift follows Reanimated’s frame on return when the keyboard is still up, and drops it on a late hide', async () => {
    await render(<AnimatedProbe />);
    await awayAndBack(300);
    expect(await animated()).toBe(FRAME);
    await keyboard.hide();
    expect(await animated()).toBe(0);
    await keyboard.show(300);
    expect(await animated()).toBe(FRAME);
  });

  it('the animated lift does not take the frame of a keyboard that went with the last screen, until one shows here', async () => {
    await render(<AnimatedProbe />);
    expect(await animated()).toBe(0);
    await keyboard.show(300);
    expect(await animated()).toBe(FRAME);
  });

  it('nor when the last screen says late, once this one is here, that its keyboard went', async () => {
    keyboard.behind(300);
    await render(<AnimatedProbe />);
    await keyboard.hide();
    expect(await animated()).toBe(0);
    await keyboard.show(300);
    expect(await animated()).toBe(FRAME);
    await keyboard.hide();
    expect(await animated()).toBe(FRAME);
  });

  it('an ordinary hide (no trip to the background) keeps Reanimated in charge of the way down', async () => {
    await render(<AnimatedProbe />);
    await keyboard.show(300);
    await keyboard.hide();
    expect(await animated()).toBe(FRAME);
  });

  it('a keyboard up on return counts as shown here, even when none had shown before', async () => {
    await render(<AnimatedProbe />);
    expect(await animated()).toBe(0);
    await app.set('background');
    keyboard.behind(300);
    await app.set('active');
    expect(await animated()).toBe(FRAME);
    await keyboard.hide();
    expect(await animated()).toBe(0);
  });

  it('one that shows again after the return is an ordinary one: Reanimated draws its way down', async () => {
    await render(<AnimatedProbe />);
    await awayAndBack(300);
    await keyboard.show(280);
    await keyboard.hide();
    expect(await animated()).toBe(FRAME);
  });

  it('once the whole screen is made again, a keyboard known only from before is not taken, not even on coming back to the front, until one shows here', async () => {
    keyboard.behind(300);
    screenBegins();
    const shown = await render(<AnimatedProbe />);
    expect(await animated()).toBe(0);
    await app.set(os === 'ios' ? 'inactive' : 'background');
    await app.set('active');
    expect(await animated()).toBe(0);
    await keyboard.show(300);
    expect(await animated()).toBe(FRAME);
    const Later = () => {
      const { style, ref, onLayout } = useKeyboardLift({ animate: { padding: 0 } });
      return (
        <View ref={ref} onLayout={onLayout}>
          <Animated.View testID="later" style={style} />
        </View>
      );
    };
    await shown.rerender(
      <>
        <AnimatedProbe />
        <Later />
      </>,
    );
    expect(await animated('later')).toBe(FRAME);
  });

  it('one that went with the last screen is still not taken after a floating one, nor after a trip to the background', async () => {
    await render(<AnimatedProbe />);
    await keyboard.show(0);
    expect(await animated()).toBe(0);
    await app.set('background');
    keyboard.behind(null);
    await app.set('active');
    expect(await animated()).toBe(0);
  });

  it('the lift takes a keyboard already up when the screen comes, and lets it go when it hides', async () => {
    keyboard.behind(300);
    await render(<Probe />);
    expect(read('overlap')).toBe(300);
    expect(read('up')).toBe('true');
    await keyboard.hide();
    expect(read('overlap')).toBe(0);
    expect(read('up')).toBe('false');
  });
});
