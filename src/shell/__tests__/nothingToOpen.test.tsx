import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { LayoutStore } from '../../state/layout';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { fakeBack } from '../../testing/shell/testBack';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { toolsFleet } from '../../testing/toolsHost';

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

async function shell({ width = 1200, sessions = [] as string[], horizontal = false } = {}) {
  await setWindow(width);
  const env = await toolsFleet();
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  for (const sessionId of sessions) tabs.open({ machineId: env.machineId, sessionId, title: sessionId, cwd: '/home/me/shop' });
  const layout = await LayoutStore.load(new MemoryStorage());
  if (horizontal) layout.setTabs('horizontal');
  const { screens } = await mountShell(env.fleet, tabs, layout);
  await pump();
  return { env, tabs, screens };
}
const press = async (target: Parameters<typeof fireEvent.press>[0]) => {
  await act(async () => fireEvent.press(target));
  await pump();
};

const NONE = 'No past session to continue: none exists for this folder, or all are already open.';
const card = () => screen.getByTestId('docked-left');
const choose = async (name: string) => {
  await press(within(card()).getByTestId('workspace-plus-shop'));
  await press(within(screen.getByLabelText('shop sheet')).getByRole('menuitem', { name }));
};

describe('Continue last session with every session of the folder open', () => {
  it.each([
    ['vertical', false],
    ['horizontal', true],
  ])('docked, %s tabs: says so in the sidebar, changes no tab and asks the machine for nothing', async (_tabs, horizontal) => {
    const { env, tabs, screens } = await shell({ sessions: ['ws-1', '00000000000000aa'], horizontal });
    const before = tabs.snapshot();
    await choose('Continue last session');
    expect(within(card()).getByRole('alert', { name: NONE })).toBeTruthy();
    expect(screen.queryByLabelText('shop sheet')).toBeNull();
    expect(tabs.snapshot()).toEqual(before);
    expect(env.sent('open')).toEqual([]);
    expect(screens).toEqual([]);
  });

  it('what it said goes with the next thing chosen from a menu', async () => {
    await shell({ sessions: ['ws-1', '00000000000000aa'] });
    await choose('Continue last session');
    await choose('New terminal');
    expect(within(card()).queryByRole('alert', { name: NONE })).toBeNull();
  });
});

describe('Profiles from the rail', () => {
  it.each([
    ['phone', 412],
    ['wide window', 1200],
  ])('%s with no tab shown: there is no rail to press, and the menu offers no Profiles', async (_what, width) => {
    const { env } = await shell({ width });
    expect(screen.queryByLabelText('Activity rail')).toBeNull();
    expect(screen.queryByTestId('activity-rail')).toBeNull();
    expect(screen.queryByLabelText('Show Files sidebar')).toBeNull();
    await press(screen.getByLabelText('Menu'));
    const menu = within(screen.getByLabelText('Menu sheet'));
    expect(menu.queryByLabelText('Profiles')).toBeNull();
    expect(menu.getByLabelText('Providers')).toBeTruthy();
    expect(env.sent('desktop')).toEqual([]);
  });

  it('for a session that is no longer there: the machine’s profiles, with nothing for a session or a repository', async () => {
    const { env } = await shell({ sessions: ['gone-1'] });
    await press(within(screen.getByTestId('activity-rail')).getByRole('tab', { name: 'Profiles' }));
    const overlay = within(screen.getByLabelText('Profiles screen'));
    expect(overlay.getByText('Gentle Shell on Workstation')).toBeTruthy();
    await press(overlay.getByRole('button', { name: 'balanced, default' }));
    expect(overlay.getByRole('button', { name: 'Make default' })).toBeTruthy();
    expect(overlay.queryByRole('button', { name: 'Use in this session' })).toBeNull();
    expect(overlay.getByRole('button', { name: 'Use in this repo (this clone only)' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(env.sent('desktop').map((m) => m.session)).not.toContain('gone-1');
  });
});
