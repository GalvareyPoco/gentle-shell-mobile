import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { ProvidersScreen } from '../../providers/ProvidersScreen';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { ProfilesScreen } from '../ProfilesScreen';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true), getStringAsync: jest.fn(async () => '') }));
jest.mock('expo-screen-capture', () => ({ preventScreenCaptureAsync: jest.fn(async () => undefined), allowScreenCaptureAsync: jest.fn(async () => undefined) }));

async function twoMachines() {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const hello = { type: 'hello', version: 1, login: true };
  transport.addHost('box', 47471, new FakeHost({ hello, sessions: [{ id: 'a1', title: 'One', cwd: '/home/me/shop', state: 'idle', since: 1 }] }));
  transport.addHost('lap', 47471, new FakeHost({ hello, sessions: [{ id: 'b1', title: 'Two', cwd: '/home/me/blog', state: 'idle', since: 1 }] }));
  const store = await MachineStore.load(new MemoryStorage());
  const ws = await store.add({ name: 'Workstation', address: 'box' });
  const laptop = await store.add({ name: 'Laptop', address: 'lap' });
  const fleet = new Fleet({ store, transport });
  fleet.start();
  await pump();
  return { transport, fleet, ws, laptop };
}

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

const tab = (name: string) => screen.getByRole('tab', { name });

describe('Profiles: switching machine with an unsaved draft', () => {
  it('asks first: Cancel stays on the machine with its edits; Discard switches', async () => {
    const env = await twoMachines();
    stop = () => env.fleet.stop();
    await render(
      <FleetProvider fleet={env.fleet}>
        <ProfilesScreen />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByText('Gentle Shell on Workstation')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'balanced, default' })));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Effort for orchestrator: medium' })));
    await act(async () => fireEvent.press(within(screen.getByLabelText('Effort for orchestrator sheet')).getByRole('button', { name: 'high' })));
    await pump();
    expect(screen.getByText('1 unsaved')).toBeTruthy();

    await act(async () => fireEvent.press(tab('Laptop')));
    await pump();
    expect(screen.getByText('Save them before switching machine, or discard them.')).toBeTruthy();
    expect(screen.getByText('Gentle Shell on Workstation')).toBeTruthy();
    await act(async () => fireEvent.press(within(screen.getByLabelText('"balanced" has 1 unsaved edit(s) sheet')).getByRole('button', { name: 'Cancel' })));
    await pump();
    expect(screen.getByText('Gentle Shell on Workstation')).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();

    await act(async () => fireEvent.press(tab('Laptop')));
    await pump();
    await act(async () => fireEvent.press(within(screen.getByLabelText('"balanced" has 1 unsaved edit(s) sheet')).getByRole('button', { name: 'Discard' })));
    await pump();
    expect(screen.getByText('Gentle Shell on Laptop')).toBeTruthy();
  });

  it('without a draft, the picker switches at once', async () => {
    const env = await twoMachines();
    stop = () => env.fleet.stop();
    await render(
      <FleetProvider fleet={env.fleet}>
        <ProfilesScreen />
      </FleetProvider>,
    );
    await pump();
    await act(async () => fireEvent.press(tab('Laptop')));
    await pump();
    expect(screen.getByText('Gentle Shell on Laptop')).toBeTruthy();
  });
});

describe('Profiles: the shown machine drops (A7)', () => {
  const dropBox = async (env: Awaited<ReturnType<typeof twoMachines>>) => {
    await act(async () => env.transport.connections.filter((c) => c.host === 'box').forEach((c) => c.drop('network lost')));
    await pump();
  };

  it('with unsaved edits: stays on it as "not connected", the draft kept and writes off', async () => {
    const env = await twoMachines();
    stop = () => env.fleet.stop();
    await render(
      <FleetProvider fleet={env.fleet}>
        <ProfilesScreen />
      </FleetProvider>,
    );
    await pump();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'balanced, default' })));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Effort for orchestrator: medium' })));
    await act(async () => fireEvent.press(within(screen.getByLabelText('Effort for orchestrator sheet')).getByRole('button', { name: 'high' })));
    await pump();
    await dropBox(env);
    expect(screen.getByText('Gentle Shell on Workstation')).toBeTruthy();
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(screen.getByText('Workstation is not connected. Your unsaved edits are kept here; nothing can be saved until it is back.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState?.disabled).toBe(true);
    expect(screen.queryByText('Gentle Shell on Laptop')).toBeNull();
  });

  it('without unsaved edits: shows the other machine and says which', async () => {
    const env = await twoMachines();
    stop = () => env.fleet.stop();
    await render(
      <FleetProvider fleet={env.fleet}>
        <ProfilesScreen />
      </FleetProvider>,
    );
    await pump();
    await dropBox(env);
    await pump();
    expect(screen.getByText('Gentle Shell on Laptop')).toBeTruthy();
    expect(screen.getByText('Workstation is not connected, so Laptop is shown now.')).toBeTruthy();
  });
});

describe('Providers: the picked machine drops', () => {
  it('is not replaced by another machine silently: the choice is cleared and it says so', async () => {
    const env = await twoMachines();
    stop = () => env.fleet.stop();
    await render(
      <FleetProvider fleet={env.fleet}>
        <ProvidersScreen />
      </FleetProvider>,
    );
    await pump();
    await act(async () => fireEvent.press(tab('Laptop')));
    await pump();
    expect(tab('Laptop').props.accessibilityState).toMatchObject({ selected: true });
    const opens = env.transport.sent('login_open').length;
    await act(async () => env.transport.connections.filter((c) => c.host === 'lap').forEach((c) => c.drop('network lost')));
    await pump();
    expect(screen.getByText('Laptop dropped; pick a machine.')).toBeTruthy();
    expect(screen.queryByText('Credentials go to Workstation’s Gentle Shell auth.json, like /login there.')).toBeNull();
    expect(env.transport.sent('login_open').length).toBe(opens);
    await act(async () => fireEvent.press(tab('Workstation')));
    await pump();
    expect(screen.getByText('Credentials go to Workstation’s Gentle Shell auth.json, like /login there.')).toBeTruthy();
  });
});
