import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { MemoryScreen } from '../ui/MemoryScreen';

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function show(cwd?: string, flags = {}) {
  const env = await toolsFleet(flags);
  stop = env.stop;
  await render(
    <FleetProvider fleet={env.fleet}>
      <MemoryScreen machineId={env.machineId} cwd={cwd} />
    </FleetProvider>,
  );
  await pump();
  return env;
}

const reads = (env: { sent: (type: string) => Record<string, unknown>[] }) => env.sent('engram').map((m) => m.read);

describe('MemoryScreen', () => {
  it('reads the folder’s project, lists its newest memories, searches and opens one', async () => {
    const env = await show('/home/me/shop');
    expect(reads(env).slice(0, 2)).toEqual([
      { kind: 'project', cwd: '/home/me/shop' },
      { kind: 'recent', project: 'shop', limit: 61 },
    ]);
    expect(screen.getByText('Use Expo for the phone app')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Search memories'), 'payment');
    await fireEvent(screen.getByLabelText('Search memories'), 'submitEditing');
    await pump();
    expect(reads(env).at(-1)).toEqual({ kind: 'search', q: 'payment', project: 'shop', limit: 40 });
    expect(screen.getByText('Payment client retries')).toBeTruthy();
    expect(screen.queryByText('Use Expo for the phone app')).toBeNull();

    await fireEvent.press(screen.getByLabelText('Payment client retries, bugfix'));
    await pump();
    expect(reads(env).at(-1)).toEqual({ kind: 'observation', id: 12 });
    expect(screen.getByText('Retries now back off exponentially.')).toBeTruthy();
  });

  it('without a folder reads every project and offers the project list', async () => {
    const env = await show();
    expect(reads(env).slice(0, 2)).toEqual([{ kind: 'projects' }, { kind: 'recent', limit: 61 }]);
    await fireEvent.press(screen.getByLabelText('Project: All projects'));
    await fireEvent.press(screen.getByLabelText('shop, 2 memories'));
    await pump();
    expect(reads(env).at(-1)).toEqual({ kind: 'recent', project: 'shop', limit: 61 });
  });

  it('says why Engram could not be read', async () => {
    const env = await toolsFleet();
    env.host.tools.engram.down = 'Engram is not running on this machine';
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <MemoryScreen machineId={env.machineId} />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByText('Couldn’t read memories: Engram is not running on this machine')).toBeTruthy();
  });

  it('is refused without engram', async () => {
    await show(undefined, { engram: false });
    expect(screen.getByText('Memory isn’t available on this machine')).toBeTruthy();
  });
});
