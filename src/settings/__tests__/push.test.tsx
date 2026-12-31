import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { setPhonePush } from '../../notifications/push';
import { PhonePush } from '../../notifications/push/controller';
import { ENDPOINT, FakeUnifiedPush, NTFY, fakeHttp, type Seen } from '../../testing/notifications/push/fakes';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { fakeAppState } from '../../testing/ui/testKeyboard';
import { NotificationsPage } from '../NotificationsPage';

const HOST = 'box.tail1.ts.net';
const API = `https://${HOST}/api/push`;

afterEach(() => {
  setPhonePush(null);
  jest.restoreAllMocks();
});

async function setup(options: { push?: boolean; distributors?: (typeof NTFY)[]; respond?: (r: Seen) => { status: number; body?: unknown } | 'network' } = {}) {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  transport.addHost(HOST, 47471, new FakeHost({ sessions: [] }));
  const store = await MachineStore.load(new MemoryStorage());
  await store.add({ name: 'Workstation', address: HOST });
  const fleet = new Fleet({ store, transport });
  fleet.start();
  await pump();
  const native = new FakeUnifiedPush();
  if (options.distributors) native.list = options.distributors;
  const net = fakeHttp(options.respond);
  if (options.push !== false) {
    const push = new PhonePush({ native, storage: new MemoryStorage(), http: net.http, fleet, permission: async () => true, endpointTimeoutMs: 20 });
    await push.start();
    setPhonePush(push);
  }
  await render(
    <FleetProvider fleet={fleet}>
      <NotificationsPage />
    </FleetProvider>,
  );
  await pump();
  return { native, net, stop: () => act(async () => fleet.stop()) };
}

const pushSwitch = () => screen.getByRole('switch', { name: 'Push from the machine' });

it('on iOS, says why push from the machine is not offered', async () => {
  const os = Platform.OS;
  Platform.OS = 'ios';
  try {
    const env = await setup({ push: false });
    expect(screen.getByText('Push from the machine (UnifiedPush)')).toBeTruthy();
    expect(screen.getByText(/On iOS, push from the machine would need Apple's push service/)).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Push from the machine' })).toBeNull();
    await env.stop();
  } finally {
    Platform.OS = os;
  }
});

it('on Android without the module in this build, says so', async () => {
  const os = Platform.OS;
  Platform.OS = 'android';
  try {
    const env = await setup({ push: false });
    expect(screen.getByText('This build has no UnifiedPush support.')).toBeTruthy();
    await env.stop();
  } finally {
    Platform.OS = os;
  }
});

it('without a distributor, says to install one and keeps the switch off', async () => {
  const env = await setup({ distributors: [] });
  expect(screen.getByText(/No UnifiedPush distributor is installed/)).toBeTruthy();
  expect(pushSwitch().props.accessibilityState).toMatchObject({ checked: false, disabled: true });
  await env.stop();
});

it('installed but never opened, says to open it once and then turn push on, and looks again when the app is back', async () => {
  const app = fakeAppState();
  const env = await setup({ distributors: [{ ...NTFY, stopped: true }] });
  expect(screen.getByText(/^ntfy hasn't been opened yet, or was force-stopped/)).toBeTruthy();
  env.native.list = [{ ...NTFY, stopped: false }];
  await app.set('active');
  await pump();
  expect(screen.queryByText(/hasn't been opened yet/)).toBeNull();
  expect(screen.getByText(/^This phone isn't registered for push/)).toBeTruthy();
  await fireEvent.press(pushSwitch());
  await pump();
  expect(screen.queryByText(/^This phone isn't registered for push/)).toBeNull();
  await env.stop();
});

it('shows the distributor, the machine and its phone web address; turned on, subscribes and says where', async () => {
  const env = await setup();
  expect(screen.getByLabelText('Distributor: ntfy')).toBeTruthy();
  expect(screen.getByLabelText('Machine: Workstation')).toBeTruthy();
  expect(screen.getByLabelText('Phone web address').props.value).toBe(`https://${HOST}/`);
  expect(pushSwitch().props.accessibilityState).toMatchObject({ checked: false, disabled: false });
  await fireEvent.press(pushSwitch());
  await pump();
  expect(env.net.short()).toEqual([
    ['GET', API, undefined],
    ['POST', API, { subscribe: { endpoint: ENDPOINT, keys: expect.any(Object) } }],
  ]);
  expect(pushSwitch().props.accessibilityState).toMatchObject({ checked: true });
  expect(screen.getByText('Registered through ntfy (ntfy.sh).')).toBeTruthy();
  expect(JSON.stringify(screen.toJSON())).not.toContain(ENDPOINT);

  await fireEvent.press(pushSwitch());
  await pump();
  expect(env.net.short()[2]).toEqual(['POST', API, { unsubscribe: ENDPOINT }]);
  expect(pushSwitch().props.accessibilityState).toMatchObject({ checked: false });
  await env.stop();
});

it('when the machine’s phone access is off, says how to turn it on', async () => {
  const env = await setup({ respond: () => 'network' });
  await fireEvent.press(pushSwitch());
  await pump();
  expect(screen.getByText(new RegExp(`Couldn't reach the machine's phone access at https://${HOST.replace(/\./g, '\\.')}/`))).toBeTruthy();
  expect(pushSwitch().props.accessibilityState).toMatchObject({ checked: false });
  await env.stop();
});

it('when the machine refuses this phone, gives its reason', async () => {
  const env = await setup({ respond: () => ({ status: 403, body: { error: "me@x is not this machine's owner in Tailscale" } }) });
  await fireEvent.press(pushSwitch());
  await pump();
  expect(screen.getByText("The machine refused this phone: me@x is not this machine's owner in Tailscale")).toBeTruthy();
  await env.stop();
});

it('refuses an address that is not https, asking nothing', async () => {
  const env = await setup();
  await fireEvent.changeText(screen.getByLabelText('Phone web address'), 'http://box/');
  await fireEvent.press(pushSwitch());
  await pump();
  expect(screen.getByText(/Enter the https address of the machine's phone access/)).toBeTruthy();
  expect(env.net.requests).toEqual([]);
  await env.stop();
});
