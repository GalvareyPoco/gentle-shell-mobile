import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { GitScreen } from '../ui/GitScreen';

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function show(cwd: string, flags = {}) {
  const env = await toolsFleet(flags);
  stop = env.stop;
  await render(
    <FleetProvider fleet={env.fleet}>
      <GitScreen machineId={env.machineId} cwd={cwd} />
    </FleetProvider>,
  );
  await pump();
  return env;
}

describe('GitScreen', () => {
  it('shows the changes in groups and a file’s diff', async () => {
    const env = await show('/home/me/shop');
    expect(screen.getByLabelText('Staged, 1 file')).toBeTruthy();
    expect(screen.getByLabelText('Changes, 1 file')).toBeTruthy();
    expect(screen.getByLabelText('Untracked, 1 file')).toBeTruthy();
    expect(screen.getByText('b file.ts')).toBeTruthy();
    expect(screen.getByText('← src/a file.ts')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('README.md, modified, show its diff'));
    await pump();
    expect(screen.getByLabelText('Added: A new line')).toBeTruthy(); // the controls' DiffView
    expect(env.sent('exec').at(-1)).toMatchObject({
      cwd: '/home/me/shop',
      argv: [
        'git',
        '-c',
        'core.fsmonitor=false',
        '-c',
        'diff.autoRefreshIndex=false',
        '--no-optional-locks',
        'diff',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--submodule=short',
        '--',
        'README.md',
      ],
    });
    // The top level is found once for the screen, not once per read.
    expect(env.sent('exec').filter((m) => (m.argv as string[]).includes('rev-parse'))).toHaveLength(1);
  });

  // A row's +N in green and −M in red, each only when there are any; none untracked.
  it('shows each row’s added and removed lines like the desktop’s Changes list', async () => {
    await show('/home/me/shop');
    const row = (id: string) => within(screen.getByTestId(`git-change-${id}`));
    expect(row('staged:src/b file.ts').getByText('+1')).toBeTruthy();
    expect(row('staged:src/b file.ts').getByText('−1')).toBeTruthy();
    expect(row('unstaged:README.md').getByText('+1')).toBeTruthy();
    expect(row('unstaged:README.md').queryByText(/^−/)).toBeNull();
    expect(row('untracked:notes/ñandú.txt').queryByText(/^\+\d/)).toBeNull();
  });

  it('shows branches with the current one, and the history', async () => {
    await show('/home/me/shop');
    await fireEvent.press(screen.getByLabelText('Branches'));
    await pump();
    expect(screen.getByLabelText('main, current branch, tracks origin/main')).toBeTruthy();
    expect(screen.getByText('feature/checkout')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('History'));
    await pump();
    expect(screen.getByText('Validate the card number')).toBeTruthy();
    expect(screen.getAllByText(/Zoë · .* ago|Zoë · yesterday|Zoë · just now/).length).toBeGreaterThan(0);
  });

  it('says a folder is not a repository', async () => {
    await show('/home/me/blog');
    expect(screen.getByText('Not a git repository')).toBeTruthy();
  });

  it('shows a cut read as an error instead of part of it', async () => {
    const env = await show('/home/me/shop');
    expect(screen.getByLabelText('Staged, 1 file')).toBeTruthy();
    // Every later exec answers with its output cut, on the connection that carries the screen's
    // reads (the fleet's other dials are closed).
    const live = env.transport.connections.filter((c) => !c.isClosed && c.sent.some((m) => m.type === 'exec'));
    expect(live).toHaveLength(1);
    const conn = live[0];
    const deliver = conn.deliver.bind(conn);
    let cut = 0;
    conn.deliver = (message) => {
      if (message.type !== 'exec_result') return deliver(message);
      cut++;
      deliver({ ...message, truncated: true });
    };
    const before = env.sent('exec').length;
    await fireEvent.press(screen.getByLabelText('Branches'));
    await pump();
    // The branch list was read after the patch, and its answer came cut.
    const after = env.sent('exec').slice(before);
    expect(after.map((m) => (m.argv as string[]).includes('branch'))).toEqual([true]);
    expect(cut).toBe(1);
    expect(screen.getByText(/^The output was cut/)).toBeTruthy();
    expect(screen.queryByText('feature/checkout')).toBeNull();
    expect(screen.queryByText('On main')).toBeNull();
  });

  it('is refused without exec', async () => {
    await show('/home/me/shop', { exec: false });
    expect(screen.getByText('Git isn’t available on this machine')).toBeTruthy();
  });

  it('offers no write operations', async () => {
    await show('/home/me/shop');
    for (const word of [/stage/i, /commit$/i, /checkout/i, /push/i, /discard/i]) expect(screen.queryByRole('button', { name: word })).toBeNull();
  });
});
