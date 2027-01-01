import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { createRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, Dimensions, Pressable, StyleSheet, Text, TextInput, View, type ScrollView } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { applyAppearance, DEFAULT_APPEARANCE } from '../../theme/appearance';
import { fakeBack } from '../../testing/shell/testBack';
import { space } from '../../theme';
import { BottomSheet, type BottomSheetProps } from '../BottomSheet';
import { ConfirmSheet } from '../ConfirmSheet';
import { useCovered } from '../covers';
import { SheetHost } from '../SheetHost';
import { SHEET_MAX } from '../../shell/layout';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { boxesInWindow, fakeKeyboard } from '../../testing/ui/testKeyboard';

let back: ReturnType<typeof fakeBack>;
beforeEach(() => {
  back = fakeBack();
});
afterEach(() => back.restore());

const host = () => screen.getByTestId('sheet-host');
const sheet = (title: string) => screen.getByLabelText(`${title} sheet`);
const order = () =>
  screen.queryByTestId('sheet-host') == null
    ? []
    : within(host()).queryAllByLabelText(/ sheet$/).map((s) => String(s.props.accessibilityLabel).replace(/ sheet$/, ''));

function Narrow({ title = 'Menu', children }: { title?: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <View testID="narrow" style={{ width: 120, overflow: 'hidden' }}>
      {open ? (
        <BottomSheet title={title} onClose={() => setOpen(false)}>
          <Text>{title} body</Text>
          {children}
        </BottomSheet>
      ) : null}
    </View>
  );
}

describe('a sheet opened inside a narrow view', () => {
  it('draws in the root host over the whole window, not inside the view that opened it', async () => {
    await render(
      <SheetHost>
        <Narrow />
      </SheetHost>,
    );
    expect(within(screen.getByTestId('narrow')).queryByLabelText('Menu sheet')).toBeNull();
    expect(within(host()).getByLabelText('Menu sheet')).toBeTruthy();
    expect(within(host()).getByText('Menu body')).toBeTruthy();
    expect(StyleSheet.flatten(host().props.style)).toMatchObject({ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 });
    expect(StyleSheet.flatten(within(host()).getByTestId('sheet-place').props.style)).toMatchObject({ position: 'absolute', left: 0, right: 0, bottom: 0 });
  });

  it('closes from its own close button and the scrim, as before', async () => {
    await render(
      <SheetHost>
        <Narrow />
      </SheetHost>,
    );
    await fireEvent.press(within(sheet('Menu')).getByLabelText('Close'));
    expect(screen.queryByLabelText('Menu sheet')).toBeNull();
    expect(screen.queryByTestId('sheet-host')).toBeNull();
  });

  it('keeps the state of its content across the opener’s redraws (typed text stays)', async () => {
    function Typing() {
      const [n, setN] = useState(0);
      return (
        <View testID="narrow" style={{ width: 120 }}>
          <Pressable accessibilityLabel="redraw" onPress={() => setN(n + 1)} />
          <BottomSheet title={`Count ${n > 0 ? 'more' : 'one'}`} label="Typing sheet" onClose={() => undefined}>
            <TextInput accessibilityLabel="Name" defaultValue="" />
            <Text>{`n=${n}`}</Text>
          </BottomSheet>
        </View>
      );
    }
    await render(
      <SheetHost>
        <Typing />
      </SheetHost>,
    );
    await fireEvent.changeText(screen.getByLabelText('Name'), 'abc');
    await fireEvent.press(screen.getByLabelText('redraw'));
    expect(within(host()).getByText('n=1')).toBeTruthy();
    expect(within(host()).getByText('Count more')).toBeTruthy();
    expect(within(host()).getAllByLabelText('Typing sheet')).toHaveLength(1);
  });
});

describe('several open sheets', () => {
  it('draw in the order they opened (newest on top), a redraw does not reorder them, and Back closes the top one first', async () => {
    function Two() {
      const [a, setA] = useState(true);
      const [b, setB] = useState(true);
      const [tick, setTick] = useState(0);
      return (
        <View>
          <Pressable accessibilityLabel="tick" onPress={() => setTick(tick + 1)} />
          <View testID="narrow" style={{ width: 120 }}>
            {a ? (
              <BottomSheet title="First" onClose={() => setA(false)}>
                <Text>{`first ${tick}`}</Text>
              </BottomSheet>
            ) : null}
          </View>
          <View style={{ width: 200 }}>
            {b ? (
              <BottomSheet title="Second" onClose={() => setB(false)}>
                <Text>second</Text>
              </BottomSheet>
            ) : null}
          </View>
        </View>
      );
    }
    await render(
      <SheetHost>
        <Two />
      </SheetHost>,
    );
    expect(order()).toEqual(['First', 'Second']);
    await fireEvent.press(screen.getByLabelText('tick'));
    expect(within(host()).getByText('first 1')).toBeTruthy();
    expect(order()).toEqual(['First', 'Second']);
    await act(async () => {
      expect(back.press()).toBe(true);
    });
    expect(order()).toEqual(['First']);
    await act(async () => {
      expect(back.press()).toBe(true);
    });
    expect(order()).toEqual([]);
    expect(back.press()).toBe(false);
  });

  it('a sheet opened from inside another sheet (a confirmation) draws above it and Back closes it first', async () => {
    function Asks() {
      const [ask, setAsk] = useState(false);
      return (
        <>
          <Pressable accessibilityLabel="End" onPress={() => setAsk(true)} />
          {ask ? <ConfirmSheet title="End this shell?" body="It stops." confirm="End shell" onConfirm={() => setAsk(false)} onCancel={() => setAsk(false)} /> : null}
        </>
      );
    }
    await render(
      <SheetHost>
        <Narrow title="Terminal">
          <Asks />
        </Narrow>
      </SheetHost>,
    );
    await fireEvent.press(within(host()).getByLabelText('End'));
    expect(order()).toEqual(['Terminal', 'End this shell?']);
    await act(async () => {
      back.press();
    });
    expect(order()).toEqual(['Terminal']);
  });
});

describe('the opener going away', () => {
  it('takes its sheet with it: gone from the host, Back and the cover released', async () => {
    const state = { covered: false };
    function Probe() {
      // eslint-disable-next-line react-hooks/immutability
      state.covered = useCovered();
      return null;
    }
    function Opener({ shown }: { shown: boolean }) {
      return shown ? <Narrow /> : <View testID="narrow" />;
    }
    const view = await render(
      <SheetHost>
        <Probe />
        <Opener shown />
      </SheetHost>,
    );
    expect(state.covered).toBe(true);
    expect(back.count()).toBe(1);
    await view.rerender(
      <SheetHost>
        <Probe />
        <Opener shown={false} />
      </SheetHost>,
    );
    expect(screen.queryByLabelText('Menu sheet')).toBeNull();
    expect(state.covered).toBe(false);
    expect(back.count()).toBe(0);
  });
});

describe('a hosted sheet', () => {
  it('rises over the keyboard, measured against the window', async () => {
    const keyboard = fakeKeyboard('android');
    try {
      await render(
        <SheetHost>
          <Narrow />
        </SheetHost>,
      );
      await keyboard.show(300);
      expect(StyleSheet.flatten(within(host()).getByTestId('sheet-place').props.style)).toMatchObject({ bottom: 300 });
      await keyboard.hide();
      expect(StyleSheet.flatten(within(host()).getByTestId('sheet-place').props.style)).toMatchObject({ bottom: 0 });
    } finally {
      keyboard.restore();
    }
  });

  it('follows a theme change at once', async () => {
    await render(
      <SheetHost>
        <Narrow />
      </SheetHost>,
    );
    const fill = () => StyleSheet.flatten(sheet('Menu').props.style).backgroundColor;
    const dark = fill();
    try {
      await act(async () => applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Studio Light' }));
      expect(fill()).not.toEqual(dark);
    } finally {
      await act(async () => applyAppearance(DEFAULT_APPEARANCE));
    }
    expect(fill()).toEqual(dark);
  });
});

describe('a sheet without a foot', () => {
  it('keeps its last button off the gesture bar, and only its usual room over the keyboard', async () => {
    const keyboard = fakeKeyboard('ios');
    const placed = boxesInWindow(0, Dimensions.get('window').height);
    await render(
      <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, bottom: 30, left: 0 }}>
        <BottomSheet title="Menu" onClose={() => undefined}>
          <Text testID="last">Last</Text>
        </BottomSheet>
      </SafeAreaInsetsContext.Provider>,
    );
    const under = () => {
      let view = screen.getByTestId('last').parent;
      const drawn = () => StyleSheet.flatten((view!.props.contentContainerStyle ?? view!.props.style) as object) as { paddingBottom?: number } | undefined;
      while (view?.parent && drawn()?.paddingBottom === undefined) view = view.parent;
      return drawn()?.paddingBottom;
    };
    expect(under()).toBe(space.section + 30);
    await keyboard.show(300);
    expect(under()).toBe(space.section);
    placed();
    keyboard.restore();
  });
});

describe('the width of a sheet', () => {
  afterEach(restoreWindow);
  const width = () => {
    const { maxWidth, alignSelf } = StyleSheet.flatten(screen.getByTestId('sheet-frame').props.style as object) as { maxWidth?: number; alignSelf?: string };
    return { maxWidth, alignSelf };
  };

  it.each([
    ['a phone', 412, {}],
    ['just under', 599, {}],
    ['from 600 on', 600, { maxWidth: SHEET_MAX, alignSelf: 'center' }],
    ['a tablet', 1180, { maxWidth: SHEET_MAX, alignSelf: 'center' }],
  ] as const)('%s', async (_, window, expected) => {
    expect(SHEET_MAX).toBe(560);
    await setWindow(window);
    await render(
      <BottomSheet title="Menu" onClose={() => undefined}>
        <Text>Body</Text>
      </BottomSheet>,
    );
    expect(width()).toEqual({ maxWidth: undefined, alignSelf: undefined, ...expected });
  });
});

describe('a sheet with a foot', () => {
  const INSETS = { top: 0, right: 0, bottom: 30, left: 0 };
  const foot = (over: Partial<BottomSheetProps> = {}) => (
    <SafeAreaInsetsContext.Provider value={INSETS}>
      <BottomSheet title="Menu" onClose={() => undefined} footer={<TextInput testID="foot" />} {...over}>
        <Text>Body</Text>
      </BottomSheet>
    </SafeAreaInsetsContext.Provider>
  );
  const under = () => {
    let view = screen.getByTestId('foot').parent;
    const room = () => (StyleSheet.flatten(view!.props.style as object) as { paddingBottom?: number } | undefined)?.paddingBottom;
    while (view?.parent && room() === undefined) view = view.parent;
    return room();
  };

  it('keeps it off the bottom edge, and right over the keyboard while it is up', async () => {
    const keyboard = fakeKeyboard('ios');
    const placed = boxesInWindow(0, Dimensions.get('window').height);
    await render(foot());
    expect(under()).toBe(space.gap + INSETS.bottom);
    await keyboard.show(300);
    expect(under()).toBe(space.gap);
    expect(StyleSheet.flatten(screen.getByTestId('sheet-place').props.style)).toMatchObject({ bottom: 300 });
    await keyboard.hide();
    expect(under()).toBe(space.gap + INSETS.bottom);
    placed();
    keyboard.restore();
  });

  it('gives the scroll of its body to who opened it, and not the foot', async () => {
    const scroll = createRef<ComponentRef<typeof ScrollView>>();
    await render(foot({ scrollViewRef: scroll }));
    expect(scroll.current).not.toBeNull();
    expect(typeof scroll.current!.scrollTo).toBe('function');
    expect(within(screen.getByTestId('sheet-place')).getByText('Body')).toBeTruthy();
  });

  it('tells who opened it of each touch on it, and of none on what it dims', async () => {
    const touches = { onTouchStart: jest.fn(), onTouchEnd: jest.fn(), onTouchCancel: jest.fn() };
    await render(foot({ touches, testID: 'whole' }));
    for (const name of ['touchStart', 'touchEnd', 'touchCancel']) await fireEvent(screen.getByTestId('whole'), name);
    expect(Object.values(touches).map((touch) => touch.mock.calls.length)).toEqual([1, 1, 1]);
    await fireEvent(screen.getByTestId('sheet-place'), 'touchStart');
    expect(touches.onTouchStart).toHaveBeenCalledTimes(1);
  });

  it('takes the screen reader to its title once, not at each redraw', async () => {
    const focused = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
    focused.mockClear();
    const { rerender } = await render(foot());
    expect(focused.mock.calls.map(([, event]) => event)).toEqual(['focus']);
    expect((focused.mock.calls[0][0] as unknown as { props: { children: string } }).props.children).toBe('Menu');
    await rerender(foot({ detail: <Text>More</Text> }));
    expect(focused).toHaveBeenCalledTimes(1);
    focused.mockRestore();
  });
});
