import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BrowserStore } from '../../browser/store';
import { MemoryStorage, type KeyValueStorage } from '../../machines/store';
import { LAYOUT_KEY, LayoutStore } from '../../state/layout';
import { keyOf, tabKey, TabStore } from '../../state/tabs';
import { colors } from '../../theme';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { BottomSheet } from '../../ui/BottomSheet';
import { ResizeHandle } from '../Docked';
import { windowClass } from '../layout';
import { fakeBack } from '../../testing/shell/testBack';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';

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
  await restoreWindow();
});

const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);
const widthOf = (testID: string) => style(testID).width;
const saved = async (storage: KeyValueStorage) => JSON.parse((await storage.getItem(LAYOUT_KEY)) ?? 'null');
const at = (pageX: number) => ({ nativeEvent: { pageX, pageY: 400, timestamp: 0 }, touchHistory: { touchBank: [] } });
const filesHandle = () => screen.getByLabelText('Resize Files sidebar');

async function liveShell(width: number, storage: KeyValueStorage = new MemoryStorage()) {
  await setWindow(width);
  const env = await toolsFleet();
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  const layout = await LayoutStore.load(storage);
  await mountShell(env.fleet, tabs, layout);
  await pump();
  return { env, tabs, layout, storage };
}


describe('a narrow window (a phone)', () => {
  it('keeps both drawers: nothing docked, the chip and the Files button open them over the conversation', async () => {
    await liveShell(412);
    expect(screen.queryByTestId('docked-left')).toBeNull();
    expect(screen.queryByTestId('docked-right')).toBeNull();
    expect(screen.queryByLabelText('Sidebar')).toBeNull();
    expect(screen.queryByRole('adjustable')).toBeNull();
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
    expect(screen.getByTestId('drawer-scrim-left')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    await fireEvent.press(screen.getByLabelText('Show Files sidebar'));
    expect(screen.getByLabelText('Files sidebar')).toBeTruthy();
    expect(screen.getByTestId('drawer-scrim-right')).toBeTruthy();
  });
});

describe('a medium window (a foldable unfolded, an iPad in portrait or Split View)', () => {
  it('shows the left sidebar beside the conversation at the desktop’s width, the right one stays a drawer', async () => {
    await liveShell(700);
    expect(screen.getByTestId('docked-left')).toBeTruthy();
    expect(widthOf('docked-left')).toBe(260);
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
    expect(screen.queryByTestId('drawer-scrim-left')).toBeNull();
    expect(screen.getByTestId('shell-content')).toBeTruthy();
    expect(screen.queryByTestId('docked-right')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Show panel'));
    expect(screen.getByTestId('drawer-scrim-right')).toBeTruthy();
  });

  it('opens the workspace menu from the chip; the sidebar compacts to its rail from its own toggle, and it is remembered', async () => {
    const { storage } = await liveShell(700);
    const chip = screen.getByTestId('workspace-chip');
    expect(chip.props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(chip);
    expect(screen.getByTestId('workspace-menu')).toBeTruthy();
    expect(widthOf('docked-left')).toBe(260);
    await act(async () => expect(back.press()).toBe(true));
    await fireEvent.press(screen.getByLabelText('Compact workspace sidebar'));
    expect(widthOf('docked-left')).toBe(42);
    expect(screen.queryByTestId('drawer-scrim-left')).toBeNull();
    expect(await saved(storage)).toMatchObject({ left: false });
    await fireEvent.press(screen.getByLabelText('Expand workspace sidebar'));
    expect(widthOf('docked-left')).toBe(260);
    expect(await saved(storage)).toMatchObject({ left: true });
  });

  it('starts as the compact rail when it was left so', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, left: false, right: true, rightWidth: 260 }));
    await liveShell(700, storage);
    expect(widthOf('docked-left')).toBe(42);
    expect(screen.getByTestId('shell-content')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Expand workspace sidebar'));
    expect(widthOf('docked-left')).toBe(260);
  });
});

describe('an expanded window (an iPad in landscape, a large foldable)', () => {
  it('docks both sidebars; the right one shows its tools as the drawer does', async () => {
    await liveShell(1200);
    expect(widthOf('docked-left')).toBe(260);
    expect(widthOf('docked-right')).toBe(260);
    expect(screen.getByLabelText('Files sidebar')).toBeTruthy();
    expect(screen.getByLabelText('Activity rail')).toBeTruthy();
    expect(screen.queryByTestId('drawer-scrim-right')).toBeNull();
  });

  it('hides and shows the right sidebar from the activity rail’s toggle (the only one), and remembers it', async () => {
    const { storage } = await liveShell(1200);
    await fireEvent.press(screen.getByLabelText('Hide panels'));
    expect(screen.queryByTestId('docked-right')).toBeNull();
    expect(screen.queryByTestId('drawer-scrim-right')).toBeNull();
    expect(await saved(storage)).toMatchObject({ right: false });
    await fireEvent.press(screen.getByLabelText('Show panel'));
    expect(widthOf('docked-right')).toBe(260);
    expect(await saved(storage)).toMatchObject({ right: true });
  });

  it('resizes the right sidebar by dragging its handle, held to 200–480, and keeps the width', async () => {
    const { storage } = await liveShell(1600);
    const handle = screen.getByLabelText('Resize Files sidebar');
    expect(handle.props.accessibilityRole).toBe('adjustable');
    expect(handle.props.accessibilityValue).toMatchObject({ min: 200, max: 480, now: 260 });
    const at = (pageX: number) => ({ nativeEvent: { pageX, pageY: 400, timestamp: 0 }, touchHistory: { touchBank: [] } });

    await fireEvent(handle, 'responderGrant', at(1340));
    await fireEvent(handle, 'responderMove', at(1240));
    expect(widthOf('docked-right')).toBe(360);
    await fireEvent(handle, 'responderRelease', at(1240));
    expect(await saved(storage)).toMatchObject({ rightWidth: 360 });

    await fireEvent(handle, 'responderGrant', at(1240));
    await fireEvent(handle, 'responderMove', at(400));
    expect(widthOf('docked-right')).toBe(480);
    await fireEvent(handle, 'responderRelease', at(400));
    expect(await saved(storage)).toMatchObject({ rightWidth: 480 });

    await fireEvent(handle, 'responderGrant', at(1120));
    await fireEvent(handle, 'responderMove', at(1590));
    expect(widthOf('docked-right')).toBe(200);
    await fireEvent(handle, 'responderRelease', at(1590));
    expect(await saved(storage)).toMatchObject({ rightWidth: 200, right: true });
    expect(screen.getByTestId('docked-right')).toBeTruthy();
  });

  it('adjusts the width with the accessibility actions and resets it with a double tap, as the desktop’s double-click', async () => {
    const { storage } = await liveShell(1600);
    const handle = () => screen.getByLabelText('Resize Files sidebar');
    await fireEvent(handle(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(widthOf('docked-right')).toBe(280);
    expect(handle().props.accessibilityValue).toMatchObject({ now: 280 });
    await fireEvent(handle(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await fireEvent(handle(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(widthOf('docked-right')).toBe(240);
    expect(await saved(storage)).toMatchObject({ rightWidth: 240 });
    const at = (pageX: number) => ({ nativeEvent: { pageX, pageY: 400, timestamp: 0 }, touchHistory: { touchBank: [] } });
    for (let i = 0; i < 2; i++) {
      await fireEvent(handle(), 'responderGrant', at(1360));
      await fireEvent(handle(), 'responderRelease', at(1360));
    }
    expect(widthOf('docked-right')).toBe(260);
    expect(await saved(storage)).toMatchObject({ rightWidth: 260 });
  });

  it('opens with the width kept from before', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, left: true, right: true, rightWidth: 420 }));
    await liveShell(1600, storage);
    expect(widthOf('docked-right')).toBe(420);
  });
});

describe('the window changing size (fold and unfold, rotation, Split View)', () => {
  it('reflows at once: drawers, then both docked, then only the left, then drawers again', async () => {
    await liveShell(412);
    expect(screen.queryByTestId('docked-left')).toBeNull();
    await setWindow(1000);
    expect(widthOf('docked-left')).toBe(260);
    expect(widthOf('docked-right')).toBe(260);
    await setWindow(700);
    expect(screen.getByTestId('docked-left')).toBeTruthy();
    expect(screen.queryByTestId('docked-right')).toBeNull();
    await setWindow(412);
    expect(screen.queryByTestId('docked-left')).toBeNull();
    expect(screen.queryByLabelText('Sidebar')).toBeNull();
  });

  it('lets the right sidebar yield to the conversation on a narrower window, and gives the width back on a wider one', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, left: true, right: true, rightWidth: 400 }));
    await liveShell(1400, storage);
    expect(widthOf('docked-right')).toBe(400);
    await setWindow(900);
    expect(widthOf('docked-right')).toBe(280);
    await setWindow(1400);
    expect(widthOf('docked-right')).toBe(400);
    expect(await saved(storage)).toMatchObject({ rightWidth: 400 });
  });

  it('does not bring back a drawer opened on the narrow window after it was docked and narrowed again', async () => {
    await liveShell(412);
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    expect(screen.getByTestId('drawer-scrim-left')).toBeTruthy();
    await setWindow(700);
    expect(screen.queryByTestId('drawer-scrim-left')).toBeNull();
    expect(screen.getByTestId('docked-left')).toBeTruthy();
    await setWindow(412);
    expect(screen.queryByTestId('drawer-scrim-left')).toBeNull();
  });
});

it('switches window class at 600 and 840 exactly', async () => {
  expect([599, 599.9, 600, 839, 839.9, 840].map(windowClass)).toEqual(['compact', 'compact', 'medium', 'medium', 'medium', 'expanded']);
  await liveShell(599.5);
  expect(screen.queryByTestId('docked-left')).toBeNull();
  await setWindow(600);
  expect(widthOf('docked-left')).toBe(240);
  expect(screen.queryByTestId('docked-right')).toBeNull();
  await setWindow(839);
  expect(widthOf('docked-left')).toBe(260);
  expect(screen.queryByTestId('docked-right')).toBeNull();
  await setWindow(840);
  expect(widthOf('docked-left')).toBe(260);
  expect(widthOf('docked-right')).toBe(220);
  await setWindow(839);
  expect(screen.queryByTestId('docked-right')).toBeNull();
});

it('saves a drag on release only, and a tap neither resizes nor saves', async () => {
  const storage = new MemoryStorage();
  const spy = jest.spyOn(storage, 'setItem');
  await liveShell(1600, storage);
  await fireEvent(filesHandle(), 'responderGrant', at(1340));
  await fireEvent(filesHandle(), 'responderMove', at(1240));
  await fireEvent(filesHandle(), 'responderMove', at(1200));
  expect(spy).not.toHaveBeenCalled();
  expect(await storage.getItem(LAYOUT_KEY)).toBeNull();
  await fireEvent(filesHandle(), 'responderRelease', at(1200));
  expect(spy).toHaveBeenCalledTimes(1);
  spy.mockClear();
  await fireEvent(filesHandle(), 'responderGrant', at(1300));
  await fireEvent(filesHandle(), 'responderMove', at(1302));
  await fireEvent(filesHandle(), 'responderRelease', at(1302));
  expect(spy).not.toHaveBeenCalled();
});

it('a double tap saves the default 260 even where it does not fit, and shows it once there is room', async () => {
  const storage = new MemoryStorage();
  await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, left: true, right: true, rightWidth: 220 }));
  const { layout } = await liveShell(840, storage);
  for (let i = 0; i < 2; i++) {
    await fireEvent(filesHandle(), 'responderGrant', at(600));
    await fireEvent(filesHandle(), 'responderRelease', at(600));
  }
  expect(widthOf('docked-right')).toBe(220);
  expect(layout.snapshot().rightWidth).toBe(260);
  expect(JSON.parse((await storage.getItem(LAYOUT_KEY)) ?? 'null')).toEqual({ version: 1, left: true, right: true, rightWidth: 260, leftWidth: 260, tabs: 'vertical' });
  await setWindow(1600);
  expect(widthOf('docked-right')).toBe(260);
});

it('keeps the choices in memory when storage fails, rejecting or throwing at once', async () => {
  const rejecting = {
    getItem: async () => {
      throw new Error('x');
    },
    setItem: async () => {
      throw new Error('y');
    },
    removeItem: async () => undefined,
  } as unknown as KeyValueStorage;
  const { layout } = await liveShell(1600, rejecting);
  await fireEvent(filesHandle(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(widthOf('docked-right')).toBe(280);
  expect(layout.snapshot().rightWidth).toBe(280);

  const listener = jest.fn();
  const throwing = {
    getItem: async () => null,
    setItem: () => {
      throw new Error('sync');
    },
    removeItem: async () => undefined,
  } as unknown as KeyValueStorage;
  const store = new LayoutStore(throwing);
  store.subscribe(listener);
  expect(() => store.setLeft(false)).not.toThrow();
  expect(store.snapshot().left).toBe(false);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(() => store.setRightWidth(300)).not.toThrow();
  expect(store.snapshot()).toEqual({ left: false, right: true, rightWidth: 300, leftWidth: 260, tabs: 'vertical' });
});

it('a drawer open before a widening does not come back when the window narrows (700 → 1000 → 700)', async () => {
  await liveShell(700);
  await fireEvent.press(screen.getByLabelText('Show panel'));
  expect(screen.getByTestId('drawer-scrim-right')).toBeTruthy();
  await setWindow(1000);
  expect(screen.queryByTestId('drawer-scrim-right')).toBeNull();
  expect(widthOf('docked-right')).toBeGreaterThan(0);
  await setWindow(700);
  expect(screen.queryByTestId('drawer-scrim-right')).toBeNull();
});

async function framedAt(width: number) {
  await setWindow(width);
  const env = await toolsFleet();
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: env.machineId, sessionId: '00000000000000aa', title: 'Write the 1.4 changelog', cwd: '/home/me/shop' });
  tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  const layout = await LayoutStore.load(new MemoryStorage());
  const { screens } = await mountShell(env.fleet, tabs, layout);
  await pump();
  const first = tabKey(env.machineId, '00000000000000aa');
  const second = tabKey(env.machineId, 'ws-1');
  return { env, tabs, layout, screens, first, second };
}

const expectCard = (testID: string) =>
  expect(style(testID)).toMatchObject({ borderRadius: 12, borderWidth: 1, borderColor: colors.panelEdge, backgroundColor: colors.panel, overflow: 'hidden' });

describe('the frame on a wide window', () => {
  it('puts a thin title bar across the window and the cards in a row under it, with the desktop’s gaps', async () => {
    await framedAt(1200);
    const bar = screen.getByTestId('title-bar');
    expect(StyleSheet.flatten(bar.props.style)).toMatchObject({ minHeight: 36 });
    const row = screen.getByTestId('docked-row');
    expect(style('docked-row')).toMatchObject({ flexDirection: 'row', paddingHorizontal: 6, paddingBottom: 6, gap: 6 });
    expect(within(row).queryByTestId('title-bar')).toBeNull();
    for (const id of ['docked-left', 'conversation-card', 'docked-right', 'activity-rail']) expect(within(row).getByTestId(id)).toBeTruthy();
    expectCard('docked-left');
    expectCard('conversation-card');
    expectCard('docked-right');
    expectCard('activity-rail');
    expect(within(screen.getByTestId('conversation-card')).getByTestId('shell-content')).toBeTruthy();
  });

  it('keeps the title bar’s buttons in the desktop’s order, without a Files toggle where the rail stands', async () => {
    await framedAt(1200);
    const labels = within(screen.getByTestId('title-bar'))
      .getAllByRole('button')
      .map((b) => b.props.accessibilityLabel as string);
    expect(labels.slice(0, 2)).toEqual(['center-button', 'workspace-chip'].map((id) => screen.getByTestId(id).props.accessibilityLabel));
    expect(labels.slice(-4)).toEqual([expect.stringMatching(/^Notifications/), 'Floating terminal', 'Search', 'Menu']);
  });

  it('runs the cards to the bottom under the title bar on a medium window too, the right sidebar a drawer', async () => {
    await framedAt(700);
    const row = screen.getByTestId('docked-row');
    expect(within(row).getByTestId('docked-left')).toBeTruthy();
    expect(within(row).getByTestId('conversation-card')).toBeTruthy();
    expect(within(row).queryByTestId('docked-right')).toBeNull();
    expect(style('title-bar')).toMatchObject({ minHeight: 36 });
  });
});

describe('tabs on a wide window', () => {
  it('lists the tabs in the docked sidebar instead of a strip: the shown one selected, close and new there', async () => {
    const { tabs, first, second } = await framedAt(700);
    expect(screen.queryByTestId('tab-strip')).toBeNull();
    const side = screen.getByTestId('docked-left');
    expect(within(side).getByLabelText('Search tabs')).toBeTruthy();
    expect(within(side).getByTestId(`sidebar-tab-${second}`).props.accessibilityState).toMatchObject({ selected: true });
    expect(within(side).getByTestId(`sidebar-tab-${first}`).props.accessibilityState ?? {}).not.toMatchObject({ selected: true });
    await fireEvent.press(within(side).getByTestId(`sidebar-tab-${first}`));
    expect(tabs.snapshot().active).toBe(first);
    expect(within(side).getByTestId(`sidebar-tab-${first}`).props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(within(side).getByLabelText('Close tab "Fix the form"'));
    expect(tabs.snapshot().tabs.map(keyOf)).toEqual([first]);
    await fireEvent(within(side).getByTestId(`sidebar-tab-${first}`), 'longPress');
    expect(screen.getByLabelText('Tab menu')).toBeTruthy();
  });

  it('brings the tab strip back atop the conversation’s card with horizontal tabs', async () => {
    const { second, layout } = await framedAt(1200);
    expect(screen.queryByTestId('tab-strip')).toBeNull();
    await act(async () => layout.setTabs('horizontal'));
    const strip = within(screen.getByTestId('conversation-card')).getByTestId('tab-strip');
    expect(within(strip).getByTestId(`session-tab-${second}`).props.accessibilityState).toMatchObject({ selected: true });
    await act(async () => layout.setTabs('vertical'));
    expect(screen.queryByTestId('tab-strip')).toBeNull();
  });
});

describe('the activity rail at the far right', () => {
  it('is a vertical rail outside the Files card; the card has no icon row and no Files tab row', async () => {
    await framedAt(1200);
    const rail = screen.getByTestId('activity-rail');
    expect(style('activity-rail')).toMatchObject({ width: 42, flexDirection: 'column' });
    expect(rail.props.accessibilityLabel ?? within(rail).getByLabelText('Activity rail')).toBeTruthy();
    const card = screen.getByTestId('docked-right');
    expect(within(card).queryByLabelText('Activity rail')).toBeNull();
    expect(within(card).queryByLabelText('Sidebar views')).toBeNull();
    expect(within(rail).getByRole('tab', { name: 'Files', selected: true })).toBeTruthy();
    expect(within(card).getByText('shop')).toBeTruthy();
    expect(within(card).getByLabelText('Search files')).toBeTruthy();
    expect(within(card).getAllByTestId('tree-entry').length).toBeGreaterThan(0);
    expect(within(card).getByTestId('files-branch')).toBeTruthy();
    expect(screen.getByLabelText('Resize Files sidebar')).toBeTruthy();
  });

  it('switches the card’s section from the rail', async () => {
    await framedAt(1200);
    const rail = () => screen.getByTestId('activity-rail');
    await fireEvent.press(within(rail()).getByRole('tab', { name: 'Git' }));
    expect(within(rail()).getByRole('tab', { name: 'Git', selected: true })).toBeTruthy();
    const card = () => screen.getByTestId('docked-right');
    expect(within(card()).getByRole('tab', { name: 'Changes, 3', selected: true })).toBeTruthy();
    expect(within(card()).getByRole('tab', { name: 'Branches' })).toBeTruthy();
    expect(within(card()).queryByRole('tab', { name: 'Files' })).toBeNull();
    await fireEvent.press(within(rail()).getByRole('tab', { name: 'Git History' }));
    expect(within(card()).queryByLabelText('Sidebar views')).toBeNull();
    await fireEvent.press(within(rail()).getByRole('tab', { name: 'Agents' }));
    expect(within(rail()).getByRole('tab', { name: 'Agents', selected: true })).toBeTruthy();
    await fireEvent.press(within(rail()).getByRole('tab', { name: 'Files' }));
    expect(within(card()).getAllByTestId('tree-entry').length).toBeGreaterThan(0);
  });

  it('hides and shows the panel from its toggle at the top; the rail stays', async () => {
    await framedAt(1200);
    await fireEvent.press(within(screen.getByTestId('activity-rail')).getByLabelText('Hide panels'));
    expect(screen.queryByTestId('docked-right')).toBeNull();
    expect(screen.getByTestId('activity-rail')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('activity-rail')).getByLabelText('Show panel'));
    expect(screen.getByTestId('docked-right')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('activity-rail')).getByLabelText('Hide panels'));
    await fireEvent.press(within(screen.getByTestId('activity-rail')).getByRole('tab', { name: 'Git' }));
    expect(within(screen.getByTestId('docked-right')).getByRole('tab', { name: 'Changes, 3', selected: true })).toBeTruthy();
  });

  it('opens the right drawer from the rail on a medium window, with its own row of tools over the rail it covers', async () => {
    await framedAt(700);
    const rail = screen.getByTestId('activity-rail');
    await fireEvent.press(within(rail).getByRole('tab', { name: 'Git' }));
    expect(screen.getByTestId('drawer-scrim-right')).toBeTruthy();
    const drawer = screen.getByLabelText('Files sidebar');
    expect(within(drawer).getByLabelText('Activity rail')).toBeTruthy();
    expect(within(drawer).getByRole('tab', { name: 'Changes, 3', selected: true })).toBeTruthy();
    await fireEvent.press(within(drawer).getByRole('tab', { name: 'Agents' }));
    expect(screen.getByTestId('drawer-scrim-right')).toBeTruthy();
    expect(within(screen.getByLabelText('Files sidebar')).getByRole('tab', { name: 'Agents', selected: true })).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByTestId('drawer-scrim-right')).toBeNull();
  });
});

describe('the left sidebar’s foot', () => {
  it('has Agent (a new agent session) and Terminal (the shown machine’s floating terminal, in the shown folder)', async () => {
    const { tabs, screens } = await framedAt(700);
    const side = screen.getByTestId('docked-left');
    const agent = within(side).getByRole('button', { name: 'Agent' });
    const terminal = within(side).getByRole('button', { name: 'Terminal' });
    expect(agent.props.accessibilityHint).toBe('New agent tab');
    expect(terminal.props.accessibilityHint).toBe('New terminal tab');
    await fireEvent.press(terminal);
    expect(within(screen.getByTestId('conversation-card')).getByTestId('floating-terminal')).toBeTruthy();
    expect(within(screen.getByTestId('floating-terminal')).getByText('Terminal in shop')).toBeTruthy();
    expect(screens).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Hide terminal' }));
    await fireEvent.press(agent);
    expect(tabs.snapshot().active).toBeNull();
  });

  it('offers no Terminal without a machine that opens one', async () => {
    await setWindow(700);
    const env = await toolsFleet({ terminalSessions: false });
    stop = env.stop;
    const tabs = await TabStore.load(new MemoryStorage());
    tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
    const { screens } = await mountShell(env.fleet, tabs, await LayoutStore.load(new MemoryStorage()));
    await pump();
    const terminal = within(screen.getByTestId('docked-left')).getByRole('button', { name: 'Terminal' });
    expect(terminal.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(terminal);
    expect(screens).toEqual([]);
  });
});

describe('a phone (412 dp) keeps its layout', () => {
  it('has the full-height title bar, the tab strip, no cards, no vertical rail and no sidebar foot', async () => {
    const { second } = await framedAt(412);
    expect(style('title-bar')).toMatchObject({ minHeight: 44 });
    expect(screen.getByTestId(`session-tab-${second}`)).toBeTruthy();
    expect(screen.getByTestId('tab-strip')).toBeTruthy();
    expect(screen.queryByTestId('docked-row')).toBeNull();
    expect(screen.queryByTestId('conversation-card')).toBeNull();
    expect(screen.queryByTestId('activity-rail')).toBeNull();
    const labels = within(screen.getByTestId('title-bar'))
      .getAllByRole('button')
      .map((b) => b.props.accessibilityLabel as string);
    expect(labels.slice(0, 3)).toEqual([...['center-button', 'workspace-chip'].map((id) => screen.getByTestId(id).props.accessibilityLabel), 'Show Files sidebar']);
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    const drawer = screen.getByLabelText('Sidebar');
    expect(within(drawer).queryByRole('button', { name: 'Agent' })).toBeNull();
    await act(async () => expect(back.press()).toBe(true));
    await fireEvent.press(screen.getByLabelText('Show Files sidebar'));
    const files = screen.getByLabelText('Files sidebar');
    expect(within(files).getByLabelText('Activity rail')).toBeTruthy();
    expect(within(files).queryByLabelText('Sidebar views')).toBeNull();
  });
});

async function workspacesAt(width: number, storage = new MemoryStorage()) {
  await setWindow(width);
  const env = await toolsFleet();
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  tabs.open({ machineId: env.machineId, sessionId: 'b1', title: 'Blog post', cwd: '/home/me/blog' });
  const shop = tabKey(env.machineId, 'ws-1');
  const blog = tabKey(env.machineId, 'b1');
  tabs.activate(shop);
  const layout = await LayoutStore.load(storage);
  const { screens } = await mountShell(env.fleet, tabs, layout, new BrowserStore(new MemoryStorage()));
  await pump();
  return { env, tabs, layout, storage, screens, shop, blog };
}

const menu = () => screen.getByTestId('workspace-menu');
const openMenu = async () => {
  await fireEvent.press(screen.getByTestId('workspace-chip'));
  return menu();
};

describe('overlays, sheets and menus over the docked sidebars’ resize handles', () => {
  it('hides both handles while the palette, a sheet, the menu or Profiles is open, and brings them back after', async () => {
    await workspacesAt(1600);
    const handles = () => [screen.queryByLabelText('Resize sidebar'), screen.queryByLabelText('Resize Files sidebar')];
    expect(handles().every(Boolean)).toBe(true);

    await fireEvent.press(screen.getByLabelText('Search'));
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    expect(handles()).toEqual([null, null]);
    await act(async () => expect(back.press()).toBe(true));
    expect(handles().every(Boolean)).toBe(true);

    await fireEvent.press(screen.getByLabelText('Menu'));
    expect(handles()).toEqual([null, null]);
    await fireEvent.press(screen.getByRole('button', { name: 'Profiles' }));
    expect(screen.getByTestId('overlay-body')).toBeTruthy();
    expect(handles()).toEqual([null, null]);
    await act(async () => expect(back.press()).toBe(true));
    expect(handles().every(Boolean)).toBe(true);

    await openMenu();
    expect(handles()).toEqual([null, null]);
    await act(async () => expect(back.press()).toBe(true));
    expect(handles().every(Boolean)).toBe(true);
  });

  it('never raises a handle above what follows it (no z-index)', async () => {
    await workspacesAt(1600);
    for (const label of ['Resize sidebar', 'Resize Files sidebar']) expect(StyleSheet.flatten(screen.getByLabelText(label).props.style).zIndex).toBeUndefined();
  });

  it('hides a handle while any sheet is open, also one a screen inside the conversation opens', async () => {
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <View style={{ flex: 1 }}>
          <ResizeHandle side="left" width={260} edge={6} label="Resize sidebar" resize={{ window: 1600, room: 1000, onWidth: () => undefined }} onLive={() => undefined} />
          <Pressable accessibilityRole="button" onPress={() => setOpen(true)}>
            <Text>open</Text>
          </Pressable>
          {open ? (
            <BottomSheet title="Effort" onClose={() => setOpen(false)}>
              <Text>body</Text>
            </BottomSheet>
          ) : null}
        </View>
      );
    }
    await render(<Host />);
    expect(screen.getByLabelText('Resize sidebar')).toBeTruthy();
    await fireEvent.press(screen.getByText('open'));
    expect(screen.queryByLabelText('Resize sidebar')).toBeNull();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.getByLabelText('Resize sidebar')).toBeTruthy();
  });
});

describe('resizing the left sidebar', () => {
  it('drags its inner edge, held to 200–480 and 40 % of the window, and keeps the width', async () => {
    const { storage } = await workspacesAt(1600);
    const handle = () => screen.getByLabelText('Resize sidebar');
    expect(handle().props.accessibilityRole).toBe('adjustable');
    expect(handle().props.accessibilityValue).toMatchObject({ min: 200, max: 480, now: 260 });
    expect(StyleSheet.flatten(handle().props.style)).toMatchObject({ position: 'absolute', left: 257, width: 24 });

    await fireEvent(handle(), 'responderGrant', at(269));
    await fireEvent(handle(), 'responderMove', at(369));
    expect(widthOf('docked-left')).toBe(360);
    await fireEvent(handle(), 'responderRelease', at(369));
    expect(await saved(storage)).toMatchObject({ leftWidth: 360 });

    await fireEvent(handle(), 'responderGrant', at(369));
    await fireEvent(handle(), 'responderMove', at(1500));
    expect(widthOf('docked-left')).toBe(480);
    await fireEvent(handle(), 'responderRelease', at(1500));
    expect(await saved(storage)).toMatchObject({ leftWidth: 480 });

    await fireEvent(handle(), 'responderGrant', at(489));
    await fireEvent(handle(), 'responderMove', at(10));
    expect(widthOf('docked-left')).toBe(200);
    await fireEvent(handle(), 'responderRelease', at(10));
    expect(await saved(storage)).toMatchObject({ leftWidth: 200, left: true });

    await setWindow(1000);
    await fireEvent(handle(), 'responderGrant', at(209));
    await fireEvent(handle(), 'responderMove', at(900));
    expect(widthOf('docked-left')).toBe(400);
    await fireEvent(handle(), 'responderRelease', at(900));
  });

  it('adjusts with the accessibility actions and resets with a double tap', async () => {
    const { storage } = await workspacesAt(1600);
    const handle = () => screen.getByLabelText('Resize sidebar');
    await fireEvent(handle(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(widthOf('docked-left')).toBe(280);
    expect(handle().props.accessibilityValue).toMatchObject({ now: 280 });
    await fireEvent(handle(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await fireEvent(handle(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(widthOf('docked-left')).toBe(240);
    expect(await saved(storage)).toMatchObject({ leftWidth: 240 });
    for (let i = 0; i < 2; i++) {
      await fireEvent(handle(), 'responderGrant', at(250));
      await fireEvent(handle(), 'responderRelease', at(250));
    }
    expect(widthOf('docked-left')).toBe(260);
    expect(await saved(storage)).toMatchObject({ leftWidth: 260 });
  });

  it('opens at the width kept from before', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, left: true, right: true, rightWidth: 260, leftWidth: 330 }));
    await workspacesAt(1600, storage);
    expect(widthOf('docked-left')).toBe(330);
  });
});

describe('a phone (412 dp) keeps its layout', () => {
  it('opens the drawer from the chip: no workspace menu, no compact toggle, no handles, the tab strip', async () => {
    await workspacesAt(412);
    expect(screen.getByTestId('tab-strip')).toBeTruthy();
    expect(screen.queryByRole('adjustable')).toBeNull();
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    expect(screen.queryByTestId('workspace-menu')).toBeNull();
    const drawer = screen.getByLabelText('Sidebar');
    expect(screen.getByTestId('drawer-scrim-left')).toBeTruthy();
    expect(within(drawer).queryByLabelText('Compact workspace sidebar')).toBeNull();
    expect(within(drawer).getByLabelText('Search tabs')).toBeTruthy();
  });
});

describe('the Git panel beside its session', () => {
  it('reads again when that session’s turn ends, not when another’s does, and not under a full screen', async () => {
    const { env } = await liveShell(1200);
    const reads = () => env.sent('exec').filter((m) => (m.argv as string[]).includes('status')).length;
    const list = async (shown: string, other: string) => {
      const [first, second] = env.host.sessions;
      await act(async () => env.host.setSessions([{ ...first, state: shown }, { ...second, state: other }]));
      await pump();
    };
    await fireEvent.press(within(screen.getByTestId('activity-rail')).getByRole('tab', { name: 'Git' }));
    await pump();
    const before = reads();
    await list('working', 'working');
    await list('waiting', 'idle');
    expect(reads()).toBe(before);
    await list('idle', 'idle');
    expect(reads()).toBe(before + 1);
    await list('working', 'idle');
    await fireEvent.press(within(screen.getByTestId('activity-rail')).getByRole('tab', { name: 'Configuration' }));
    await list('idle', 'idle');
    expect(reads()).toBe(before + 1);
    await act(async () => expect(back.press()).toBe(true));
    await pump();
    expect(reads()).toBe(before + 2);
  });
});
