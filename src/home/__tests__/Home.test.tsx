import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { tabKey, TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { TOOLS_HELLO, toolsFleet } from '../../testing/toolsHost';
import { fakeBack } from '../../shell/testBack';
import { marksFleet, mountShell } from '../../shell/testShell';
import { restoreWindow, setWindow } from '../../shell/testWindow';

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
  resetLanguageForTest();
  await restoreWindow();
});

const home = () => screen.getByTestId('home');
const tile = (name: string) => within(home()).getByRole('button', { name });
const search = () => within(home()).getByLabelText('Search sessions and tabs');
const resultTitles = () => within(home()).queryAllByTestId('home-result').map((r) => r.props.accessibilityLabel as string);

async function tools(off: Parameters<typeof toolsFleet>[0] = {}, tabs?: TabStore) {
  const env = await toolsFleet(off);
  stop = env.stop;
  const { store, screens } = await mountShell(env.fleet, tabs);
  await pump();
  return { env, store, screens };
}

/** A fleet of the given hosts (`sessions` each), every one with the remote tools. */
async function fleetOf(hosts: { name: string; address: string; sessions: { id: string; title: string; cwd: string; since: number }[] }[]) {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const machines = await MachineStore.load(new MemoryStorage());
  for (const h of hosts) {
    transport.addHost(h.address, 47471, new FakeHost({ hello: TOOLS_HELLO, sessions: h.sessions.map((s) => ({ ...s, state: 'idle' as const })) }));
    await machines.add({ name: h.name, address: h.address });
  }
  const fleet = new Fleet({ store: machines, transport });
  fleet.start();
  await pump();
  stop = () => fleet.stop();
  const { store, screens } = await mountShell(fleet);
  await pump();
  return { fleet, store, screens };
}

describe('the home with no tab shown', () => {
  it('shows the search, the Agent and Terminal tiles and the workspaces with their recent sessions, not the new-session form', async () => {
    const { env } = await tools();
    expect(home()).toBeTruthy();
    expect(screen.queryByLabelText('First message')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Workstation' })).toBeNull();
    expect(search().props.placeholder).toBe('Search sessions and tabs');
    expect(tile('Agent').props.accessibilityHint).toBe('New agent tab');
    expect(tile('Terminal').props.accessibilityHint).toBe('New terminal tab');
    // The workspace, its newest session first.
    const workspace = within(home()).getByTestId('home-workspace');
    expect(workspace.props.accessibilityLabel).toBe('shop');
    expect(within(home()).getAllByTestId('home-session').map((r) => r.props.accessibilityLabel)).toEqual(['Write the 1.4 changelog', 'Fix the form']);
    expect(env.sent('open')).toEqual([]);
  });

  it('resumes a recent session as a tab, without starting a new one', async () => {
    const { env, store } = await tools();
    await fireEvent.press(within(home()).getByRole('button', { name: 'Fix the form' }));
    await pump();
    expect(store.snapshot().active).toBe(tabKey(env.machineId, 'ws-1'));
    expect(screen.queryByTestId('home')).toBeNull();
    expect(env.sent('open')).toEqual([]);
  });

  it('comes back when the last tab closes, and nothing opens the new-session form by itself', async () => {
    const tabs = await TabStore.load(new MemoryStorage());
    const env = await toolsFleet();
    stop = env.stop;
    tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
    await mountShell(env.fleet, tabs);
    await pump();
    expect(screen.queryByTestId('home')).toBeNull();
    await act(async () => tabs.close(tabKey(env.machineId, 'ws-1')));
    await pump();
    expect(home()).toBeTruthy();
    expect(screen.queryByLabelText('First message')).toBeNull();
  });
});

describe('the home’s search', () => {
  it('filters the sessions of the connected machines and the open tabs; a pick shows it', async () => {
    const tabs = await TabStore.load(new MemoryStorage());
    const env = await toolsFleet();
    stop = env.stop;
    tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
    tabs.activate(null);
    const { store } = await mountShell(env.fleet, tabs);
    await pump();
    await fireEvent.changeText(search(), 'chang');
    expect(resultTitles()).toEqual(['Write the 1.4 changelog']);
    // While typing, the workspaces give way to what matches.
    expect(within(home()).queryByTestId('home-workspace')).toBeNull();
    await fireEvent.changeText(search(), 'form');
    expect(resultTitles()).toEqual(['Fix the form']);
    // The open tab, under Tabs.
    expect(within(home()).getByText('TABS')).toBeTruthy();
    await fireEvent.changeText(search(), 'zzzz');
    expect(resultTitles()).toEqual([]);
    expect(within(home()).getByText('No matching workspaces or sessions')).toBeTruthy();
    await fireEvent.changeText(search(), 'chang');
    await fireEvent.press(within(home()).getByTestId('home-result'));
    await pump();
    expect(store.snapshot().active).toBe(tabKey(env.machineId, '00000000000000aa'));
    expect(env.sent('open')).toEqual([]);
  });

  it('leaves out the sessions of a machine that is not connected', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await pump();
    await fireEvent.changeText(search(), 'o');
    expect(resultTitles().length).toBeGreaterThan(0);
    // Old desk never connects; every result is Workstation's.
    for (const r of within(home()).getAllByTestId('home-result')) expect(r.props.accessibilityHint).toContain('Workstation');
  });
});

describe('the home’s Agent tile', () => {
  it('opens the new-session form, and Back brings the home again', async () => {
    const { store } = await tools();
    await fireEvent.press(tile('Agent'));
    expect(screen.getByLabelText('First message')).toBeTruthy();
    expect(screen.queryByTestId('home')).toBeNull();
    expect(store.snapshot().active).toBeNull();
    await act(async () => expect(back.press()).toBe(true));
    expect(home()).toBeTruthy();
    expect(screen.queryByLabelText('First message')).toBeNull();
    // From the home, Back leaves the app.
    await act(async () => expect(back.press()).toBe(false));
  });

  it('the form’s Home button goes back to the home too', async () => {
    await tools();
    await fireEvent.press(tile('Agent'));
    await fireEvent.press(screen.getByRole('button', { name: 'Home' }));
    expect(home()).toBeTruthy();
  });
});

describe('the home’s Terminal tile', () => {
  it('opens a terminal in the home folder of the only machine', async () => {
    const { env, screens } = await tools();
    expect(tile('Terminal').props.accessibilityState?.disabled).toBeFalsy();
    await fireEvent.press(tile('Terminal'));
    expect(screens).toEqual([{ name: 'Terminal', machineId: env.machineId, cwd: '~' }]);
  });

  it('is off, with the desktop’s reason, when that machine opens no terminal', async () => {
    const { screens } = await tools({ terminalSessions: false });
    expect(tile('Terminal').props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(home()).getByText('Terminal sessions are not available on this connection')).toBeTruthy();
    await fireEvent.press(tile('Terminal'));
    expect(screens).toEqual([]);
  });

  it('is off, saying why, with several machines connected', async () => {
    const { screens } = await fleetOf([
      { name: 'Workstation', address: 'box', sessions: [{ id: 'a', title: 'One', cwd: '/home/me/shop', since: 1 }] },
      { name: 'Laptop', address: 'lap', sessions: [{ id: 'b', title: 'Two', cwd: '/home/me/blog', since: 1 }] },
    ]);
    expect(tile('Terminal').props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(home()).getByText('Several machines are connected: open the sidebar (swipe in from the left edge) and tap a machine’s + under Machines for a terminal or its files')).toBeTruthy();
    await fireEvent.press(tile('Terminal'));
    expect(screens).toEqual([]);
    // Both machines' workspaces, each naming its machine.
    expect(within(home()).getAllByTestId('home-workspace').map((w) => w.props.accessibilityLabel)).toEqual(['shop', 'blog']);
    expect(within(home()).getByText('Laptop')).toBeTruthy();
  });

  it('with several machines on a wide screen, points to the docked sidebar instead of a swipe', async () => {
    await setWindow(1200);
    await fleetOf([
      { name: 'Workstation', address: 'box', sessions: [{ id: 'a', title: 'One', cwd: '/home/me/shop', since: 1 }] },
      { name: 'Laptop', address: 'lap', sessions: [{ id: 'b', title: 'Two', cwd: '/home/me/blog', since: 1 }] },
    ]);
    expect(tile('Terminal').props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(home()).getByText('Several machines are connected: tap a machine’s + under Machines in the sidebar for a terminal or its files')).toBeTruthy();
    expect(within(home()).queryByText(/swipe in from the left edge/)).toBeNull();
  });
});

describe('the home’s empty states', () => {
  it('with no machines, points to Add a machine (its sheet) and keeps Terminal off', async () => {
    const { screens } = await fleetOf([]);
    expect(within(home()).getByText('No machines yet')).toBeTruthy();
    expect(tile('Terminal').props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(home()).getByText('No machine is connected to open a terminal on')).toBeTruthy();
    await fireEvent.press(within(home()).getByRole('button', { name: 'Add a machine' }));
    expect(screen.getByLabelText('Enter an address')).toBeTruthy();
    expect(screens).toEqual([]);
  });

  it('with machines but no sessions, says so; Agent still starts one', async () => {
    await fleetOf([{ name: 'Workstation', address: 'box', sessions: [] }]);
    expect(within(home()).getByText('No sessions yet')).toBeTruthy();
    expect(within(home()).queryByTestId('home-workspace')).toBeNull();
    await fireEvent.press(tile('Agent'));
    expect(screen.getByLabelText('First message')).toBeTruthy();
  });
});

describe('the home on a wide window and in Spanish', () => {
  it('shows in the conversation’s card beside the docked sidebar', async () => {
    await setWindow(1200);
    await tools();
    expect(within(screen.getByTestId('conversation-card')).getByTestId('home')).toBeTruthy();
    expect(screen.queryByLabelText('First message')).toBeNull();
  });

  it('draws its words in Spanish', async () => {
    setLanguageForTest('es');
    await tools({ terminalSessions: false });
    const field = within(home()).getByLabelText('Buscar sesiones y pestañas');
    expect(field.props.placeholder).toBe('Buscar sesiones y pestañas');
    expect(tile('Agente')).toBeTruthy();
    expect(within(home()).getByText('Esta conexión no admite sesiones de terminal')).toBeTruthy();
    expect(within(home()).getByText('WORKSPACES')).toBeTruthy();
    await fireEvent.changeText(field, 'zzzz');
    expect(within(home()).getByText('Ningún workspace o sesión coincide')).toBeTruthy();
  });
});
