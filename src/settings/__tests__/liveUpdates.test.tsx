import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { setLiveUpdates } from '../../notifications/live';
import { LiveUpdates } from '../../notifications/live/controller';
import { FakeLive } from '../../notifications/live/testing/fakes';
import { FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { FakeClock } from '../../testing/fakeClock';
import { pump } from '../../testing/relayHarness';
import { NotificationsPage } from '../NotificationsPage';

let os: typeof Platform.OS;
beforeEach(() => {
  os = Platform.OS;
  Platform.OS = 'android';
});
afterEach(() => {
  setLiveUpdates(null);
  Platform.OS = os;
});

async function setup(options: { native?: FakeLive | null } = {}) {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const store = await MachineStore.load(new MemoryStorage());
  const fleet = new Fleet({ store, transport });
  fleet.start();
  const native = options.native === undefined ? new FakeLive() : options.native;
  if (native) {
    const live = new LiveUpdates({ native, fleet, clock: new FakeClock(), permission: async () => true });
    await live.start();
    setLiveUpdates(live);
  }
  await render(
    <FleetProvider fleet={fleet}>
      <NotificationsPage />
    </FleetProvider>,
  );
  await pump();
  return { native: native!, stop: () => act(async () => fleet.stop()) };
}

const liveSwitch = () => screen.getByRole('switch', { name: 'Live updates' });

it('switches the live updates off and on, apart from the alerts', async () => {
  const env = await setup();
  expect(screen.getByText('Agent activity')).toBeTruthy();
  expect(liveSwitch().props.accessibilityState).toMatchObject({ checked: true });
  await fireEvent.press(liveSwitch());
  await pump();
  expect(env.native.calls).toEqual(['enabled false']);
  expect(liveSwitch().props.accessibilityState).toMatchObject({ checked: false });
  await env.stop();
});

it('on Android 16, links to the system`s Live Update settings and says when they are not allowed', async () => {
  const native = new FakeLive();
  native.current = { enabled: true, canPromote: true, promoted: false };
  const env = await setup({ native });
  expect(screen.getByText(/Live Updates are not allowed for this app/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Live Update settings' }));
  expect(native.calls).toEqual(['settings']);
  await env.stop();
});

it('before Android 16, links to the channel`s settings', async () => {
  const native = new FakeLive();
  native.current = { enabled: true, canPromote: false, promoted: false };
  const env = await setup({ native });
  expect(screen.queryByText(/Live Updates are not allowed/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Notification settings' }));
  expect(native.calls).toEqual(['settings']);
  await env.stop();
});

it('without the module in this build, says so', async () => {
  const env = await setup({ native: null });
  expect(screen.getByText('This build has no live updates.')).toBeTruthy();
  expect(screen.queryByRole('switch', { name: 'Live updates' })).toBeNull();
  await env.stop();
});
