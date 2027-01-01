import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { setLiveUpdates } from '../../notifications/live';
import { LiveUpdates } from '../../notifications/live/controller';
import { FakeLive } from '../../testing/notifications/live/fakes';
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

it('keeps up to date in the background unless switched off, and says it uses battery', async () => {
  const native = FakeLive.withBackground();
  const env = await setup({ native });
  const row = () => screen.getByRole('switch', { name: 'Keep up to date in the background' });
  expect(row().props.accessibilityState).toMatchObject({ checked: true, disabled: false });
  expect(screen.getByText(/some battery while agents work/)).toBeTruthy();
  await fireEvent.press(row());
  await pump();
  expect(native.calls).toEqual(['background false']);
  expect(row().props.accessibilityState).toMatchObject({ checked: false });
  await fireEvent.press(liveSwitch());
  await pump();
  expect(row().props.accessibilityState).toMatchObject({ disabled: true });
  await env.stop();
});

it('a build that cannot stay awake has no such switch', async () => {
  const env = await setup();
  expect(screen.queryByRole('switch', { name: 'Keep up to date in the background' })).toBeNull();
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

describe('the One UI note', () => {
  const NOTE = /Live notifications for all apps/;
  const BUTTON = { name: 'Open Developer options' };
  const phone = (names: { Brand?: string; Manufacturer?: string }, version: number) => {
    jest.spyOn(Platform, 'constants', 'get').mockReturnValue({ Brand: '', Manufacturer: '', ...names } as unknown as typeof Platform.constants);
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version);
  };
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  it.each([{ Brand: 'samsung' }, { Manufacturer: 'Samsung' }])('on a Samsung phone with Android 16 (%j), says which switch shows the pill and opens Developer options', async (names) => {
    phone(names, 36);
    const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue(undefined);
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const env = await setup();
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.getByText(/About phone > Software information.*Build number seven times/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', BUTTON));
    await pump();
    expect(sendIntent.mock.calls).toEqual([['android.settings.APPLICATION_DEVELOPMENT_SETTINGS']]);
    expect(openSettings).not.toHaveBeenCalled();
    await env.stop();
  });

  it('opens the app`s settings when Developer options can`t be opened', async () => {
    phone({ Brand: 'samsung' }, 36);
    jest.spyOn(Linking, 'sendIntent').mockRejectedValue(new Error('no activity'));
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const env = await setup();
    await fireEvent.press(screen.getByRole('button', BUTTON));
    await pump();
    expect(openSettings).toHaveBeenCalledTimes(1);
    await env.stop();
  });

  it.each([
    ['another maker', { Brand: 'google', Manufacturer: 'Google' }, 36],
    ['a Samsung phone before Android 16', { Brand: 'samsung', Manufacturer: 'samsung' }, 35],
  ])('is not there on %s', async (_name, names, version) => {
    phone(names, version);
    const env = await setup();
    expect(liveSwitch()).toBeTruthy();
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(screen.queryByRole('button', BUTTON)).toBeNull();
    await env.stop();
  });
});
