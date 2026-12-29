import { act, screen } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { setPhoneNotifications } from '../../notifications';
import { PhoneNotifications } from '../../notifications/service';
import type { Notifier } from '../../notifications/notifier';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { fakeAppState } from '../../testing/ui/testKeyboard';
import { fakeBack } from '../../testing/shell/testBack';
import { marksFleet, mountShell } from '../../testing/shell/testShell';
import { PHONE, restoreWindow, setWindow } from '../../testing/shell/testWindow';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const back = fakeBack();
const app = fakeAppState();
let stop: (() => void) | null = null;
afterEach(async () => {
  setPhoneNotifications(null);
  await act(async () => stop?.());
  stop = null;
  await restoreWindow();
});
afterAll(() => {
  back.restore();
  app.restore();
});

describe.each([
  ['a phone', PHONE.width],
  ['a wide window', 1200],
])('started on the Command center with tabs open, on %s', (_what, width) => {
  async function started() {
    await setWindow(width);
    const env = await marksFleet();
    stop = env.stop;
    const tabs = await TabStore.load(new MemoryStorage());
    const key = (id: string) => `${env.machineId}/${id}`;
    for (const id of ['i1', 'w1']) tabs.open({ machineId: env.machineId, sessionId: id, title: id });
    tabs.activate(null);
    const service = new PhoneNotifications({ fleet: env.fleet, tabs, storage: new MemoryStorage(), notifier: {} as Notifier });
    setPhoneNotifications(service);
    const shell = await mountShell(env.fleet, tabs);
    return { ...env, ...shell, tabs, key, service };
  }

  it('shows it with its tabs still open; Back leaves the app', async () => {
    const { tabs } = await started();
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(tabs.snapshot().tabs.map(({ sessionId }) => sessionId)).toEqual(['i1', 'w1']);
    for (const title of ['Quiet one', 'Busy one']) expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    await act(async () => expect(back.press()).toBe(false));
    expect(tabs.snapshot().active).toBeNull();
  });

  it('goes to the session of a notification tapped a moment later, and Back comes back to it', async () => {
    const { service, tabs, key, machineId } = await started();
    await act(async () => service.tap({ machineId, sessionId: 'i1', title: '' }));
    await pump();
    expect(tabs.snapshot().active).toBe(key('i1'));
    expect(screen.queryByTestId('home')).toBeNull();
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.getByTestId('home')).toBeTruthy();
    await act(async () => expect(back.press()).toBe(false));
  });

  it('a chat on screen that ends with the app in the background is unseen until the person comes back', async () => {
    const { tabs, key, center, host } = await started();
    await act(async () => tabs.activate(key('w1')));
    await app.set('background');
    await act(async () => host.setSessions([{ id: 'w1', title: 'Busy one', cwd: '/home/me/shop', state: 'idle', since: 9 }]));
    await pump();
    expect(center.attention.snapshot().finished).toEqual([key('w1')]);
    await app.set('active');
    expect(center.attention.snapshot().finished).toEqual([]);
    expect(tabs.snapshot().active).toBe(key('w1'));
  });
});
