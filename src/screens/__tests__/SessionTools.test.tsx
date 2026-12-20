import { act, render, screen } from '@testing-library/react-native';

import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { SessionScreen } from '../SessionScreen';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

// The shown tab's session.

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

describe('SessionScreen', () => {
  it('shows the session’s conversation without a header of its own, and no floating tools', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <SessionScreen machineId={env.machineId} sessionId="ws-1" title="Old title" onBack={() => undefined} />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByPlaceholderText('What are we cooking?')).toBeTruthy();
    // The shell's tab strip carries the title, machine and state.
    expect(screen.queryByText('Fix the form')).toBeNull();
    expect(screen.queryByLabelText('State: Open')).toBeNull();
    expect(screen.queryByLabelText('Tools for this folder')).toBeNull();
  });

  it('says when its machine is gone', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <SessionScreen machineId="nope" sessionId="ws-1" title="x" onBack={() => undefined} />
      </FleetProvider>,
    );
    expect(screen.getByText('This machine is gone')).toBeTruthy();
  });
});
