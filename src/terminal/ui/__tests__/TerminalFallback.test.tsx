import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { FleetProvider } from '../../../state/FleetContext';
import { pump } from '../../../testing/relayHarness';
import { toolsFleet } from '../../../testing/toolsHost';
import { fakeKeyboard } from '../../../testing/ui/testKeyboard';
import { TerminalScreen } from '../TerminalScreen';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';

jest.mock('react-native-webview', () => jest.requireActual('../../../testing/webviewMock'));
let mockFrame = 0;
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, useAnimatedKeyboard: () => ({ height: { value: mockFrame }, state: { value: mockFrame ? 2 : 0 } }) };
});
let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});
const bottom = () => {
  const node = screen.getByTestId('terminal-screen');
  const moving = (node.props.jestAnimatedStyle as { value?: Record<string, unknown> } | undefined)?.value ?? {};
  return ({ ...(StyleSheet.flatten(node.props.style) as Record<string, unknown>), ...moving } as { paddingBottom: number }).paddingBottom;
};
fakeTimeHere();
const tick = () => act(async () => { jest.advanceTimersByTime(50); });

describe.each(['ios', 'android'] as const)('terminal lift on %s', (os) => {
  const run = async (frame: number, event: number) => {
    mockFrame = frame;
    const keyboard = fakeKeyboard(os);
    const env = await toolsFleet();
    stop = env.stop;
    await render(<FleetProvider fleet={env.fleet}><TerminalScreen machineId={env.machineId} /></FleetProvider>);
    await pump();
    await keyboard.show(event);
    await tick();
    const got = bottom();
    await keyboard.hide();
    await tick();
    const after = bottom();
    keyboard.restore();
    return { got, after };
  };
  it('Reanimated reports nothing: the measured overlap lifts', async () => { expect((await run(0, 300)).got).toBe(300); });
  it('both report (frame 250, event 300): one of them, never the sum', async () => { expect((await run(250, 300)).got).toBe(250); });
  it('both report the same (300/300): 300, not 600', async () => { expect((await run(300, 300)).got).toBe(300); });
  it('frame 0, keyboard hidden: back to the edge', async () => { expect((await run(0, 300)).after).toBe(0); });
});
