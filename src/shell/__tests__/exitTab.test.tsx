import { act, fireEvent, screen } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { mountShell } from '../../testing/shell/testShell';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

it('/exit closes the shown tab and leaves its session running', async () => {
  const env = await toolsFleet();
  stop = env.stop;
  const store = await TabStore.load(new MemoryStorage());
  store.open({ machineId: env.machineId, sessionId: '00000000000000aa', title: 'Changelog', cwd: '/home/me/shop' });
  store.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  await mountShell(env.fleet, store);
  await pump();
  await fireEvent.changeText(screen.getByLabelText('Message to the agent'), '/exit');
  await fireEvent.press(screen.getByLabelText('Send'));
  await pump();
  expect(store.snapshot().tabs.map((tab) => tab.sessionId)).toEqual(['00000000000000aa']);
  expect(env.sent('close')).toEqual([]);
});
