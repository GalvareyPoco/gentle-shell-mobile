import { fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { BottomSheet } from '../BottomSheet';
import { FormScrollView, revealOffset } from '../FormScrollView';
import { useKeyboardLift } from '../keyboard';
import { OverlayScreen } from '../OverlayScreen';
import { boxesInWindow, fakeKeyboard, type FakeKeyboard } from '../testKeyboard';

const H = Dimensions.get('window').height;
const OSES = ['ios', 'android'] as const;

/** What a plain consumer reads: `useKeyboardLift`'s lift and whether a docked keyboard is up. */
function Probe() {
  const { lift, up, ref, onLayout } = useKeyboardLift();
  return (
    <View ref={ref} onLayout={onLayout}>
      <Text testID="lift">{lift}</Text>
      <Text testID="up">{String(up)}</Text>
    </View>
  );
}
const read = (id: string) => screen.getByTestId(id).props.children as unknown;

describe.each(OSES)('useKeyboardLift on %s (how much of a box the keyboard covers)', (os) => {
  let keyboard: FakeKeyboard;
  beforeEach(() => {
    keyboard = fakeKeyboard(os);
  });
  afterEach(() => keyboard.restore());

  it('no keyboard (nothing reported yet, or hidden) covers nothing', async () => {
    await render(<Probe />);
    expect(read('lift')).toBe(0);
    expect(read('up')).toBe('false');
    await keyboard.show(300);
    await keyboard.hide();
    expect(read('lift')).toBe(0);
    expect(read('up')).toBe('false');
  });

  it('a docked keyboard covers a box not measured yet by its whole height (the box counts as the window)', async () => {
    await render(<Probe />);
    await keyboard.show(300);
    expect(read('lift')).toBe(300);
    expect(read('up')).toBe('true');
  });

  it('an empty frame (floating, undocked) is no keyboard', async () => {
    await render(<Probe />);
    await keyboard.show(0);
    expect(read('lift')).toBe(0);
    expect(read('up')).toBe('false');
  });

  it('the lift is how far the measured box reaches below the keyboard’s top, never negative', async () => {
    const partly = boxesInWindow(0, H - 100);
    try {
      await render(<Probe />);
      await keyboard.show(300);
      expect(read('lift')).toBe(200);
    } finally {
      partly();
    }
    const above = boxesInWindow(100, H - 400); // a shrunk window: the box ends above the keyboard
    try {
      await keyboard.show(290);
      expect(read('lift')).toBe(0);
      expect(read('up')).toBe('true');
    } finally {
      above();
    }
  });
});

describe('revealing the focused field (pure)', () => {
  it('reveals a field below the visible part, above it, or leaves it where it is', () => {
    // Below: its bottom plus the margin at the viewport's end.
    expect(revealOffset({ offset: 0, viewport: 400, top: 500, height: 40, margin: 16 })).toBe(156);
    // Above: its top minus the margin at the viewport's start.
    expect(revealOffset({ offset: 600, viewport: 400, top: 300, height: 40, margin: 16 })).toBe(284);
    // Visible: no scroll.
    expect(revealOffset({ offset: 0, viewport: 400, top: 100, height: 40, margin: 16 })).toBeNull();
    // Taller than the viewport: its top shows.
    expect(revealOffset({ offset: 0, viewport: 100, top: 500, height: 200, margin: 16 })).toBe(484);
    // No viewport: nothing to do.
    expect(revealOffset({ offset: 0, viewport: 0, top: 500, height: 40, margin: 16 })).toBeNull();
  });
});

const place = () => StyleSheet.flatten(screen.getByTestId('sheet-place').props.style) as Record<string, unknown>;
const SHEET_DOWN = { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '85%' };

describe.each(OSES)('BottomSheet on %s (Rename machine, profiles, bots, confirmations)', (os) => {
  let keyboard: FakeKeyboard;
  beforeEach(() => {
    keyboard = fakeKeyboard(os);
  });
  afterEach(() => keyboard.restore());

  const sheet = () =>
    render(
      <BottomSheet title="Rename Workstation" onClose={() => undefined}>
        <TextInput accessibilityLabel="Name" />
      </BottomSheet>,
    );

  it('rises by the keyboard’s overlap and goes back down when it hides', async () => {
    await sheet();
    expect(place()).toEqual(SHEET_DOWN);
    await keyboard.show(300);
    expect(place()).toMatchObject({ position: 'absolute', bottom: 300 });
    expect(place().maxHeight).toBeLessThanOrEqual(H - 300);
    await keyboard.hide();
    expect(place()).toEqual(SHEET_DOWN);
  });

  it('stays down for a keyboard that covers nothing (floating or undocked: an empty frame)', async () => {
    await sheet();
    await keyboard.show(0);
    expect(place()).toEqual(SHEET_DOWN);
  });

  it('stays down when the window already shrank for the keyboard (nothing moves twice)', async () => {
    const undo = boxesInWindow(0, H - 300);
    try {
      await sheet();
      await keyboard.show(300);
      expect(place()).toEqual(SHEET_DOWN);
    } finally {
      undo();
    }
  });
});

const body = () => StyleSheet.flatten(screen.getByTestId('overlay-body').props.style) as Record<string, unknown>;

describe.each(OSES)('OverlayScreen on %s (Settings pages, Sessions, Profiles, Providers)', (os) => {
  let keyboard: FakeKeyboard;
  beforeEach(() => {
    keyboard = fakeKeyboard(os);
  });
  afterEach(() => keyboard.restore());

  const overlay = () =>
    render(
      <OverlayScreen icon="settings" title="Settings" top={24} bottom={20} onClose={() => undefined} footer={<Text>Footer</Text>}>
        <TextInput accessibilityLabel="Address" />
      </OverlayScreen>,
    );

  it('keeps its body and footer above the keyboard, then gives the room back', async () => {
    await overlay();
    expect(body()).toEqual({ flex: 1, paddingBottom: 20 });
    await keyboard.show(300);
    expect(body()).toEqual({ flex: 1, paddingBottom: 300 });
    await keyboard.hide();
    expect(body()).toEqual({ flex: 1, paddingBottom: 20 });
  });

  it('a keyboard lower than the navigation inset keeps the inset', async () => {
    await overlay();
    await keyboard.show(10);
    expect(body().paddingBottom).toBe(20);
  });

  it('a floating keyboard or an already shrunk window moves nothing', async () => {
    await overlay();
    await keyboard.show(0);
    expect(body().paddingBottom).toBe(20);
    const undo = boxesInWindow(24, H - 300 - 24);
    try {
      await keyboard.show(300);
      expect(body().paddingBottom).toBe(20);
    } finally {
      undo();
    }
  });
});

describe.each(OSES)('FormScrollView on %s (forms scroll the focused field into view)', (os) => {
  let keyboard: FakeKeyboard;
  let scrollTo: jest.SpyInstance;
  let focused: jest.SpyInstance;
  let inner: jest.SpyInstance;
  type Proto = { scrollTo(o: unknown): void; getInnerViewRef(): unknown };
  beforeEach(() => {
    keyboard = fakeKeyboard(os);
    scrollTo = jest.spyOn(ScrollView.prototype as unknown as Proto, 'scrollTo').mockImplementation(() => undefined);
    inner = jest.spyOn(ScrollView.prototype as unknown as Proto, 'getInnerViewRef').mockReturnValue({ inner: true });
    // The focused field sits 100 px above the form's bottom, 40 tall.
    focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({
      measureLayout: (_to: unknown, ok: (x: number, y: number, w: number, h: number) => void) => ok(0, H - 100, 200, 40),
    } as unknown as ReturnType<typeof TextInput.State.currentlyFocusedInput>);
  });
  afterEach(() => {
    keyboard.restore();
    scrollTo.mockRestore();
    inner.mockRestore();
    focused.mockRestore();
  });

  const form = async (height: number) => {
    await render(
      <FormScrollView testID="form" contentContainerStyle={{ padding: 4 }}>
        <TextInput accessibilityLabel="Token" />
      </FormScrollView>,
    );
    await fireEvent(screen.getByTestId('form'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height } } });
  };

  it('adds the keyboard’s overlap as room at its end and scrolls the field above the keyboard; hiding takes the room back', async () => {
    await form(H);
    expect(screen.queryByTestId('keyboard-room')).toBeNull();
    await keyboard.show(300);
    expect(StyleSheet.flatten(screen.getByTestId('keyboard-room').props.style)).toEqual({ height: 300 });
    // Field bottom H - 60 plus a 16 px margin, inside a viewport of H - 300.
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 256, animated: true });
    await keyboard.hide();
    expect(screen.queryByTestId('keyboard-room')).toBeNull();
  });

  it('inside a container already above the keyboard: no extra room, still scrolls the field into its shorter viewport', async () => {
    const undo = boxesInWindow(0, H - 300);
    try {
      await form(H - 300);
      await keyboard.show(300);
      expect(screen.queryByTestId('keyboard-room')).toBeNull();
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 256, animated: true });
    } finally {
      undo();
    }
  });

  it('with no field focused, or a floating keyboard, it does not scroll', async () => {
    await form(H);
    await keyboard.show(0);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screen.queryByTestId('keyboard-room')).toBeNull();
    focused.mockReturnValue(null);
    await keyboard.show(300);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
