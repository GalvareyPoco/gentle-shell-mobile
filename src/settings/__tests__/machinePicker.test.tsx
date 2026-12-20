import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { space } from '../../theme';
import { MachineDesktop } from '../MachineDesktop';
import { pump } from '../../testing/relayHarness';

let running: Fleet | null = null;
afterEach(() => {
  running?.stop();
  running = null;
});

const leftInset = (text: string): number => {
  const style = StyleSheet.flatten(screen.getByText(text).props.style) as { paddingLeft?: number; paddingHorizontal?: number; padding?: number; marginLeft?: number; marginHorizontal?: number };
  return (style.paddingLeft ?? style.paddingHorizontal ?? style.padding ?? 0) + (style.marginLeft ?? style.marginHorizontal ?? 0);
};

describe('MachineDesktop: the lines of the machines it can’t read', () => {
  it('have the rows’ left inset', async () => {
    const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
    transport.addHost('workstation', 47471, new FakeHost({ sessions: [{ id: 's-1', title: 'One', cwd: '/home/me/x', state: 'idle', since: 1 }] }));
    transport.addHost('laptop', 47471, new FakeHost({ sessions: [{ id: 'l-1', title: 'One', cwd: '/Users/me/api', state: 'idle', since: 1 }] }));
    transport.addHost('empty', 47471, new FakeHost({ sessions: [] }));
    const store = await MachineStore.load(new MemoryStorage());
    await store.add({ name: 'Workstation', address: 'workstation' });
    await store.add({ name: 'Laptop', address: 'laptop' });
    await store.add({ name: 'Spare', address: 'empty' });
    await store.add({ name: 'Old desk', address: 'gone-box' });
    const fleet = new Fleet({ store, transport });
    running = fleet;
    fleet.start();
    await pump();
    await render(
      <FleetProvider fleet={fleet}>
        <MachineDesktop>{(_link, m) => <Text>{`page of ${m.machine.name}`}</Text>}</MachineDesktop>
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByRole('tab', { name: 'Workstation' })).toBeTruthy();
    expect(leftInset('Spare: open a session on it to read its configuration.')).toBe(space.inset);
    expect(leftInset('Old desk is not reachable right now.')).toBe(space.inset);
  });
});
