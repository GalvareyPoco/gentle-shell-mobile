import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Keyboard, StyleSheet } from 'react-native';

import { MemoryStorage } from '../../machines/store';
import { LayoutStore } from '../../state/layout';
import { tabKey, TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { fakeBack } from '../../testing/shell/testBack';
import { marksFleet, mountShell } from '../../testing/shell/testShell';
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

async function shell({ width = 412, compact = false }: { width?: number; compact?: boolean } = {}) {
  await setWindow(width);
  const env = await marksFleet();
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: env.machineId, sessionId: 'w1', title: 'Busy one' });
  tabs.open({ machineId: env.machineId, sessionId: 'i1', title: 'Quiet one' });
  const layout = await LayoutStore.load(new MemoryStorage());
  if (compact) layout.setCompact(true);
  await mountShell(env.fleet, tabs, layout);
  await pump();
  return { ...env, tabs, shown: tabKey(env.machineId, 'i1') };
}
const press = async (target: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(target);
  await pump();
};
const entry = () => screen.getByTestId('center-entry');
const chip = () => press(screen.getByTestId('workspace-chip'));

describe('going from a conversation to the Command center', () => {
  const composer = () => screen.queryByLabelText('Message to the agent');

  it('closes the keyboard while its field is still there to leave it, and no other change of tab does', async () => {
    const env = await shell();
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => void there.push(composer() !== null));
    const there: boolean[] = [];
    await act(async () => env.tabs.activate(tabKey(env.machineId, 'w1')));
    await pump();
    expect(there).toEqual([]);
    await act(async () => env.tabs.activate(null));
    await pump();
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(there).toEqual([true]);
    await act(async () => env.tabs.activate(env.shown));
    await pump();
    expect(there).toEqual([true]);
    dismiss.mockRestore();
  });
});

describe('opening the sidebar', () => {
  it('closes the keyboard, once', async () => {
    await shell();
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
    await chip();
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
    expect(dismiss).toHaveBeenCalledTimes(1);
    dismiss.mockRestore();
  });
});

describe('the Command center in the sidebar', () => {
  it('is over the workspaces in the drawer, with who needs the person, and shows it with the tabs left open', async () => {
    const env = await shell();
    await chip();
    const order = screen.getAllByTestId(/^(sidebar-search-row|center-entry|workspace-row)$/).map((row) => row.props.testID);
    expect(order.slice(0, 3)).toEqual(['sidebar-search-row', 'center-entry', 'workspace-row']);
    expect(entry().props.accessibilityLabel).toBe('Command center · 1 session needs you');
    expect(entry().props.accessibilityState).toMatchObject({ selected: false });
    expect(within(entry()).getByText('1')).toBeTruthy();
    await press(entry());
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(screen.queryByLabelText('Sidebar')).toBeNull();
    expect(env.tabs.snapshot()).toMatchObject({ active: null, tabs: { length: 2 } });
    await chip();
    expect(entry().props.accessibilityState).toMatchObject({ selected: true });
    await act(async () => expect(back.press()).toBe(true));
    await act(async () => expect(back.press()).toBe(true));
    await pump();
    expect(env.tabs.snapshot().active).toBe(env.shown);
  });

  it('says no number when nobody needs the person, the same count as the Center', async () => {
    const env = await shell({ width: 1000 });
    await press(entry());
    expect(within(screen.getByTestId('home')).getByRole('button', { name: 'Needs you: 1' })).toBeTruthy();
    await act(async () => env.host.setSessions(env.host.sessions.map((s) => ({ ...s, state: 'idle' }))));
    await pump();
    expect(entry().props.accessibilityLabel).toBe('Command center');
    expect(within(entry()).queryByText('1')).toBeNull();
    expect(within(screen.getByTestId('home')).getByRole('button', { name: 'Needs you: 0' })).toBeTruthy();
  });

  it('stays while the sidebar searches', async () => {
    await shell({ width: 1000 });
    await fireEvent.changeText(screen.getByLabelText('Search tabs'), 'zzz');
    expect(entry()).toBeTruthy();
  });

  it('is a tile of its own in the rail, 44 dp to the finger', async () => {
    const env = await shell({ width: 1000, compact: true });
    const tile = within(screen.getByTestId('compact-sidebar')).getByTestId('center-entry');
    expect(tile.props.accessibilityLabel).toBe('Command center · 1 session needs you');
    const style = StyleSheet.flatten(typeof tile.props.style === 'function' ? tile.props.style({ pressed: false }) : tile.props.style);
    const slop = tile.props.hitSlop;
    expect(style.height + (typeof slop === 'number' ? 2 * slop : slop.top + slop.bottom)).toBeGreaterThanOrEqual(44);
    await press(tile);
    expect(env.tabs.snapshot().active).toBeNull();
    expect(screen.getByTestId('center-entry').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('leaves the New session form for the Center', async () => {
    await shell({ width: 1000 });
    await press(screen.getByRole('button', { name: 'Agent' }));
    expect(screen.queryByTestId('home')).toBeNull();
    expect(entry().props.accessibilityState).toMatchObject({ selected: false });
    await press(entry());
    expect(screen.getByTestId('home')).toBeTruthy();
  });
});

describe('the Command center from elsewhere', () => {
  it('is in the chip’s menu, over the workspaces', async () => {
    const env = await shell({ width: 1000 });
    await chip();
    const item = within(screen.getByTestId('workspace-menu')).getByRole('menuitem', { name: 'Command center · 1 session needs you' });
    expect(item.props.accessibilityState).toMatchObject({ checked: false });
    await press(item);
    expect(env.tabs.snapshot()).toMatchObject({ active: null, tabs: { length: 2 } });
    expect(screen.queryByTestId('workspace-menu')).toBeNull();
  });

  it('is in the palette', async () => {
    const env = await shell();
    await press(screen.getByLabelText('Search'));
    await fireEvent.changeText(screen.getByLabelText('Search commands, workspaces, files…'), 'command c');
    expect(screen.getByText('Every session, and the ones that need you')).toBeTruthy();
    await press(within(screen.getByLabelText('Palette')).getByLabelText('Command center'));
    expect(screen.queryByLabelText('Palette')).toBeNull();
    expect(env.tabs.snapshot().active).toBeNull();
    expect(screen.getByTestId('home')).toBeTruthy();
  });
});
