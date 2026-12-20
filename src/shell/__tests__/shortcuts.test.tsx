import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';

import { MemoryStorage } from '../../machines/store';
import { LayoutStore } from '../../state/layout';
import { TabStore } from '../../state/tabs';
import { toolsFleet } from '../../testing/toolsHost';
import { onDictationToggle } from '../../voice/shortcut';
import { forgetHardwareKeyboard } from '../keys';
import { fakeBack } from '../testBack';
import { mountShell } from '../testShell';
import { pump } from '../../testing/relayHarness';
import { restoreWindow, setWindow } from '../testWindow';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
beforeEach(() => {
  back = fakeBack();
  // Android with a keyboard: Ctrl chords (Jest's React Native is iOS by default).
  jest.replaceProperty(Platform, 'OS', 'android');
});
afterEach(async () => {
  jest.restoreAllMocks();
  await act(async () => stop?.());
  stop = null;
  back.restore();
  forgetHardwareKeyboard();
  await restoreWindow();
});

async function shellAt(width: number) {
  await setWindow(width);
  const env = await toolsFleet();
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: env.machineId, sessionId: '00000000000000aa', title: 'Write the 1.4 changelog', cwd: '/home/me/shop' });
  tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  const layout = await LayoutStore.load(new MemoryStorage());
  const { screens } = await mountShell(env.fleet, tabs, layout);
  await pump();
  const first = `${env.machineId}/00000000000000aa`;
  const second = `${env.machineId}/ws-1`;
  return { env, tabs, layout, screens, first, second };
}

/** A key pressed with the focus anywhere in the shell (here: in the shown conversation). */
const press = (k: string, mods: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean; code?: string } = {}) =>
  act(async () => {
    fireEvent(screen.getByTestId('shell-content'), 'keyDown', { nativeEvent: { key: k, ...mods }, stopPropagation: () => undefined });
  });

describe('shortcuts on a wide window', () => {
  it('Ctrl+K opens the palette, Escape closes it; Ctrl+Alt+K opens it on Workspaces', async () => {
    await shellAt(1200);
    await press('k', { ctrlKey: true });
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    await press('Escape');
    expect(screen.queryByLabelText('Palette')).toBeNull();
    await press('k', { ctrlKey: true, altKey: true });
    expect(within(screen.getByLabelText('Palette')).getByRole('tab', { name: 'Workspaces', selected: true })).toBeTruthy();
  });

  it('Ctrl+Tab / Ctrl+Shift+Tab move between tabs, Ctrl+1 and Ctrl+9 go to the first and last', async () => {
    const { tabs, first, second } = await shellAt(1200);
    expect(tabs.snapshot().active).toBe(second);
    await press('Tab', { ctrlKey: true });
    expect(tabs.snapshot().active).toBe(first);
    await press('Tab', { ctrlKey: true, shiftKey: true });
    expect(tabs.snapshot().active).toBe(second);
    await press('1', { ctrlKey: true });
    expect(tabs.snapshot().active).toBe(first);
    await press('9', { ctrlKey: true });
    expect(tabs.snapshot().active).toBe(second);
  });

  it('Ctrl+T opens a new agent tab; Ctrl+Shift+W closes the shown tab', async () => {
    const { tabs, first } = await shellAt(1200);
    await press('W', { ctrlKey: true, shiftKey: true });
    expect(tabs.snapshot().tabs.map((t) => `${t.machineId}/${t.sessionId}`)).toEqual([first]);
    await press('t', { ctrlKey: true });
    expect(tabs.snapshot().active).toBeNull();
  });

  it('Ctrl+B hides and shows the right sidebar; Ctrl+Space Shift+B folds the left one to its rail', async () => {
    await shellAt(1200);
    await press('b', { ctrlKey: true });
    expect(screen.queryByTestId('docked-right')).toBeNull();
    await press('b', { ctrlKey: true });
    expect(screen.getByTestId('docked-right')).toBeTruthy();
    await press(' ', { ctrlKey: true, code: 'Space' });
    await press('B', { shiftKey: true });
    expect(StyleSheet.flatten(screen.getByTestId('docked-left').props.style).width).toBe(42);
  });

  it('Ctrl+` toggles the floating terminal; while it shows, other shortcuts are the terminal’s', async () => {
    const { tabs, second } = await shellAt(1200);
    await press('`', { ctrlKey: true });
    expect(screen.getByTestId('floating-terminal')).toBeTruthy();
    await press('Tab', { ctrlKey: true });
    await press('k', { ctrlKey: true });
    expect(tabs.snapshot().active).toBe(second);
    expect(screen.queryByLabelText('Palette')).toBeNull();
    await press('`', { ctrlKey: true });
    expect(screen.queryByTestId('floating-terminal')).toBeNull();
  });

  it('Ctrl+Shift+O opens Sessions, Ctrl+, Configuration, Ctrl+Shift+A the Agents panel', async () => {
    await shellAt(1200);
    await press('O', { ctrlKey: true, shiftKey: true });
    expect(await screen.findByLabelText('Sessions screen')).toBeTruthy();
    await press('Escape');
    await press(',', { ctrlKey: true });
    expect(await screen.findByLabelText('Settings screen')).toBeTruthy();
    await press('Escape');
    await press('A', { ctrlKey: true, shiftKey: true });
    expect(within(screen.getByTestId('activity-rail')).getByRole('tab', { name: 'Agents', selected: true })).toBeTruthy();
  });

  it('plain typing does nothing to the shell', async () => {
    const { tabs, second } = await shellAt(1200);
    await press('k');
    await press('Tab');
    expect(screen.queryByLabelText('Palette')).toBeNull();
    expect(tabs.snapshot().active).toBe(second);
  });
});

describe('on a phone with a keyboard', () => {
  it('opens the palette, moves between tabs and opens the right drawer', async () => {
    const { tabs, first } = await shellAt(412);
    await press('k', { ctrlKey: true });
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    await press('Escape');
    await press('Tab', { ctrlKey: true });
    expect(tabs.snapshot().active).toBe(first);
    await press('b', { ctrlKey: true });
    expect(screen.getByTestId('drawer-scrim-right')).toBeTruthy();
    await press('Escape');
    expect(screen.queryByTestId('drawer-scrim-right')).toBeNull();
  });
});

// Ctrl+Shift+Space: the shell hands it to the shown conversation's composer through
// src/voice/shortcut.ts; with an overlay over the conversation, nothing hears it.
describe('Ctrl+Shift+Space', () => {
  let heard = 0;
  let off: (() => void) | null = null;
  beforeEach(() => {
    heard = 0;
  });
  afterEach(() => {
    off?.();
    off = null;
  });

  it('toggles dictation in the shown composer; Ctrl+Space stays the leader', async () => {
    const { layout } = await shellAt(1200);
    off = onDictationToggle(() => heard++);
    await press(' ', { ctrlKey: true, shiftKey: true, code: 'Space' });
    expect(heard).toBe(1);
    await press(' ', { ctrlKey: true, shiftKey: true, code: 'Space' });
    expect(heard).toBe(2);
    // The leader: Ctrl+Space Shift+B folds the left sidebar, dictation untouched.
    const compact = layout.snapshot().left;
    await press(' ', { ctrlKey: true, code: 'Space' });
    await press('B', { shiftKey: true });
    expect(layout.snapshot().left).not.toBe(compact);
    expect(heard).toBe(2);
  });

  it('reaches no composer while an overlay covers the conversation', async () => {
    await shellAt(1200);
    off = onDictationToggle(() => heard++);
    await press('k', { ctrlKey: true });
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    await press(' ', { ctrlKey: true, shiftKey: true, code: 'Space' });
    expect(heard).toBe(0);
  });
});
