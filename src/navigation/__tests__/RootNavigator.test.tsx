import { act, render, screen } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { FleetProvider } from '../../state/FleetContext';
import { TabStore } from '../../state/tabs';
import { TabsProvider } from '../../state/TabsContext';
import { pump } from '../../testing/relayHarness';
import { marksFleet } from '../../shell/testShell';
import { RootNavigator } from '../RootNavigator';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

describe('RootNavigator', () => {
  it('draws the desktop’s title bar and tab strip, and no bottom tab bar', async () => {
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
    expect(screen.getByLabelText('Open tabs')).toBeTruthy();
    // No session is open: no tab at all, so no bottom tab bar's tabs either.
    expect(screen.queryAllByRole('tab')).toEqual([]);
    for (const old of ['Inbox', 'Machines', 'Stats']) expect(screen.queryByRole('button', { name: old })).toBeNull();
    expect(screen.queryByText('Inbox')).toBeNull();
    await act(async () => env.stop());
  });
});
