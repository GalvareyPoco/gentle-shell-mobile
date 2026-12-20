import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { tabKey, TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { marksFleet, mountShell } from '../testShell';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

describe('new tab', () => {
  it('picks a machine and a folder, starts a session there and shows it as a tab', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await pump();
    await fireEvent.press(screen.getByLabelText('New tab'));
    expect(screen.queryByText(/Gentle Shell/)).toBeNull();
    expect(screen.getByRole('radio', { name: 'Workstation' }).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.changeText(screen.getByLabelText('First message'), 'Add a footer');
    await fireEvent.press(screen.getByLabelText('shop, folder, repository'));
    await pump();
    await fireEvent.press(screen.getByLabelText('Open a session in shop'));
    await pump();
    const tabs = screen.queryAllByTestId(/^session-tab-/);
    expect(tabs).toHaveLength(1);
    expect(env.sent('open')).toEqual([{ type: 'open', id: expect.any(String), cwd: '/home/me/shop' }]);
    // The first message waits in the session's composer.
    expect(screen.getByLabelText('Message to the agent').props.value).toBe('Add a footer');
  });
});

const tabTitles = () => screen.queryAllByTestId(/^session-tab-/).map((t) => t.props.accessibilityLabel);

async function openFromDrawer(title: string) {
  await fireEvent.press(screen.getByTestId('workspace-chip'));
  await fireEvent.press(within(screen.getByLabelText('Sidebar')).getByLabelText(title));
  await pump();
}

describe('session tab strip', () => {
  it('opening a session adds its tab once and shows it', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    expect(tabTitles()).toEqual([]);
    await openFromDrawer('Quiet one');
    await openFromDrawer('Quiet one');
    expect(tabTitles()).toEqual(['Quiet one']);
    expect(screen.getByTestId(`session-tab-${env.machineId}/i1`).props.accessibilityState).toMatchObject({ selected: true });
  });

  it('closing a tab leaves its session running and listed, and sends no close', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await openFromDrawer('Quiet one');
    await fireEvent.press(screen.getByLabelText('Close tab "Quiet one"'));
    await pump();
    expect(tabTitles()).toEqual([]);
    expect(env.sent('close')).toEqual([]);
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    expect(within(screen.getByLabelText('Sidebar')).getByLabelText('Quiet one')).toBeTruthy();
  });

  it('“End it on” a machine sends close once confirmed', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await openFromDrawer('Quiet one');
    await openFromDrawer('Busy one');
    await fireEvent(screen.getByTestId(`session-tab-${env.machineId}/i1`), 'longPress');
    expect(screen.getByLabelText('Leave running in background')).toBeTruthy();
    expect(screen.getByLabelText('Close other tabs')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('End it on Workstation'));
    // Nothing is sent before the person confirms.
    expect(env.sent('close')).toEqual([]);
    expect(screen.getByText('Close “Quiet one”?')).toBeTruthy();
    expect(screen.getByText('End "Quiet one" on Workstation: its agent stops')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('End it on Workstation'));
    await pump();
    expect(env.sent('close')).toEqual([{ type: 'close', session: 'i1' }]);
    expect(tabTitles()).toEqual(['Busy one']);
  });

  it('close other tabs keeps the one pressed', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await mountShell(env.fleet);
    await openFromDrawer('Quiet one');
    await openFromDrawer('Busy one');
    await fireEvent(screen.getByTestId(`session-tab-${env.machineId}/i1`), 'longPress');
    await fireEvent.press(screen.getByLabelText('Close other tabs'));
    await pump();
    expect(tabTitles()).toEqual(['Quiet one']);
    expect(env.sent('close')).toEqual([]);
  });

  it('marks each tab with its session’s state: working, needs you, failed, detached', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const store = await TabStore.load(new MemoryStorage());
    for (const id of ['w1', 'n1', 'f1', 'i1']) store.open({ machineId: env.machineId, sessionId: id, title: id });
    store.open({ machineId: env.deskId, sessionId: 'far', title: 'On the old desk', cwd: '/srv' });
    await mountShell(env.fleet, store);
    await pump();
    const mark = (key: string) => screen.getByTestId(`tab-mark-${key}`).props.accessibilityLabel;
    expect(mark(`${env.machineId}/w1`)).toBe('Working');
    expect(mark(`${env.machineId}/n1`)).toBe('Needs you');
    expect(mark(`${env.machineId}/f1`)).toBe('Failed');
    expect(mark(`${env.machineId}/i1`)).toBe('Agent');
    expect(mark(`${env.deskId}/far`)).toBe('Detached');
    // The working tab carries the orbit.
    expect(within(screen.getByTestId(`session-tab-${env.machineId}/w1`)).getByTestId('tab-orbit')).toBeTruthy();
    // Titles come from the machine's list once it answers.
    expect(tabTitles()).toEqual(['Busy one', 'Asks a question', 'Broke the build', 'Quiet one', 'On the old desk']);
  });

  it('the tabs and the shown one come back after a restart', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const storage = new MemoryStorage();
    const first = await TabStore.load(storage);
    first.open({ machineId: env.machineId, sessionId: 'i1', title: 'Quiet one' });
    first.open({ machineId: env.machineId, sessionId: 'w1', title: 'Busy one' });
    first.activate(tabKey(env.machineId, 'i1'));
    await first.flush();
    await mountShell(env.fleet, await TabStore.load(storage));
    await pump();
    expect(tabTitles()).toEqual(['Quiet one', 'Busy one']);
    expect(screen.getByTestId(`session-tab-${env.machineId}/i1`).props.accessibilityState).toMatchObject({ selected: true });
  });
});
