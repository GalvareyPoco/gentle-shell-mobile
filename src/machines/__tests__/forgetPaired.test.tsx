import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { RemoveMachineSheet } from '../../ui/MachineSheets';
import { Fleet } from '../fleet';
import { MachineStore, MemoryStorage } from '../store';

const FP = `SHA256:${'A'.repeat(43)}`;

it('a paired machine’s Remove explains the owner revokes this phone there; a tailnet one keeps its text', async () => {
  const store = await MachineStore.load(new MemoryStorage());
  const studio = await store.addPaired({ name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: FP });
  const box = await store.add({ name: 'Box', address: 'box' });
  const fleet = new Fleet({ store, transport: new FakeTransport({ unknownHosts: 'pending' }) });
  const onClose = jest.fn();

  const view = await render(
    <FleetProvider fleet={fleet}>
      <RemoveMachineSheet machine={studio} via={null} onClose={onClose} />
    </FleetProvider>,
  );
  expect(
    screen.getByText(
      'This phone stops connecting to Studio, but Studio still lists it. To revoke this phone, its owner removes it there (Configuration › Remote access › Paired devices).',
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/Its server keeps running/)).toBeNull();

  await act(async () => fireEvent.press(screen.getByLabelText('Remove')));
  await pump();
  expect(store.machines.map((m) => m.id)).toEqual([box.id]);
  expect(onClose).toHaveBeenCalledTimes(1);

  await view.rerender(
    <FleetProvider fleet={fleet}>
      <RemoveMachineSheet machine={box} via={null} onClose={onClose} />
    </FleetProvider>,
  );
  expect(screen.getByText(/Its server keeps running/)).toBeTruthy();
  expect(screen.queryByText(/still lists it/)).toBeNull();
});
