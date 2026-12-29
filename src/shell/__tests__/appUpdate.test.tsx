import { NavigationContext } from '@react-navigation/native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { TabsProvider } from '../../state/TabsContext';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import * as updatesApp from '../../updates/app';
import { SETTLE_MS } from '../../updates/AppUpdateNotice';
import { fakeUpdates, RELEASE_BUILD } from '../../testing/updates/testReleases';
import { Shell } from '../Shell';
import { mountShell } from '../../testing/shell/testShell';
import { PHONE, restoreWindow, setWindow } from '../../testing/shell/testWindow';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
const appHas = ({ updates }: ReturnType<typeof fakeUpdates>) => jest.spyOn(updatesApp, 'appUpdates').mockReturnValue(updates);
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  jest.restoreAllMocks();
  await restoreWindow();
});

const notice = () => screen.queryByTestId('app-update-notice');
const composer = () => screen.getByLabelText('Message to the agent');
const press = async (label: string) => {
  await act(async () => void fireEvent.press(screen.getByLabelText(label)));
  await pump();
};
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 50))));

async function conversation(width: number, options: Parameters<typeof fakeUpdates>[0] = {}) {
  await setWindow(width);
  const env = fakeUpdates(options);
  appHas(env);
  const fleet = await toolsFleet();
  stop = fleet.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: fleet.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  await mountShell(fleet.fleet, tabs);
  await pump();
  return env;
}

describe.each([
  ['a phone', PHONE.width],
  ['a wide window', 1200],
])('a new version of the app, on %s', (_what, width) => {
  it('comes above the conversation, not over it, and leaves the draft as it was', async () => {
    const env = await conversation(width);
    expect(env.github.asked).toHaveLength(1);
    const field = composer();
    await fireEvent.changeText(field, 'half a thought');
    await settle();
    expect(notice()).not.toBeNull();
    expect(composer()).toBe(field);
    expect(field.props.value).toBe('half a thought');
    const content = screen.getByTestId('shell-content');
    let above = notice()!;
    while (above.parent && !above.parent.children.some((child) => child === content || (typeof child !== 'string' && child.children.includes(content)))) above = above.parent;
    expect(above.parent).not.toBeNull();
    expect(above.props.style).not.toMatchObject({ position: 'absolute' });
    await press('Later');
    expect(notice()).toBeNull();
    expect(composer()).toBe(field);
    expect(field.props.value).toBe('half a thought');
  });

  it('waits while an overlay is open', async () => {
    await conversation(width);
    await press('Search');
    await settle();
    expect(notice()).toBeNull();
    await press('Close');
    await settle();
    expect(notice()).not.toBeNull();
  });
});

it('waits while the floating terminal is in use', async () => {
  await conversation(1200);
  await press('Floating terminal');
  await settle();
  expect(notice()).toBeNull();
  await press('Hide terminal');
  await settle();
  expect(notice()).not.toBeNull();
});

it('waits while the Command center has a question open', async () => {
  await setWindow(PHONE.width);
  appHas(fakeUpdates());
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const question = { id: 'q1', method: 'confirm', title: 'Deploy now?', message: '', options: [] };
  transport.addHost('box', 47471, new FakeHost({ sessions: [{ id: 's1', title: 'Ship it', cwd: '/home/me/shop', state: 'waiting', since: 1, question } as never] }));
  const store = await MachineStore.load(new MemoryStorage());
  const { id: machineId } = await store.add({ name: 'Workstation', address: 'box' });
  const fleet = new Fleet({ store, transport });
  fleet.start();
  stop = () => fleet.stop();
  await pump();
  const { center } = await mountShell(fleet);
  await act(async () => center.talk.choose({ machineId, sessionId: 's1', title: 'Ship it' }, fleet));
  await pump();
  expect(center.talk.snapshot().reading?.id).toBe('q1');
  await settle();
  expect(notice()).toBeNull();
  await act(async () => center.talk.choose(null, fleet));
  await settle();
  expect(notice()).not.toBeNull();
});

it('waits while another screen, as the full-screen terminal, is over the shell', async () => {
  appHas(fakeUpdates());
  const fleet = await toolsFleet();
  stop = fleet.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  const heard = new Map<string, () => void>();
  const navigation = { isFocused: () => false, addListener: (event: string, listener: () => void) => (heard.set(event, listener), () => undefined) };
  await render(
    <NavigationContext.Provider value={navigation as never}>
      <FleetProvider fleet={fleet.fleet}>
        <TabsProvider store={tabs}>
          <Shell onScreen={() => undefined} />
        </TabsProvider>
      </FleetProvider>
    </NavigationContext.Provider>,
  );
  await pump();
  await settle();
  expect(notice()).toBeNull();
  await act(async () => heard.get('focus')?.());
  await settle();
  expect(notice()).not.toBeNull();
});

it('a development build neither asks GitHub nor shows anything', async () => {
  const env = await conversation(PHONE.width, { build: { ...RELEASE_BUILD, release: false } });
  await settle();
  expect(env.github.asked).toEqual([]);
  expect(notice()).toBeNull();
});
