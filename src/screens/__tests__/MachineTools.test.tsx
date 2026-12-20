import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { MachinesScreen } from '../MachinesScreen';

// Settings › Remote access: adding a machine, a host's machines, rename and remove.

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function emptyFleet() {
  const store = await MachineStore.load(new MemoryStorage());
  const fleet = new Fleet({ store, transport: new FakeTransport() });
  fleet.start();
  return fleet;
}

describe('Remote access', () => {
  it('adds a machine by its address', async () => {
    const fleet = await emptyFleet();
    await render(
      <FleetProvider fleet={fleet}>
        <MachinesScreen />
      </FleetProvider>,
    );
    await fireEvent.changeText(screen.getByLabelText('Address'), 'tailscale://build-box');
    await fireEvent.changeText(screen.getByLabelText('Name'), 'Build box');
    await fireEvent.press(screen.getByLabelText('Add'));
    await pump();
    expect(fleet.store.machines.map((m) => [m.name, m.host, m.port])).toEqual([['Build box', 'build-box', 47471]]);
    expect(screen.getByLabelText(/^Build box, /)).toBeTruthy();
    fleet.stop();
  });

  it('says why an address is refused', async () => {
    const fleet = await emptyFleet();
    await render(
      <FleetProvider fleet={fleet}>
        <MachinesScreen />
      </FleetProvider>,
    );
    await fireEvent.changeText(screen.getByLabelText('Address'), 'ssh://me@vps');
    await fireEvent.press(screen.getByLabelText('Add'));
    await pump();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(fleet.store.machines).toEqual([]);
  });

  it('shows the machines a host brought in as via it and lists the ones this phone can’t reach', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <MachinesScreen />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getAllByTestId('machine-card').map((m) => m.props.accessibilityLabel)).toEqual(['Workstation, Connected', 'Laptop, Unreachable', 'Build box, Unreachable']);
    expect(screen.getAllByText('via Workstation')).toHaveLength(2);
    const ws = screen.getByLabelText('Workstation, Connected');
    expect(within(ws).getByText('Not reachable from this phone')).toBeTruthy();
    expect(within(ws).getByText('VPS')).toBeTruthy();
    expect(within(ws).getByText('Reached over SSH; this phone connects over the tailnet only.')).toBeTruthy();
    expect(within(ws).getByText('Studio')).toBeTruthy();
  });

  it('renames and removes a machine', async () => {
    const fleet = await emptyFleet();
    await fleet.store.add({ name: 'Old name', address: 'box' });
    await render(
      <FleetProvider fleet={fleet}>
        <MachinesScreen />
      </FleetProvider>,
    );
    await fireEvent.press(screen.getByLabelText('Rename Old name'));
    await fireEvent.changeText(screen.getByLabelText('Machine name'), 'Desk');
    await fireEvent.press(screen.getByLabelText('Save'));
    await pump();
    expect(fleet.store.machines.map((m) => m.name)).toEqual(['Desk']);
    await fireEvent.press(screen.getByLabelText('Remove Desk'));
    await fireEvent.press(screen.getByLabelText('Remove'));
    await pump();
    expect(fleet.store.machines).toEqual([]);
    fleet.stop();
  });
});
