import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import { FleetProvider } from '../../state/FleetContext';
import { toolsFleet } from '../../testing/toolsHost';
import type { ScreenRoute } from '../routes';
import { FilesSidebar, type FilesTab } from '../FilesSidebar';
import { pump } from '../../testing/relayHarness';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function sidebar(tab?: FilesTab) {
  const env = await toolsFleet();
  stop = env.stop;
  await pump();
  const screens: ScreenRoute[] = [];
  const view = env.fleet.snapshot().machines.find((m) => m.machine.id === env.machineId)!;
  await render(
    <FleetProvider fleet={env.fleet}>
      <FilesSidebar top={0} machineId={env.machineId} machineName="Workstation" client={env.fleet.client(env.machineId)!} capabilities={view.capabilities} cwd="/home/me/shop" tab={tab} onScreen={(r) => screens.push(r)} />
    </FleetProvider>,
  );
  await pump();
  return { env, screens };
}

describe('Files', () => {
  it('has no “Memory here”, “Terminal here” or “Git here” in its header: the activity rail picks the section', async () => {
    const { screens } = await sidebar();
    for (const tool of ['Memory here', 'Terminal here', 'Git here']) expect(screen.queryByLabelText(tool)).toBeNull();
    expect(screens).toEqual([]);
  });

  it('an entry’s menu: Open, Copy Path, Copy Relative Path, Terminal here, what it is, and that it is read-only there', async () => {
    const { env, screens } = await sidebar();
    await fireEvent(screen.getByLabelText('README.md, file'), 'longPress');
    const sheet = screen.getByLabelText('README.md sheet');
    expect(within(sheet).getByText('/home/me/shop/README.md')).toBeTruthy();
    expect(within(sheet).getByText('Read-only on Workstation')).toBeTruthy();
    await fireEvent.press(within(sheet).getByLabelText('Copy Path'));
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith('/home/me/shop/README.md');
    await fireEvent(screen.getByLabelText('README.md, file'), 'longPress');
    await fireEvent.press(screen.getByLabelText('Copy Relative Path'));
    expect(Clipboard.setStringAsync).toHaveBeenLastCalledWith('README.md');
    await fireEvent(screen.getByLabelText('src, folder'), 'longPress');
    expect(screen.queryByLabelText('Open')).toBeNull();
    await fireEvent.press(within(screen.getByLabelText('src sheet')).getByLabelText('Terminal here'));
    await fireEvent(screen.getByLabelText('README.md, file'), 'longPress');
    await fireEvent.press(screen.getByLabelText('Open'));
    expect(screens).toEqual([
      { name: 'Terminal', machineId: env.machineId, cwd: '/home/me/shop/src' },
      { name: 'File', machineId: env.machineId, path: '/home/me/shop/README.md' },
    ]);
  });

  it('the ⋯ menu: Show Ignored Files lists them, Collapse All folds the open folders', async () => {
    const { env } = await sidebar();
    expect(screen.queryByLabelText('.env, file, hidden')).toBeNull();
    await fireEvent.press(screen.getByLabelText('More'));
    await fireEvent.press(screen.getByLabelText('Show Ignored Files'));
    await pump();
    expect(env.sent('fs_list').some((m) => m.path === '/home/me/shop' && m.showIgnored === true)).toBe(true);
    expect(screen.getByLabelText(/^\.env, file/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('src, folder'));
    await waitFor(() => expect(screen.getByLabelText('src, folder').props.accessibilityState).toMatchObject({ expanded: true }));
    await fireEvent.press(screen.getByLabelText('More'));
    await fireEvent.press(screen.getByLabelText('Collapse All'));
    expect(screen.getByLabelText('src, folder').props.accessibilityState).toMatchObject({ expanded: false });
  });
});

describe('Changes', () => {
  it('groups Staged, Unstaged and Untracked with counts, the name before its folder, and shows a file’s diff', async () => {
    await sidebar();
    // No section row of its own on Files: the footer's ±N opens Changes.
    await fireEvent.press(screen.getByTestId('files-changed'));
    await waitFor(() => expect(screen.getAllByTestId('changes-group').map((g) => g.props.accessibilityLabel)).toEqual(['Staged, 1', 'Unstaged, 1', 'Untracked, 1']));
    expect(screen.getAllByTestId('change-row').map((r) => r.props.accessibilityLabel)).toEqual(['src/b file.ts, renamed, staged', 'README.md, modified', 'notes/ñandú.txt, untracked']);
    await fireEvent.press(screen.getByLabelText('README.md, modified'));
    expect(await screen.findByText(/A new line/)).toBeTruthy();
    // A group folds.
    await fireEvent.press(screen.getByLabelText('Untracked, 1'));
    expect(screen.queryByLabelText('notes/ñandú.txt, untracked')).toBeNull();
  });
});

describe('Branches', () => {
  it('falls back to the local branches when the machine can’t list refs', async () => {
    await sidebar();
    // The footer's branch opens Branches (no Files tab row).
    await fireEvent.press(screen.getByTestId('files-branch'));
    await waitFor(() => expect(screen.getAllByTestId('branch-row').map((r) => r.props.accessibilityLabel)).toEqual(['main, current', 'feature/checkout']));
  });
});

describe('History', () => {
  it('lists the commits: subject, short hash, author and when', async () => {
    // History is the rail's Git History: the shell hands it the section.
    await sidebar('history');
    await pump();
    const rows = screen.getAllByTestId('commit-row').map((r) => r.props.accessibilityLabel);
    expect(rows).toEqual(['Validate the card number, a22fbdf, by Zoë, 3 hours ago', 'Retry payments with backoff, 9c1e0b2, by Zoë, yesterday', 'Add the checkout form, 7b3e2d1, by Ann Lee, 9 days ago']);
  });
});
