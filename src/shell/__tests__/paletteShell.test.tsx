import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MemoryStorage } from '../../machines/store';
import { LayoutStore } from '../../state/layout';
import { keyOf, TabStore } from '../../state/tabs';
import { colors } from '../../theme';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { forgetHardwareKeyboard } from '../keys';
import { fakeBack } from '../testBack';
import { marksFleet, mountShell } from '../testShell';
import { restoreWindow, setWindow } from '../testWindow';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
beforeEach(() => {
  back = fakeBack();
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  forgetHardwareKeyboard();
  await restoreWindow();
});

/** Two tabs open in shop (the second shown), one in api; the palette open on `category`. */
async function paletteOn(width: number, category?: string) {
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
  if (category) await fireEvent.press(within(screen.getByLabelText('Palette')).getByRole('tab', { name: category }));
  return { env, tabs, layout, sheet: () => screen.getByLabelText('Palette') };
}

const rows = () => screen.getAllByTestId('palette-row');
const rowNamed = (name: string) => rows().find((r) => r.props.accessibilityLabel === name)!;
const key = (target: Parameters<typeof fireEvent>[0], k: string, extra: Record<string, unknown> = {}) => fireEvent(target, 'keyDown', { nativeEvent: { key: k, ...extra }, stopPropagation: () => undefined });

describe('palette', () => {
  it('filters as you type and opens a result as a tab', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await fireEvent.press(screen.getByLabelText('Search'));
    const sheet = screen.getByLabelText('Palette');
    expect(within(sheet).getAllByTestId('palette-row').length).toBeGreaterThan(5);
    await fireEvent.changeText(within(sheet).getByLabelText('Search commands, workspaces, files…'), 'broke');
    const found = within(sheet).getAllByTestId('palette-row').map((r) => r.props.accessibilityLabel);
    expect(found).toContain('Broke the build');
    for (const other of ['Busy one', 'Asks a question', 'Quiet one']) expect(found).not.toContain(other);
    await fireEvent.press(within(sheet).getByLabelText('Broke the build'));
    await pump();
    expect(screen.queryByLabelText('Palette')).toBeNull();
    expect(screen.getByTestId(`session-tab-${env.machineId}/f1`).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('finds the shown session’s files and branches, and the Settings pages', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    const store = await TabStore.load(new MemoryStorage());
    store.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
    const { screens } = await mountShell(env.fleet, store);
    await pump();
    await fireEvent.press(screen.getByLabelText('Search'));
    const sheet = await screen.findByLabelText('Palette');
    await fireEvent.changeText(within(sheet).getByLabelText('Search commands, workspaces, files…'), 'readme');
    expect(within(sheet).getByRole('header', { name: 'Files' })).toBeTruthy();
    await fireEvent.press(within(sheet).getByLabelText('README.md'));
    expect(screens).toEqual([{ name: 'File', machineId: env.machineId, path: '/home/me/shop/README.md' }]);
    await fireEvent.press(screen.getByLabelText('Search'));
    await pump();
    await fireEvent.changeText(screen.getByLabelText('Search commands, workspaces, files…'), 'feature');
    expect(screen.getByRole('header', { name: 'Branches' })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('feature/checkout'));
    await pump();
    // A branch opens the drawer's Branches (the desktop switches to it; the phone doesn't write).
    expect(within(screen.getByLabelText('Files sidebar')).getByRole('tab', { name: 'Branches', selected: true })).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Search'));
    await fireEvent.changeText(screen.getByLabelText('Search commands, workspaces, files…'), 'appearance');
    await fireEvent.press(screen.getByLabelText('Appearance'));
    await pump();
    // A Settings page opens in the Settings overlay, not as a pushed screen.
    expect(screen.getByLabelText('Appearance screen')).toBeTruthy();
    expect(screens.slice(1)).toEqual([]);
  });

  it('narrows to a category with its chips, as the desktop’s category row', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await fireEvent.press(screen.getByLabelText('Search'));
    const sheet = screen.getByLabelText('Palette');
    for (const chip of ['All', 'Commands', 'Workspaces', 'Tabs', 'Files', 'Branches']) expect(within(sheet).getByRole('tab', { name: chip })).toBeTruthy();
    expect(within(sheet).getByRole('tab', { name: 'All', selected: true })).toBeTruthy();
    await fireEvent.press(within(sheet).getByRole('tab', { name: 'Commands' }));
    expect(within(sheet).getByLabelText('Type a command or screen…')).toBeTruthy();
    expect(within(sheet).getByText('Gentle Shell')).toBeTruthy();
    expect(within(sheet).queryByText('Workspaces', { exact: true })?.props.accessibilityRole).not.toBe('header');
  });

  it('opens Usage as the desktop’s overlay even with no tab shown (overlays.rs `open_usage`)', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const { screens } = await mountShell(env.fleet);
    await fireEvent.press(screen.getByLabelText('Search'));
    await fireEvent.changeText(screen.getByLabelText('Search commands, workspaces, files…'), 'usage');
    await fireEvent.press(screen.getByLabelText('Usage & stats'));
    expect(await screen.findByLabelText('Usage screen')).toBeTruthy();
    // The machine it reads, as the screen picked it.
    expect(screen.getByRole('tab', { name: 'Workstation', selected: true })).toBeTruthy();
    expect(screens).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByLabelText('Usage screen')).toBeNull();
  });
});

describe('the category tabs', () => {
  it('are the desktop’s chips: a tab list, the chosen one in the accent', async () => {
    const { sheet } = await paletteOn(412);
    const list = within(sheet()).getByLabelText('Categories');
    expect(list.props.accessibilityRole).toBe('tablist');
    expect(within(list).getAllByRole('tab').map((c) => c.props.accessibilityLabel)).toEqual(['All', 'Commands', 'Workspaces', 'Tabs', 'Files', 'Branches']);
    const all = within(list).getByRole('tab', { name: 'All', selected: true });
    expect(StyleSheet.flatten(all.props.style)).toMatchObject({ height: 28, borderRadius: 999, borderWidth: 1 });
    expect(StyleSheet.flatten(within(all).getByText('All').props.style).color).toBe(colors.accent);
    expect(StyleSheet.flatten(within(list).getByText('Tabs').props.style).color).toBe(colors.muted);
  });
});

describe('workspace rows', () => {
  it('give the tab count and the current check, with Rename and Close on each workspace that has tabs', async () => {
    await paletteOn(412, 'Workspaces');
    const shop = rowNamed('shop');
    expect(shop.props.accessibilityHint).toBe('2 tabs · current');
    expect(shop.props.accessibilityState).toMatchObject({ selected: true });
    expect(rowNamed('Workstation').props.accessibilityState).toMatchObject({ selected: false });
    expect(rowNamed('api').props.accessibilityHint).toBe('1 tab');
    expect(within(shop).getByRole('button', { name: 'Rename' })).toBeTruthy();
    expect(within(shop).getByRole('button', { name: 'Close workspace' })).toBeTruthy();
    // docs has no open tab: nothing to close there.
    expect(within(rowNamed('docs')).getByRole('button', { name: 'Rename' })).toBeTruthy();
    expect(within(rowNamed('docs')).queryByRole('button', { name: 'Close workspace' })).toBeNull();
  });

  it('renames inline: ↵ keeps the name (kept on the phone, everywhere the workspace is named), esc gives up', async () => {
    const { layout, env } = await paletteOn(412, 'Workspaces');
    await fireEvent.press(within(rowNamed('shop')).getByRole('button', { name: 'Rename' }));
    const field = screen.getByLabelText('Workspace name');
    expect(field.props.value).toBe('shop');
    await fireEvent.changeText(field, '  Shop front ');
    await fireEvent(field, 'submitEditing');
    expect(screen.queryByLabelText('Workspace name')).toBeNull();
    expect(rowNamed('Shop front')).toBeTruthy();
    expect(layout.workspaceNames()).toEqual({ [`${env.machineId}:/home/me/shop`]: 'Shop front' });
    // The title bar's chip names it too.
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.getByTestId('workspace-chip')).toHaveTextContent('Shop front');
    // esc cancels a rename.
    await fireEvent.press(screen.getByLabelText('Search'));
    await fireEvent.press(within(screen.getByLabelText('Palette')).getByRole('tab', { name: 'Workspaces' }));
    await fireEvent.press(within(rowNamed('api')).getByRole('button', { name: 'Rename' }));
    await fireEvent.changeText(screen.getByLabelText('Workspace name'), 'Nope');
    await key(screen.getByLabelText('Workspace name'), 'Escape');
    expect(screen.queryByLabelText('Workspace name')).toBeNull();
    expect(rowNamed('api')).toBeTruthy();
    expect(screen.getByLabelText('Palette')).toBeTruthy();
  });

  it('closes a workspace’s tabs, the palette staying open', async () => {
    const { tabs, env } = await paletteOn(412, 'Workspaces');
    await fireEvent.press(within(rowNamed('shop')).getByRole('button', { name: 'Close workspace' }));
    expect(tabs.snapshot().tabs.map(keyOf)).toEqual([`${env.machineId}/f1`]);
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    expect(rowNamed('shop').props.accessibilityHint).toBe('0 tabs');
  });
});

describe('the footer’s key hints and the keys', () => {
  it('shows no hints without a hardware keyboard, and the desktop’s four once one is known', async () => {
    const { sheet } = await paletteOn(412);
    expect(within(sheet()).queryByTestId('palette-hints')).toBeNull();
    await key(within(sheet()).getByLabelText('Search commands, workspaces, files…'), 'Shift', { shiftKey: true });
    const hints = within(sheet()).getByTestId('palette-hints');
    for (const word of ['navigate', 'run', 'category', 'close']) expect(within(hints).getByText(word)).toBeTruthy();
    for (const glyph of ['↑', '↓', '↵', '←', '→', 'esc']) expect(within(hints).getByText(glyph)).toBeTruthy();
  });

  it('↑↓ move the chosen row, ↵ runs it, ←→ change the category while nothing is typed, esc closes', async () => {
    const { tabs, env, sheet } = await paletteOn(412, 'Tabs');
    const field = () => within(sheet()).getByLabelText('Find a tab by title or workspace…');
    const chosen = () => rows().find((r) => r.props.accessibilityState?.selected)?.props.accessibilityLabel;
    expect(chosen()).toBe('Broke the build');
    await key(field(), 'ArrowDown');
    expect(chosen()).toBe('Busy one');
    await key(field(), 'ArrowUp');
    await key(field(), 'ArrowUp');
    // Wraps, as the desktop's `move_selection`.
    expect(chosen()).toBe('Asks a question');
    await key(field(), 'ArrowRight');
    expect(within(sheet()).getByRole('tab', { name: 'Files', selected: true })).toBeTruthy();
    await key(within(sheet()).getByLabelText('Find a file…'), 'ArrowLeft');
    expect(within(sheet()).getByRole('tab', { name: 'Tabs', selected: true })).toBeTruthy();
    await key(field(), 'ArrowDown');
    await key(field(), 'Enter');
    expect(screen.queryByLabelText('Palette')).toBeNull();
    expect(tabs.snapshot().active).toBe(`${env.machineId}/w1`);
    await fireEvent.press(screen.getByLabelText('Search'));
    await key(screen.getByLabelText('Search commands, workspaces, files…'), 'Escape');
    expect(screen.queryByLabelText('Palette')).toBeNull();
  });

  it('with a rename going on, the hints say rename and cancel rename', async () => {
    const { sheet } = await paletteOn(412, 'Workspaces');
    await key(within(sheet()).getByLabelText('Find or create a workspace…'), 'Shift', { shiftKey: true });
    await fireEvent.press(within(rowNamed('shop')).getByRole('button', { name: 'Rename' }));
    const hints = within(sheet()).getByTestId('palette-hints');
    expect(within(hints).getByText('rename')).toBeTruthy();
    expect(within(hints).getByText('cancel rename')).toBeTruthy();
  });
});

describe('on a wide window', () => {
  it('is the desktop’s centred panel, 680 × 560 at most, and a rename shows in the docked sidebar', async () => {
    await paletteOn(1200, 'Workspaces');
    expect(StyleSheet.flatten(screen.getByTestId('palette-panel').props.style)).toMatchObject({ width: 680, height: 560, maxWidth: '100%', maxHeight: '100%', borderRadius: 16 });
    await fireEvent.press(within(rowNamed('shop')).getByRole('button', { name: 'Rename' }));
    await fireEvent.changeText(screen.getByLabelText('Workspace name'), 'Shop front');
    await fireEvent(screen.getByLabelText('Workspace name'), 'submitEditing');
    await act(async () => expect(back.press()).toBe(true));
    expect(within(screen.getByTestId('docked-left')).getAllByText('Shop front').length).toBeGreaterThan(0);
  });
});
