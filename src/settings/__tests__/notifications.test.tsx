import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { setPhoneNotifications } from '../../notifications';
import type { Notifier, Permission } from '../../notifications/notifier';
import { PhoneNotifications } from '../../notifications/service';
import type { FakeNotifyOptions } from '../../relay/fakeNotify';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { NotificationsPage } from '../NotificationsPage';

const URL = 'https://ntfy.sh/gentle-x1';
const TOKEN = 'tk_s3cr3t-Token';

afterEach(() => setPhoneNotifications(null));

async function setup(options: { notify?: FakeNotifyOptions; answer?: Permission; service?: boolean } = {}) {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('box', 47471, new FakeHost({ sessions: [], notify: options.notify }));
  const store = await MachineStore.load(new MemoryStorage());
  await store.add({ name: 'Workstation', address: 'box' });
  const fleet = new Fleet({ store, transport });
  fleet.start();
  await pump();
  const asked: string[] = [];
  if (options.service !== false) {
    const notifier: Notifier = {
      permission: async () => 'undetermined',
      request: async () => (asked.push('request'), options.answer ?? 'granted'),
      prepare: async () => void asked.push('prepare'),
      present: async () => undefined,
      onTap: () => () => undefined,
    };
    const service = new PhoneNotifications({ fleet, tabs: await TabStore.load(new MemoryStorage()), storage: new MemoryStorage(), notifier });
    await service.start();
    setPhoneNotifications(service);
  }
  await render(
    <FleetProvider fleet={fleet}>
      <NotificationsPage />
    </FleetProvider>,
  );
  await pump();
  const sent = (type: string) => transport.sent(type);
  return { host, fleet, asked, sent, stop: () => act(async () => fleet.stop()) };
}

const phoneSwitch = () => screen.getByRole('switch', { name: 'Notify on this phone' });

describe('this phone', () => {
  it('is off by default; turned on, the permission is asked and it is on', async () => {
    const env = await setup();
    expect(phoneSwitch().props.accessibilityState).toMatchObject({ checked: false });
    expect(env.asked).toEqual([]);
    await fireEvent.press(phoneSwitch());
    await pump();
    expect(env.asked).toEqual(['prepare', 'request']);
    expect(phoneSwitch().props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.queryByText(/blocked for this app/)).toBeNull();
    await env.stop();
  });

  it('each kind is turned on and off on its own, once notifications are on; it says what this governs', async () => {
    const env = await setup();
    const kinds = ['Needs you', 'Stopped with an error', 'Turn finished'];
    expect(kinds.map((name) => screen.queryByRole('switch', { name }))).toEqual([null, null, null]);
    await fireEvent.press(phoneSwitch());
    await pump();
    const checked = () => kinds.map((name) => screen.getByRole('switch', { name }).props.accessibilityState.checked);
    expect(checked()).toEqual([true, true, true]);
    expect(screen.getByText(/Push from the machine, its ntfy channel and the live notification aren’t affected/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('switch', { name: 'Turn finished' }));
    await pump();
    expect(checked()).toEqual([true, true, false]);
    await env.stop();
  });

  it('denied, stays off with the note', async () => {
    const env = await setup({ answer: 'denied' });
    await fireEvent.press(phoneSwitch());
    await pump();
    expect(phoneSwitch().props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByText(/Notifications are blocked for this app/)).toBeTruthy();
    await env.stop();
  });
});

describe('a machine’s ntfy', () => {
  it('reads how it stands: off, the URL empty, the test unavailable', async () => {
    const env = await setup();
    expect(env.sent('notify')).toEqual([{ type: 'notify' }]);
    expect(screen.getByText('ntfy · Workstation')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Off' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText('Topic URL').props.value).toBe('');
    expect(screen.getByRole('button', { name: 'Send a test' }).props.accessibilityState).toMatchObject({ disabled: true });
    await env.stop();
  });

  it('sets the URL and token; the token field is masked, cleared once sent, and the token is never drawn again', async () => {
    const env = await setup();
    const token = screen.getByLabelText('Access token');
    expect(token.props.secureTextEntry).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Topic URL'), URL);
    await fireEvent.changeText(token, TOKEN);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await pump();
    expect(env.sent('notify')[1]).toEqual({ type: 'notify', ntfy: { url: URL, token: TOKEN } });
    expect(env.host.notify.ntfy).toEqual({ url: URL, token: TOKEN });
    expect(screen.getByText('Saved.')).toBeTruthy();
    expect(screen.getByLabelText('Access token').props.value).toBe('');
    expect(screen.getByText('A token is saved for this URL; leave the field empty to keep it.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'On' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(JSON.stringify(screen.toJSON())).not.toContain(TOKEN);
    await env.stop();
  });

  it('saved again with the token field empty, keeps the server’s token (no token sent)', async () => {
    const env = await setup({ notify: { ntfy: { url: URL, token: TOKEN } } });
    expect(screen.getByLabelText('Topic URL').props.value).toBe(URL);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await pump();
    expect(env.sent('notify')[1]).toEqual({ type: 'notify', ntfy: { url: URL } });
    expect(env.host.notify.ntfy).toEqual({ url: URL, token: TOKEN });
    await env.stop();
  });

  it('refuses an invalid URL or token under the fields, sending nothing and never showing the token', async () => {
    const env = await setup();
    await fireEvent.changeText(screen.getByLabelText('Topic URL'), 'http://ntfy.sh/x');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await pump();
    expect(screen.getByText('Enter an https URL with a topic, as https://ntfy.sh/<topic>.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Topic URL'), URL);
    await fireEvent.changeText(screen.getByLabelText('Access token'), `${TOKEN} x`);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await pump();
    expect(screen.getByText('The token must be up to 256 letters, digits or symbols, with no spaces.')).toBeTruthy();
    expect(env.sent('notify')).toEqual([{ type: 'notify' }]);
    expect(screen.queryByText(new RegExp(TOKEN))).toBeNull();
    await env.stop();
  });

  it('switched off, tells the server to stop sending through ntfy', async () => {
    const env = await setup({ notify: { ntfy: { url: URL, token: TOKEN } } });
    await fireEvent.press(screen.getByRole('radio', { name: 'Off' }));
    await pump();
    expect(env.sent('notify')[1]).toEqual({ type: 'notify', ntfy: null });
    expect(env.host.notify.ntfy).toBeNull();
    await env.stop();
  });

  it('switched on, sends the URL as typed', async () => {
    const env = await setup();
    await fireEvent.changeText(screen.getByLabelText('Topic URL'), URL);
    await fireEvent.press(screen.getByRole('radio', { name: 'On' }));
    await pump();
    expect(env.sent('notify')[1]).toEqual({ type: 'notify', ntfy: { url: URL } });
    await env.stop();
  });

  it('sends a test and says how it went', async () => {
    const env = await setup({ notify: { ntfy: { url: URL, token: TOKEN } } });
    await fireEvent.press(screen.getByRole('button', { name: 'Send a test' }));
    await pump();
    expect(env.sent('notify_test')).toEqual([{ type: 'notify_test', channel: 'ntfy' }]);
    expect(screen.getByText('Test sent.')).toBeTruthy();
    env.host.notify.testError = 'ntfy answered 403: forbidden';
    await fireEvent.press(screen.getByRole('button', { name: 'Send a test' }));
    await pump();
    expect(screen.getByText("The test didn't go: ntfy answered 403: forbidden")).toBeTruthy();
    await env.stop();
  });

  it('says only the owner can, when the server refuses this phone', async () => {
    const env = await setup({ notify: { owner: false } });
    expect(screen.getByText("Couldn't read its notifications: only this machine's owner may change its notifications")).toBeTruthy();
    expect(screen.getByText(/Only the machine's owner can read or change its notifications/)).toBeTruthy();
    expect(screen.queryByLabelText('Topic URL')).toBeNull();
    await env.stop();
  });
});
