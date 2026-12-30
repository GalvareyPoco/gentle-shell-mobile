import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { tabKey, TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { TOOLS_HELLO, toolsFleet } from '../../testing/toolsHost';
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
  resetLanguageForTest();
  await restoreWindow();
});

const home = () => screen.getByTestId('home');
const tile = (name: string) => within(home()).getByRole('button', { name });
const otherFolder = async () => {
  await fireEvent.press(screen.getByTestId('center-target'));
  await fireEvent.press(screen.getByRole('button', { name: 'Choose a folder' }));
};

async function tools(off: Parameters<typeof toolsFleet>[0] = {}, tabs?: TabStore) {
  const env = await toolsFleet(off);
  stop = env.stop;
  const { store, screens } = await mountShell(env.fleet, tabs);
  await pump();
  return { env, store, screens };
}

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

const TWO = [
  { name: 'Workstation', address: 'box', sessions: [{ id: 'a', title: 'One', cwd: '/home/me/shop', since: 1 }] },
  { name: 'Laptop', address: 'lap', sessions: [{ id: 'b', title: 'Two', cwd: '/home/me/blog', since: 1 }] },
];

describe('the home with no tab shown', () => {
  it('is the Command center, with the Terminal tile, not the new-session form', async () => {
    const { env } = await tools();
    expect(home().props.accessibilityLabel).toBe('Command center');
    expect(within(home()).getByTestId('center-field')).toBeTruthy();
    expect(screen.queryByLabelText('First message')).toBeNull();
    expect(tile('Terminal').props.accessibilityHint).toBe('New terminal tab');
    expect(env.sent('open')).toEqual([]);
    expect(env.sent('attach')).toEqual([]);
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

describe('the home’s way to any other folder', () => {
  it('opens the new-session form, and Back brings the home again', async () => {
    const { store } = await tools();
    await otherFolder();
    expect(screen.getByLabelText('First message')).toBeTruthy();
    expect(screen.queryByTestId('home')).toBeNull();
    expect(store.snapshot().active).toBeNull();
    await act(async () => expect(back.press()).toBe(true));
    expect(home()).toBeTruthy();
    expect(screen.queryByLabelText('First message')).toBeNull();
    await act(async () => expect(back.press()).toBe(false));
  });

  it('the form’s Home button goes back to the home too', async () => {
    await tools();
    await otherFolder();
    await fireEvent.press(screen.getByRole('button', { name: 'Command center' }));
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
    const { screens } = await fleetOf(TWO);
    expect(tile('Terminal').props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(home()).getByText('Several machines are connected: open the sidebar (swipe in from the left edge) and tap a machine’s + under Machines for a terminal or its files')).toBeTruthy();
    await fireEvent.press(tile('Terminal'));
    expect(screens).toEqual([]);
  });

  it('with several machines on a wide screen, points to the docked sidebar instead of a swipe', async () => {
    await setWindow(1200);
    await fleetOf(TWO);
    expect(tile('Terminal').props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(home()).getByText('Several machines are connected: tap a machine’s + under Machines in the sidebar for a terminal or its files')).toBeTruthy();
    expect(within(home()).queryByText(/swipe in from the left edge/)).toBeNull();
  });
});

describe('the home’s empty states', () => {
  it('with no machines, points to Add a machine (its sheet) and keeps Terminal off', async () => {
    const { screens } = await fleetOf([]);
    expect(within(home()).getByText('No machines yet')).toBeTruthy();
    expect(within(home()).queryByTestId('center-field')).toBeNull();
    expect(tile('Terminal').props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(home()).getByText('No machine is connected to open a terminal on')).toBeTruthy();
    await fireEvent.press(within(home()).getByRole('button', { name: 'Add a machine' }));
    expect(screen.getByLabelText('Enter an address')).toBeTruthy();
    expect(screens).toEqual([]);
  });

  it('with machines but no sessions, asks what to do and says so; the form still starts one', async () => {
    await fleetOf([{ name: 'Workstation', address: 'box', sessions: [] }]);
    expect(within(home()).getByRole('header', { name: 'What are you going to do today?' })).toBeTruthy();
    expect(within(home()).getByText('No sessions yet')).toBeTruthy();
    expect(within(home()).queryByTestId('center-panel')).toBeNull();
    await otherFolder();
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
    expect(tile('Terminal')).toBeTruthy();
    expect(within(home()).getByText('Esta conexión no admite sesiones de terminal')).toBeTruthy();
    expect(within(home()).getByLabelText('Busca una sesión')).toBeTruthy();
  });
});
