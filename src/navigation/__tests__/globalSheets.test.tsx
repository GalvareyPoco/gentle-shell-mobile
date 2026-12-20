import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { FleetProvider } from '../../state/FleetContext';
import { TabStore } from '../../state/tabs';
import { TabsProvider } from '../../state/TabsContext';
import { fakeBack } from '../../shell/testBack';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { RootNavigator } from '../RootNavigator';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

it('the drawer’s workspace “+” menu draws in the root host, outside the drawer, and Back closes it before the drawer', async () => {
  const back = fakeBack();
  const env = await toolsFleet();
  try {
    const tabs = await TabStore.load(new MemoryStorage());
    await render(
      <FleetProvider fleet={env.fleet}>
        <TabsProvider store={tabs}>
          <RootNavigator demo={false} />
        </TabsProvider>
      </FleetProvider>,
    );
    await pump();
    await fireEvent.press(screen.getByTestId('workspace-chip'));
    await pump();
    const side = () => screen.getByLabelText('Sidebar');
    await fireEvent.press(within(within(side()).getByTestId('workspace-row')).getByLabelText('New agent or terminal in this workspace'));
    expect(within(side()).queryByLabelText('shop sheet')).toBeNull();
    expect(within(screen.getByTestId('sheet-host')).getByLabelText('shop sheet')).toBeTruthy();
    await act(async () => {
      back.press();
    });
    expect(screen.queryByLabelText('shop sheet')).toBeNull();
    expect(screen.getByLabelText('Sidebar')).toBeTruthy();
  } finally {
    await act(async () => env.stop());
    back.restore();
  }
});
