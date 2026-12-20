import { act, fireEvent, renderHook, screen, within } from '@testing-library/react-native';
import type { KeyDownEvent } from 'react-native';

import type { NativeKeyEvent } from '../../../modules/gentle-keys';
import { MemoryStorage } from '../../machines/store';
import { LayoutStore } from '../../state/layout';
import { TabStore } from '../../state/tabs';
import { fakeAppState, type FakeAppState } from '../../ui/testKeyboard';
import {
  claimReviewKeys,
  forgetHardwareKeyboard,
  hardwareKeyboardSeen,
  holdsReviewKeys,
  KeyRouter,
  LEADER_TIMEOUT,
  noteHardwareKey,
  releaseReviewKeys,
  shortcutLabel,
  useNativeKeys,
  type KeyPress,
  type Shortcut,
} from '../keys';
import { fakeBack } from '../testBack';
import { marksFleet, mountShell } from '../testShell';
import { pump } from '../../testing/relayHarness';
import { restoreWindow, setWindow } from '../testWindow';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

/** The native module as JS sees it: an event emitter with `setPaletteKeys` and, on a build that has it, `setReviewKeys`. */
const mockNative = {
  present: true,
  withReview: true,
  listeners: new Set<(e: NativeKeyEvent) => void>(),
  subscribed: 0,
  palette: [] as boolean[],
  review: [] as boolean[],
  addListener(event: 'onKey', listener: (e: NativeKeyEvent) => void) {
    expect(event).toBe('onKey');
    mockNative.listeners.add(listener);
    mockNative.subscribed++;
    return { remove: () => void mockNative.listeners.delete(listener) };
  },
  async setPaletteKeys(on: boolean) {
    mockNative.palette.push(on);
  },
};
const mockReviewFn = async (on: boolean) => void mockNative.review.push(on);
jest.mock('../../../modules/gentle-keys', () => ({
  loadKeysModule: () => (mockNative.present ? Object.assign(Object.create(mockNative), mockNative.withReview ? { setReviewKeys: mockReviewFn } : {}) : null),
}));

const KEY: NativeKeyEvent = { key: '', code: '', meta: false, ctrl: false, alt: false, shift: false, repeat: false };
/** The module sends a key. */
const send = (e: Partial<NativeKeyEvent>) =>
  act(async () => {
    for (const listener of [...mockNative.listeners]) listener({ ...KEY, ...e });
  });

beforeEach(() => {
  mockNative.present = true;
  mockNative.withReview = true;
  mockNative.listeners.clear();
  mockNative.subscribed = 0;
  mockNative.palette = [];
  mockNative.review = [];
});
afterEach(() => forgetHardwareKeyboard());

const press = (router: KeyRouter, e: KeyPress) => router.press(e);
const one = (platform: 'mac' | 'other', e: KeyPress): Shortcut | null => new KeyRouter(platform).press(e);

describe('the desktop’s command chords', () => {
  const chords: [string, KeyPress, KeyPress, Shortcut][] = [
    ['Command palette', { key: 'k', metaKey: true }, { key: 'k', ctrlKey: true }, { kind: 'palette' }],
    ['Switch workspace', { key: 'k', metaKey: true, ctrlKey: true }, { key: 'k', ctrlKey: true, altKey: true }, { kind: 'workspaces' }],
    ['New agent tab', { key: 't', metaKey: true }, { key: 't', ctrlKey: true }, { kind: 'newTab' }],
    ['New session (new tab)', { key: 'n', metaKey: true }, { key: 'n', ctrlKey: true }, { kind: 'newTab' }],
    ['Close pane', { key: 'w', metaKey: true }, { key: 'w', ctrlKey: true }, { kind: 'closeTab' }],
    ['Close tab', { key: 'W', metaKey: true, shiftKey: true }, { key: 'W', ctrlKey: true, shiftKey: true }, { kind: 'closeTab' }],
    ['Toggle Files sidebar', { key: 'b', metaKey: true }, { key: 'b', ctrlKey: true }, { kind: 'toggleFiles' }],
    ['Sessions', { key: 'O', metaKey: true, shiftKey: true }, { key: 'O', ctrlKey: true, shiftKey: true }, { kind: 'sessions' }],
    ['Configuration', { key: ',', metaKey: true }, { key: ',', ctrlKey: true }, { kind: 'settings' }],
    ['Toggle Agents panel', { key: 'A', metaKey: true, shiftKey: true }, { key: 'A', ctrlKey: true, shiftKey: true }, { kind: 'agents' }],
    ['Go to tab 1', { key: '1', metaKey: true }, { key: '1', ctrlKey: true }, { kind: 'tab', n: 1 }],
    ['Go to tab 8', { key: '8', metaKey: true }, { key: '8', ctrlKey: true }, { kind: 'tab', n: 8 }],
    ['Go to last tab', { key: '9', metaKey: true }, { key: '9', ctrlKey: true }, { kind: 'lastTab' }],
  ];
  it.each(chords)('%s: ⌘ on an iPad, Ctrl on Android', (_, mac, other, want) => {
    expect(one('mac', mac)).toEqual(want);
    expect(one('other', other)).toEqual(want);
    // The other system's command key is not this one's.
    expect(one('mac', other)).not.toEqual(want);
    expect(one('other', mac)).not.toEqual(want);
  });

  it('reads the physical key when Shift changes the character (Android’s `code`)', () => {
    expect(one('other', { key: '!', code: 'Digit1', ctrlKey: true, shiftKey: false })).toEqual({ kind: 'tab', n: 1 });
    expect(one('other', { key: 'Unidentified', code: 'KeyK', ctrlKey: true })).toEqual({ kind: 'palette' });
  });
});

describe('the same keys on every system', () => {
  it('Ctrl+Tab and Ctrl+Shift+Tab move between tabs; Ctrl+` toggles the floating terminal; Escape closes', () => {
    for (const platform of ['mac', 'other'] as const) {
      expect(one(platform, { key: 'Tab', ctrlKey: true })).toEqual({ kind: 'nextTab' });
      expect(one(platform, { key: 'Tab', ctrlKey: true, shiftKey: true })).toEqual({ kind: 'prevTab' });
      expect(one(platform, { key: '`', ctrlKey: true })).toEqual({ kind: 'terminal' });
      expect(one(platform, { key: 'Escape' })).toEqual({ kind: 'escape' });
    }
  });

  it('plain typing is never a shortcut', () => {
    for (const key of ['k', 't', 'b', '1', 'Tab', 'Enter', 'ArrowUp', ' ']) expect(one('other', { key })).toBeNull();
    expect(one('other', { key: 'k', shiftKey: true })).toBeNull();
    // A modifier pressed alone.
    expect(one('other', { key: 'Control', ctrlKey: true })).toBeNull();
  });
});

describe('the Ctrl+Space leader', () => {
  it('takes the next key: Shift+B the compact sidebar, B the Files sidebar, N/P the tabs, a digit a tab, C a new tab, X closes, : the palette', () => {
    const cases: [KeyPress, Shortcut][] = [
      [{ key: 'B', shiftKey: true }, { kind: 'toggleCompact' }],
      [{ key: 'b' }, { kind: 'toggleFiles' }],
      [{ key: 'n' }, { kind: 'nextTab' }],
      [{ key: 'p' }, { kind: 'prevTab' }],
      [{ key: '3' }, { kind: 'tab', n: 3 }],
      [{ key: '9' }, { kind: 'lastTab' }],
      [{ key: 'c' }, { kind: 'newTab' }],
      [{ key: 'x' }, { kind: 'closeTab' }],
      [{ key: ':', shiftKey: true }, { kind: 'palette' }],
      [{ key: 'W', shiftKey: true }, { kind: 'workspaces' }],
    ];
    for (const [next, want] of cases) {
      const router = new KeyRouter('other');
      expect(press(router, { key: ' ', code: 'Space', ctrlKey: true })).toBeNull();
      expect(router.leading).toBe(true);
      expect(press(router, next)).toEqual(want);
      expect(router.leading).toBe(false);
    }
  });

  it('ends on an unbound key, which does nothing, and ignores a modifier pressed alone meanwhile', () => {
    const router = new KeyRouter('mac');
    press(router, { key: ' ', ctrlKey: true });
    expect(press(router, { key: 'Shift', shiftKey: true })).toBeNull();
    expect(router.leading).toBe(true);
    expect(press(router, { key: 'q' })).toBeNull();
    expect(router.leading).toBe(false);
    expect(press(router, { key: 'b' })).toBeNull();
  });

  it('passes a key that is not the leader’s through as itself: a chord after it still runs', () => {
    const router = new KeyRouter('other');
    press(router, { key: ' ', code: 'Space', ctrlKey: true });
    expect(press(router, { key: 'k', ctrlKey: true })).toEqual({ kind: 'palette' });
    expect(router.leading).toBe(false);
    press(router, { key: ' ', code: 'Space', ctrlKey: true });
    expect(press(router, { key: 'Tab', ctrlKey: true })).toEqual({ kind: 'nextTab' });
    // The leader again starts it again.
    press(router, { key: ' ', code: 'Space', ctrlKey: true });
    expect(press(router, { key: ' ', code: 'Space', ctrlKey: true })).toBeNull();
    expect(router.leading).toBe(true);
    // Escape cancels it, closing nothing.
    expect(press(router, { key: 'Escape' })).toBeNull();
    expect(router.leading).toBe(false);
  });

  it(`times out after ${LEADER_TIMEOUT} ms (the iOS module’s window): a later key is itself, not the leader’s`, () => {
    expect(LEADER_TIMEOUT).toBe(2000);
    let now = 1000;
    const router = new KeyRouter('other', () => now);
    press(router, { key: ' ', code: 'Space', ctrlKey: true });
    now += LEADER_TIMEOUT - 1;
    expect(router.leading).toBe(true);
    expect(press(router, { key: 'b' })).toEqual({ kind: 'toggleFiles' });
    press(router, { key: ' ', code: 'Space', ctrlKey: true });
    now += LEADER_TIMEOUT;
    expect(router.leading).toBe(false);
    // Plain B is typing again.
    expect(press(router, { key: 'b' })).toBeNull();
    press(router, { key: ' ', code: 'Space', ctrlKey: true });
    now += LEADER_TIMEOUT + 5;
    expect(press(router, { key: 'k', ctrlKey: true })).toEqual({ kind: 'palette' });
  });
});

describe('Ctrl+Shift+Space: voice dictation (app/mod.rs 658, `session::ToggleVoice`)', () => {
  it('toggles dictation, the same chord on both systems (⌃⇧Space on an iPad, Ctrl+Shift+Space on Android)', () => {
    for (const platform of ['mac', 'other'] as const) {
      expect(one(platform, { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true })).toEqual({ kind: 'dictate' });
      // iOS's key commands send the key without a `code` sometimes; the key alone is enough.
      expect(one(platform, { key: ' ', ctrlKey: true, shiftKey: true })).toEqual({ kind: 'dictate' });
    }
  });

  it('is not the leader: Shift makes it another chord, and the leader still works after it', () => {
    const router = new KeyRouter('other');
    expect(press(router, { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true })).toEqual({ kind: 'dictate' });
    expect(router.leading).toBe(false);
    // Plain B after it is typing, not the leader's entry.
    expect(press(router, { key: 'b' })).toBeNull();
    // Ctrl+Space still leads.
    expect(press(router, { key: ' ', code: 'Space', ctrlKey: true })).toBeNull();
    expect(router.leading).toBe(true);
    expect(press(router, { key: 'b' })).toEqual({ kind: 'toggleFiles' });
  });

  it('pressed while the leader waits: dictation, and the leader ends', () => {
    const router = new KeyRouter('mac');
    press(router, { key: ' ', code: 'Space', ctrlKey: true });
    expect(press(router, { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true })).toEqual({ kind: 'dictate' });
    expect(router.leading).toBe(false);
  });

  it('needs both Ctrl and Shift, and nothing else', () => {
    for (const platform of ['mac', 'other'] as const) {
      expect(one(platform, { key: ' ', code: 'Space', shiftKey: true })).toBeNull();
      expect(one(platform, { key: ' ', code: 'Space', metaKey: true, shiftKey: true })).toBeNull();
      expect(one(platform, { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true, altKey: true })).toBeNull();
      expect(one(platform, { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true, metaKey: true })).toBeNull();
    }
  });
});

describe('a hardware keyboard', () => {
  afterEach(() => forgetHardwareKeyboard());

  it('is known once a key event arrives (a soft keyboard sends none), and not before', () => {
    expect(hardwareKeyboardSeen()).toBe(false);
    noteHardwareKey();
    expect(hardwareKeyboardSeen()).toBe(true);
  });

  it('writes a chord as the system shows it', () => {
    expect(shortcutLabel('mac', 'palette')).toBe('⌘K');
    expect(shortcutLabel('other', 'palette')).toBe('Ctrl+K');
    expect(shortcutLabel('mac', 'terminal')).toBe('⌃`');
    expect(shortcutLabel('other', 'terminal')).toBe('Ctrl+`');
    expect(shortcutLabel('other', 'closeTab')).toBe('Ctrl+W');
    expect(shortcutLabel('mac', 'newTab')).toBe('⌘T');
  });
});

describe('the subscription', () => {
  it('starts with the first listener, is shared, and ends with the last', async () => {
    expect(mockNative.listeners.size).toBe(0);
    const a = await renderHook(() => useNativeKeys(() => undefined));
    const b = await renderHook(() => useNativeKeys(() => undefined));
    expect(mockNative.listeners.size).toBe(1);
    expect(mockNative.subscribed).toBe(1);
    await a.unmount();
    expect(mockNative.listeners.size).toBe(1);
    await b.unmount();
    expect(mockNative.listeners.size).toBe(0);
  });

  it('does nothing, and throws nothing, without the native module (tests, web, an old build)', async () => {
    mockNative.present = false;
    const seen: KeyDownEvent[] = [];
    const hook = await renderHook(() => useNativeKeys((e) => seen.push(e), { paletteKeys: true }));
    expect(mockNative.listeners.size).toBe(0);
    expect(mockNative.palette).toEqual([]);
    await hook.unmount();
    expect(seen).toEqual([]);
  });
});

describe('a native key', () => {
  it('reaches the listener as a key event with the W3C fields, and says a hardware keyboard is there', async () => {
    const seen: KeyDownEvent['nativeEvent'][] = [];
    await renderHook(() => useNativeKeys((e) => seen.push(e.nativeEvent)));
    expect(hardwareKeyboardSeen()).toBe(false);
    await send({ key: 'W', code: 'KeyW', meta: true, shift: true, repeat: true });
    expect(seen).toEqual([{ key: 'W', code: 'KeyW', metaKey: true, ctrlKey: false, altKey: false, shiftKey: true, repeat: true }]);
    expect(hardwareKeyboardSeen()).toBe(true);
  });

  it('feeds the shell’s router: ⌘ chords on an iPad, Ctrl chords on Android, the Ctrl+Space leader across two keys', async () => {
    const got: (Shortcut | null)[] = [];
    let router = new KeyRouter('mac');
    await renderHook(() => useNativeKeys((e) => got.push(router.press(e.nativeEvent))));
    await send({ key: 'k', code: 'KeyK', meta: true });
    await send({ key: 'k', code: 'KeyK', meta: true, ctrl: true });
    await send({ key: '1', code: 'Digit1', meta: true });
    await send({ key: 'Tab', code: 'Tab', ctrl: true, shift: true });
    await send({ key: '`', code: 'Backquote', ctrl: true });
    expect(got).toEqual([{ kind: 'palette' }, { kind: 'workspaces' }, { kind: 'tab', n: 1 }, { kind: 'prevTab' }, { kind: 'terminal' }]);

    got.length = 0;
    router = new KeyRouter('other');
    await send({ key: 'O', code: 'KeyO', ctrl: true, shift: true });
    await send({ key: ' ', code: 'Space', ctrl: true });
    await send({ key: 'B', code: 'KeyB', shift: true });
    await send({ key: ',', code: 'Comma', ctrl: true });
    expect(got).toEqual([{ kind: 'sessions' }, null, { kind: 'toggleCompact' }, { kind: 'settings' }]);
  });

  it('ends the leader when the module says its window passed with no key (`Unidentified`)', async () => {
    const router = new KeyRouter('mac');
    const got: (Shortcut | null)[] = [];
    await renderHook(() => useNativeKeys((e) => got.push(router.press(e.nativeEvent))));
    await send({ key: ' ', code: 'Space', ctrl: true });
    expect(router.leading).toBe(true);
    await send({ key: 'Unidentified', code: '' });
    expect(router.leading).toBe(false);
    await send({ key: 'k', code: 'KeyK', meta: true });
    expect(got).toEqual([null, null, { kind: 'palette' }]);
  });

  it('goes to the newest listener first, and no further once one stops it (the palette before the shell)', async () => {
    const order: string[] = [];
    await renderHook(() => useNativeKeys(() => order.push('shell')));
    const palette = await renderHook(() =>
      useNativeKeys((e) => {
        order.push('palette');
        if (e.nativeEvent.key === 'Escape') e.stopPropagation();
      }),
    );
    await send({ key: 'Escape', code: 'Escape' });
    await send({ key: 'k', code: 'KeyK', meta: true });
    expect(order).toEqual(['palette', 'palette', 'shell']);
    await palette.unmount();
    await send({ key: 'Escape', code: 'Escape' });
    expect(order).toEqual(['palette', 'palette', 'shell', 'shell']);
  });

  it('reaches the newest handler a listener rendered with', async () => {
    const seen: string[] = [];
    const { rerender } = await renderHook(({ name }: { name: string }) => useNativeKeys(() => seen.push(name)), { initialProps: { name: 'first' } });
    await rerender({ name: 'second' });
    await send({ key: 'k', code: 'KeyK', ctrl: true });
    expect(seen).toEqual(['second']);
    expect(mockNative.subscribed).toBe(1);
  });
});

describe('the palette’s keys', () => {
  it('are asked for while a listener wants them, and given back when it goes', async () => {
    const shell = await renderHook(() => useNativeKeys(() => undefined));
    expect(mockNative.palette).toEqual([]);
    const palette = await renderHook(() => useNativeKeys(() => undefined, { paletteKeys: true }));
    expect(mockNative.palette).toEqual([true]);
    await palette.unmount();
    expect(mockNative.palette).toEqual([true, false]);
    await shell.unmount();
    expect(mockNative.palette).toEqual([true, false]);
  });
});

describe('the palette with native keys', () => {
  let back: ReturnType<typeof fakeBack>;
  let stop: (() => void) | null = null;
  beforeEach(() => {
    back = fakeBack();
  });
  afterEach(async () => {
    await act(async () => stop?.());
    stop = null;
    back.restore();
    await restoreWindow();
  });

  async function paletteOn(width: number, category: string) {
    await setWindow(width);
    const env = await marksFleet();
    stop = env.stop;
    const tabs = await TabStore.load(new MemoryStorage());
    tabs.open({ machineId: env.machineId, sessionId: 'f1', title: 'Broke the build', cwd: '/home/me/api' });
    tabs.open({ machineId: env.machineId, sessionId: 'w1', title: 'Busy one', cwd: '/home/me/shop' });
    tabs.open({ machineId: env.machineId, sessionId: 'n1', title: 'Asks a question', cwd: '/home/me/shop' });
    const layout = await LayoutStore.load(new MemoryStorage());
    await mountShell(env.fleet, tabs, layout);
    await pump();
    await fireEvent.press(screen.getByLabelText('Search'));
    await fireEvent.press(within(screen.getByLabelText('Palette')).getByRole('tab', { name: category }));
    return { env, tabs, sheet: () => screen.getByLabelText('Palette') };
  }

  it('asks for the plain keys while open; ↑↓ move, Tab changes the category, ↵ runs; the hints show after the first key', async () => {
    const { env, tabs, sheet } = await paletteOn(412, 'Tabs');
    expect(mockNative.palette).toEqual([true]);
    expect(within(sheet()).queryByTestId('palette-hints')).toBeNull();
    const rows = () => screen.getAllByTestId('palette-row');
    const chosen = () => rows().find((r) => r.props.accessibilityState?.selected)?.props.accessibilityLabel;
    expect(chosen()).toBe('Broke the build');
    await send({ key: 'ArrowDown', code: 'ArrowDown' });
    expect(chosen()).toBe('Busy one');
    expect(within(sheet()).getByTestId('palette-hints')).toBeTruthy();
    await send({ key: 'Tab', code: 'Tab' });
    expect(within(sheet()).getByRole('tab', { name: 'Files', selected: true })).toBeTruthy();
    await send({ key: 'Tab', code: 'Tab', shift: true });
    expect(within(sheet()).getByRole('tab', { name: 'Tabs', selected: true })).toBeTruthy();
    await send({ key: 'ArrowDown', code: 'ArrowDown' });
    await send({ key: 'Enter', code: 'Enter' });
    expect(screen.queryByLabelText('Palette')).toBeNull();
    expect(tabs.snapshot().active).toBe(`${env.machineId}/w1`);
    expect(mockNative.palette).toEqual([true, false]);
  });

  it('esc closes it and gives the plain keys back', async () => {
    await paletteOn(1200, 'All');
    await send({ key: 'Escape', code: 'Escape' });
    expect(screen.queryByLabelText('Palette')).toBeNull();
    expect(mockNative.palette).toEqual([true, false]);
  });
});

describe('the review’s keys', () => {
  let app: FakeAppState;
  const a = {};
  const b = {};
  beforeEach(() => {
    app = fakeAppState();
  });
  afterEach(() => {
    releaseReviewKeys(a);
    releaseReviewKeys(b);
    app.restore();
  });

  it('are asked for while a review holds them, once however often it is claimed, and given back when it lets go', async () => {
    await renderHook(() => useNativeKeys(() => undefined));
    expect(mockNative.review).toEqual([]);
    claimReviewKeys(a);
    expect(holdsReviewKeys(a)).toBe(true);
    expect(mockNative.review).toEqual([true]);
    claimReviewKeys(a);
    expect(mockNative.review).toEqual([true]);
    releaseReviewKeys(a);
    expect(holdsReviewKeys(a)).toBe(false);
    expect(mockNative.review).toEqual([true, false]);
    expect(mockNative.palette).toEqual([]);
  });

  it('the review touched last holds them; another one letting go changes nothing', async () => {
    await renderHook(() => useNativeKeys(() => undefined));
    claimReviewKeys(a);
    claimReviewKeys(b);
    expect([holdsReviewKeys(a), holdsReviewKeys(b)]).toEqual([false, true]);
    releaseReviewKeys(a);
    expect(holdsReviewKeys(b)).toBe(true);
    expect(mockNative.review).toEqual([true]);
    releaseReviewKeys(b);
    expect(mockNative.review).toEqual([true, false]);
  });

  it('are given back when the last listener goes, and asked for again when one comes back', async () => {
    const hook = await renderHook(() => useNativeKeys(() => undefined));
    claimReviewKeys(a);
    await hook.unmount();
    expect(mockNative.review).toEqual([true, false]);
    await renderHook(() => useNativeKeys(() => undefined));
    expect(mockNative.review).toEqual([true, false, true]);
  });

  it('are never asked for without a listener (nothing would hear them)', () => {
    claimReviewKeys(a);
    expect(mockNative.review).toEqual([]);
  });

  it('are given back, and the review lets go, when the app leaves the front', async () => {
    await renderHook(() => useNativeKeys(() => undefined));
    claimReviewKeys(a);
    await app.set('background');
    expect(holdsReviewKeys(a)).toBe(false);
    expect(mockNative.review).toEqual([true, false]);
    await app.set('active');
    expect(mockNative.review).toEqual([true, false]);
    claimReviewKeys(a);
    expect(mockNative.review).toEqual([true, false, true]);
  });

  it('do not change the palette’s keys, and the palette’s do not change them', async () => {
    await renderHook(() => useNativeKeys(() => undefined));
    claimReviewKeys(a);
    const palette = await renderHook(() => useNativeKeys(() => undefined, { paletteKeys: true }));
    await palette.unmount();
    expect(mockNative.palette).toEqual([true, false]);
    expect(mockNative.review).toEqual([true]);
  });

  it('throw nothing with a build whose module has no setReviewKeys, nor without the module', async () => {
    mockNative.withReview = false;
    await renderHook(() => useNativeKeys(() => undefined));
    expect(() => claimReviewKeys(a)).not.toThrow();
    expect(() => releaseReviewKeys(a)).not.toThrow();
    mockNative.present = false;
    expect(() => claimReviewKeys(b)).not.toThrow();
  });
});
