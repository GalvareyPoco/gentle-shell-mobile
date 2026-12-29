import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { FleetProvider } from '../../state/FleetContext';
import { TabStore } from '../../state/tabs';
import { TabsProvider } from '../../state/TabsContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { pageMessage } from '../../testing/webviewMock';
import { marksFleet } from '../../testing/shell/testShell';
import { RootNavigator } from '../RootNavigator';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

describe('RootNavigator', () => {
  it('draws the desktop’s title bar, with the “+” of the strip that has no tabs yet, and no bottom tab bar', async () => {
    const env = await marksFleet();
    const tabs = await TabStore.load(new MemoryStorage());
    await render(
      <FleetProvider fleet={env.fleet}>
        <TabsProvider store={tabs}>
          <RootNavigator demo={false} />
        </TabsProvider>
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByTestId('workspace-chip')).toBeTruthy();
    expect(screen.queryByLabelText('Open tabs')).toBeNull();
    expect(screen.getByLabelText('New tab')).toBeTruthy();
    expect(screen.queryAllByRole('tab')).toEqual([]);
    for (const old of ['Inbox', 'Machines', 'Stats']) expect(screen.queryByRole('button', { name: old })).toBeNull();
    expect(screen.queryByText('Inbox')).toBeNull();
    await act(async () => env.stop());
  });

  it('attaches to a shell picked in the Terminals list, naming its folder, and opens a new one in the shown folder', async () => {
    const env = await toolsFleet();
    env.host.tools.shell.spawn('/home/me/docs');
    const tabs = await TabStore.load(new MemoryStorage());
    tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
    await render(
      <FleetProvider fleet={env.fleet}>
        <TabsProvider store={tabs}>
          <RootNavigator demo={false} />
        </TabsProvider>
      </FleetProvider>,
    );
    await pump();
    const press = async (label: string | RegExp) => {
      await fireEvent.press(screen.getByLabelText(label));
      await pump();
    };
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    await press(/^Workstation, Connected/);
    await press('Terminal on Workstation');
    expect(screen.getByRole('button', { name: 'New terminal in shop' })).toBeTruthy();
    await press('Terminal in /home/me/docs');
    await act(async () => pageMessage({ type: 'ready', rows: 24, cols: 80 }));
    await pump();
    expect(screen.getByLabelText('docs · Workstation')).toBeTruthy();
    expect(env.sent('terminal_attach').map((m) => m.terminal)).toEqual(['t-1']);
    expect(env.sent('terminal_open')).toEqual([]);
    await act(async () => env.stop());
  });

  it('opens a file tapped in the full-screen terminal at its line, and a folder in Files', async () => {
    const env = await toolsFleet();
    env.host.tools.shell.spawn('/home/me/shop');
    const tabs = await TabStore.load(new MemoryStorage());
    await render(
      <FleetProvider fleet={env.fleet}>
        <TabsProvider store={tabs}>
          <RootNavigator demo={false} />
        </TabsProvider>
      </FleetProvider>,
    );
    await pump();
    const press = async (label: string | RegExp) => {
      await fireEvent.press(screen.getByLabelText(label));
      await pump();
    };
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    await press(/^Workstation, Connected/);
    await press('Terminal on Workstation');
    await press('Terminal in /home/me/shop');
    const post = async (message: object) => {
      await act(async () => pageMessage(message));
      await pump();
    };
    await post({ type: 'ready', rows: 24, cols: 80 });
    await post({ type: 'path', path: 'src/' });
    await press('Open');
    expect(screen.getByLabelText('main.ts, file')).toBeTruthy();
    await post({ type: 'path', path: 'src/main.ts', line: 2 });
    await press('Open');
    expect(screen.getByTestId('marked-line')).toBeTruthy();
    await act(async () => env.stop());
  });
});
