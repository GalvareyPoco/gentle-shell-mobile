import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { MemoryStorage } from '../../machines/store';
import { RootNavigator } from '../../navigation/RootNavigator';
import { FleetProvider } from '../../state/FleetContext';
import { LayoutStore } from '../../state/layout';
import { TabStore } from '../../state/tabs';
import { TabsProvider } from '../../state/TabsContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { BottomSheet } from '../../ui/BottomSheet';
import { barSwipe } from '../Drawer';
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
  await restoreWindow();
});

/** A live session with a folder (so the right sidebar has something to show), at `width`. */
async function liveShell(width: number, storage = new MemoryStorage()) {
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

describe('Back in the shell', () => {
  async function shellWithTabs() {
    const env = await marksFleet();
    stop = env.stop;
    const store = await TabStore.load(new MemoryStorage());
    for (const id of ['w1', 'n1', 'f1']) store.open({ machineId: env.machineId, sessionId: id, title: id });
    store.activate(`${env.machineId}/w1`);
    await mountShell(env.fleet, store);
    await pump();
    return { env, store, key: (id: string) => `${env.machineId}/${id}` };
  }

  it('closes the palette, then the notices, then a tab menu sheet, without changing tabs', async () => {
    const { store, key } = await shellWithTabs();
    await fireEvent.press(screen.getByTestId(`session-tab-${key('n1')}`));
    await fireEvent.press(screen.getByLabelText('Search'));
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByLabelText('Palette')).toBeNull();
    await fireEvent.press(screen.getByTestId('notices-bell'));
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByLabelText('Notifications sheet')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Menu'));
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByLabelText('Menu sheet')).toBeNull();
    expect(store.snapshot().active).toBe(key('n1'));
  });

  it('closes an open drawer before anything else', async () => {
    const { store, key } = await shellWithTabs();
    await fireEvent.press(screen.getByTestId(`session-tab-${key('n1')}`));
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByLabelText('Sidebar')).toBeNull();
    expect(store.snapshot().active).toBe(key('n1'));
  });

  it('closes the drawer showing Memory, then goes back through the tabs (Memory is a docked panel, not a screen)', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    const store = await TabStore.load(new MemoryStorage());
    store.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
    const { screens } = await mountShell(env.fleet, store);
    await pump();
    await fireEvent.press(screen.getByLabelText('Show Files sidebar'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Engram' }));
    expect(await screen.findByLabelText('Memory')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByLabelText('Files sidebar')).toBeNull();
    expect(screen.queryByLabelText('Memory')).toBeNull();
    expect(screens).toEqual([]);
  });

  it('closes Usage opened with no tab shown, then leaves', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await fireEvent.press(screen.getByLabelText('Menu'));
    await fireEvent.press(screen.getByLabelText('Usage & stats'));
    expect(await screen.findByLabelText('Usage screen')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByLabelText('Usage screen')).toBeNull();
    await act(async () => expect(back.press()).toBe(false));
  });

  it('walks back through the tabs shown, then leaves from the first one', async () => {
    const { store, key } = await shellWithTabs();
    await fireEvent.press(screen.getByTestId(`session-tab-${key('f1')}`));
    await fireEvent.press(screen.getByTestId(`session-tab-${key('n1')}`));
    expect(store.snapshot().active).toBe(key('n1'));
    await act(async () => expect(back.press()).toBe(true));
    expect(store.snapshot().active).toBe(key('f1'));
    await act(async () => expect(back.press()).toBe(true));
    expect(store.snapshot().active).toBe(key('w1'));
    // The first tab, nothing open: Android's own Back (the app leaves).
    await act(async () => expect(back.press()).toBe(false));
    expect(store.snapshot().active).toBe(key('w1'));
  });

  it('from the new tab, goes back to the tab shown before it', async () => {
    const { store, key } = await shellWithTabs();
    await fireEvent.press(screen.getByTestId(`session-tab-${key('f1')}`));
    await fireEvent.press(screen.getByLabelText('New tab'));
    expect(store.snapshot().active).toBeNull();
    await act(async () => expect(back.press()).toBe(true));
    expect(store.snapshot().active).toBe(key('f1'));
  });

  it('leaves at once with no tab open and nothing shown over the shell', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await act(async () => expect(back.press()).toBe(false));
  });
});

describe('Back over a pushed screen', () => {
  it('pops the screen (react-navigation’s own) and the shell’s tabs stay as they were', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const tabs = await TabStore.load(new MemoryStorage());
    for (const id of ['w1', 'n1']) tabs.open({ machineId: env.machineId, sessionId: id, title: id });
    await render(
      <FleetProvider fleet={env.fleet}>
        <TabsProvider store={tabs}>
          <RootNavigator demo={false} />
        </TabsProvider>
      </FleetProvider>,
    );
    await pump();
    // The drawer's "Add a machine" › "Enter an address" pushes Remote access as a stack screen.
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    await fireEvent.press(screen.getByLabelText('Add a machine'));
    await fireEvent.press(screen.getByLabelText('Enter an address'));
    expect((await screen.findAllByLabelText('Address')).length).toBeGreaterThan(0);
    await act(async () => expect(back.press()).toBe(true));
    await waitFor(() => expect(screen.queryAllByLabelText('Address')).toEqual([]));
    expect(tabs.snapshot().active).toBe(`${env.machineId}/n1`);
  });
});

describe('opening a drawer away from the back gesture', () => {
  it('a sideways swipe on the title bar opens the left drawer rightward and the right one leftward', async () => {
    expect(barSwipe(80, 6, true)).toBe('left');
    expect(barSwipe(-80, 6, true)).toBe('right');
    // The right drawer only when there is a folder to show.
    expect(barSwipe(-80, 6, false)).toBeNull();
    expect(barSwipe(20, 0, true)).toBeNull();
    expect(barSwipe(60, 80, true)).toBeNull();
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    expect(screen.getByTestId('title-bar').props.onResponderRelease).toEqual(expect.any(Function));
    // The edge strip and the chip still open it.
    expect(screen.getByTestId('drawer-edge-left')).toBeTruthy();
  });
});

describe('a sheet', () => {
  it('closes on Back', async () => {
    const closed: string[] = [];
    await render(
      <BottomSheet title="Pick" onClose={() => closed.push('closed')}>
        <Text>Body</Text>
      </BottomSheet>,
    );
    await act(async () => expect(back.press()).toBe(true));
    expect(closed).toEqual(['closed']);
  });
});

describe('Back on a wide window', () => {
  it('never closes a docked sidebar (the desktop’s Escape doesn’t): it goes back through the tabs, then leaves', async () => {
    await setWindow(1200);
    const env = await marksFleet();
    stop = env.stop;
    const tabs = await TabStore.load(new MemoryStorage());
    for (const id of ['w1', 'n1']) tabs.open({ machineId: env.machineId, sessionId: id, title: id });
    tabs.activate(`${env.machineId}/w1`);
    await mountShell(env.fleet, tabs, await LayoutStore.load(new MemoryStorage()));
    await pump();
    // Docked, the tabs live in the sidebar.
    await fireEvent.press(screen.getByTestId(`sidebar-tab-${env.machineId}/n1`));
    await act(async () => expect(back.press()).toBe(true));
    expect(tabs.snapshot().active).toBe(`${env.machineId}/w1`);
    expect(screen.getByTestId('docked-left')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(false));
    expect(screen.getByTestId('docked-left')).toBeTruthy();
  });

  it('closes an overlay first, then the right drawer of a medium window, leaving the docked left sidebar', async () => {
    await liveShell(700);
    await fireEvent.press(screen.getByLabelText('Show panel'));
    await fireEvent.press(screen.getByLabelText('Search'));
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByLabelText('Palette')).toBeNull();
    expect(screen.getByTestId('drawer-scrim-right')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByTestId('drawer-scrim-right')).toBeNull();
    expect(screen.getByTestId('docked-left')).toBeTruthy();
  });
});

it('Back on a wide window closes an overlay first, then passes; the docked sidebars stay', async () => {
  await liveShell(1200);
  await fireEvent.press(screen.getByLabelText('Search'));
  expect(screen.getByLabelText('Palette')).toBeTruthy();
  await act(async () => expect(back.press()).toBe(true));
  expect(screen.queryByLabelText('Palette')).toBeNull();
  expect(screen.getByTestId('docked-left')).toBeTruthy();
  expect(screen.getByTestId('docked-right')).toBeTruthy();
  await act(async () => expect(back.press()).toBe(false));
  expect(screen.getByTestId('docked-left')).toBeTruthy();
  expect(screen.getByTestId('docked-right')).toBeTruthy();
});
