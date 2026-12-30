import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { marksFleet, mountShell } from '../../testing/shell/testShell';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function paletteReload(working: boolean) {
  const env = await marksFleet();
  stop = env.stop;
  env.host.hello = { type: 'hello', version: 1, restartIfIdle: true };
  if (working) env.host.conversation('i1').atWork();
  await act(async () => env.host.dropAll());
  env.fleet.client(env.machineId)!.reconnectNow();
  await pump();
  const store = await TabStore.load(new MemoryStorage());
  store.open({ machineId: env.machineId, sessionId: 'i1', title: 'Quiet one', cwd: '/home/me/docs' });
  await mountShell(env.fleet, store);
  await pump();
  await fireEvent.press(screen.getByLabelText('Search'));
  await pump();
  const sheet = screen.getByLabelText('Palette');
  await fireEvent.changeText(within(sheet).getByLabelText('Search commands, workspaces, files…'), '/reload');
  await fireEvent.press(within(sheet).getByRole('button', { name: '/reload' }));
  await pump();
  return env;
}

describe('/reload in the palette', () => {
  it('restarts the shown session as it is, sending its agent nothing', async () => {
    const env = await paletteReload(false);
    expect(screen.queryByLabelText('Palette')).toBeNull();
    expect(env.sent('restart')).toMatchObject([{ session: 'i1', cwd: '/home/me/docs', ifIdle: true }]);
    expect(env.sent('request').filter((m) => (m.command as { type: string }).type === 'prompt')).toEqual([]);
  });

  it('a working one isn’t restarted, and the composer says why', async () => {
    const env = await paletteReload(true);
    expect(env.sent('restart')).toEqual([]);
    expect(screen.getByRole('alert').props.children).toBe('This session is still working or waits for your answer. Try again once it finishes.');
  });
});
