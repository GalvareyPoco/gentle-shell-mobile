import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { TabStore } from '../../state/tabs';
import { fakeBack } from '../../testing/shell/testBack';
import { marksFleet, mountShell } from '../../testing/shell/testShell';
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

describe('the home’s search with a machine that never connected', () => {
  it('finds the sessions its machines list, and leaves the open tabs as they are', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const tabs = await TabStore.load(new MemoryStorage());
    tabs.open({ machineId: env.machineId, sessionId: 'i1', title: 'Quiet one', cwd: '/home/me/docs' });
    tabs.open({ machineId: env.deskId, sessionId: 'desk-1', title: 'Quiet on the desk', cwd: '/home/me/desk' });
    tabs.activate(null);
    await mountShell(env.fleet, tabs);
    await pump();
    await fireEvent.changeText(within(home()).getByLabelText('Find a session'), 'quiet');
    expect(within(home()).getAllByTestId('center-card').map((c) => c.props.accessibilityLabel)).toEqual([expect.stringMatching(/^Quiet one, docs, idle/)]);
    expect(tabs.snapshot().tabs.map((t) => t.title)).toEqual(['Quiet one', 'Quiet on the desk']);
  });
});
