import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { FleetProvider } from '../../../state/FleetContext';
import { pump } from '../../../testing/relayHarness';
import { toolsFleet } from '../../../testing/toolsHost';
import { fakeAppState, fakeKeyboard } from '../../../ui/testKeyboard';
import { TerminalScreen } from '../TerminalScreen';

jest.mock('react-native-webview', () => jest.requireActual('../../../testing/webviewMock'));

// Reanimated's frame on a device: 300 px up, and still 300 after the return (stale).
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, useAnimatedKeyboard: () => ({ height: { value: 300 }, state: { value: 2 } }) };
});

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

const screenBottom = () => (StyleSheet.flatten(screen.getByTestId('terminal-screen').props.style) as { paddingBottom: number }).paddingBottom;

describe.each(['ios', 'android'] as const)('TerminalScreen back from the background on %s', (os) => {
  const trip = async (shownOnReturn: number | null) => {
    const keyboard = fakeKeyboard(os);
    const app = fakeAppState();
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <TerminalScreen machineId={env.machineId} />
      </FleetProvider>,
    );
    await pump();
    await keyboard.show(300);
    expect(screenBottom()).toBe(300);
    await app.set('background');
    keyboard.behind(shownOnReturn);
    await app.set('active');
    return {
      keyboard,
      restore: () => {
        keyboard.restore();
        app.restore();
      },
    };
  };

  it('rests on the screen’s edge when the keyboard went down while away, and rises with the next keyboard', async () => {
    const { keyboard, restore } = await trip(null);
    try {
      expect(screenBottom()).toBe(0);
      await keyboard.show(300);
      expect(screenBottom()).toBe(300);
    } finally {
      restore();
    }
  });

  it('stays above a keyboard still up on return', async () => {
    const { restore } = await trip(300);
    try {
      expect(screenBottom()).toBe(300);
    } finally {
      restore();
    }
  });
});
