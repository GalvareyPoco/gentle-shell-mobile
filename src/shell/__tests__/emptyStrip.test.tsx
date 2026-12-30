import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { appBrowser } from '../../browser/store';
import { MemoryStorage } from '../../machines/store';
import { LayoutStore } from '../../state/layout';
import { pump } from '../../testing/relayHarness';
import { fakeBack } from '../../testing/shell/testBack';
import { marksFleet, mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';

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

async function shell(layout?: LayoutStore) {
  const env = await marksFleet();
  stop = env.stop;
  return { ...env, ...(await mountShell(env.fleet, undefined, layout)) };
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

it('on a wide window with horizontal tabs the strip and its “+” are there before any tab, and stay', async () => {
  await setWindow(1200);
  const layout = await LayoutStore.load(new MemoryStorage());
  layout.setTabs('horizontal');
  const { store, machineId } = await shell(layout);
  expect(plus('tab-strip')).toBeTruthy();
  expect(plus('title-bar')).toBeNull();
  await act(async () => store.open({ machineId, sessionId: 'i1', title: 'Quiet one' }));
  await pump();
  expect(plus('tab-strip')).toBeTruthy();
  expect(plus('title-bar')).toBeNull();
});

it.each([
  ['with no tab, the left one alone, under the title bar', false, 44, [44, undefined]],
  ['with a tab, under its strip too', true, 88, [88, 88]],
])('on a phone the browser’s sheet and the drawers begin %s', async (_what, withTab, under, drawers) => {
  const { store, machineId } = await shell();
  if (withTab) await act(async () => store.open({ machineId, sessionId: 'i1', title: 'Quiet one' }));
  await pump();
  const top = (testID: string) => (StyleSheet.flatten(screen.queryByTestId(testID, { includeHiddenElements: true })?.props.style) as { top: number } | undefined)?.top;
  expect([top('drawer-edge-left'), top('drawer-edge-right')]).toEqual(drawers);
  await act(async () => void appBrowser().openUser('https://example.com/'));
  await pump();
  expect(top('browser-sheet')).toBe(under + 6);
  await act(async () => [...appBrowser().snapshot().pages].forEach((page) => appBrowser().close(page.id)));
});
