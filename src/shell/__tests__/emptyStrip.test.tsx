import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { pump } from '../../testing/relayHarness';
import { fakeBack } from '../testBack';
import { marksFleet, mountShell } from '../testShell';
import { restoreWindow, setWindow } from '../testWindow';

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
  await restoreWindow();
});

async function shell() {
  const env = await marksFleet();
  stop = env.stop;
  return { ...env, ...(await mountShell(env.fleet)) };
}

const plus = (where: string) => within(screen.getByTestId(where)).queryByLabelText('New tab');

it('on a phone the strip goes with its last tab, and its “+” waits in the title bar meanwhile', async () => {
  const { store, machineId } = await shell();
  expect(screen.queryByTestId('tab-strip')).toBeNull();
  await act(async () => store.open({ machineId, sessionId: 'i1', title: 'Quiet one' }));
  await pump();
  expect(plus('tab-strip')).toBeTruthy();
  expect(plus('title-bar')).toBeNull();
  await act(async () => store.close(`${machineId}/i1`));
  await pump();
  expect(screen.queryByTestId('tab-strip')).toBeNull();
  await fireEvent.press(plus('title-bar')!);
  await pump();
  expect(screen.getByLabelText('First message')).toBeTruthy();
});

it('on a wide window the strip stays as it was', async () => {
  await setWindow(1200);
  const { store, machineId } = await shell();
  const had = !!screen.queryByTestId('tab-strip');
  await act(async () => store.open({ machineId, sessionId: 'i1', title: 'Quiet one' }));
  await pump();
  expect(!!screen.queryByTestId('tab-strip')).toBe(had);
  expect(plus('title-bar')).toBeNull();
});
