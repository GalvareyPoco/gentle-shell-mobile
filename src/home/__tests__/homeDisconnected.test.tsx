import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { TabStore } from '../../state/tabs';
import { fakeBack } from '../../shell/testBack';
import { marksFleet, mountShell } from '../../shell/testShell';
import { pump } from '../../testing/relayHarness';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
beforeEach(() => {
  back = fakeBack();
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
});

const home = () => screen.getByTestId('home');
const resultTitles = () => within(home()).queryAllByTestId('home-result').map((r) => r.props.accessibilityLabel as string);

describe('the home’s search with a machine that is not connected', () => {
  it('lists the open tabs of the connected machines only', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const tabs = await TabStore.load(new MemoryStorage());
    tabs.open({ machineId: env.machineId, sessionId: 'here-1', title: 'Zebra here', cwd: '/home/me/shop' });
    // Old desk never connects.
    tabs.open({ machineId: env.deskId, sessionId: 'desk-1', title: 'Zebra on the desk', cwd: '/home/me/desk' });
    tabs.activate(null);
    await mountShell(env.fleet, tabs);
    await pump();
    await fireEvent.changeText(within(home()).getByLabelText('Search sessions and tabs'), 'zebra');
    expect(resultTitles()).toEqual(['Zebra here']);
    expect(within(home()).getByText('TABS')).toBeTruthy();
    // Nothing else changed: the desk's tab is still open.
    expect(tabs.snapshot().tabs.map((t) => t.title)).toEqual(['Zebra here', 'Zebra on the desk']);
  });
});
